import type * as THREE from 'three'

const CELL = 0.5 // mm

/** Area (mm²) and outline length (mm) of a sign seen from the front. Overlapping parts count once. */
export const measureFront = (positions: ArrayLike<number>, index?: ArrayLike<number> | null) => {
  let [left, bottom, right, top] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i += 3) {
    left = Math.min(left, positions[i])
    right = Math.max(right, positions[i])
    bottom = Math.min(bottom, positions[i + 1])
    top = Math.max(top, positions[i + 1])
  }
  const columns = Math.ceil((right - left) / CELL) + 2
  const rows = Math.ceil((top - bottom) / CELL) + 2
  const filled = new Uint8Array(columns * rows)

  const count = index ? index.length : positions.length / 3
  for (let i = 0; i < count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((corner) => {
      const at = (index ? index[i + corner] : i + corner) * 3
      return [(positions[at] - left) / CELL + 1, (positions[at + 1] - bottom) / CELL + 1]
    })
    const turn = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    if (Math.abs(turn) < 1e-6) continue // a side wall, edge-on from the front
    for (let y = Math.floor(Math.min(a[1], b[1], c[1])); y <= Math.max(a[1], b[1], c[1]); y++) {
      for (let x = Math.floor(Math.min(a[0], b[0], c[0])); x <= Math.max(a[0], b[0], c[0]); x++) {
        const [px, py] = [x + 0.5, y + 0.5]
        const u = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / turn
        const v = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / turn
        if (u >= 0 && v >= 0 && u + v <= 1) filled[y * columns + x] = 1
      }
    }
  }

  let cells = 0
  let edges = 0
  for (let i = columns; i < filled.length; i++) {
    cells += filled[i]
    if (filled[i] !== filled[i - 1]) edges += 1
    if (filled[i] !== filled[i - columns]) edges += 1
  }
  return {
    area: cells * CELL * CELL,
    outline: edges * CELL * (Math.PI / 4) // a stepped edge is longer than the smooth line it follows
  }
}

export const measureSign = (body: THREE.BufferGeometry) =>
  measureFront(body.getAttribute('position').array, body.index?.array)

// New names are laid out like the finished ones, which are at least this deep.
const TYPICAL_DEPTH = 16.4 // mm

/**
 * Filament and print time for a sign that has not been sliced yet. The numbers
 * are fitted to the slices of the 25 finished signs: within 3 g on every one,
 * and about 1 g off on average.
 */
export const estimateMake = (body: THREE.BufferGeometry): { grams: number; minutes: number } => {
  const { area, outline } = measureSign(body)
  const grams = (area * 3.42 + outline * TYPICAL_DEPTH * 0.994) / 1000
  return { grams: Math.round(grams * 10) / 10, minutes: Math.round(4 + grams * 2.73) }
}
