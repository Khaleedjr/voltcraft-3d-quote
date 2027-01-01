import { Material } from '../types'

export const materials: Material[] = [
  {
    id: 'pla',
    name: 'PLA (Polylactic Acid)',
    shortName: 'PLA',
    description: 'The most popular 3D printing material. Eco-friendly, easy to print, and perfect for prototypes, display models, and decorative items.',
    pricePerGram: 80,
    density: 1.24,
    colors: ['Black', 'White', 'Silk Yellow', 'Beige', 'Pink'],
    properties: {
      strength: 3,
      flexibility: 2,
      heatResistance: 2,
      printability: 5
    },
    printSpeed: 100,
    bedTemp: 60,
    nozzleTemp: 210,
    suitable: ['Prototypes', 'Display Models', 'Figurines', 'Educational', 'Low-stress parts']
  },
  {
    id: 'petg',
    name: 'PETG (Polyethylene Terephthalate Glycol)',
    shortName: 'PETG',
    description: 'Excellent balance of strength, flexibility, and temperature resistance. Great for functional parts that need durability.',
    pricePerGram: 100,
    density: 1.27,
    colors: ['Black', 'White', 'Dark Brown'],
    properties: {
      strength: 4,
      flexibility: 3,
      heatResistance: 3,
      printability: 4
    },
    printSpeed: 80,
    bedTemp: 80,
    nozzleTemp: 240,
    suitable: ['Functional Parts', 'Containers', 'Outdoor Use', 'Mechanical Components']
  }
]

export const getMaterialById = (id: string): Material | undefined => {
  return materials.find(m => m.id === id)
}

export const getDefaultMaterial = (): Material => {
  return materials[0]
}

export const gramPrice = ({ pricePerGram }: Material): string => `₦${pricePerGram.toLocaleString('en-NG')}`

export interface ColorSwatch {
  /** The filament itself, for swatches and the 3D preview. */
  hex: string
  silk?: boolean
  /** The wall behind the printed vase in its picture. */
  wall: string
  /** Text on that wall. */
  onWall: string
  picture: string
}

const DARK_TEXT = '#191816'
const LIGHT_TEXT = '#ffffff'

const COLOR_SWATCHES: Record<string, ColorSwatch> = {
  Black: { hex: '#262524', wall: '#2b2a28', onWall: LIGHT_TEXT, picture: 'vase-black' },
  White: { hex: '#f5f4f0', wall: '#e9e8e5', onWall: DARK_TEXT, picture: 'vase-white' },
  'Silk Yellow': { hex: '#f4bf2c', silk: true, wall: '#f5b730', onWall: DARK_TEXT, picture: 'vase-gold' },
  Beige: { hex: '#d8c3a0', wall: '#dfcca9', onWall: DARK_TEXT, picture: 'vase-beige' },
  Pink: { hex: '#f08fb0', wall: '#f08fb0', onWall: DARK_TEXT, picture: 'vase-pink' },
  'Dark Brown': { hex: '#4b2e1e', wall: '#53341f', onWall: LIGHT_TEXT, picture: 'vase-brown' }
}

export const getColorSwatch = (color: string): ColorSwatch =>
  COLOR_SWATCHES[color] ?? { hex: '#b3aa9c', wall: '#b3aa9c', onWall: DARK_TEXT, picture: 'vase-white' }

// Files with different choices are described as one long list ("1. a.stl: Black;
// 2. b.stl: White"), which is right for the order email but too long on screen.
export const summarizeChoice = (choice: string): string =>
  choice.includes('; ') ? 'Differs per file' : choice
