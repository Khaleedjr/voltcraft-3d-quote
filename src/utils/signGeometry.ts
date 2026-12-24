import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Font } from 'harfbuzzjs'
import arabicFontUrl from '../assets/fonts/ReemKufi-Bold.ttf?url'
import scriptFontUrl from '../assets/fonts/Norican-Regular.ttf?url'

/**
 * Lays out a name sign for any name: blocky Arabic with the English script
 * across its lower edge, following the rules of the finished designs. It is
 * close to, but not the same as, a sign that has been laid out by hand.
 * All sizes are in millimetres, standing on y = 0 and facing +z.
 */
export interface SignGeometry {
  body: THREE.BufferGeometry
  letters: THREE.BufferGeometry
  size: { width: number; height: number; depth: number }
}

const BODY_DEPTH = 14
const FACE_DEPTH = 2.4
const MAX_WIDTH = 215
const MAX_HEIGHT = 88
const CAPITAL_HEIGHT = { smallest: 27, tallest: 40 }
const SCRIPT_SHARE = 0.62 // how much of the Arabic's width the script should span
const SCRIPT_WEIGHT = 0.7 // thickens the script, which is lighter than the one on finished signs

type Point = [number, number]

/** One glyph, as closed outlines in font units. */
interface Outline {
  contours: Point[][]
  isMark: boolean
}

type HarfBuzz = typeof import('harfbuzzjs')
let fonts: Promise<{ hb: HarfBuzz; arabic: Font; script: Font }> | null = null

const loadFonts = () => {
  fonts ??= (async () => {
    const [hb, ...files] = await Promise.all([
      import('harfbuzzjs'),
      ...[arabicFontUrl, scriptFontUrl].map(async (url) => {
        const response = await fetch(url)
        if (!response.ok) throw new Error(`Could not load ${url}`)
        return response.arrayBuffer()
      })
    ])
    const [arabic, script] = files.map((file) => new hb.Font(new hb.Face(new hb.Blob(file), 0)))
    return { hb, arabic, script }
  })()
  fonts.catch(() => (fonts = null)) // allow another try after a network failure
  return fonts
}

const CURVE_STEPS = 6

type GlyphPath = ReturnType<Font['glyphToJson']>

// The script's own capital A is only a bigger small "a", so "Aisha" looked as if
// it had no capital. This one is drawn to the same height, weight and spacing.
const CAPITAL_A = [
  ...'M1010 1518 Q1130 1536 1250 1518 Q1222 1000 1190 480 Q1178 330 1183 250 Q1190 166 1243 162 Q1290 160 1370 250 Q1440 330 1513 442 L1513 330 Q1416 215 1334 130 Q1251 45 1175 -5 Q1099 -57 1030 -57 Q975 -57 955 0 Q935 60 950 200 L962 372 L455 372 Q400 250 350 140 Q265 -57 120 -57 Q-10 -57 -40 60 Q-60 160 20 205 Q85 235 125 180 Q150 145 185 210 Q300 470 520 860 Q740 1240 1010 1518 Z M525 520 L972 520 L1008 1180 Q740 900 525 520 Z'.matchAll(/([MLQZ])([^MLQZ]*)/g)
].map(([, type, numbers]) => ({ type, values: numbers.trim().split(/\s+/).filter(Boolean).map(Number) })) as GlyphPath

const shapeText = (hb: HarfBuzz, font: Font, text: string, features: string[] = [], redrawn: Record<string, GlyphPath> = {}): Outline[] => {
  const buffer = new hb.Buffer()
  buffer.addText(text)
  buffer.guessSegmentProperties()
  hb.shape(font, buffer, features.map((name) => hb.Feature.fromString(name)!))
  const positions = buffer.getGlyphPositions()
  let pen = 0
  return buffer.getGlyphInfos().map((glyph, index) => {
    const { xAdvance = 0, xOffset = 0, yOffset = 0 } = positions[index]
    const dx = pen + xOffset
    pen += xAdvance
    const contours: Point[][] = []
    let current: Point[] = []
    for (const { type, values: v } of redrawn[text[glyph.cluster]] ?? font.glyphToJson(glyph.codepoint)) {
      const at = (i: number): Point => [v[i] + dx, v[i + 1] + yOffset]
      if (type === 'M') contours.push((current = [at(0)]))
      else if (type === 'L') current.push(at(0))
      else if (type === 'Q' || type === 'C') {
        const p = [current[current.length - 1], at(0), at(2), ...(type === 'C' ? [at(4)] : [])]
        for (let step = 1; step <= CURVE_STEPS; step++) {
          const t = step / CURVE_STEPS
          let line = p
          while (line.length > 1) {
            line = line.slice(1).map((q, i): Point => [line[i][0] + (q[0] - line[i][0]) * t, line[i][1] + (q[1] - line[i][1]) * t])
          }
          current.push(line[0])
        }
      }
    }
    return { contours: contours.filter((c) => c.length > 2), isMark: font.face.getGlyphClass(glyph.codepoint) === hb.GlyphClass.MARK }
  })
}

const move = (outline: Outline, dx: number, dy: number) =>
  outline.contours.forEach((contour) => contour.forEach((p) => ((p[0] += dx), (p[1] += dy))))

const bounds = (outlines: Outline[]) => {
  const box = { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity }
  for (const [x, y] of outlines.flatMap((o) => o.contours.flat())) {
    box.left = Math.min(box.left, x)
    box.right = Math.max(box.right, x)
    box.bottom = Math.min(box.bottom, y)
    box.top = Math.max(box.top, y)
  }
  return box
}

/** Where a straight line at `at` crosses the outlines: axis 0 is a vertical line, 1 a horizontal one. */
const crossings = (outlines: Outline[], axis: 0 | 1, at: number): number[] => {
  const other = axis === 0 ? 1 : 0
  const found: number[] = []
  for (const { contours } of outlines) {
    for (const contour of contours) {
      contour.forEach((a, i) => {
        const b = contour[(i + 1) % contour.length]
        if (a[axis] <= at !== b[axis] <= at) {
          found.push(a[other] + ((at - a[axis]) / (b[axis] - a[axis])) * (b[other] - a[other]))
        }
      })
    }
  }
  return found
}

const STEP = 12.37 // font units between test lines; an odd size avoids running along straight edges

/** Slide every letter right until it touches the one before it, so the word is one piece. */
const closeGaps = (glyphs: Outline[]) => {
  const placed: Outline[] = []
  let shift = 0
  for (let i = glyphs.length - 1; i >= 0; i--) {
    const glyph = glyphs[i]
    move(glyph, shift, 0)
    if (glyph.isMark || glyph.contours.length === 0) continue
    if (placed.length > 0) {
      const box = bounds([glyph])
      let gap = Infinity
      for (let y = box.bottom + STEP / 2; y < box.top; y += STEP) {
        const mine = crossings([glyph], 1, y)
        const theirs = crossings(placed, 1, y)
        if (mine.length > 0 && theirs.length > 0) gap = Math.min(gap, Math.min(...theirs) - Math.max(...mine))
      }
      if (gap > -10 && gap < Infinity) {
        move(glyph, gap + 15, 0)
        shift += gap + 15
      }
    }
    placed.push(glyph)
  }
}

/** How far a part must move up (positive) or down to touch the others, or null when nothing is in line with it. */
const distanceTo = (part: Outline, others: Outline[]): number | null => {
  const box = bounds([part])
  const middle = (box.top + box.bottom) / 2
  let down = Infinity
  let up = Infinity
  for (let x = box.left + STEP / 2; x < box.right; x += STEP) {
    const own = crossings([part], 0, x)
    if (own.length === 0) continue
    for (const y of crossings(others, 0, x)) {
      if (y <= middle) down = Math.min(down, Math.min(...own) - y)
      else up = Math.min(up, y - Math.max(...own))
    }
  }
  if (Math.min(down, up) === Infinity) return null
  return down <= up ? -down : up
}

const OVERLAP = 20 // font units, so touching parts really are joined

const touch = (part: Outline, others: Outline[], furthest = Infinity) => {
  const distance = distanceTo(part, others)
  if (distance === null || Math.abs(distance) > furthest) return
  move(part, 0, distance + Math.sign(distance || -1) * OVERLAP)
}

/** Move dots and hamzas until they touch the letters, then each other. */
const attachMarks = (glyphs: Outline[]) => {
  const letters = glyphs.filter((g) => !g.isMark)
  for (const mark of glyphs.filter((g) => g.isMark && g.contours.length > 0)) {
    touch(mark, letters)
    const dots = mark.contours.map((contour): Outline => ({ contours: [contour], isMark: true }))
    const joined: Outline[] = []
    const waiting: Outline[] = []
    dots.forEach((dot) => {
      const gap = distanceTo(dot, letters)
      ;(gap !== null && Math.abs(gap) <= OVERLAP + 5 ? joined : waiting).push(dot)
    })
    // The second dot of a pair, or the top dot of three.
    waiting.forEach((dot) => touch(dot, [...letters, ...joined], 120))
  }
}

const area = (contour: Point[]): number =>
  contour.reduce((sum, [x, y], i) => {
    const [nx, ny] = contour[(i + 1) % contour.length]
    return sum + (x * ny - nx * y) / 2
  }, 0)

const inside = ([x, y]: Point, contour: Point[]): boolean => {
  let result = false
  contour.forEach(([ax, ay], i) => {
    const [bx, by] = contour[(i + 1) % contour.length]
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) result = !result
  })
  return result
}

const toShapes = (outlines: Outline[], scale: number, dx: number, dy: number): THREE.Shape[] =>
  outlines.flatMap(({ contours }) => {
    if (contours.length === 0) return []
    const sized = contours.map((points) => ({ points, area: area(points) })).sort((a, b) => Math.abs(b.area) - Math.abs(a.area))
    const direction = Math.sign(sized[0].area)
    const vectors = (points: Point[]) => points.map(([x, y]) => new THREE.Vector2(x * scale + dx, y * scale + dy))
    const solids = sized
      .filter((c) => Math.sign(c.area) === direction)
      .map((c) => ({ points: c.points, shape: new THREE.Shape(vectors(c.points)) }))
    for (const hole of sized.filter((c) => Math.sign(c.area) === -direction)) {
      solids.filter((s) => inside(hole.points[0], s.points)).pop()?.shape.holes.push(new THREE.Path(vectors(hole.points)))
    }
    return solids.map((s) => s.shape)
  })

const extrude = (shapes: THREE.Shape[], from: number, depth: number, grow = 0): THREE.BufferGeometry => {
  const geometry = new THREE.ExtrudeGeometry(shapes, {
    depth,
    bevelEnabled: grow > 0,
    bevelSize: grow,
    bevelThickness: 0.01,
    bevelSegments: 1
  })
  geometry.translate(0, 0, from)
  return geometry
}

// Before ج ح خ the font lifts these letters off the line as a separate piece.
// Finished signs use the plain joined form, which these invisible joiners keep.
const STACKED_PAIR = /[بتثنيئ](?=[جحخ])/g
const PLAIN_JOIN = '\u200D\u200C\u200D'

export const buildSign = async (english: string, arabic: string): Promise<SignGeometry> => {
  const { hb, arabic: arabicFont, script: scriptFont } = await loadFonts()

  const script = shapeText(hb, scriptFont, english, [], { A: CAPITAL_A })
  const scriptBox = bounds(script)
  const capital = bounds(script.slice(0, 1))
  const word = arabic ? shapeText(hb, arabicFont, arabic.replace(STACKED_PAIR, `$&${PLAIN_JOIN}`), ['cv01']) : []
  closeGaps(word)
  attachMarks(word)
  const wordBox = arabic ? bounds(word) : { left: 0, right: 0, bottom: 0, top: 0 }

  // The script stands at the bottom; the Arabic rests on its taller letters.
  // Short names get a taller script, so the English is always easy to read.
  const scriptWidth = scriptBox.right - scriptBox.left
  const wordWidth = wordBox.right - wordBox.left
  let capitalHeight = CAPITAL_HEIGHT.smallest
  let wordScale = 0
  let scriptScale = 0
  for (; capitalHeight <= CAPITAL_HEIGHT.tallest; capitalHeight++) {
    scriptScale = capitalHeight / Math.max(capital.top, 1)
    if (!arabic) break
    wordScale = Math.min(0.1, MAX_WIDTH / wordWidth, (MAX_HEIGHT - capitalHeight * 0.8) / wordBox.top)
    if (scriptWidth * scriptScale >= wordWidth * wordScale * SCRIPT_SHARE) break
  }
  if (arabic) scriptScale = Math.min(scriptScale, Math.max((wordWidth * wordScale * 0.75) / scriptWidth, scriptScale * 0.5))
  scriptScale = Math.min(scriptScale, MAX_WIDTH / scriptWidth)
  const lift = capital.top * scriptScale * 0.74

  // Slide the script along to where it hides the fewest dots and tails.
  const half = ((wordBox.right - wordBox.left) * wordScale) / 2
  const width = scriptWidth * scriptScale
  const hanging = word
    .flatMap((g) => g.contours.flat())
    .filter(([, y]) => y < -20)
    .map(([x]) => (x - wordBox.left) * wordScale - half)
  let left = -width / 2
  let best = Infinity
  for (let candidate = -half; candidate <= Math.max(half - width, -half); candidate += 2) {
    const hidden = hanging.filter((x) => x > candidate - 1 && x < candidate + width + 1).length
    const cost = hidden * 3 + Math.abs(candidate + width / 2) * 0.1
    if (arabic && half * 2 > width && cost < best) {
      best = cost
      left = candidate
    }
  }

  const scriptShapes = toShapes(script, scriptScale, left - scriptBox.left * scriptScale, 0)
  const wordShapes = toShapes(word, wordScale, -half - wordBox.left * wordScale, lift)

  const parts = [extrude(scriptShapes, 0, BODY_DEPTH, SCRIPT_WEIGHT)]
  if (wordShapes.length > 0) parts.push(extrude(wordShapes, 0, BODY_DEPTH))

  // Tails that hang below the script get a slim base to stand on.
  const ground = Math.min(scriptBox.bottom * scriptScale, wordBox.bottom * wordScale + lift) - SCRIPT_WEIGHT
  if (ground < -2.5) {
    const tails = word
      .flatMap((g) => g.contours.flat())
      .filter(([, y]) => y * wordScale + lift < ground + 5)
      .map(([x]) => (x - wordBox.left) * wordScale - half)
    const from = Math.min(left, ...tails)
    const to = Math.max(left + width, ...tails)
    const height = Math.max(4, 1.5 - ground)
    const base = new THREE.BoxGeometry(to - from, height, BODY_DEPTH).toNonIndexed()
    base.translate((from + to) / 2, ground + height / 2, BODY_DEPTH / 2)
    parts.push(base)
  }

  const body = mergeGeometries(parts)
  const letters = extrude(scriptShapes, BODY_DEPTH, FACE_DEPTH, SCRIPT_WEIGHT)
  const box = new THREE.Box3().setFromBufferAttribute(body.getAttribute('position') as THREE.BufferAttribute)
  const depth = BODY_DEPTH + FACE_DEPTH
  for (const geometry of [body, letters]) {
    geometry.translate(-(box.min.x + box.max.x) / 2, -box.min.y, -depth / 2)
  }
  return { body, letters, size: { width: box.max.x - box.min.x, height: box.max.y - box.min.y, depth } }
}

/** Opens a finished design. Its two materials are "main" (the body) and "name" (the script). */
export const loadReadySign = async (url: string): Promise<SignGeometry> => {
  const { scene } = await new GLTFLoader().loadAsync(url)
  scene.updateMatrixWorld(true)
  const parts: Record<string, THREE.BufferGeometry[]> = { main: [], name: [] }
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return
    const geometry: THREE.BufferGeometry = object.geometry.clone().applyMatrix4(object.matrixWorld).scale(1000, 1000, 1000)
    parts[object.material.name === 'name' ? 'name' : 'main'].push(geometry)
  })
  const [body, letters] = [mergeGeometries(parts.main), mergeGeometries(parts.name)]
  const box = new THREE.Box3()
  for (const geometry of [body, letters]) {
    geometry.computeBoundingBox()
    box.union(geometry.boundingBox!)
  }
  const size = box.getSize(new THREE.Vector3())
  return { body, letters, size: { width: size.x, height: size.y, depth: size.z } }
}
