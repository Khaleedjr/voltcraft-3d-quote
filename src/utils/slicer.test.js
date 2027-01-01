import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sliceBodies } from './slicer.ts'

// The same shapes were sliced in Bambu Studio for the A1 with Generic PLA: 0.2 mm layers, 2 walls, 20% infill.

const box = (x0, y0, z0, x1, y1, z1) => ({
  positions: new Float32Array([0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0])),
  indices: new Uint32Array([
    0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5
  ])
})
const settings = { layerHeight: 0.2, walls: 2 }

const grams = (plan, { supports = false } = {}) =>
  ((plan.solid + plan.sparse * 0.192 + plan.infillEdge * 0.32 + 53 + (supports ? plan.support : 0)) * 0.98 * 1.24) / 1000

const isWithin = (share, found, real) =>
  assert.ok(Math.abs(found / real - 1) <= share, `${found.toFixed(2)} g, but Bambu Studio says ${real} g`)

test('a cube weighs what it weighs in Bambu Studio', () => {
  isWithin(0.03, grams(sliceBodies([box(0, 0, 0, 30, 30, 30)], settings)), 11.0)
})

test('a table weighs the same too, with its supports and without them', () => {
  const table = [box(15, 15, 0, 25, 25, 25), box(0, 0, 25, 40, 40, 30)]
  const plan = sliceBodies(table, settings)
  isWithin(0.05, grams(plan), 6.68)
  isWithin(0.1, grams(plan, { supports: true }), 11.3)
})

test('a cube needs no supports', () => {
  assert.equal(sliceBodies([box(0, 0, 0, 30, 30, 30)], settings).support, 0)
})

test('more walls, more solid layers and a larger size all take more plastic', () => {
  const cube = [box(0, 0, 0, 30, 30, 30)]
  const normal = grams(sliceBodies(cube, settings))
  assert.ok(grams(sliceBodies(cube, { ...settings, walls: 4 })) > normal * 1.15)
  assert.ok(grams(sliceBodies(cube, { ...settings, shells: { top: 8, bottom: 6 } })) > normal * 1.05)
  assert.ok(grams(sliceBodies(cube, { ...settings, scale: 1.5 })) > normal * 2.4)
})
