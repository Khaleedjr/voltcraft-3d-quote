// Reads STL, OBJ and 3MF files into plain typed arrays and measures them.
//
// This file must stay free of DOM and three.js imports: it runs inside a Web
// Worker so that big uploads never freeze the page.

import { unzipSync } from 'fflate'
import type { FileAnalysis, PlateSummary, ProjectSettings } from '../types'
import { STANDARD_PRINT } from '../data/standardPrint'
import { sliceBodies, type PrintPlan } from './slicer'

export type SupportedModelFormat = 'stl' | 'obj' | '3mf'

/** Triangle mesh in its own local coordinates (Z is up, as in every slicer). */
export interface ModelMesh {
  positions: Float32Array
  indices: Uint32Array
}

/**
 * Affine transform as the 12 numbers 3MF uses: three basis vectors followed by
 * the translation.
 */
export type Affine = number[]

/** One placed copy of a mesh. Copies share the mesh and differ by transform. */
export interface ModelPart {
  mesh: number
  transform: Affine
  saved?: ProjectSettings // how its 3MF says it is printed
}

/** Parts that print together on one build plate. */
export interface ModelPlate extends PlateSummary {
  parts: ModelPart[]
  min: [number, number, number]
  max: [number, number, number]
}

export interface ParsedModel {
  meshes: ModelMesh[]
  plates: ModelPlate[]
  analysis: FileAnalysis
}

/** An error whose message is written for the customer. */
export class ModelFileError extends Error {}

const IDENTITY: Affine = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]

const round2 = (value: number): number => Math.round(value * 100) / 100

// ---------------------------------------------------------------------------
// Byte helpers
// ---------------------------------------------------------------------------

const decoder = new TextDecoder()

const isSpace = (c: number): boolean => c === 32 || c === 9 || c === 10 || c === 13

// Parse a decimal number straight from bytes. Turning a 200 MB file into
// strings first is what used to make large uploads slow.
const parseNumber = (b: Uint8Array, start: number, end: number): number => {
  let i = start
  while (i < end && isSpace(b[i])) i += 1

  let sign = 1
  if (b[i] === 45) {
    sign = -1
    i += 1
  } else if (b[i] === 43) {
    i += 1
  }

  let mantissa = 0
  let exponent = 0
  let digits = 0
  for (; i < end; i += 1) {
    const d = b[i] - 48
    if (d < 0 || d > 9) break
    mantissa = mantissa * 10 + d
    digits += 1
  }
  if (b[i] === 46) {
    i += 1
    for (; i < end; i += 1) {
      const d = b[i] - 48
      if (d < 0 || d > 9) break
      mantissa = mantissa * 10 + d
      exponent -= 1
      digits += 1
    }
  }
  if (digits === 0) return NaN

  if (i < end && (b[i] === 101 || b[i] === 69)) {
    i += 1
    let expSign = 1
    if (b[i] === 45) {
      expSign = -1
      i += 1
    } else if (b[i] === 43) {
      i += 1
    }
    let exp = 0
    for (; i < end; i += 1) {
      const d = b[i] - 48
      if (d < 0 || d > 9) break
      exp = exp * 10 + d
    }
    exponent += expSign * exp
  }

  // Dividing by an exact power of ten rounds better than multiplying by 0.1^n.
  if (exponent < 0) return exponent < -300 ? 0 : (sign * mantissa) / 10 ** -exponent
  return sign * mantissa * 10 ** exponent
}

class FloatBuffer {
  data = new Float32Array(3 * 1024)
  length = 0

  push3(x: number, y: number, z: number): void {
    if (this.length + 3 > this.data.length) {
      const next = new Float32Array(this.data.length * 2)
      next.set(this.data)
      this.data = next
    }
    this.data[this.length] = x
    this.data[this.length + 1] = y
    this.data[this.length + 2] = z
    this.length += 3
  }

  finish(): Float32Array {
    return this.data.slice(0, this.length)
  }
}

class IndexBuffer {
  data = new Uint32Array(3 * 1024)
  length = 0

  push3(x: number, y: number, z: number): void {
    if (this.length + 3 > this.data.length) {
      const next = new Uint32Array(this.data.length * 2)
      next.set(this.data)
      this.data = next
    }
    this.data[this.length] = x
    this.data[this.length + 1] = y
    this.data[this.length + 2] = z
    this.length += 3
  }

  finish(): Uint32Array {
    return this.data.slice(0, this.length)
  }
}

// ---------------------------------------------------------------------------
// STL
// ---------------------------------------------------------------------------

const startsWithText = (bytes: Uint8Array, text: string): boolean =>
  decoder.decode(bytes.subarray(0, text.length)).toLowerCase() === text

const describeWrongContent = (bytes: Uint8Array): string => {
  const head = decoder.decode(bytes.subarray(0, 400))
  if (/PARASOLID|ISO-10303|SolidWorks/i.test(head)) {
    return 'This looks like a CAD file that was renamed. Please export it from your CAD program as STL or 3MF.'
  }
  if (head.startsWith('PK')) {
    return 'This looks like a 3MF or ZIP file that was renamed. Please upload the original 3MF.'
  }
  return 'This file is damaged or is not a real 3D model. Please export it again and retry.'
}

const parseBinaryStl = (bytes: Uint8Array, triangleCount: number): Float32Array => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const soup = new Float32Array(triangleCount * 9)
  let write = 0
  let offset = 84
  for (let t = 0; t < triangleCount; t += 1) {
    offset += 12 // stored normal, recomputed for display
    for (let k = 0; k < 9; k += 1) {
      soup[write] = view.getFloat32(offset, true)
      write += 1
      offset += 4
    }
    offset += 2
  }
  return soup
}

const parseAsciiStl = (bytes: Uint8Array): Float32Array => {
  const out = new FloatBuffer()
  const n = bytes.length
  // "vertex" = 118 101 114 116 101 120
  for (let i = 0; i < n - 6; i += 1) {
    if (
      bytes[i] !== 118 || bytes[i + 1] !== 101 || bytes[i + 2] !== 114 ||
      bytes[i + 3] !== 116 || bytes[i + 4] !== 101 || bytes[i + 5] !== 120
    ) continue
    i += 6
    const v = [0, 0, 0]
    for (let k = 0; k < 3; k += 1) {
      while (i < n && isSpace(bytes[i])) i += 1
      const start = i
      while (i < n && !isSpace(bytes[i])) i += 1
      v[k] = parseNumber(bytes, start, i)
    }
    out.push3(v[0], v[1], v[2])
  }
  return out.data.slice(0, out.length - (out.length % 9))
}

const parseStl = (bytes: Uint8Array): ModelMesh => {
  if (bytes.length === 0) throw new ModelFileError('This file is empty.')

  let soup: Float32Array | null = null
  if (bytes.length >= 84) {
    const count = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(80, true)
    const expected = 84 + count * 50
    // Some exporters start binary files with "solid", so trust an exact size.
    if (expected === bytes.length || (expected < bytes.length && !startsWithText(bytes, 'solid'))) {
      soup = parseBinaryStl(bytes, count)
    }
  }
  if (!soup && startsWithText(bytes, 'solid')) soup = parseAsciiStl(bytes)
  if (!soup) throw new ModelFileError(describeWrongContent(bytes))
  if (soup.length === 0) throw new ModelFileError('This file has no 3D geometry in it.')

  return weld(toMillimeters(soup), null)
}

// ---------------------------------------------------------------------------
// OBJ
// ---------------------------------------------------------------------------

const parseObj = (bytes: Uint8Array): ModelMesh => {
  if (bytes.length === 0) throw new ModelFileError('This file is empty.')

  const vertices = new FloatBuffer()
  const triangles = new IndexBuffer()
  const face: number[] = []
  const n = bytes.length
  let i = 0

  while (i < n) {
    while (i < n && isSpace(bytes[i])) i += 1
    let end = i
    while (end < n && bytes[end] !== 10 && bytes[end] !== 13) end += 1

    const kind = bytes[i]
    if ((kind === 118 || kind === 102) && isSpace(bytes[i + 1])) {
      let p = i + 2
      if (kind === 118) {
        const v = [0, 0, 0]
        for (let k = 0; k < 3; k += 1) {
          while (p < end && isSpace(bytes[p])) p += 1
          const start = p
          while (p < end && !isSpace(bytes[p])) p += 1
          v[k] = parseNumber(bytes, start, p)
        }
        vertices.push3(v[0], v[1], v[2])
      } else {
        face.length = 0
        while (p < end) {
          while (p < end && isSpace(bytes[p])) p += 1
          const start = p
          while (p < end && !isSpace(bytes[p]) && bytes[p] !== 47) p += 1
          if (p > start) {
            const index = parseNumber(bytes, start, p)
            // Indices are 1-based; negative ones count back from the last vertex.
            face.push(index < 0 ? vertices.length / 3 + index : index - 1)
          }
          while (p < end && !isSpace(bytes[p])) p += 1
        }
        for (let k = 1; k + 1 < face.length; k += 1) {
          triangles.push3(face[0], face[k], face[k + 1])
        }
      }
    }
    i = end + 1
  }

  if (triangles.length === 0) {
    throw new ModelFileError(
      vertices.length > 0
        ? 'This OBJ has points but no surfaces, so it cannot be printed. Please export it as a solid mesh.'
        : describeWrongContent(bytes)
    )
  }

  return weld(toMillimeters(vertices.finish()), triangles.finish())
}

// ---------------------------------------------------------------------------
// Clean-up shared by STL and OBJ (neither format stores units or bodies)
// ---------------------------------------------------------------------------

// A whole model smaller than 1 mm was almost certainly exported in metres.
// This must look at the file as a whole: scaling loose pieces one by one used
// to turn a 0.5 mm crumb into a half-metre block and a huge price.
const toMillimeters = (positions: Float32Array): Float32Array => {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i += 1) {
    const axis = i % 3
    if (positions[i] < min[axis]) min[axis] = positions[i]
    if (positions[i] > max[axis]) max[axis] = positions[i]
  }
  const largest = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2])
  if (largest > 0 && largest < 1) {
    for (let i = 0; i < positions.length; i += 1) positions[i] *= 1000
  }
  return positions
}

const WELD_PRECISION = 1e5 // 0.00001 mm

// Merge duplicate corners so that neighbouring triangles share vertices. That
// is what lets us tell separate bodies apart, and it uses far less memory.
const weld = (positions: Float32Array, indices: Uint32Array | null): ModelMesh => {
  const vertexCount = positions.length / 3
  let tableSize = 1024
  while (tableSize < vertexCount * 1.5) tableSize *= 2
  const table = new Int32Array(tableSize).fill(-1)
  const mask = tableSize - 1

  const remap = new Uint32Array(vertexCount)
  const unique = new Float32Array(positions.length)
  let uniqueCount = 0

  for (let v = 0; v < vertexCount; v += 1) {
    const x = positions[v * 3]
    const y = positions[v * 3 + 1]
    const z = positions[v * 3 + 2]
    const kx = Math.round(x * WELD_PRECISION)
    const ky = Math.round(y * WELD_PRECISION)
    const kz = Math.round(z * WELD_PRECISION)
    let slot = (Math.imul(kx, 73856093) ^ Math.imul(ky, 19349663) ^ Math.imul(kz, 83492791)) & mask
    for (;;) {
      const u = table[slot]
      if (u === -1) {
        table[slot] = uniqueCount
        unique[uniqueCount * 3] = x
        unique[uniqueCount * 3 + 1] = y
        unique[uniqueCount * 3 + 2] = z
        remap[v] = uniqueCount
        uniqueCount += 1
        break
      }
      if (
        Math.round(unique[u * 3] * WELD_PRECISION) === kx &&
        Math.round(unique[u * 3 + 1] * WELD_PRECISION) === ky &&
        Math.round(unique[u * 3 + 2] * WELD_PRECISION) === kz
      ) {
        remap[v] = u
        break
      }
      slot = (slot + 1) & mask
    }
  }

  const cornerCount = indices ? indices.length : vertexCount
  const welded = new Uint32Array(cornerCount)
  let write = 0
  for (let c = 0; c + 2 < cornerCount; c += 3) {
    const i0 = indices ? indices[c] : c
    const i1 = indices ? indices[c + 1] : c + 1
    const i2 = indices ? indices[c + 2] : c + 2
    if (i0 >= vertexCount || i1 >= vertexCount || i2 >= vertexCount) continue
    const sum =
      positions[i0 * 3] + positions[i0 * 3 + 1] + positions[i0 * 3 + 2] +
      positions[i1 * 3] + positions[i1 * 3 + 1] + positions[i1 * 3 + 2] +
      positions[i2 * 3] + positions[i2 * 3 + 1] + positions[i2 * 3 + 2]
    if (!Number.isFinite(sum)) continue
    welded[write] = remap[i0]
    welded[write + 1] = remap[i1]
    welded[write + 2] = remap[i2]
    write += 3
  }

  return { positions: unique.slice(0, uniqueCount * 3), indices: welded.slice(0, write) }
}

interface Body {
  volume: number // signed, mm³
  min: number[]
  max: number[]
  solid: number // +1 adds material, -1 is an internal cavity
}

const MAX_CONTAINERS = 64

/**
 * Total volume (mm³) and number of separate solid bodies in a welded mesh.
 *
 * A hollow part is stored as an outer skin plus an inside-out inner skin. The
 * inner one has to be subtracted, while an ordinary neighbouring part that
 * merely has flipped faces still has to be added.
 */
const measureBodies = (mesh: ModelMesh): { volume: number; bodies: number } => {
  const { positions: p, indices } = mesh
  const parent = new Int32Array(p.length / 3)
  for (let i = 0; i < parent.length; i += 1) parent[i] = i
  const find = (start: number): number => {
    let i = start
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  for (let t = 0; t < indices.length; t += 3) {
    const root = find(indices[t])
    parent[find(indices[t + 1])] = root
    parent[find(indices[t + 2])] = root
  }

  const bodies = new Map<number, Body>()
  for (let t = 0; t < indices.length; t += 3) {
    const root = find(indices[t])
    let body = bodies.get(root)
    if (!body) {
      body = { volume: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], solid: 1 }
      bodies.set(root, body)
    }
    body.volume += signedVolume(p, indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3)
    for (let k = 0; k < 3; k += 1) {
      const o = indices[t + k] * 3
      for (let axis = 0; axis < 3; axis += 1) {
        if (p[o + axis] < body.min[axis]) body.min[axis] = p[o + axis]
        if (p[o + axis] > body.max[axis]) body.max[axis] = p[o + axis]
      }
    }
  }

  const contains = (outer: Body, inner: Body): boolean =>
    outer.min.every((v, axis) => v < inner.min[axis]) && outer.max.every((v, axis) => v > inner.max[axis])

  const sorted = Array.from(bodies.values()).sort((a, b) => Math.abs(b.volume) - Math.abs(a.volume))
  let volume = 0
  let solids = 0
  sorted.forEach((body, i) => {
    // The tightest enclosing body decides whether this one is a cavity.
    for (let j = Math.min(i, MAX_CONTAINERS) - 1; j >= 0; j -= 1) {
      if (contains(sorted[j], body)) {
        if (Math.sign(sorted[j].volume) !== Math.sign(body.volume)) body.solid = -sorted[j].solid
        break
      }
    }
    volume += Math.abs(body.volume) * body.solid
    if (body.solid > 0) solids += 1
  })

  return { volume, bodies: solids }
}

// ---------------------------------------------------------------------------
// 3MF
//
// Slicer projects (Bambu Studio, OrcaSlicer, …) keep each mesh in its own
// `3D/Objects/*.model` file, reference it from the root model through
// <components>, and place every copy with a <build> <item> transform. Which
// copy belongs to which plate is stored separately, in
// `Metadata/model_settings.config`.
// ---------------------------------------------------------------------------

interface ThreeMFObject {
  id: number
  type: string
  mesh: ModelMesh | null
  components: Array<{ path: string | null; objectId: number; transform: Affine }>
}

interface ThreeMFDoc {
  unit: string
  objects: Map<number, ThreeMFObject>
  items: Array<{ path: string | null; objectId: number; transform: Affine; printable: boolean }>
}

const UNIT_TO_MM: Record<string, number> = {
  micron: 0.001,
  millimeter: 1,
  centimeter: 10,
  meter: 1000,
  inch: 25.4,
  foot: 304.8
}

const parseTransform = (value: string | undefined): Affine => {
  if (!value) return IDENTITY
  const numbers = value.trim().split(/\s+/).map(Number)
  return numbers.length >= 12 && numbers.every(Number.isFinite) ? numbers.slice(0, 12) : IDENTITY
}

const multiply = (outer: Affine, inner: Affine): Affine => {
  const out = new Array<number>(12)
  for (let row = 0; row < 4; row += 1) {
    const x = inner[row * 3]
    const y = inner[row * 3 + 1]
    const z = inner[row * 3 + 2]
    for (let axis = 0; axis < 3; axis += 1) {
      out[row * 3 + axis] =
        x * outer[axis] + y * outer[3 + axis] + z * outer[6 + axis] + (row === 3 ? outer[9 + axis] : 0)
    }
  }
  return out
}

const unescapeXml = (text: string): string =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')

const toUtf8 = (bytes: Uint8Array): Uint8Array => {
  const isLittleEndian = bytes[0] === 0xff && bytes[1] === 0xfe
  const isBigEndian = bytes[0] === 0xfe && bytes[1] === 0xff
  if (!isLittleEndian && !isBigEndian) return bytes
  return new TextEncoder().encode(new TextDecoder(isLittleEndian ? 'utf-16le' : 'utf-16be').decode(bytes))
}

// Single pass over the raw bytes. A DOM parser needs several gigabytes for the
// half-gigabyte of XML that a detailed multi-plate project unpacks to.
const parseModelXml = (source: Uint8Array): ThreeMFDoc => {
  const b = toUtf8(source)
  const n = b.length
  const doc: ThreeMFDoc = { unit: 'millimeter', objects: new Map(), items: [] }

  let object: ThreeMFObject | null = null
  let vertices: FloatBuffer | null = null
  let triangles: IndexBuffer | null = null
  let i = 0

  // Attribute cursor, reused so that millions of tags allocate nothing.
  let nameStart = 0
  let nameEnd = 0
  let valueStart = 0
  let valueEnd = 0
  const nextAttribute = (): boolean => {
    while (i < n && (isSpace(b[i]) || b[i] === 47)) i += 1
    if (i >= n || b[i] === 62) return false
    nameStart = i
    while (i < n && b[i] !== 61 && b[i] !== 62 && !isSpace(b[i])) {
      if (b[i] === 58) nameStart = i + 1 // drop the namespace prefix
      i += 1
    }
    nameEnd = i
    while (i < n && b[i] !== 34 && b[i] !== 39 && b[i] !== 62) i += 1
    if (i >= n || b[i] === 62) return false
    const quote = b[i]
    i += 1
    valueStart = i
    while (i < n && b[i] !== quote) i += 1
    valueEnd = i
    i += 1
    return true
  }
  const readAttributes = (): Record<string, string> => {
    const attributes: Record<string, string> = {}
    while (nextAttribute()) {
      attributes[decoder.decode(b.subarray(nameStart, nameEnd))] = unescapeXml(
        decoder.decode(b.subarray(valueStart, valueEnd))
      )
    }
    return attributes
  }

  while (i < n) {
    i = b.indexOf(60, i) // '<'
    if (i === -1) break
    i += 1

    if (b[i] === 33 && b[i + 1] === 45 && b[i + 2] === 45) {
      // Comment: skip to "-->"
      i += 3
      while (i < n && !(b[i] === 62 && b[i - 1] === 45 && b[i - 2] === 45)) i += 1
      continue
    }

    const closing = b[i] === 47
    if (closing) i += 1
    let tagStart = i
    while (i < n && !isSpace(b[i]) && b[i] !== 62 && b[i] !== 47) {
      if (b[i] === 58) tagStart = i + 1
      i += 1
    }
    const tagLength = i - tagStart
    const first = b[tagStart]

    if (tagLength === 6 && first === 118 && !closing) {
      // <vertex x= y= z=>
      let x = 0
      let y = 0
      let z = 0
      while (nextAttribute()) {
        const value = parseNumber(b, valueStart, valueEnd)
        if (b[nameStart] === 120) x = value
        else if (b[nameStart] === 121) y = value
        else if (b[nameStart] === 122) z = value
      }
      vertices?.push3(x, y, z)
    } else if (tagLength === 8 && first === 116 && !closing) {
      // <triangle v1= v2= v3=>
      let v1 = -1
      let v2 = -1
      let v3 = -1
      while (nextAttribute()) {
        if (b[nameStart] !== 118 || nameEnd - nameStart !== 2) continue
        const value = parseNumber(b, valueStart, valueEnd)
        if (b[nameStart + 1] === 49) v1 = value
        else if (b[nameStart + 1] === 50) v2 = value
        else if (b[nameStart + 1] === 51) v3 = value
      }
      const count = vertices ? vertices.length / 3 : 0
      if (v1 >= 0 && v2 >= 0 && v3 >= 0 && v1 < count && v2 < count && v3 < count) {
        triangles?.push3(v1, v2, v3)
      }
    } else {
      const tag = decoder.decode(b.subarray(tagStart, tagStart + tagLength))
      if (closing) {
        if (tag === 'object' && object) {
          if (vertices && triangles && triangles.length > 0) {
            object.mesh = { positions: vertices.finish(), indices: triangles.finish() }
          }
          doc.objects.set(object.id, object)
          object = null
          vertices = null
          triangles = null
        }
      } else if (tag === 'model') {
        doc.unit = (readAttributes().unit || doc.unit).toLowerCase()
      } else if (tag === 'object') {
        const a = readAttributes()
        object = { id: Number(a.id), type: (a.type || 'model').toLowerCase(), mesh: null, components: [] }
        vertices = new FloatBuffer()
        triangles = new IndexBuffer()
      } else if (tag === 'component' && object) {
        const a = readAttributes()
        object.components.push({
          path: a.path || null,
          objectId: Number(a.objectid),
          transform: parseTransform(a.transform)
        })
      } else if (tag === 'item') {
        const a = readAttributes()
        doc.items.push({
          path: a.path || null,
          objectId: Number(a.objectid),
          transform: parseTransform(a.transform),
          printable: a.printable !== '0' && a.printable !== 'false'
        })
      }
    }
  }

  return doc
}

interface ProjectLayout {
  /** `${objectId}:${componentObjectId}` of modifiers, blockers and cut-outs. */
  helpers: Set<string>
  plates: Array<{ id: number; name: string; instances: Set<string> }>
  /** Print settings that were changed for one object only, by object id. */
  objects: Map<number, Map<string, string>>
}

const parseProjectLayout = (bytes: Uint8Array | undefined): ProjectLayout => {
  const settings: ProjectLayout = { helpers: new Set(), plates: [], objects: new Map() }
  if (!bytes) return settings
  const xml = decoder.decode(bytes)

  for (const [, objectId, body] of xml.matchAll(/<object id="(\d+)"[^>]*>([\s\S]*?)<\/object>/g)) {
    for (const [, partId, subtype] of body.matchAll(/<part id="(\d+)" subtype="([^"]+)"/g)) {
      if (subtype !== 'normal_part') settings.helpers.add(`${objectId}:${partId}`)
    }
    const own = body.replace(/<part\b[\s\S]*?<\/part>/g, '').matchAll(/<metadata key="([^"]+)" value="([^"]*)"/g)
    settings.objects.set(Number(objectId), new Map(Array.from(own, ([, key, value]) => [key, value])))
  }

  const read = (body: string, key: string): string | undefined =>
    body.match(new RegExp(`key="${key}" value="([^"]*)"`))?.[1]

  for (const [, body] of xml.matchAll(/<plate>([\s\S]*?)<\/plate>/g)) {
    const instances = new Set<string>()
    for (const [, instance] of body.matchAll(/<model_instance>([\s\S]*?)<\/model_instance>/g)) {
      instances.add(`${read(instance, 'object_id')}:${read(instance, 'instance_id') ?? '0'}`)
    }
    settings.plates.push({
      id: Number(read(body, 'plater_id')) || settings.plates.length + 1,
      name: unescapeXml(read(body, 'plater_name') || '').trim(),
      instances
    })
  }

  return settings
}

const within = (value: number, min: number, max: number): number | undefined =>
  value >= min && value <= max ? value : undefined

/** What a Bambu Studio or Orca project says about one object: its own settings first, then those of the project. */
const readSavedSettings = (project: Record<string, unknown>, own?: Map<string, string>): ProjectSettings => {
  const read = (key: string): number => parseFloat(String(own?.get(key) ?? [project[key]].flat()[0]))
  // We print with a 0.4 mm nozzle. Settings for another one say nothing about our print.
  if (project.nozzle_diameter !== undefined && read('nozzle_diameter') !== 0.4) return {}

  const layerHeight = within(read('layer_height'), 0.08, 0.28)
  // As many solid layers as asked for, and more where those are too thin together.
  const solidLayers = (side: string): number =>
    Math.max(
      read(`${side}_shell_layers`),
      Math.ceil((read(`${side}_shell_thickness`) || 0) / (layerHeight ?? STANDARD_PRINT.layerHeight) - 0.01)
    )
  const shells = { top: solidLayers('top'), bottom: solidLayers('bottom') }
  const supports = read('enable_support')
  return {
    layerHeight,
    infillPercentage: within(read('sparse_infill_density'), 0, 100),
    wallCount: within(read('wall_loops'), 1, 10),
    shells: shells.top >= 0 && shells.bottom >= 0 ? shells : undefined,
    supports: Number.isNaN(supports) ? undefined : supports === 1
  }
}

const parseProjectProfile = (bytes: Uint8Array | undefined): Record<string, unknown> => {
  try {
    return bytes ? (JSON.parse(decoder.decode(bytes)) as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

interface PlateDraft {
  label: string
  offPlate?: boolean
  parts: ModelPart[]
}

const parseThreeMF = (bytes: Uint8Array): { meshes: ModelMesh[]; plates: PlateDraft[] } => {
  if (bytes.length === 0) throw new ModelFileError('This file is empty.')

  // List the archive first, then unpack one entry at a time: a 100 MB project
  // can hold 600 MB of XML plus previews and G-code we never need.
  const names: string[] = []
  try {
    unzipSync(bytes, {
      filter: (entry) => {
        names.push(entry.name)
        return false
      }
    })
  } catch {
    throw new ModelFileError('This 3MF is damaged or incomplete. Please export it again and retry.')
  }
  const extract = (name: string): Uint8Array => unzipSync(bytes, { filter: (entry) => entry.name === name })[name]
  const normalize = (path: string): string => path.replace(/^\/+/, '').toLowerCase()

  const docs = new Map<string, ThreeMFDoc>()
  for (const name of names) {
    if (/\.model$/i.test(name)) docs.set(normalize(name), parseModelXml(extract(name)))
  }

  const relsName = names.find((name) => /^_rels\/\.rels$/i.test(name))
  const target = relsName
    ? decoder
        .decode(extract(relsName))
        .match(/<Relationship\b[^>]*>/g)
        ?.find((tag) => /3dmodel"/i.test(tag))
        ?.match(/Target="([^"]+)"/)?.[1]
    : undefined
  let rootPath = normalize(target || '3D/3dmodel.model')
  if (!docs.has(rootPath)) {
    rootPath = Array.from(docs.entries()).find(([, doc]) => doc.items.length > 0)?.[0] ?? docs.keys().next().value ?? ''
  }
  const root = docs.get(rootPath)
  const noGeometry = names.some((name) => /\.gcode$/i.test(name))
    ? 'This is a sliced file (.gcode.3mf) with no 3D model inside. In your slicer choose "Save project as" or "Export as STL" and upload that.'
    : 'No printable model was found in this 3MF. Please export it again, or upload an STL.'
  if (!root) throw new ModelFileError(noGeometry)

  const settingsName = names.find((name) => /^Metadata\/model_settings\.config$/i.test(name))
  const settings = parseProjectLayout(settingsName ? extract(settingsName) : undefined)
  const profileName = names.find((name) => /^Metadata\/project_settings\.config$/i.test(name))
  const profile = parseProjectProfile(profileName ? extract(profileName) : undefined)

  const meshes: ModelMesh[] = []
  const meshIds = new Map<ModelMesh, number>()
  const place = (path: string, objectId: number, transform: Affine, rootId: number, depth: number, out: ModelPart[]) => {
    const object = docs.get(path)?.objects.get(objectId)
    if (!object || depth > 50 || object.type === 'other') return
    if (object.mesh) {
      let id = meshIds.get(object.mesh)
      if (id === undefined) {
        id = meshes.length
        meshes.push(object.mesh)
        meshIds.set(object.mesh, id)
      }
      out.push({ mesh: id, transform })
    }
    for (const component of object.components) {
      if (depth === 0 && settings.helpers.has(`${rootId}:${component.objectId}`)) continue
      place(
        component.path ? normalize(component.path) : path,
        component.objectId,
        multiply(transform, component.transform),
        rootId,
        depth + 1,
        out
      )
    }
  }

  const unit = UNIT_TO_MM[root.unit] ?? 1
  const unitTransform: Affine = [unit, 0, 0, 0, unit, 0, 0, 0, unit, 0, 0, 0]

  let items = root.items
  if (items.some((item) => item.printable)) items = items.filter((item) => item.printable)
  if (items.length === 0) {
    // Not placed on a bed at all: show every top-level object where it is.
    const nested = new Set<number>()
    root.objects.forEach((object) => object.components.forEach((c) => !c.path && nested.add(c.objectId)))
    items = Array.from(root.objects.keys())
      .filter((id) => !nested.has(id))
      .map((objectId) => ({ path: null, objectId, transform: IDENTITY, printable: true }))
  }

  const byPlate = new Map<number, ModelPart[]>()
  const copies = new Map<number, number>()
  // Count copies over every item, printable or not, because that is how the
  // slicer numbered them.
  const instanceKeys = new Map(
    root.items.map((item) => {
      const copy = copies.get(item.objectId) ?? 0
      copies.set(item.objectId, copy + 1)
      return [item, `${item.objectId}:${copy}`] as const
    })
  )
  for (const item of items) {
    const parts: ModelPart[] = []
    place(
      item.path ? normalize(item.path) : rootPath,
      item.objectId,
      multiply(unitTransform, item.transform),
      item.objectId,
      0,
      parts
    )
    if (parts.length === 0) continue
    const saved = readSavedSettings(profile, settings.objects.get(item.objectId))
    for (const part of parts) part.saved = saved
    const key = instanceKeys.get(item)
    const plate = settings.plates.findIndex((p) => key !== undefined && p.instances.has(key))
    byPlate.set(plate, [...(byPlate.get(plate) ?? []), ...parts])
  }
  if (byPlate.size === 0) throw new ModelFileError(noGeometry)

  const plates: PlateDraft[] = []
  settings.plates.forEach((plate, index) => {
    const parts = byPlate.get(index)
    if (parts) plates.push({ label: plate.name ? `Plate ${plate.id}: ${plate.name}` : `Plate ${plate.id}`, parts })
  })
  const loose = byPlate.get(-1)
  if (loose) {
    plates.push(plates.length > 0 ? { label: 'Off plate', offPlate: true, parts: loose } : { label: 'Plate 1', parts: loose })
  }

  return { meshes, plates }
}

// ---------------------------------------------------------------------------
// Measuring
// ---------------------------------------------------------------------------

const signedVolume = (p: Float32Array, a: number, b: number, c: number): number =>
  (p[a] * (p[b + 1] * p[c + 2] - p[c + 1] * p[b + 2]) +
    p[b] * (p[c + 1] * p[a + 2] - p[a + 1] * p[c + 2]) +
    p[c] * (p[a + 1] * p[b + 2] - p[b + 1] * p[a + 2])) /
  6

const surfaceArea = (p: Float32Array, indices: Uint32Array): number => {
  let area = 0
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3
    const b = indices[t + 1] * 3
    const c = indices[t + 2] * 3
    const ux = p[b] - p[a]
    const uy = p[b + 1] - p[a + 1]
    const uz = p[b + 2] - p[a + 2]
    const vx = p[c] - p[a]
    const vy = p[c + 1] - p[a + 1]
    const vz = p[c + 2] - p[a + 2]
    area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2
  }
  return area
}

const applyTransform = (source: Float32Array, m: Affine): Float32Array => {
  const out = new Float32Array(source.length)
  for (let i = 0; i < source.length; i += 3) {
    const x = source[i]
    const y = source[i + 1]
    const z = source[i + 2]
    out[i] = x * m[0] + y * m[3] + z * m[6] + m[9]
    out[i + 1] = x * m[1] + y * m[4] + z * m[7] + m[10]
    out[i + 2] = x * m[2] + y * m[5] + z * m[8] + m[11]
  }
  return out
}

// ---------------------------------------------------------------------------
// Support structure estimation
//
// A face needs support when it points downwards more steeply than the overhang
// threshold — anything shallower is self-supporting. We then cast a ray
// straight down to find the first surface underneath, because support only has
// to reach that surface (or the build plate when nothing is below).
//
//   support volume ≈ Σ (projected area × drop height) × support density
//
// Constants are calibrated against Bambu Studio slices of the same model
// (Bambu Lab A1, tree support, default settings): predicted 95.7 g against
// 96.04 g actual.
// ---------------------------------------------------------------------------

const OVERHANG_THRESHOLD = Math.cos((30 * Math.PI) / 180) // 30° — Bambu Studio default
const SUPPORT_DENSITY = 0.066 // tree supports branch, filling ~6.6% of the column
const BED_TOLERANCE = 0.5 // mm — faces this close to the lowest point rest on the plate
const MIN_DROP = 1.0 // mm — shorter gaps are bridged by the slicer
const MIN_SUPPORT_VOLUME = 0.1 // cm³ — below this the part prints fine unsupported
const MIN_OVERHANG_AREA = 50 // mm² — ignore slivers so simple parts stay support-free

interface OverhangTotals {
  column: number // mm³ of space below overhangs
  area: number // mm²
}

/** Measure what hangs in the air on one plate. */
const measureOverhangs = (placed: ModelMesh[], min: number[], max: number[]): OverhangTotals => {
  // Flatten every part into one triangle soup: supports must "see" the whole
  // plate, since one part can shield another.
  const triCount = placed.reduce((sum, mesh) => sum + mesh.indices.length / 3, 0)
  const verts = new Float32Array(triCount * 9)
  let write = 0
  for (const { positions, indices } of placed) {
    for (let k = 0; k < indices.length; k += 1) {
      const o = indices[k] * 3
      verts[write] = positions[o]
      verts[write + 1] = positions[o + 1]
      verts[write + 2] = positions[o + 2]
      write += 3
    }
  }

  // Uniform XY grid so the downward ray only tests nearby triangles. Finer for
  // detailed meshes, otherwise each ray would test thousands of them.
  const cells = Math.min(512, Math.max(64, Math.ceil(Math.sqrt(triCount / 8))))
  const cellW = Math.max((max[0] - min[0]) / cells, 1e-6)
  const cellH = Math.max((max[1] - min[1]) / cells, 1e-6)
  const cellX = (x: number) => Math.min(cells - 1, Math.max(0, Math.floor((x - min[0]) / cellW)))
  const cellY = (y: number) => Math.min(cells - 1, Math.max(0, Math.floor((y - min[1]) / cellH)))

  // Two passes: count the triangles per cell, then fill one flat array.
  const starts = new Uint32Array(cells * cells + 1)
  const eachCell = (t: number, visit: (cell: number) => void) => {
    const o = t * 9
    const x0 = cellX(Math.min(verts[o], verts[o + 3], verts[o + 6]))
    const x1 = cellX(Math.max(verts[o], verts[o + 3], verts[o + 6]))
    const y0 = cellY(Math.min(verts[o + 1], verts[o + 4], verts[o + 7]))
    const y1 = cellY(Math.max(verts[o + 1], verts[o + 4], verts[o + 7]))
    for (let gy = y0; gy <= y1; gy += 1) {
      for (let gx = x0; gx <= x1; gx += 1) visit(gy * cells + gx)
    }
  }
  for (let t = 0; t < triCount; t += 1) eachCell(t, (cell) => { starts[cell + 1] += 1 })
  for (let cell = 0; cell < cells * cells; cell += 1) starts[cell + 1] += starts[cell]
  const cursor = starts.slice()
  const members = new Uint32Array(starts[cells * cells])
  for (let t = 0; t < triCount; t += 1) {
    eachCell(t, (cell) => {
      members[cursor[cell]] = t
      cursor[cell] += 1
    })
  }

  // Highest surface strictly below (px, py, pz); null when nothing is below.
  const surfaceBelow = (px: number, py: number, pz: number): number | null => {
    let best: number | null = null
    const cell = cellY(py) * cells + cellX(px)
    for (let k = starts[cell]; k < starts[cell + 1]; k += 1) {
      const o = members[k] * 9
      const ax = verts[o]
      const ay = verts[o + 1]
      const az = verts[o + 2]
      const bx = verts[o + 3]
      const by = verts[o + 4]
      const cx = verts[o + 6]
      const cy = verts[o + 7]

      // 2D point-in-triangle via consistent edge signs
      const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by)
      const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy)
      const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay)
      const hasNeg = d1 < 0 || d2 < 0 || d3 < 0
      const hasPos = d1 > 0 || d2 > 0 || d3 > 0
      if (hasNeg && hasPos) continue

      // Plane height at (px, py)
      const bz = verts[o + 5]
      const cz = verts[o + 8]
      const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay)
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az)
      const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
      if (Math.abs(nz) < 1e-12) continue
      const z = az + ((ax - px) * nx + (ay - py) * ny) / nz
      if (z < pz - 0.05 && (best === null || z > best)) best = z
    }
    return best
  }

  let column = 0
  let area = 0
  for (let t = 0; t < triCount; t += 1) {
    const o = t * 9
    const ux = verts[o + 3] - verts[o]
    const uy = verts[o + 4] - verts[o + 1]
    const uz = verts[o + 5] - verts[o + 2]
    const vx = verts[o + 6] - verts[o]
    const vy = verts[o + 7] - verts[o + 1]
    const vz = verts[o + 8] - verts[o + 2]
    const nz = ux * vy - uy * vx
    const length = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, nz)
    if (length === 0 || nz / length >= -OVERHANG_THRESHOLD) continue // self-supporting

    const cz = (verts[o + 2] + verts[o + 5] + verts[o + 8]) / 3
    if (cz - min[2] < BED_TOLERANCE) continue // already sitting on the plate

    const px = (verts[o] + verts[o + 3] + verts[o + 6]) / 3
    const py = (verts[o + 1] + verts[o + 4] + verts[o + 7]) / 3
    // Support only has to reach the first surface underneath — the build plate
    // is just the fallback when the overhang has nothing below it.
    const drop = cz - (surfaceBelow(px, py, cz) ?? min[2])
    if (drop < MIN_DROP) continue

    const projected = Math.abs(nz) / 2
    area += projected
    column += projected * drop
  }

  return { column, area }
}

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------

/** What has to be cut into layers: the same meshes and parts as in a ParsedModel. */
export interface SliceJob {
  meshes: ModelMesh[]
  plates: Array<{ parts: ModelPart[] }>
  /** What the customer chose. Anything else is printed as the file says, or in the standard way. */
  settings: { layerHeight?: number; walls?: number; scale?: number }
}

/** The plastic for the objects on one plate that are printed with the same settings. */
export interface PlatePlan extends PrintPlan {
  infillPercentage?: number // as the file says
  supports?: boolean // as the file says
  sharesPlate: boolean // it is printed together with the plan before it
}

/** How much plastic each build plate takes. */
export const slicePlates = ({ meshes, plates, settings: { scale, ...chosen } }: SliceJob): PlatePlan[] =>
  plates.flatMap(({ parts }) => {
    const groups = new Map<string, ModelPart[]>()
    for (const part of parts) {
      const key = JSON.stringify(part.saved ?? {})
      groups.set(key, [...(groups.get(key) ?? []), part])
    }
    return Array.from(groups.values(), (group): Omit<PlatePlan, 'sharesPlate'> => {
      const { layerHeight, wallCount, shells, infillPercentage, supports } = group[0].saved ?? {}
      const height = chosen.layerHeight ?? layerHeight ?? STANDARD_PRINT.layerHeight
      const plan = sliceBodies(
        group.map(({ mesh, transform }) => ({
          positions: applyTransform(meshes[mesh].positions, transform),
          indices: meshes[mesh].indices
        })),
        {
          layerHeight: height,
          walls: chosen.walls ?? wallCount ?? STANDARD_PRINT.wallCount,
          scale,
          // The number of solid layers belongs to the layer height it was saved with.
          shells: height === (layerHeight ?? STANDARD_PRINT.layerHeight) ? shells : undefined
        }
      )
      return { ...plan, infillPercentage, supports }
    })
      .sort((a, b) => b.layerSolid.length - a.layerSolid.length)
      .map((plan, index) => ({ ...plan, sharesPlate: index > 0 }))
  })

const MIN_VOLUME = 0.0005 // cm³ — about half a milligram of plastic

export const parseModelBuffer = (format: SupportedModelFormat, buffer: ArrayBuffer): ParsedModel => {
  const bytes = new Uint8Array(buffer)

  let meshes: ModelMesh[]
  let drafts: PlateDraft[]
  let bodies: { volume: number; bodies: number } | null = null
  if (format === '3mf') {
    ({ meshes, plates: drafts } = parseThreeMF(bytes))
  } else {
    const mesh = format === 'stl' ? parseStl(bytes) : parseObj(bytes)
    meshes = [mesh]
    drafts = [{ label: 'Plate 1', parts: [{ mesh: 0, transform: IDENTITY }] }]
    bodies = measureBodies(mesh)
  }

  let totalVolume = 0 // mm³
  let totalArea = 0 // mm²
  let triangleCount = 0
  const overhangs: OverhangTotals = { column: 0, area: 0 }

  const plates = drafts.map((draft): ModelPlate => {
    const min: [number, number, number] = [Infinity, Infinity, Infinity]
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
    let plateVolume = 0

    const placed = draft.parts.map(({ mesh, transform }): ModelMesh => {
      const { indices } = meshes[mesh]
      const positions = transform === IDENTITY ? meshes[mesh].positions : applyTransform(meshes[mesh].positions, transform)
      let volume = 0
      for (let t = 0; t < indices.length; t += 3) {
        volume += signedVolume(positions, indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3)
      }
      plateVolume += Math.abs(volume)
      totalArea += surfaceArea(positions, indices)
      triangleCount += indices.length / 3
      for (let k = 0; k < indices.length; k += 1) {
        const o = indices[k] * 3
        for (let axis = 0; axis < 3; axis += 1) {
          if (positions[o + axis] < min[axis]) min[axis] = positions[o + axis]
          if (positions[o + axis] > max[axis]) max[axis] = positions[o + axis]
        }
      }
      return { positions, indices }
    })

    if (bodies) plateVolume = bodies.volume
    totalVolume += plateVolume

    const plateOverhangs = measureOverhangs(placed, min, max)
    overhangs.column += plateOverhangs.column
    overhangs.area += plateOverhangs.area

    return {
      ...draft,
      min,
      max,
      partCount: bodies ? bodies.bodies : draft.parts.length,
      volume: round2(plateVolume / 1000),
      dimensions: { x: round2(max[0] - min[0]), y: round2(max[1] - min[1]), z: round2(max[2] - min[2]) }
    }
  })

  if (triangleCount === 0) throw new ModelFileError('This file has no 3D geometry in it.')
  if (!(totalVolume / 1000 > MIN_VOLUME)) {
    throw new ModelFileError('This model has no solid volume to print. Check that it is a closed shape and exported in millimetres.')
  }

  const supportVolume = (overhangs.column * SUPPORT_DENSITY) / 1000 // cm³
  const saved = new Map<string, ProjectSettings>()
  for (const { parts } of plates) for (const part of parts) if (part.saved) saved.set(JSON.stringify(part.saved), part.saved)
  const supports = Array.from(saved.values(), (settings) => settings.supports).filter((value) => value !== undefined)

  return {
    meshes,
    plates,
    analysis: {
      volume: round2(totalVolume / 1000),
      surfaceArea: round2(totalArea / 100), // mm² -> cm²
      supportVolume: round2(supportVolume),
      // A project says itself whether it is printed with supports.
      needsSupport: supports.length > 0
        ? supports.includes(true)
        : supportVolume > MIN_SUPPORT_VOLUME && overhangs.area > MIN_OVERHANG_AREA,
      // Each plate is printed on its own, so what has to fit the printer is the
      // largest plate, not the distance between plates in the project.
      dimensions: {
        x: Math.max(...plates.map((plate) => plate.dimensions.x)),
        y: Math.max(...plates.map((plate) => plate.dimensions.y)),
        z: Math.max(...plates.map((plate) => plate.dimensions.z))
      },
      triangleCount,
      partCount: plates.reduce((sum, plate) => sum + plate.partCount, 0),
      plates: plates.map(({ label, offPlate, partCount, volume, dimensions }) => ({
        label,
        offPlate,
        partCount,
        volume,
        dimensions
      })),
      format,
      saved: Array.from(saved.values()),
      isValid: true,
      errors: []
    }
  }
}
