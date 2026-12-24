import { useEffect, useRef, type MutableRefObject } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { ContactShadows, Outlines } from '@react-three/drei'
import * as THREE from 'three'
import { Loader2 } from 'lucide-react'
import { ErrorBoundary } from './ErrorBoundary'
import { Filament, Studio } from './SignParts'
import type { ColorPair } from '../data/signColors'
import { canDraw3D } from '../utils/device'
import { useSign, type SignRequest } from '../utils/useSign'
import type { SignGeometry } from '../utils/signGeometry'

interface NameSignViewerProps extends SignRequest {
  pair: ColorPair
  /** Called with the sign on show, and with null while the next one is being drawn. */
  onSign?: (sign: SignGeometry | null) => void
  /** Filled with a function that takes a picture of the sign. */
  camera?: MutableRefObject<TakePicture | null>
  className?: string
}

export type TakePicture = () => Promise<Blob | null>

const FIELD_OF_VIEW = 20
const TYPING_PAUSE = 300 // ms to wait after a key press before drawing the name
// The one view: from the front, a little above, so both names read straight on.
const TILT = 1.29

const FrontView = ({ size: { width, height } }: { size: SignGeometry['size'] }) => {
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera
  const viewport = useThree((state) => state.size)
  const invalidate = useThree((state) => state.invalidate)

  useEffect(() => {
    const slope = Math.tan(THREE.MathUtils.degToRad(FIELD_OF_VIEW / 2))
    const distance = Math.max((width * 0.57) / (slope * (viewport.width / viewport.height)), (height * 0.72) / slope)
    const target = new THREE.Vector3(0, height * 0.47, 0)
    camera.position.setFromSphericalCoords(distance, TILT, 0).add(target)
    camera.lookAt(target)
    camera.near = distance / 50
    camera.far = distance * 20
    camera.updateProjectionMatrix()
    invalidate()
  }, [width, height, camera, viewport, invalidate])

  return null
}

/** White parts get a fine grey edge, or they would disappear into the white background. */
const Edge = ({ color }: { color: string }) =>
  color === 'White' ? <Outlines thickness={0.75} color="#7a7367" angle={0} toneMapped={false} /> : null

const Photographer = ({ camera: picture }: { camera: MutableRefObject<TakePicture | null> }) => {
  const { gl, scene, camera } = useThree()

  useEffect(() => {
    picture.current = () => {
      gl.render(scene, camera)
      const paper = document.createElement('canvas')
      paper.width = gl.domElement.width
      paper.height = gl.domElement.height
      const context = paper.getContext('2d')!
      context.fillStyle = '#fff'
      context.fillRect(0, 0, paper.width, paper.height)
      context.drawImage(gl.domElement, 0, 0)
      return new Promise((resolve) => paper.toBlob(resolve, 'image/jpeg', 0.9))
    }
    return () => {
      picture.current = null
    }
  }, [picture, gl, scene, camera])

  return null
}

const NameSignViewer = ({ english, arabic, readySlug, pair, onSign, camera, className = 'relative' }: NameSignViewerProps) => {
  const { sign, state } = useSign({ english, arabic, readySlug }, TYPING_PAUSE)

  const report = useRef(onSign)
  report.current = onSign
  useEffect(() => report.current?.(state === 'done' ? sign : null), [sign, state])

  const noPreview = "The preview isn't available on this device. You can still order."
  const message = 'absolute inset-0 flex items-center justify-center p-8 text-center text-[#4a4234] pointer-events-none'

  if (!canDraw3D()) {
    return (
      <div className={`overflow-hidden bg-white ${className}`}>
        <p className={message}>{noPreview}</p>
      </div>
    )
  }

  return (
    <div className={`overflow-hidden bg-white ${className}`}>
      <ErrorBoundary fallback={<p className={message}>{noPreview}</p>}>
        <Canvas
          shadows="variance"
          flat
          dpr={[1, 2]}
          frameloop="demand"
          camera={{ fov: FIELD_OF_VIEW }}
          gl={{ alpha: true, antialias: true }}
          aria-label={english ? `Preview of a name sign for ${english}` : undefined}
          role="img"
          style={{ pointerEvents: 'none' }}
        >
          <ambientLight intensity={0.3} />
          <directionalLight position={[-90, 300, 260]} intensity={2.3} castShadow shadow-mapSize={[2048, 2048]} shadow-radius={9} shadow-blurSamples={16} shadow-bias={-0.0004} shadow-normalBias={0.5}>
            <orthographicCamera attach="shadow-camera" args={[-190, 190, 190, -190, 1, 900]} />
          </directionalLight>
          <directionalLight position={[60, 60, 400]} intensity={0.45} />
          <Studio />

          {sign && (
            <>
              <mesh geometry={sign.body} castShadow receiveShadow>
                <Filament color={pair.body} />
                <Edge color={pair.body} />
              </mesh>
              <mesh geometry={sign.letters} castShadow receiveShadow>
                <Filament color={pair.letters} />
                <Edge color={pair.letters} />
              </mesh>
              <FrontView size={sign.size} />
              {camera && <Photographer camera={camera} />}
              <mesh rotation-x={-Math.PI / 2} receiveShadow>
                <planeGeometry args={[1400, 1400]} />
                <shadowMaterial opacity={0.13} />
              </mesh>
              {/* The dark, soft line where the sign touches the table */}
              <ContactShadows position={[0, 0.2, 0]} scale={340} far={42} resolution={512} blur={1.6} opacity={0.6} />
            </>
          )}
        </Canvas>
      </ErrorBoundary>

      {!english && <p className={message}>Type a name to see the sign.</p>}
      {state === 'failed' && <p className={message}>We couldn&apos;t draw this one here. You can still order, and we&apos;ll send you the design.</p>}
      {state === 'loading' && (
        <p className="absolute right-3 top-3 flex items-center gap-2 px-3 py-1.5 text-sm text-[#4a4234]" role="status">
          <Loader2 className="w-4 h-4 animate-spin" /> Drawing
        </p>
      )}
    </div>
  )
}

export default NameSignViewer
