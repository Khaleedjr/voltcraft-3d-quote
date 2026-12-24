import type { ColorPair } from './signColors'

export interface NamePiece {
  slug: string
  english: string
  /** Render with lang="ar" dir="rtl". Never edit or transliterate these spellings. */
  arabic: string
  widthMm: number
  heightMm: number
  depthMm: number
  /** Filament and print time, from the slice. */
  grams: number
  minutes: number
  /** The colours its picture shows. */
  pair?: ColorPair
  /** Other ways customers write the same name in English. */
  otherSpellings?: string[]
  /** Its print file still has a capital A that looks like a small one. We draw the sign ourselves until there is a new file. */
  needsNewFile?: boolean
  /** Made on request for a customer, so it is not suggested to others. */
  madeOnRequest?: boolean
}

// Every girl's name is shown in one pair of colours and every boy's name in another.
const GIRLS: ColorPair = { body: 'White', letters: 'Pink' }
const BOYS: ColorPair = { body: 'White', letters: 'Black' }

// Sizes include the raised lettering. Sizes, weights and times come from the finished print files.
export const names: NamePiece[] = [
  { slug: 'aisha', english: 'Aisha', arabic: 'عائشة', pair: GIRLS, widthMm: 147, heightMm: 86, depthMm: 18.4, grams: 39.5, minutes: 108, needsNewFile: true, otherSpellings: ['Aishah', 'Aishat', 'Ayesha', 'Aysha'] },
  { slug: 'asmau', english: 'Asmau', arabic: 'أسماء', pair: GIRLS, widthMm: 154, heightMm: 88, depthMm: 18.4, grams: 35.2, minutes: 99, needsNewFile: true, otherSpellings: ['Asma'] },
  { slug: 'zainab', english: 'Zainab', arabic: 'زينب', pair: GIRLS, widthMm: 175, heightMm: 74, depthMm: 16.4, grams: 37.3, minutes: 106, otherSpellings: ['Zaynab', 'Zainabu'] },
  { slug: 'fatima', english: 'Fatima', arabic: 'فاطمة', pair: GIRLS, widthMm: 161, heightMm: 75, depthMm: 18.4, grams: 39.2, minutes: 112, otherSpellings: ['Fatimah', 'Fatimat'] },
  { slug: 'maryam', english: 'Maryam', arabic: 'مريم', pair: GIRLS, widthMm: 130, heightMm: 71, depthMm: 18.4, grams: 36.7, minutes: 107, otherSpellings: ['Mariam', 'Maryamu'] },
  { slug: 'khadija', english: 'Khadija', arabic: 'خديجة', pair: GIRLS, widthMm: 198, heightMm: 58, depthMm: 16.4, grams: 39.4, minutes: 117, otherSpellings: ['Khadijah', 'Khadijat'] },
  { slug: 'halima', english: 'Halima', arabic: 'حليمة', pair: GIRLS, widthMm: 185, heightMm: 87, depthMm: 16.4, grams: 37.5, minutes: 109, otherSpellings: ['Halimah', 'Halimat'] },
  { slug: 'amina', english: 'Amina', arabic: 'أمينة', pair: GIRLS, widthMm: 125, heightMm: 88, depthMm: 16.4, grams: 28.6, minutes: 84, needsNewFile: true, otherSpellings: ['Aminah', 'Aminat'] },
  { slug: 'hauwa', english: 'Hauwa', arabic: 'حواء', pair: GIRLS, widthMm: 171, heightMm: 88, depthMm: 16.4, grams: 32, minutes: 95, otherSpellings: ['Hawa', 'Hawwa'] },
  { slug: 'hafsat', english: 'Hafsat', arabic: 'حفصة', pair: GIRLS, widthMm: 165, heightMm: 68, depthMm: 18.4, grams: 38.4, minutes: 110, otherSpellings: ['Hafsa', 'Hafsah'] },
  { slug: 'ahmad', english: 'Ahmad', arabic: 'أحمد', pair: BOYS, widthMm: 166, heightMm: 88, depthMm: 16.4, grams: 31.6, minutes: 91, needsNewFile: true, otherSpellings: ['Ahmed'] },
  { slug: 'abdullahi', english: 'Abdullahi', arabic: 'عبد الله', pair: BOYS, widthMm: 215, heightMm: 74, depthMm: 16.4, grams: 41.7, minutes: 119, needsNewFile: true, otherSpellings: ['Abdullah', 'Abdallah'] },
  { slug: 'ibrahim', english: 'Ibrahim', arabic: 'إبراهيم', pair: BOYS, widthMm: 159, heightMm: 83, depthMm: 18.4, grams: 42.7, minutes: 124, otherSpellings: ['Ibraheem', 'Ebrahim'] },
  { slug: 'umar', english: 'Umar', arabic: 'عمر', pair: BOYS, widthMm: 153, heightMm: 66, depthMm: 18.4, grams: 34, minutes: 92, otherSpellings: ['Omar'] },
  { slug: 'usman', english: 'Usman', arabic: 'عثمان', pair: BOYS, widthMm: 156, heightMm: 88, depthMm: 16.4, grams: 33.7, minutes: 92, otherSpellings: ['Uthman', 'Othman'] },
  { slug: 'aliyu', english: 'Aliyu', arabic: 'علي', pair: BOYS, widthMm: 109, heightMm: 88, depthMm: 18.4, grams: 31.3, minutes: 92, needsNewFile: true, otherSpellings: ['Ali'] },
  { slug: 'abubakar', english: 'Abubakar', arabic: 'أبو بكر', pair: BOYS, widthMm: 203, heightMm: 87, depthMm: 16.4, grams: 39.9, minutes: 117, needsNewFile: true, otherSpellings: ['Abubakr', 'Abu Bakr'] },
  { slug: 'yusuf', english: 'Yusuf', arabic: 'يوسف', pair: BOYS, widthMm: 147, heightMm: 73, depthMm: 18.4, grams: 37.8, minutes: 106, otherSpellings: ['Yousuf', 'Yousef', 'Yusif'] },
  { slug: 'musa', english: 'Musa', arabic: 'موسى', pair: BOYS, widthMm: 195, heightMm: 68, depthMm: 16.4, grams: 35.5, minutes: 96, otherSpellings: ['Mousa', 'Moussa'] },
  { slug: 'suleiman', english: 'Suleiman', arabic: 'سليمان', pair: BOYS, widthMm: 185, heightMm: 85, depthMm: 16.4, grams: 40.1, minutes: 114, otherSpellings: ['Sulaiman', 'Sulayman'] }
]

export type SuggestedName = NamePiece & { pair: ColorPair }

export const suggestedNames = names.filter((name): name is SuggestedName => !name.madeOnRequest && name.pair !== undefined)

export const girlsNames = suggestedNames.filter((name) => name.pair === GIRLS)
export const boysNames = suggestedNames.filter((name) => name.pair === BOYS)

/** Picture of the sign in its `pair` colours. */
export const designImage = (slug: string): string => `/names/designs/${slug}.webp`
export const nameModel = (slug: string): string => `/names/${slug}.glb`

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The name in our list with exactly this spelling. */
export const findListedName = (english: string): NamePiece | undefined =>
  names.find((name) => sameName(name.english, english))

/** The Arabic we already hold for this name, whichever way it is spelled in English. */
export const findArabic = (english: string): string | undefined =>
  names.find((name) => [name.english, ...(name.otherSpellings ?? [])].some((spelling) => sameName(spelling, english)))?.arabic
