import { Minus, Plus } from 'lucide-react'

export const MAX_QUANTITY = 100

const step = 'w-12 h-12 flex items-center justify-center rounded-full hover:bg-raised disabled:opacity-40'

const QuantityPicker = ({ quantity, onChange }: { quantity: number; onChange: (quantity: number) => void }) => (
  <div className="shrink-0 inline-flex items-center rounded-full bg-sheet" role="group" aria-label="Quantity">
    <button type="button" aria-label="Fewer" className={step} disabled={quantity <= 1} onClick={() => onChange(quantity - 1)}>
      <Minus className="w-5 h-5" />
    </button>
    <span className="w-8 text-center text-lg font-semibold tabular-nums" aria-live="polite">{quantity}</span>
    <button type="button" aria-label="More" className={step} disabled={quantity >= MAX_QUANTITY} onClick={() => onChange(quantity + 1)}>
      <Plus className="w-5 h-5" />
    </button>
  </div>
)

export default QuantityPicker
