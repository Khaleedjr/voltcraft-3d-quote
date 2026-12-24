import { getColorSwatch } from '../data/materials'

interface ColorSelectorProps {
  colors: string[]
  selected: string
  onSelect: (color: string) => void
  /** e.g. "PLA" */
  materialName: string
}

const ColorSelector = ({ colors, selected, onSelect, materialName }: ColorSelectorProps) => (
  <div className="space-y-3">
    <h3 className="display-3">
      {materialName} Colour
    </h3>
    <div className="flex flex-wrap gap-2" role="group" aria-label={`${materialName} colour`}>
      {colors.map((color) => (
        <button
          key={color}
          type="button"
          aria-pressed={selected === color}
          onClick={() => onSelect(color)}
          className={`choice !rounded-full flex items-center gap-3 pl-2 pr-5 min-h-[56px] text-lg font-semibold ${selected === color ? 'golden' : ''}`}
        >
          <ColorDot color={color} />
          {color}
        </button>
      ))}
    </div>
  </div>
)

export const ColorDot = ({ color }: { color: string }) => {
  const { hex, silk } = getColorSwatch(color)
  return (
    <span
      className="w-10 h-10 shrink-0 rounded-full ring-1 ring-inset ring-ink/25"
      style={{
        backgroundColor: hex,
        backgroundImage: silk ? 'linear-gradient(135deg, rgb(255 255 255 / 0.75), transparent 45%, rgb(0 0 0 / 0.15))' : undefined
      }}
    />
  )
}

export default ColorSelector
