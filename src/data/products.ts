import { designImage, suggestedNames } from './names'
import { signQuote } from '../utils/signPrice'

export interface Product {
  name: string
  /** The page it is ordered on. */
  path: string
  picture: string
  alt: string
  /** Lowest price in naira. */
  from: number
  /** The sentence and the button are only shown in the first place, which is the big one. */
  text: string
  action: string
}

/** Everything under "3D printed products" on the home page, in this order. */
export const products: Product[] = [
  {
    name: 'Custom name sign',
    path: '/products/name-signs',
    picture: designImage('aisha'),
    alt: 'White Arabic name sign with "Aisha" in pink across the front',
    from: Math.min(...suggestedNames.map((name) => signQuote(name, 1).totalCost)),
    text: 'Type a name in English. We write it in bold Arabic, with the English across the front, in the two colours you pick.',
    action: 'Try your name'
  }
]
