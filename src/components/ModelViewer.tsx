import { useEffect, useMemo, useRef, useState, type ElementRef, type MutableRefObject } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { Edges, Environment, Lightformer, OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { Box, Loader2, Maximize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react'
import { ErrorBoundary } from './ErrorBoundary'
import { useTheme } from '../contexts/ThemeContext'
import { getColorSwatch, type ColorSwatch } from '../data/materials'
import { parseModel, type ModelPlate, type ParsedModel } from '../utils/modelParser'
import { BUILD_VOLUME, validateDimensions } from '../utils/quoteCalculator'

interface ModelViewerProps {
  file: File | null
  dimensions?: { x: number; y: number; z: number }
  /** Print scale chosen by the customer; 1 = original size. */
  scale?: number
  /** Filament colour name, e.g. "Silk Yellow". */
  color?: string
  className?: string
  /** Gets a function that takes a picture of the model on a clear background. */
  photoRef?: MutableRefObject<TakePhoto | null>
}

export type TakePhoto = () => HTMLCanvasElement | null

type OrbitControlsRef = ElementRef<typeof OrbitControls>

const PLATE_PITCH = BUILD_VOLUME.x + 40 // mm between plates in the overview
const FIELD_OF_VIEW = 40
const HEAVY_TRIANGLE_COUNT = 1_500_000 // above this, save the GPU some work

interface ViewTarget {
  center: [number, number, number]
  radius: number
  /** Much wider than it is tall, so it needs less height. */
  flat?: boolean
}

// Height taken by the labels above and the buttons below the model, in pixels
const LABELS_HEIGHT = 84
const BUTTONS_HEIGHT = 48

const Filament = ({ swatch: { hex, silk } }: { swatch: ColorSwatch }) => (
  <meshStandardMaterial
    color={hex}
    flatShading
    side={THREE.DoubleSide}
    metalness={silk ? 0.25 : 0}
    roughness={silk ? 0.32 : 0.6}
  />
)

// Aim the camera whenever a different thing is shown. Resizing the print keeps
// the camera still, so the customer sees the model grow and shrink.
const CameraRig = ({ target, viewKey }: { target: ViewTarget; viewKey: string }) => {
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera
  const controls = useThree((state) => state.controls) as OrbitControlsRef | null
  const size = useThree((state) => state.size)
  const invalidate = useThree((state) => state.invalidate)
  const latest = useRef(target)
  latest.current = target

  useEffect(() => {
    if (!controls) return
    const { center, radius, flat } = latest.current
    const { width, height } = size
    const slope = Math.tan(THREE.MathUtils.degToRad(FIELD_OF_VIEW / 2))
    const freeHeight = Math.max(0.5, 1 - (LABELS_HEIGHT + BUTTONS_HEIGHT) / height) * (flat ? 1.35 : 1)
    const tightest = Math.atan(slope * Math.min(1, freeHeight, width / height))
    const distance = radius / Math.sin(tightest)
    // Centre the model in the space that is left between labels and buttons.
    camera.setViewOffset(width, height, 0, (BUTTONS_HEIGHT - LABELS_HEIGHT) / 2, width, height)

    camera.near = distance / 100
    camera.far = distance * 20
    camera.position
      .set(0.55, 0.62, 0.9)
      .normalize()
      .multiplyScalar(distance)
      .add(new THREE.Vector3(...center))
    camera.updateProjectionMatrix()
    controls.target.set(...center)
    controls.minDistance = distance * 0.15
    controls.maxDistance = distance * 3
    controls.update()
    controls.saveState()
    invalidate()
  }, [viewKey, controls, camera, size, invalidate])

  return null
}

const PHOTO_SIZE = 1000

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

const Photographer = ({ photoRef }: { photoRef: MutableRefObject<TakePhoto | null> }) => {
  const gl = useThree((state) => state.gl)
  const scene = useThree((state) => state.scene)
  const camera = useThree((state) => state.camera)

  useEffect(() => {
    photoRef.current = () => {
      const beds: THREE.Object3D[] = []
      scene.traverse((object) => object.name === 'bed' && beds.push(object))
      // One model stands on its own. Several plates are easier to understand with their beds.
      const hidden = beds.length === 1 ? beds : []
      hidden.forEach((bed) => (bed.visible = false))
      const box = new THREE.Box3()
      scene.traverseVisible((object) => object instanceof THREE.Mesh && box.expandByObject(object))
      const { center, radius } = box.getBoundingSphere(new THREE.Sphere())
      const distance = radius / Math.sin(THREE.MathUtils.degToRad(15))
      const corner = new THREE.PerspectiveCamera(30, 1, distance / 100, distance * 4)
      corner.position.set(0.55, 0.62, 0.9).normalize().multiplyScalar(distance).add(center)
      corner.lookAt(center)

      const size = gl.getSize(new THREE.Vector2())
      const ratio = gl.getPixelRatio()
      try {
        gl.setPixelRatio(1)
        gl.setSize(PHOTO_SIZE, PHOTO_SIZE, false)
        gl.render(scene, corner)
        return trim(gl.domElement)
      } finally {
        // Back to what the customer was looking at, before the screen is drawn again.
        hidden.forEach((bed) => (bed.visible = true))
        gl.setPixelRatio(ratio)
        gl.setSize(size.x, size.y, false)
        gl.render(scene, camera)
      }
    }
    return () => {
      photoRef.current = null
    }
  }, [gl, scene, camera, photoRef])

  return null
}

const usePlateNumber = (text: string | null, color: string): THREE.Texture | null => {
  const texture = useMemo(() => {
    if (text === null) return null
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 128
    const context = canvas.getContext('2d')
    if (!context) return null
    context.fillStyle = color
    context.font = '600 92px Archivo, "Helvetica Neue", Arial, sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(text, 64, 70)
    return new THREE.CanvasTexture(canvas)
  }, [text, color])
  useEffect(() => () => texture?.dispose(), [texture])
  return texture
}

/** The printer's bed, drawn to scale. */
const BuildPlate = ({ number, tooBig }: { number: string | null; tooBig: boolean }) => {
  const isDark = useTheme().theme === 'dark'
  const line = isDark ? '#6b6152' : '#cfc6b5'
  const edge = tooBig ? '#d6402f' : isDark ? '#6b6152' : '#beb29d'
  const label = usePlateNumber(number, isDark ? '#8f8778' : '#8a7f6a')

  return (
    <group name="bed">
      <mesh position={[0, -1.5, 0]} receiveShadow>
        <boxGeometry args={[BUILD_VOLUME.x, 2, BUILD_VOLUME.y]} />
        <meshStandardMaterial color={isDark ? '#1f1a14' : '#f4f2ee'} roughness={0.95} />
        <Edges color={edge} />
      </mesh>
      <gridHelper args={[BUILD_VOLUME.x, 16, line, line]} position={[0, -0.35, 0]} />
      {label && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-BUILD_VOLUME.x / 2 + 24, -0.2, BUILD_VOLUME.y / 2 - 24]}>
          <planeGeometry args={[36, 36]} />
          <meshBasicMaterial map={label} transparent />
        </mesh>
      )}
    </group>
  )
}

const toMatrix = (m: number[]): THREE.Matrix4 =>
  new THREE.Matrix4().set(m[0], m[3], m[6], m[9], m[1], m[4], m[7], m[10], m[2], m[5], m[8], m[11], 0, 0, 0, 1)

interface PlateContentsProps {
  plate: ModelPlate
  geometries: THREE.BufferGeometry[]
  scale: number
  swatch: ColorSwatch
  castShadow: boolean
}

// Model files have Z pointing up, three.js has Y pointing up.
const PlateContents = ({ plate, geometries, scale, swatch, castShadow }: PlateContentsProps) => {
  const matrices = useMemo(() => plate.parts.map((part) => toMatrix(part.transform)), [plate])
  return (
    <group rotation={[-Math.PI / 2, 0, 0]} scale={scale}>
      <group position={[-(plate.min[0] + plate.max[0]) / 2, -(plate.min[1] + plate.max[1]) / 2, -plate.min[2]]}>
        {plate.parts.map((part, index) => (
          <mesh
            key={index}
            geometry={geometries[part.mesh]}
            matrix={matrices[index]}
            matrixAutoUpdate={false}
            castShadow={castShadow}
            receiveShadow={castShadow}
          >
            <Filament swatch={swatch} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

interface ProjectProps {
  model: ParsedModel
  /** Index of the plate to show, or null for all of them side by side. */
  selectedPlate: number | null
  scale: number
  swatch: ColorSwatch
  viewKey: string
}

const Project = ({ model, selectedPlate, scale, swatch, viewKey }: ProjectProps) => {
  const geometries = useMemo(
    () =>
      model.meshes.map((mesh) => {
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3))
        geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1))
        return geometry
      }),
    [model]
  )
  useEffect(() => () => geometries.forEach((geometry) => geometry.dispose()), [geometries])

  const { plates } = model
  const showAll = selectedPlate === null && plates.length > 1
  const shown = showAll ? plates : [plates[selectedPlate ?? 0]]
  const columns = Math.ceil(Math.sqrt(shown.length))
  const rows = Math.ceil(shown.length / columns)

  let target: ViewTarget
  if (showAll) {
    target = {
      center: [0, 0, 0],
      radius: Math.hypot(columns * PLATE_PITCH, rows * PLATE_PITCH) / 2,
      flat: true
    }
  } else {
    const { x, y, z } = shown[0].dimensions
    target = { center: [0, (z * scale) / 2, 0], radius: Math.max((Math.hypot(x, y, z) / 2) * scale * 1.05, 10) }
  }

  return (
    <>
      {shown.map((plate, index) => (
        <group
          key={plate.label + index}
          position={[
            ((index % columns) - (columns - 1) / 2) * PLATE_PITCH,
            0,
            (Math.floor(index / columns) - (rows - 1) / 2) * PLATE_PITCH
          ]}
        >
          <BuildPlate
            number={plates.length > 1 && !plate.offPlate ? String(plates.indexOf(plate) + 1) : null}
            tooBig={
              !validateDimensions({
                x: plate.dimensions.x * scale,
                y: plate.dimensions.y * scale,
                z: plate.dimensions.z * scale
              })
            }
          />
          <PlateContents
            plate={plate}
            geometries={geometries}
            scale={scale}
            swatch={swatch}
            castShadow={!showAll && model.analysis.triangleCount < HEAVY_TRIANGLE_COUNT}
          />
        </group>
      ))}
      <CameraRig target={target} viewKey={viewKey} />
    </>
  )
}

/** Stand-in for a model when only its size was typed in. */
const DimensionBox = ({ dimensions, swatch }: { dimensions: { x: number; y: number; z: number }; swatch: ColorSwatch }) => {
  const { x, y, z } = dimensions
  return (
    <>
      <BuildPlate number={null} tooBig={!validateDimensions(dimensions)} />
      <mesh position={[0, z / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[x, z, y]} />
        <Filament swatch={swatch} />
        <Edges color="#915a08" />
      </mesh>
      <CameraRig
        target={{ center: [0, z / 2, 0], radius: Math.max((Math.hypot(x, y, z) / 2) * 1.05, 10) }}
        viewKey={`box-${x}-${y}-${z}`}
      />
    </>
  )
}

const EMPTY_VIEW: ViewTarget = { center: [0, 0, 0], radius: 170 }

const formatSize = (plate: ModelPlate, scale: number): string =>
  [plate.dimensions.x, plate.dimensions.y, plate.dimensions.z].map((v) => Math.round(v * scale * 10) / 10).join(' × ')

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

const ModelViewer = ({ file, dimensions, scale = 1, color = 'Silk Yellow', className, photoRef }: ModelViewerProps) => {
  const swatch = getColorSwatch(color)
  const controlsRef = useRef<OrbitControlsRef>(null)
  const [autoRotate, setAutoRotate] = useState(() => !prefersReducedMotion())
  const [selectedPlate, setSelectedPlate] = useState<number | null>(null)
  const [loaded, setLoaded] = useState<{ file: File; model: ParsedModel | null } | null>(null)

  useEffect(() => {
    setSelectedPlate(null)
    if (!file) return
    let cancelled = false
    parseModel(file).then(
      (model) => {
        if (cancelled) return
        setLoaded({ file, model })
        if (model.analysis.triangleCount > HEAVY_TRIANGLE_COUNT) setAutoRotate(false)
      },
      () => !cancelled && setLoaded({ file, model: null })
    )
    return () => {
      cancelled = true
    }
  }, [file])

  // Never show the previous file's model under the new file's name.
  const current = file && loaded?.file === file ? loaded : null
  const model = current?.model ?? null
  const plates = model?.plates ?? []
  const plateCount = plates.filter((p) => !p.offPlate).length
  const plate = plates.length === 1 ? plates[0] : selectedPlate !== null ? plates[selectedPlate] : null

  const zoom = (factor: number) => {
    const controls = controlsRef.current
    if (!controls) return
    controls.object.position.sub(controls.target).multiplyScalar(factor).add(controls.target)
    controls.update()
  }

  const showDimensionBox = !file && dimensions && dimensions.x > 0 && dimensions.y > 0 && dimensions.z > 0
  const chip = 'rounded-full bg-ground/85 backdrop-blur-sm text-sm text-muted'
  const control = 'w-11 h-11 md:w-10 md:h-10 flex items-center justify-center rounded-full bg-ground/85 backdrop-blur-sm text-muted hover:text-ink transition-colors'
  const plateButton = (active: boolean) =>
    `shrink-0 px-3 py-1.5 rounded-full text-sm font-semibold transition-colors ${
      active ? 'bg-gold text-live-ink' : 'bg-ground/85 text-muted hover:text-ink'
    }`

  return (
    <div className={`relative w-full overflow-hidden bg-sheet ${className || 'h-[400px] md:h-[500px] lg:h-[600px]'}`}>
      <ErrorBoundary
        fallback={
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted">
            3D preview isn&apos;t available on this device. Your quote is not affected.
          </div>
        }
      >
        <Canvas
          shadows
          dpr={[1, 2]}
          frameloop={autoRotate ? 'always' : 'demand'}
          camera={{ position: [150, 150, 150], fov: FIELD_OF_VIEW }}
          gl={{ antialias: true, alpha: true }}
        >
          <ambientLight intensity={1.4} />
          <directionalLight position={[200, 400, 250]} intensity={1.8} castShadow shadow-mapSize={[2048, 2048]}>
            <orthographicCamera attach="shadow-camera" args={[-220, 220, 220, -220, 1, 1000]} />
          </directionalLight>
          <directionalLight position={[-300, 150, 200]} intensity={0.9} />

          {/* Built in the page, so the preview needs no extra download. */}
          <Environment resolution={64} frames={1}>
            <Lightformer intensity={1.6} position={[0, 5, 0]} rotation-x={Math.PI / 2} scale={[10, 10, 1]} />
            <Lightformer intensity={1} position={[5, 1, 5]} scale={[6, 4, 1]} color="#ffe2b0" />
            <Lightformer intensity={0.7} position={[-5, 1, -5]} scale={[6, 4, 1]} />
          </Environment>

          {model && (
            <Project
              model={model}
              selectedPlate={selectedPlate}
              scale={scale}
              swatch={swatch}
              viewKey={`${file?.name}-${file?.lastModified}-${file?.size}-${selectedPlate}`}
            />
          )}
          {showDimensionBox && <DimensionBox dimensions={dimensions} swatch={swatch} />}
          {!model && !showDimensionBox && (
            <>
              <BuildPlate number={null} tooBig={false} />
              <CameraRig target={EMPTY_VIEW} viewKey="empty" />
            </>
          )}
          {model && photoRef && <Photographer photoRef={photoRef} />}

          <OrbitControls ref={controlsRef} makeDefault autoRotate={autoRotate} autoRotateSpeed={1.2} />
        </Canvas>
      </ErrorBoundary>

      {!file && !showDimensionBox && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className={`${chip} !rounded-lg px-6 py-5 text-center`}>
            <Box className="w-8 h-8 mx-auto text-live mb-2" />
            <p className="text-sm text-ink font-medium">Your model will appear here</p>
            <p className="mt-0.5">Upload a file or enter dimensions</p>
          </div>
        </div>
      )}

      {file && !model && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none" role="status">
          <div className={`${chip} px-4 py-3 flex items-center gap-2`}>
            {current ? (
              'This file could not be previewed.'
            ) : (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-live" /> Opening {file.name}…
              </>
            )}
          </div>
        </div>
      )}

      {/* What is being shown */}
      <div className="absolute top-3 left-3 right-3 flex flex-col items-start gap-2 pointer-events-none">
        {file && (
          <div className={`${chip} !rounded-lg max-w-full px-4 py-2`}>
            <p className="truncate text-ink font-medium">{file.name}</p>
            {model && (
              <p>
                {plate
                  ? `${plate.partCount} ${plate.partCount === 1 ? 'part' : 'parts'} · ${formatSize(plate, scale)} mm`
                  : `${plateCount} ${plateCount === 1 ? 'plate' : 'plates'} · ${model.analysis.partCount} parts`}
              </p>
            )}
          </div>
        )}
        {plates.length > 1 && (
          <div className="max-w-full flex gap-1.5 overflow-x-auto pointer-events-auto pb-1 [&::-webkit-scrollbar]:h-1" role="group" aria-label="Build plates">
            <button type="button" aria-pressed={selectedPlate === null} onClick={() => setSelectedPlate(null)} className={plateButton(selectedPlate === null)}>
              All plates
            </button>
            {plates.map((p, index) => (
              <button
                key={index}
                type="button"
                title={p.label}
                aria-label={p.label}
                aria-pressed={selectedPlate === index}
                onClick={() => setSelectedPlate(index)}
                className={plateButton(selectedPlate === index)}
              >
                {p.offPlate ? 'Off plate' : index + 1}
              </button>
            ))}
          </div>
        )}
        {plate && !/^(Plate \d+|Off plate)$/.test(plate.label) && plates.length > 1 && (
          <p className={`${chip} max-w-full truncate px-3 py-1`}>{plate.label}</p>
        )}
        {showDimensionBox && (
          <div className={`${chip} px-3 py-1.5`}>
            {[dimensions.x, dimensions.y, dimensions.z].map((v) => Math.round(v * 10) / 10).join(' × ')} mm
          </div>
        )}
      </div>

      {/* On a narrow preview the hint wraps out of sight instead of covering the buttons */}
      <div className="absolute inset-x-3 bottom-3 h-11 md:h-10 flex flex-wrap justify-between gap-1.5 overflow-hidden pointer-events-none">
        <div className="flex gap-1.5 pointer-events-auto">
          <button
            type="button"
            onClick={() => setAutoRotate(!autoRotate)}
            aria-pressed={autoRotate}
            className={autoRotate ? control.replace('bg-ground/85 backdrop-blur-sm text-muted hover:text-ink', 'bg-gold text-live-ink') : control}
            title={autoRotate ? 'Stop rotation' : 'Auto rotate'}
            aria-label={autoRotate ? 'Stop rotation' : 'Auto rotate'}
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => zoom(0.8)} className={control} title="Zoom in" aria-label="Zoom in">
            <ZoomIn className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => zoom(1.25)} className={control} title="Zoom out" aria-label="Zoom out">
            <ZoomOut className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => controlsRef.current?.reset()} className={control} title="Reset view" aria-label="Reset view">
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
        <p className={`${chip} h-full px-3 flex items-center`}>Drag to rotate, scroll to zoom</p>
      </div>
    </div>
  )
}

export default ModelViewer
