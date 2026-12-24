import { getColorSwatch, materials } from './materials'

export interface ColorPair {
  /** The Arabic, the English behind its raised face, and the base. */
  body: string
  /** The raised face of the English. */
  letters: string
}

export const SIGN_COLORS = [...new Set(materials.flatMap((material) => material.colors))]

/** Both colours go into one print, so they must come in the same filament. PETG is the first choice. */
export const filamentFor = ({ body, letters }: ColorPair): string | undefined =>
  [...materials].reverse().find((m) => m.colors.includes(body) && m.colors.includes(letters))?.shortName

export const canPair = (pair: ColorPair): boolean => pair.body !== pair.letters && filamentFor(pair) !== undefined

export const swatchHex = (color: string): string => getColorSwatch(color).hex
