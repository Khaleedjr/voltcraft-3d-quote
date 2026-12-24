import { Environment, Lightformer } from '@react-three/drei'
import { getColorSwatch } from '../data/materials'

/** How each filament looks in light: silk is shiny, the rest are satin. */
export const Filament = ({ color }: { color: string }) => {
  const { hex, silk } = getColorSwatch(color)
  // White is toned down a little, or its lit faces vanish into a white page.
  const white = color === 'White'
  return (
    <meshStandardMaterial
      color={white ? '#efeeeb' : hex}
      metalness={silk ? 0.45 : 0.02}
      roughness={silk ? 0.3 : 0.5}
      envMapIntensity={silk ? 1.35 : white ? 0.5 : 0.65}
    />
  )
}

/** Softboxes for the reflections. Built in the page, so nothing extra is downloaded. */
export const Studio = () => (
  <Environment resolution={128} frames={1}>
    <color attach="background" args={['#6d675e']} />
    <Lightformer intensity={2.2} position={[0, 6, 1]} rotation-x={Math.PI / 2} scale={[9, 5, 1]} />
    <Lightformer intensity={1.8} position={[-6, 1.5, 4]} rotation-y={Math.PI / 2.6} scale={[3, 6, 1]} />
    <Lightformer intensity={0.9} position={[6, 1, 3]} rotation-y={-Math.PI / 2.4} scale={[2, 6, 1]} color="#ffe2b0" />
    <Lightformer intensity={0.7} position={[0, 0.5, 8]} rotation-y={Math.PI} scale={[8, 2, 1]} />
  </Environment>
)
