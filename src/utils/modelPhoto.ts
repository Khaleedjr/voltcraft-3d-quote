import * as THREE from 'three'
import type { ColorSwatch } from '../data/materials'
import type { ModelMesh, ModelPlate } from './modelGeometry'
import { parseModel } from './modelParser'

const PHOTO_SIZE = 1000
export const HEAVY_TRIANGLE_COUNT = 1_500_000 // above this, save the GPU some work

/** From the numbers in a model file to what three.js works with. */
export const toMatrix = (m: number[]): THREE.Matrix4 =>
  new THREE.Matrix4().set(m[0], m[3], m[6], m[9], m[1], m[4], m[7], m[10], m[2], m[5], m[8], m[11], 0, 0, 0, 1)

export const toGeometry = (mesh: ModelMesh): THREE.BufferGeometry => {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3))
  geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1))
  return geometry
}

/** The part of a picture that is not empty. */
const trim = (source: HTMLCanvasElement): HTMLCanvasElement | null => {
  const copy = document.createElement('canvas')
  copy.width = source.width
  copy.height = source.height
  const context = copy.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  context.drawImage(source, 0, 0)
  const { data } = context.getImageData(0, 0, copy.width, copy.height)
  let [left, top, right, bottom] = [copy.width, copy.height, -1, -1]
  for (let y = 0; y < copy.height; y += 1) {
    for (let x = 0; x < copy.width; x += 1) {
      if (data[(y * copy.width + x) * 4 + 3] < 8) continue
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      bottom = y
    }
  }
  if (right < left) return null
  const photo = document.createElement('canvas')
  photo.width = right - left + 1
  photo.height = bottom - top + 1
  photo.getContext('2d')?.drawImage(copy, -left, -top)
  return photo
}

/** The same lights as around the 3D preview. */
const light = (scene: THREE.Scene, gl: THREE.WebGLRenderer) => {
  const sun = new THREE.DirectionalLight('white', 1.8)
  sun.position.set(200, 400, 250)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.camera = new THREE.OrthographicCamera(-220, 220, 220, -220, 1, 1000)
  const side = new THREE.DirectionalLight('white', 0.9)
  side.position.set(-300, 150, 200)
  scene.add(new THREE.AmbientLight('white', 1.4), sun, side)

  const room = new THREE.Scene()
  const panel = (brightness: number, position: [number, number, number], size: [number, number], color = 'white') => {
    const material = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false })
    material.color.multiplyScalar(brightness)
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(...size), material)
    mesh.position.set(...position)
    room.add(mesh)
    return mesh
  }
  panel(1.6, [0, 5, 0], [10, 10]).rotation.x = Math.PI / 2
  panel(1, [5, 1, 5], [6, 4], '#ffe2b0')
  panel(0.7, [-5, 1, -5], [6, 4])
  const generator = new THREE.PMREMGenerator(gl)
  scene.environment = generator.fromScene(room).texture
  generator.dispose()
}

const buildPlate = (plate: ModelPlate, geometries: THREE.BufferGeometry[], material: THREE.Material): THREE.Group => {
  const parts = new THREE.Group()
  // Model files have Z pointing up, three.js has Y pointing up.
  parts.position.set(-(plate.min[0] + plate.max[0]) / 2, -(plate.min[1] + plate.max[1]) / 2, -plate.min[2])
  for (const part of plate.parts) {
    const mesh = new THREE.Mesh(geometries[part.mesh], material)
    mesh.matrixAutoUpdate = false
    mesh.matrix.copy(toMatrix(part.transform))
    mesh.castShadow = true
    mesh.receiveShadow = true
    parts.add(mesh)
  }
  const upright = new THREE.Group()
  upright.rotation.x = -Math.PI / 2
  upright.add(parts)
  return upright
}

/** Takes a picture of every build plate of every file, on a clear background. A file that fails has none. */
export const photographModels = async (
  models: Array<{ file: File; swatch: ColorSwatch }>
): Promise<HTMLCanvasElement[][]> => {
  const gl = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  gl.setSize(PHOTO_SIZE, PHOTO_SIZE, false)
  gl.toneMapping = THREE.ACESFilmicToneMapping
  gl.shadowMap.type = THREE.PCFSoftShadowMap
  const scene = new THREE.Scene()
  light(scene, gl)

  const photograph = async ({ file, swatch: { hex, silk } }: { file: File; swatch: ColorSwatch }) => {
    const { meshes, plates, analysis } = await parseModel(file)
    gl.shadowMap.enabled = analysis.triangleCount < HEAVY_TRIANGLE_COUNT
    const geometries = meshes.map(toGeometry)
    const filament = new THREE.MeshStandardMaterial({
      color: hex,
      flatShading: true,
      side: THREE.DoubleSide,
      metalness: silk ? 0.25 : 0,
      roughness: silk ? 0.32 : 0.6
    })
    const photos: HTMLCanvasElement[] = []
    try {
      for (const plate of plates) {
        const model = buildPlate(plate, geometries, filament)
        scene.add(model)
        const { center, radius } = new THREE.Box3().setFromObject(model).getBoundingSphere(new THREE.Sphere())
        const distance = radius / Math.sin(THREE.MathUtils.degToRad(15))
        const camera = new THREE.PerspectiveCamera(30, 1, distance / 100, distance * 4)
        camera.position.set(0.55, 0.62, 0.9).normalize().multiplyScalar(distance).add(center)
        camera.lookAt(center)
        gl.render(scene, camera)
        const photo = trim(gl.domElement)
        if (photo) photos.push(photo)
        scene.remove(model)
        await new Promise((resolve) => setTimeout(resolve)) // lets the page breathe
      }
    } finally {
      geometries.forEach((geometry) => geometry.dispose())
      filament.dispose()
    }
    return photos
  }

  try {
    const photos: HTMLCanvasElement[][] = []
    for (const model of models) photos.push(await photograph(model).catch(() => []))
    return photos
  } finally {
    scene.environment?.dispose()
    gl.dispose()
    gl.forceContextLoss()
  }
}
