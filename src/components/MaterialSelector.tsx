import { Material } from '../types'
import { materials } from '../data/materials'
import PropertyBar from './PropertyBar'

interface MaterialSelectorProps {
  selectedMaterial: Material
  onSelectMaterial: (material: Material) => void
}

const MaterialSelector = ({ selectedMaterial, onSelectMaterial }: MaterialSelectorProps) => {
  return (
    <div className="space-y-4">
      <h3 className="display-3">Select Material</h3>
      <p className="text-muted !mt-1">Affects price and durability</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {materials.map((material) => {
          const isSelected = selectedMaterial.id === material.id
          return (
            <button
              key={material.id}
              type="button"
              onClick={() => onSelectMaterial(material)}
              aria-pressed={isSelected}
              className={`choice p-5 sm:p-6 flex flex-col ${isSelected ? 'golden' : ''}`}
            >
              <span className="w-full flex items-baseline justify-between gap-4">
                <span className="font-display text-5xl leading-none font-black">{material.shortName}</span>
                <span className="font-display text-2xl font-extrabold">₦{material.pricePerGram}/g</span>
              </span>
              <span className="mt-5 w-full space-y-2.5">
                {[
                  ['Strength', material.properties.strength],
                  ['Flexibility', material.properties.flexibility],
                  ['Heat Resist', material.properties.heatResistance]
                ].map(([name, value]) => (
                  <span key={name} className="grid grid-cols-[6.5rem_1fr] items-center">
                    <span className="text-muted">{name}</span>
                    <PropertyBar value={Number(value)} />
                  </span>
                ))}
              </span>
            </button>
          )
        })}
      </div>

      <div className="pt-1">
        <p className="text-muted">{selectedMaterial.description}</p>
        <p className="mt-2">
          <span className="text-muted">Best for: </span>
          {selectedMaterial.suitable.join(', ')}
        </p>
      </div>
    </div>
  )
}

export default MaterialSelector
