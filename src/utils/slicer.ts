// Works out how much plastic a print takes, the way the slicer does it: the model
// is cut into its real layers, and every layer is split into walls, solid skin,
// sparse infill and supports.
//
// The numbers below are those of Bambu Studio's own A1 profiles for a 0.4 mm
// nozzle. What they add up to was checked against slices made by Bambu Studio.
//
// This file must stay free of DOM and three.js imports: it runs inside a Web
// Worker, next to the file reader.

/** A placed body: Z is up and lengths are in millimetres. */
export interface SolidBody {
  positions: Float32Array
  indices: Uint32Array
}

export interface SliceSettings {
  layerHeight: number // mm
  walls: number
  /** Enlarges or shrinks the model first. */
  scale?: number
  /** Solid layers above and below the infill, when the standard profile is not used. */
  shells?: { top: number; bottom: number }
}

/** What one print takes, in mm³, before the filament's own flow correction. */
export interface PrintPlan {
  layerHeight: number // mm
  /** Walls and solid skin: the same at every infill percentage. */
  solid: number
  /** Space that is filled at the infill percentage. */
  sparse: number
  /** Infill laid along the walls, where one infill line turns into the next. */
  infillEdge: number
  /** Supports, when they are switched on. */
  support: number
  /** The solid and the sparse part of every layer: these decide the print time. */
  layerSolid: Float32Array
  layerSparse: Float32Array
  /** How far the walls turn round corners, in radians over all walls and layers. The printer slows down there. */
  turns: number
  /** Separate patches over all layers: between them the printer travels. */
  islands: number
}

const FIRST_LAYER = 0.2
const OUTER_LINE = 0.42
const INNER_LINE = 0.45
const BRIDGE_THICKNESS = 0.29 // the first solid layer over infill is laid thicker
const SMALL_ISLAND = 15 // mm²: smaller patches of infill are printed solid
const NARROW = 0.2 // mm: infill is not started in places narrower than twice this
const OVERLAP = 0.15 // mm: infill reaches this far into the walls, so narrow places do not cut it in two
const THIN_SKIN = 0.2 // mm: skin on steep sides is left out when it is narrower
const CORNER = Math.cos(Math.PI / 12) // gentler turns than this are part of a curve
const STRIP = 1.5 // mm: a skin growing by less than this per layer is not a bridge

/** Solid layers and support angle of the profile for each layer height. */
const PROFILES = [
  { layerHeight: 0.08, top: 7, bottom: 7, angle: 15 },
  { layerHeight: 0.12, top: 5, bottom: 5, angle: 20 },
  { layerHeight: 0.16, top: 7, bottom: 4, angle: 25 },
  { layerHeight: 0.2, top: 5, bottom: 3, angle: 30 },
  { layerHeight: 0.24, top: 5, bottom: 3, angle: 35 },
  { layerHeight: 0.28, top: 4, bottom: 3, angle: 40 }
]
export const profileFor = (layerHeight: number) =>
  PROFILES.reduce((best, profile) =>
    Math.abs(profile.layerHeight - layerHeight) < Math.abs(best.layerHeight - layerHeight) ? profile : best
  )

// How finely a layer is measured. Big models use wider cells, so that a phone
// needs seconds and not minutes.
const FINEST_CELL = 0.2
const WIDEST_CELL = 0.5
const MOST_CELLS = 25e6
const MOST_CELLS_IN_A_LAYER = 1.8e6 // what a phone has memory for

/** Touching patches of one layer, collected row by row. */
class Patches {
  private parent: number[] = []
  private previous: number[] = []
  private current: number[] = []
  private row = -9
  size: number[] = []
  rim: number[] = []
  extra: number[] = []

  clear(): void {
    this.parent.length = this.previous.length = this.current.length = this.size.length = this.rim.length = this.extra.length = 0
    this.row = -9
  }

  root(id: number): number {
    while (this.parent[id] !== id) id = this.parent[id] = this.parent[this.parent[id]]
    return id
  }

  /** Adds the cells from..to of a row. */
  add(row: number, from: number, to: number, size: number, rim = 0, extra = 0): number {
    if (row !== this.row) {
      this.previous = row === this.row + 1 ? this.current : []
      this.current = []
      this.row = row
    }
    let id = this.parent.length
    this.parent.push(id)
    this.size.push(size)
    this.rim.push(rim)
    this.extra.push(extra)
    for (let n = 0; n < this.previous.length; n += 3) {
      if (this.previous[n] > to || this.previous[n + 1] < from) continue
      const other = this.root(this.previous[n + 2])
      if (other === id) continue
      this.parent[id] = other
      this.size[other] += this.size[id]
      this.rim[other] += this.rim[id]
      this.extra[other] += this.extra[id]
      id = other
    }
    this.current.push(from, to, id)
    return id
  }

  each(visit: (size: number, rim: number, extra: number) => void): void {
    for (let id = 0; id < this.parent.length; id += 1) if (this.parent[id] === id) visit(this.size[id], this.rim[id], this.extra[id])
  }
}

/** A place where supports touch the model. */
interface Contact {
  layer: number
  x: number
  y: number
  /** Layer on which the branch can stand, or -1 for the build plate. */
  floor: number
  area: number
  /** Extent: smallest and largest x, then y. */
  box: [number, number, number, number]
  /** Sticks out further than a bridge, or starts in the air. */
  free: boolean
  gap: number // layers of air below
}

// --- Supports ---------------------------------------------------------------
//
// Bambu Studio's tree supports: thin branches that start under the overhang, lean
// towards each other, join on the way down and stand on the plate. The values
// that decide how fast branches join were set by comparing with real slices.
const FACE = 0.22 // mm of plastic where a support touches the model
const JOIN_DISTANCE = 1.32 // mm: branches closer than this are one
const LEAN = 0.6 // mm sideways for every mm down
const SIGHT = 37 // mm: how far a branch looks for another one
const TIP_RADIUS = 1.39
const THICKENING = Math.tan((5 * Math.PI) / 180)
const SECOND_WALL_DEPTH = 49 // mm below its tip a branch gets a second wall
const FOOT = 0.24 // mm of plastic under a branch that stands on the plate
const SLIVER = 1.36 // mm: narrower overhangs hold themselves
const TOUCHING = 0.5 // mm

const supportVolume = (contacts: Contact[], h: number): number => {
  // Bambu Studio leaves out gaps of a layer or two and narrow edges.
  const tall = contacts.filter((contact) => contact.gap * h > 0.35)
  const parent = tall.map((_, index) => index)
  const root = (index: number): number => {
    while (parent[index] !== index) index = parent[index] = parent[parent[index]]
    return index
  }
  let from = 0
  tall.forEach((one, i) => {
    while (tall[from].layer < one.layer - 1) from += 1
    for (let j = from; j < i; j += 1) {
      const other = tall[j]
      if (
        one.box[0] <= other.box[1] + TOUCHING && other.box[0] <= one.box[1] + TOUCHING &&
        one.box[2] <= other.box[3] + TOUCHING && other.box[2] <= one.box[3] + TOUCHING
      ) parent[root(i)] = root(j)
    }
  })
  const groups = new Map<number, { area: number; box: Contact['box']; free: boolean }>()
  tall.forEach((contact, index) => {
    const id = root(index)
    const group = groups.get(id) ?? { area: 0, box: [Infinity, -Infinity, Infinity, -Infinity], free: false }
    group.area += contact.area
    group.free = group.free || contact.free
    group.box = [
      Math.min(group.box[0], contact.box[0]), Math.max(group.box[1], contact.box[1]),
      Math.min(group.box[2], contact.box[2]), Math.max(group.box[3], contact.box[3])
    ]
    groups.set(id, group)
  })
  const held = new Map<number, Contact[]>()
  let highest = 0
  tall.forEach((contact, index) => {
    const { area, box, free } = groups.get(root(index))!
    if (!free && area <= SLIVER * Math.max(box[1] - box[0], box[3] - box[2])) return
    highest = Math.max(highest, contact.layer)
    const sameLayer = held.get(contact.layer)
    if (sameLayer) sameLayer.push(contact)
    else held.set(contact.layer, [contact])
  })

  // Grow the branches from the top down, about a millimetre at a time.
  interface Branch { x: number; y: number; top: number; floor: number; radius: number }
  const SQUARE = 5
  const step = Math.max(1, Math.round(1 / h))
  const thick = step * h
  let branches: Branch[] = []
  let volume = 0
  for (let layer = highest; layer > 0; layer -= step) {
    for (let k = layer; k > layer - step && k > 0; k -= 1) {
      for (const { x, y, floor, area } of held.get(k) ?? []) {
        volume += area * FACE
        branches.push({ x, y, top: k, floor, radius: 0 })
      }
    }
    branches = branches.filter((branch) => branch.floor < layer - step / 2).sort((a, b) => b.top - a.top)

    const squares = new Map<number, Branch[]>()
    branches = branches.filter((branch) => {
      const column = Math.floor(branch.x / SQUARE)
      const row = Math.floor(branch.y / SQUARE)
      let nearest: Branch | null = null
      let distance = JOIN_DISTANCE
      for (let i = -1; i < 2; i += 1) {
        for (let j = -1; j < 2; j += 1) {
          for (const other of squares.get((column + i) * 4096 + row + j) ?? []) {
            const d = Math.hypot(other.x - branch.x, other.y - branch.y)
            if (d < distance) {
              distance = d
              nearest = other
            }
          }
        }
      }
      if (nearest) {
        nearest.floor = Math.min(nearest.floor, branch.floor)
        return false
      }
      const id = column * 4096 + row
      const square = squares.get(id)
      if (square) square.push(branch)
      else squares.set(id, [branch])
      return true
    })

    const moves = branches.map((branch) => {
      let towardsX = 0
      let towardsY = 0
      let nearest = SIGHT * SIGHT
      for (const other of branches) {
        if (other === branch) continue
        const dx = other.x - branch.x
        const dy = other.y - branch.y
        const d = dx * dx + dy * dy
        if (d < nearest) {
          nearest = d
          towardsX = dx
          towardsY = dy
        }
      }
      const distance = Math.sqrt(nearest)
      const part = Math.min(LEAN * thick, distance / 2) / distance
      return [towardsX * part, towardsY * part]
    })
    branches.forEach((branch, index) => {
      branch.x += moves[index][0]
      branch.y += moves[index][1]
      const depth = (branch.top - layer) * h + thick / 2
      branch.radius = TIP_RADIUS * Math.min(1, 0.5 + depth / 2) + THICKENING * Math.max(0, depth - 1)
      let wall = 2 * Math.PI * (branch.radius - 0.21) * 0.377
      if (depth > SECOND_WALL_DEPTH) wall += 2 * Math.PI * (branch.radius - 0.6) * 0.407
      volume += wall * thick
    })
  }
  for (const branch of branches) if (branch.floor < 0) volume += Math.PI * branch.radius ** 2 * FOOT
  return volume
}

/** Cuts everything on one build plate into layers and adds up the plastic. */
export const sliceBodies = (bodies: SolidBody[], { layerHeight: h, walls, scale = 1, shells }: SliceSettings): PrintPlan => {
  const { angle, ...standard } = profileFor(h)
  const { top, bottom } = shells ?? standard

  // --- Size ---------------------------------------------------------------
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  let count = 0
  let volume = 0
  const mirrored = bodies.map(({ positions: p, indices }) => {
    count += indices.length / 3
    let bodyVolume = 0
    for (let t = 0; t < indices.length; t += 3) {
      for (let c = 0; c < 3; c += 1) {
        for (let axis = 0; axis < 3; axis += 1) {
          const value = p[indices[t + c] * 3 + axis] * scale
          if (value < min[axis]) min[axis] = value
          if (value > max[axis]) max[axis] = value
        }
      }
      const a = indices[t] * 3
      const b = indices[t + 1] * 3
      const c = indices[t + 2] * 3
      bodyVolume +=
        ((p[a] * (p[b + 1] * p[c + 2] - p[c + 1] * p[b + 2]) +
          p[b] * (p[c + 1] * p[a + 2] - p[a + 1] * p[c + 2]) +
          p[c] * (p[a + 1] * p[b + 2] - p[b + 1] * p[a + 2])) /
          6) *
        scale ** 3
    }
    volume += Math.abs(bodyVolume)
    return bodyVolume < 0
  })
  const layers = Math.max(1, Math.ceil((max[2] - min[2] - FIRST_LAYER) / h - 0.5) + 1)
  const cell = Math.max(
    Math.min(WIDEST_CELL, Math.max(FINEST_CELL, Math.sqrt(volume / h / MOST_CELLS))),
    Math.sqrt(((max[0] - min[0]) * (max[1] - min[1])) / MOST_CELLS_IN_A_LAYER)
  )
  const cellArea = cell * cell
  const margin = 2 + Math.ceil(3 / cell)
  const columns = Math.ceil((max[0] - min[0]) / cell) + 2 * margin
  const rows = Math.ceil((max[1] - min[1]) / cell) + 2 * margin
  const originX = min[0] - (margin - 0.87) * cell
  const originY = min[1] - (margin - 0.73) * cell

  // --- Lines --------------------------------------------------------------
  // A printed line has round sides, so it holds a little less than width × height.
  const roundOff = h * (1 - Math.PI / 4)
  const outerSpacing = OUTER_LINE - roundOff
  const innerSpacing = INNER_LINE - roundOff
  const wallDepth = OUTER_LINE / 2 + outerSpacing / 2 + (walls - 1) * innerSpacing
  const line = OUTER_LINE / 2 / cell // middle of the outer wall
  const firstWall = (OUTER_LINE / 2 + outerSpacing / 2) / cell
  const allWalls = wallDepth / cell
  // An inner wall is only printed where the part is thick enough to hold it.
  const innerLimits: number[] = []
  for (let wall = 1; wall < walls; wall += 1) {
    innerLimits.push((OUTER_LINE / 2 + (outerSpacing + innerSpacing) / 2 + (wall - 1) * innerSpacing + innerSpacing * 0.3) / cell)
  }
  const core = (wallDepth + NARROW) / cell
  const link = (wallDepth - OVERLAP) / cell
  const reach = core + 1

  // --- Triangles in cell units, in the order in which the layers meet them ----
  const triangles = new Float32Array(count * 9)
  const firstCut = new Int32Array(count)
  const lastCut = new Int32Array(count)
  // Layer k is cut where this gives exactly k: halfway up the layer.
  const layerAt = (z: number): number => (z < FIRST_LAYER ? z / FIRST_LAYER - 0.5 : (z - FIRST_LAYER) / h + 0.5)
  let used = 0
  bodies.forEach(({ positions: p, indices }, body) => {
    for (let t = 0; t < indices.length; t += 3) {
      let low = Infinity
      let high = -Infinity
      for (let c = 0; c < 3; c += 1) {
        // A mirrored body is turned the right way round, or it would cancel out the others.
        const o = indices[t + (mirrored[body] ? 2 - c : c)] * 3
        const z = Math.fround(layerAt(p[o + 2] * scale - min[2]))
        triangles[used * 9 + c * 3] = (p[o] * scale - originX) / cell
        triangles[used * 9 + c * 3 + 1] = (p[o + 1] * scale - originY) / cell
        triangles[used * 9 + c * 3 + 2] = z
        if (z < low) low = z
        if (z > high) high = z
      }
      const from = Math.max(0, Math.ceil(low))
      const to = Math.min(layers - 1, Math.floor(high))
      if (to < from) continue
      firstCut[used] = from
      lastCut[used] = to
      used += 1
    }
  })
  const begins = new Int32Array(layers + 1)
  for (let t = 0; t < used; t += 1) begins[firstCut[t] + 1] += 1
  for (let k = 0; k < layers; k += 1) begins[k + 1] += begins[k]
  const order = new Int32Array(used)
  const cursor = begins.slice()
  for (let t = 0; t < used; t += 1) {
    order[cursor[firstCut[t]]] = t
    cursor[firstCut[t]] += 1
  }

  // --- What is remembered about every cell ----------------------------------
  const cells = columns * rows
  const never = (): Int32Array => new Int32Array(cells).fill(-9)
  const squared = new Float32Array(cells).fill(1e9) // distance to the outline of this layer
  const filled = never() // last layer that was solid here
  const since = new Int32Array(cells).fill(-1) // layer at which that began
  const under = never() // last solid layer below it
  const deep = never() // last layer that was away from the walls here
  const deepRun = new Uint16Array(cells)
  const inner = never() // the same a little closer to the walls
  const innerRun = new Uint16Array(cells)
  const open = never() // last layer with infill here
  const nearAt = never()
  const nearness = new Float32Array(cells) // distance to the outline, outside the model
  const overhang = h / Math.tan(((angle + 1) * Math.PI) / 180) / cell

  let active = new Int32Array(1024)
  let live = 0
  let segments = new Float32Array(4096)
  let startsHere = new Int32Array(256) // finds the piece of outline that starts at a point
  let hitX = new Float32Array(4096)
  let hitSign = new Int8Array(4096)
  const rowStart = new Int32Array(rows + 1)
  const patches = new Patches()
  const islands = new Patches()
  let openRuns: number[] = []
  let lastRuns: number[] = []
  let fresh: number[] = []
  const contacts: Contact[] = []
  let turns = 0
  let islandCount = 0

  const window = bottom + 1 + top
  // How far each cell was from the outline in the last few layers, in 1/16 cells.
  const slots = top + 1
  const history = new Uint8Array(cells * slots)
  // The infill found so far starts a little inside the walls. This is how much
  // wider it really is at the edge between an infill cell and its neighbour.
  const widening = (at: number, neighbour: number, k: number): number => {
    if (filled[neighbour] !== k || k - since[neighbour] + 1 < window) return 0
    const skin = (history[at * slots + ((k + 1) % slots)] / 16 - allWalls - 0.5) * cell - NARROW
    return skin < THIN_SKIN ? Math.max(0, skin + NARROW) : NARROW
  }
  const strip = Math.max(1, Math.round(STRIP / cell))
  const beside = [strip, -strip, strip * columns, -strip * columns]
  const ways = [1, -1, columns, -columns, 1 + columns, 1 - columns, columns - 1, -1 - columns]
  const ring: number[] = []
  for (const mm of [0.6, 1.2, 1.8, 2.4, 3]) {
    for (let a = 0; a < 12; a += 1) {
      ring.push(
        Math.round((mm / cell) * Math.sin((a * Math.PI) / 6)) * columns +
          Math.round((mm / cell) * Math.cos((a * Math.PI) / 6))
      )
    }
  }

  const layerSolid = new Float32Array(layers)
  const layerSparse = new Float32Array(layers)
  let solid = 0
  let sparse = 0
  let infillEdge = 0

  for (let k = 0; k < layers; k += 1) {
    const thickness = k === 0 ? FIRST_LAYER : h

    // --- Cut the triangles: each gives one piece of the outline --------------
    const added = begins[k + 1] - begins[k]
    if (live + added > active.length) {
      const bigger = new Int32Array((live + added) * 2)
      bigger.set(active.subarray(0, live))
      active = bigger
    }
    for (let n = begins[k]; n < begins[k + 1]; n += 1) {
      active[live] = order[n]
      live += 1
    }
    if (live * 4 > segments.length) segments = new Float32Array(live * 8)
    let pieces = 0
    let kept = 0
    for (let n = 0; n < live; n += 1) {
      const triangle = active[n]
      if (lastCut[triangle] > k) {
        active[kept] = triangle
        kept += 1
      }
      const o = triangle * 9
      let found = 0
      for (let c = 0; c < 3; c += 1) {
        let u = o + c * 3
        let v = o + ((c + 1) % 3) * 3
        const rises = triangles[u + 2] < k
        if (rises === triangles[v + 2] < k) continue
        // Always from the lower to the upper end, so that two triangles that
        // share an edge get exactly the same point.
        if (!rises) [u, v] = [v, u]
        const part = (k - triangles[u + 2]) / (triangles[v + 2] - triangles[u + 2])
        const end = pieces * 4 + (rises ? 0 : 2)
        segments[end] = triangles[u] + part * (triangles[v] - triangles[u])
        segments[end + 1] = triangles[u + 1] + part * (triangles[v + 1] - triangles[u + 1])
        found += 1
      }
      if (found === 2) pieces += 1
    }
    live = kept

    // --- Where the outline crosses each row of cells --------------------------
    rowStart.fill(0)
    for (let s = 0; s < pieces; s += 1) {
      const a = segments[s * 4 + 1]
      const b = segments[s * 4 + 3]
      const to = Math.ceil(Math.max(a, b))
      for (let r = Math.ceil(Math.min(a, b)); r < to; r += 1) rowStart[r + 1] += 1
    }
    for (let r = 0; r < rows; r += 1) rowStart[r + 1] += rowStart[r]
    if (rowStart[rows] > hitX.length) {
      hitX = new Float32Array(rowStart[rows] * 2)
      hitSign = new Int8Array(rowStart[rows] * 2)
    }
    const next = rowStart.slice()
    for (let s = 0; s < pieces; s += 1) {
      const ax = segments[s * 4]
      const ay = segments[s * 4 + 1]
      const bx = segments[s * 4 + 2]
      const by = segments[s * 4 + 3]
      const to = Math.ceil(Math.max(ay, by))
      for (let r = Math.ceil(Math.min(ay, by)); r < to; r += 1) {
        const x = Math.fround(ax + ((r - ay) / (by - ay)) * (bx - ax))
        let slot = next[r]
        next[r] += 1
        while (slot > rowStart[r] && hitX[slot - 1] > x) {
          hitX[slot] = hitX[slot - 1]
          hitSign[slot] = hitSign[slot - 1]
          slot -= 1
        }
        hitX[slot] = x
        hitSign[slot] = by > ay ? 1 : -1
      }
    }
    let overlaps = false
    for (let r = 0; r < rows && !overlaps; r += 1) {
      let winding = 0
      for (let n = rowStart[r]; n < rowStart[r + 1]; n += 1) {
        winding += hitSign[n]
        if (winding > 1 || winding < -1) overlaps = true
      }
    }
    const isInside = (x: number, row: number): boolean => {
      if (row < 0 || row >= rows) return false
      let winding = 0
      for (let n = rowStart[row]; n < rowStart[row + 1] && hitX[n] <= x; n += 1) winding += hitSign[n]
      return winding !== 0
    }

    // --- Corners in the outline -------------------------------------------------
    if (startsHere.length < pieces * 2) startsHere = new Int32Array(2 ** Math.ceil(Math.log2(pieces * 3)))
    else startsHere.fill(0)
    const mask = startsHere.length - 1
    const slotOf = (x: number, y: number): number =>
      (Math.imul(Math.round(x * 64), 73856093) ^ Math.imul(Math.round(y * 64), 19349663)) & mask
    for (let s = 0; s < pieces; s += 1) {
      let slot = slotOf(segments[s * 4], segments[s * 4 + 1])
      while (startsHere[slot] !== 0) slot = (slot + 1) & mask
      startsHere[slot] = s + 1
    }
    for (let s = 0; s < pieces; s += 1) {
      const x = segments[s * 4 + 2]
      const y = segments[s * 4 + 3]
      for (let slot = slotOf(x, y); startsHere[slot] !== 0; slot = (slot + 1) & mask) {
        const o = (startsHere[slot] - 1) * 4
        if (segments[o] !== x || segments[o + 1] !== y) continue
        const ux = x - segments[s * 4]
        const uy = y - segments[s * 4 + 1]
        const vx = segments[o + 2] - x
        const vy = segments[o + 3] - y
        const lengths = Math.hypot(ux, uy) * Math.hypot(vx, vy)
        // The direction of a tiny piece says little.
        if (lengths > 0.06 && ux * vx + uy * vy < CORNER * lengths) {
          turns += Math.acos(Math.max(-1, (ux * vx + uy * vy) / lengths)) * walls
        }
        break
      }
    }

    // --- Distance to the outline, for the cells near it ------------------------
    for (let s = 0; s < pieces; s += 1) {
      const ax = segments[s * 4]
      const ay = segments[s * 4 + 1]
      const bx = segments[s * 4 + 2]
      const by = segments[s * 4 + 3]
      const dx = bx - ax
      const dy = by - ay
      const length = Math.hypot(dx, dy)
      if (overlaps && length > 0) {
        // Where two bodies overlap, the outline of one inside the other is no wall.
        const sideX = (-dy / length) * 0.75
        const sideY = (dx / length) * 0.75
        const midX = (ax + bx) / 2
        const midY = (ay + by) / 2
        if (
          isInside(midX + sideX, Math.round(midY + sideY)) &&
          isInside(midX - sideX, Math.round(midY - sideY))
        ) continue
      }
      const inverse = length > 0 ? 1 / (length * length) : 0
      const toRow = Math.min(rows - 1, Math.floor(Math.max(ay, by) + reach))
      const fromColumn = Math.max(0, Math.ceil(Math.min(ax, bx) - reach))
      const toColumn = Math.min(columns - 1, Math.floor(Math.max(ax, bx) + reach))
      for (let r = Math.max(0, Math.ceil(Math.min(ay, by) - reach)); r <= toRow; r += 1) {
        const qy = r - ay
        for (let c = fromColumn, at = r * columns + fromColumn; c <= toColumn; c += 1, at += 1) {
          const qx = c - ax
          let part = (qx * dx + qy * dy) * inverse
          part = part < 0 ? 0 : part > 1 ? 1 : part
          const ex = qx - part * dx
          const ey = qy - part * dy
          const distance = ex * ex + ey * ey
          if (distance < squared[at]) squared[at] = distance
        }
      }
    }

    // --- Walk over the filled cells ---------------------------------------------
    let outerCells = 0 // cells on the middle of the outer wall, one cell wide
    let innerCells = 0 // between the outer wall and the infill
    let innerLines = 0 // cells on the inner walls, one cell wide
    let interior = 0 // inside all the walls
    patches.clear()
    islands.clear()
    openRuns = []
    let named = 0
    for (let r = 0; r < rows; r += 1) {
      let winding = 0
      let start = 0
      for (let n = rowStart[r]; n < rowStart[r + 1]; n += 1) {
        const before = winding
        winding += hitSign[n]
        if (before === 0 && winding !== 0) {
          start = hitX[n]
          continue
        }
        if (before === 0 || winding !== 0) continue

        const end = hitX[n]
        const from = Math.max(0, Math.ceil(start))
        let held = 0
        let runFrom = -1
        let islandFrom = -1
        let size = 0
        let rim = 0
        let gain = 0
        let c = from
        for (let at = r * columns + from; c < end; c += 1, at += 1) {
          const distance = squared[at] < 1e8 ? Math.sqrt(squared[at]) : 1e4
          const inFirst = distance - firstWall + 0.5
          const inAll = distance - allWalls + 0.5
          const pastFirst = inFirst <= 0 ? 0 : inFirst >= 1 ? 1 : inFirst
          const pastAll = inAll <= 0 ? 0 : inAll >= 1 ? 1 : inAll
          innerCells += pastFirst - pastAll
          interior += pastAll
          if (distance <= line && distance > line - 1) outerCells += 1
          for (const limit of innerLimits) if (distance <= limit && distance > limit - 1) innerLines += 1
          history[at * slots + (k % slots)] = distance < 15 ? distance * 16 : 255

          if (filled[at] !== k - 1) {
            if (k > 0 && !(nearAt[at] === k - 1 && nearness[at] <= overhang)) fresh.push(at, 0)
            under[at] = filled[at]
            since[at] = k
          } else held = 1
          filled[at] = k

          const run = deep[at] === k - 1 ? deepRun[at] : 0
          if (distance > core) {
            deepRun[at] = run + 1
            deep[at] = k
          }
          const wideRun = inner[at] === k - 1 ? innerRun[at] : 0
          if (distance > link) {
            innerRun[at] = wideRun + 1
            inner[at] = k
          }
          // Infill goes `top` layers down, where it is covered on all sides.
          const isCovered = k - since[at] + 1 >= window
          const isOpen = isCovered && run >= window - 2
          if (!isOpen && runFrom >= 0) {
            gain += widening(at - 1, at, k)
            rim += 1
            size += c - runFrom
            openRuns.push(r * columns + runFrom, c - runFrom)
            runFrom = -1
          }
          // Infill also runs on through places that are too narrow to count it there.
          if (isOpen || (isCovered && wideRun >= window - 2)) {
            if (islandFrom < 0) islandFrom = c
          } else if (islandFrom >= 0) {
            islands.add(r, islandFrom, c - 1, size, rim, gain)
            islandFrom = -1
            size = rim = gain = 0
          }
          if (isOpen) {
            if (runFrom < 0) {
              runFrom = c
              rim += 1
              gain += widening(at, at - 1, k)
            }
            if (open[at - columns] !== k) {
              rim += 2
              gain += 2 * widening(at, at - columns, k)
            }
            open[at] = k
          }
        }
        if (runFrom >= 0) {
          gain += widening(r * columns + c - 1, r * columns + c, k)
          rim += 1
          size += c - runFrom
          openRuns.push(r * columns + runFrom, c - runFrom)
        }
        if (islandFrom >= 0) islands.add(r, islandFrom, c - 1, size, rim, gain)
        if (c > from) {
          const patch = patches.add(r, from, c - 1, held)
          for (; named < fresh.length; named += 2) fresh[named + 1] = patch
        }
      }
    }

    // Clear the distances again. Cells just outside belong to the outline too.
    for (let s = 0; s < pieces; s += 1) {
      const ax = segments[s * 4]
      const ay = segments[s * 4 + 1]
      const bx = segments[s * 4 + 2]
      const by = segments[s * 4 + 3]
      const toRow = Math.min(rows - 1, Math.floor(Math.max(ay, by) + reach))
      const fromColumn = Math.max(0, Math.ceil(Math.min(ax, bx) - reach))
      const toColumn = Math.min(columns - 1, Math.floor(Math.max(ax, bx) + reach))
      for (let r = Math.max(0, Math.ceil(Math.min(ay, by) - reach)); r <= toRow; r += 1) {
        for (let c = fromColumn, at = r * columns + fromColumn; c <= toColumn; c += 1, at += 1) {
          if (squared[at] > 1e8) continue
          const distance = Math.sqrt(squared[at])
          squared[at] = 1e9
          if (filled[at] === k) continue
          nearness[at] = distance
          nearAt[at] = k
          if (distance < 1 && -distance > line - 1) outerCells += 1
        }
      }
    }

    // --- Add the layer up ---------------------------------------------------------
    patches.each(() => {
      islandCount += 1
    })
    let sparseHere = 0
    let rimHere = 0
    islands.each((size, rim, extra) => {
      const edge = rim * cell * 0.9
      const area = size * cellArea + extra * cell * 0.9
      if (area < SMALL_ISLAND) return
      sparseHere += area
      rimHere += edge
    })
    let bridged = 0
    for (let n = 0; n < lastRuns.length; n += 2) {
      for (let at = lastRuns[n], stop = at + lastRuns[n + 1]; at < stop; at += 1) {
        if (open[at] === k) continue
        if (beside.some((step) => open[at + step] === k)) continue
        bridged += 1
      }
    }
    lastRuns = openRuns
    // In a part that is only just thick enough the inner walls press into each other.
    const innerArea = innerCells * cellArea
    const innerWalls = innerLines * cell * innerSpacing
    const pressed = innerWalls > innerArea * 1.02 && innerLines > outerCells * (walls - 1) * 0.95
    const wallsHere = outerCells * cell * outerSpacing + (pressed ? innerWalls : innerArea)
    // The infill found here lies `top` layers further down.
    layerSolid[k] += (wallsHere + interior * cellArea) * thickness
    if (k >= top) {
      layerSolid[k - top] -= sparseHere * h
      layerSparse[k - top] = sparseHere * h
    }
    solid += (wallsHere + interior * cellArea) * thickness - sparseHere * h
    solid += bridged * cellArea * Math.max(0, BRIDGE_THICKNESS - h)
    sparse += sparseHere * h
    infillEdge += rimHere * h * innerSpacing

    // --- Where supports touch: one point for every 3 mm ----------------------------
    if (fresh.length > 0) {
      const spots = new Map<number, number[]>()
      for (let n = 0; n < fresh.length; n += 2) {
        const at = fresh[n]
        const r = Math.floor(at / columns)
        const c = at - r * columns
        const id = Math.floor((r * cell) / 3) * 4096 + Math.floor((c * cell) / 3)
        let spot = spots.get(id)
        if (!spot) spots.set(id, (spot = [0, 0, 0, at, c, c, r, r, patches.size[patches.root(fresh[n + 1])] === 0 ? 1 : 0]))
        spot[0] += 1
        spot[1] += c
        spot[2] += r
        if (c < spot[4]) spot[4] = c
        if (c > spot[5]) spot[5] = c
        if (r < spot[6]) spot[6] = r
        if (r > spot[7]) spot[7] = r
        if (spot[8] === 0) {
          const held = ring.some((step) => filled[at + step] === k - 1 || (filled[at + step] === k && since[at + step] < k))
          if (!held) spot[8] = 1
        }
      }
      for (const [size, sumX, sumY, one, c0, c1, r0, r1, far] of spots.values()) {
        const x = sumX / size
        const y = sumY / size
        let at = Math.round(y) * columns + Math.round(x)
        if (!(filled[at] === k && since[at] === k)) at = one
        let floor = under[at]
        if (floor >= 0) {
          // A branch goes round the model when it gets to free space at 45°.
          const drop = ((k - floor) * h) / cell
          for (let way = 0; way < 8 && floor >= 0; way += 1) {
            const stride = way < 4 ? 1 : Math.SQRT2
            for (let n = 1; n * stride <= drop; n += 1) {
              const q = at + ways[way] * n
              if (q < 0 || q >= cells || q % columns === 0) break
              const roofHere = filled[q] === k ? (since[q] === k ? under[q] : k) : filled[q]
              if (roofHere < 0) {
                floor = -1
                break
              }
              if (((k - roofHere) * h) / cell <= n * stride) break
            }
          }
        }
        contacts.push({
          layer: k,
          x: x * cell,
          y: y * cell,
          floor: floor < 0 ? -1 : floor,
          area: size * cellArea,
          box: [c0 * cell, (c1 + 1) * cell, r0 * cell, (r1 + 1) * cell],
          free: far === 1,
          gap: k - 1 - Math.max(-1, under[one])
        })
      }
      fresh = []
    }
  }

  let lastBridge = 0
  for (let n = 1; n < lastRuns.length; n += 2) lastBridge += lastRuns[n]
  solid += lastBridge * cellArea * Math.max(0, BRIDGE_THICKNESS - h)

  return { layerHeight: h, solid, sparse, infillEdge, support: supportVolume(contacts, h), layerSolid, layerSparse, turns, islands: islandCount }
}
