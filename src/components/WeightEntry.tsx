import { useState } from 'react'
import { gramPrice, materials } from '../data/materials'
import type { Material } from '../types'

const MOST_GRAMS = 10000

interface WeightEntryProps {
  grams: number
  onGramsChange: (grams: number) => void
  material: Material
  onMaterialChange: (material: Material) => void
}

/** For customers who already know how heavy their print is, from their own slicer. */
const WeightEntry = ({ grams, onGramsChange, material, onMaterialChange }: WeightEntryProps) => {
  const [typed, setTyped] = useState(grams > 0 ? String(grams) : '')
  const isTooHeavy = Number(typed) > MOST_GRAMS

  const change = (value: string) => {
    const number = value.replace(',', '.').replace(/[^0-9.]/g, '')
    setTyped(number)
    const next = Number(number)
    onGramsChange(next > 0 && next <= MOST_GRAMS ? next : 0)
  }

  return (
    <div className="space-y-8">
      <div>
        <label htmlFor="print-grams" className="block font-semibold text-lg mb-2">
          Grams
        </label>
        <div className="relative">
          <input
            id="print-grams"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={typed}
            onChange={(event) => change(event.target.value)}
            placeholder="0"
            aria-describedby="print-grams-help"
            aria-invalid={isTooHeavy}
            className="field font-display !text-5xl !h-20 font-extrabold !pl-7 !pr-16"
          />
          <span className="absolute right-7 top-1/2 -translate-y-1/2 text-muted text-xl font-semibold">g</span>
        </div>
        <p id="print-grams-help" className={`mt-3 ${isTooHeavy ? 'text-warn' : 'text-muted'}`} role={isTooHeavy ? 'alert' : undefined}>
          {isTooHeavy
            ? 'That is more than 10 kg. Please ask us for a price on WhatsApp.'
            : 'The weight of one print, as your slicer shows it. Include the supports.'}
        </p>
      </div>

      <fieldset>
        <legend className="font-semibold text-lg mb-2">Material</legend>
        <div className="flex flex-wrap gap-2">
          {materials.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={option.id === material.id}
              onClick={() => onMaterialChange(option)}
              className={`choice !rounded-full min-h-[56px] px-6 font-semibold ${option.id === material.id ? 'golden' : ''}`}
            >
              {option.shortName}, {gramPrice(option)}/g
            </button>
          ))}
        </div>
      </fieldset>
    </div>
  )
}

export default WeightEntry
