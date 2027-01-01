import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { strToU8, zipSync } from 'fflate'

const { outputFiles } = await build({
  entryPoints: [new URL('./modelGeometry.ts', import.meta.url).pathname.replaceAll('%20', ' ')],
  bundle: true,
  format: 'esm',
  write: false
})
const { parseModelBuffer, slicePlates } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
)

const CUBE = `<mesh><vertices>${[0, 1, 2, 3, 4, 5, 6, 7]
  .map((i) => `<vertex x="${i & 1 ? 30 : 0}" y="${i & 2 ? 30 : 0}" z="${i & 4 ? 30 : 0}"/>`)
  .join('')}</vertices><triangles>${[
  [0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 1, 4], [1, 5, 4], [2, 6, 3], [3, 6, 7], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5]
].map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join('')}</triangles></mesh>`

/** A 3MF with one cube for every entry of `objects`, which holds the settings saved on that cube. */
const make = (objects, project) => {
  const ids = objects.map((_, index) => index + 2)
  const files = {
    '3D/3dmodel.model': `<model unit="millimeter"><resources>${ids.map((id) => `<object id="${id}" type="model">${CUBE}</object>`).join('')}</resources><build>${ids.map((id) => `<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${id * 50} 0 0"/>`).join('')}</build></model>`,
    'Metadata/model_settings.config': `<config>${objects.map((saved, index) => `<object id="${ids[index]}">${Object.entries(saved).map(([key, value]) => `<metadata key="${key}" value="${value}"/>`).join('')}<part id="1" subtype="normal_part"><metadata key="wall_loops" value="9"/></part></object>`).join('')}</config>`
  }
  if (project) files['Metadata/project_settings.config'] = JSON.stringify(project)
  const zipped = zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])))
  return parseModelBuffer('3mf', zipped.slice().buffer)
}
const settingsOf = (model) => model.analysis.saved.map(({ layerHeight, infillPercentage, wallCount }) => [layerHeight, infillPercentage, wallCount])

test('walls and infill saved on the object are used, also without project settings', () => {
  assert.deepEqual(settingsOf(make([{ wall_loops: 3, sparse_infill_density: '15%' }])), [[undefined, 15, 3]])
})

test('an object keeps its own settings and takes the rest from the project', () => {
  const project = { nozzle_diameter: ['0.4'], layer_height: '0.16', sparse_infill_density: '10%', wall_loops: '2' }
  assert.deepEqual(settingsOf(make([{}, { wall_loops: 5 }], project)), [[0.16, 10, 2], [0.16, 10, 5]])
})

test('settings for another nozzle are left out', () => {
  const project = { nozzle_diameter: ['0.6'], layer_height: '0.2', sparse_infill_density: '10%', wall_loops: '4' }
  assert.deepEqual(settingsOf(make([{ wall_loops: 3 }], project)), [[undefined, undefined, undefined]])
})

test('objects on one plate are each printed with their own settings, unless the customer chooses', () => {
  const { meshes, plates } = make([{ wall_loops: 2 }, { wall_loops: 5, sparse_infill_density: '60%' }])
  const [thin, thick] = slicePlates({ meshes, plates, settings: {} }).sort((a, b) => a.solid - b.solid)
  assert.ok(thick.solid > thin.solid * 1.5)
  assert.equal(thick.infillPercentage, 60)
  assert.deepEqual([thin, thick].map((plan) => plan.sharesPlate).sort(), [false, true])
  const same = slicePlates({ meshes, plates, settings: { walls: 3 } })
  assert.ok(Math.abs(same[0].solid / same[1].solid - 1) < 0.01)
})
