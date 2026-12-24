import type { QuoteResult } from '../types'

// What a name sign costs, in naira. Change these numbers to change every price.
// The upload quote has its own rates in data/materials.ts.
const PER_GRAM = 40
const PER_HOUR = 300
const SETUP = 500 // once per order
const MOST_PER_SIGN = 3000
const ROUND_TO = 50

export interface SignMake {
  grams: number
  minutes: number
}

export const signQuote = ({ grams, minutes }: SignMake, quantity: number): QuoteResult => {
  const printing = SETUP + (minutes / 60) * PER_HOUR * quantity
  const full = grams * PER_GRAM * quantity + printing
  const totalCost = Math.min(Math.round(full / ROUND_TO) * ROUND_TO, MOST_PER_SIGN * quantity)
  const laborCost = Math.round(printing * Math.min(1, totalCost / full))
  return {
    materialCost: totalCost - laborCost,
    laborCost,
    totalCost,
    printTime: minutes * quantity,
    weight: Math.round(grams * quantity * 10) / 10
  }
}
