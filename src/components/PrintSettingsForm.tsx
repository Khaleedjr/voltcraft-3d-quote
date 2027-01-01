import { motion } from 'framer-motion'
import { PrintSettings } from '../types'
import { STANDARD_PRINT } from '../data/standardPrint'
import { Layers, Grid3X3, Combine, Hash, Shield } from 'lucide-react'

interface PrintSettingsFormProps {
  /** Without a layer height, infill or wall count, the files differ in it and nothing was chosen yet. */
  settings: Partial<PrintSettings> & Pick<PrintSettings, 'quantity' | 'supportEnabled'>
  onSettingsChange: (changes: Partial<PrintSettings>) => void
}

const layerHeightOptions = [
  { value: 0.28, label: 'Draft', description: '0.28mm - Fastest, visible layers' },
  { value: 0.2, label: 'Standard', description: '0.20mm - Good balance' },
  { value: 0.16, label: 'Quality', description: '0.16mm - Better detail' },
  { value: 0.12, label: 'Fine', description: '0.12mm - High detail' },
  { value: 0.08, label: 'Ultra Fine', description: '0.08mm - Best detail, slowest' },
]

const wallOptions = [
  { value: 2, label: 'Standard', description: '2 walls - everyday parts' },
  { value: 3, label: 'Strong', description: '3 walls - thicker, tougher shell' },
]

const infillPresets = [
  { value: 10, label: 'Light', description: 'Decorative items' },
  { value: 20, label: 'Standard', description: 'General purpose' },
  { value: 40, label: 'Strong', description: 'Functional parts' },
  { value: 60, label: 'Very Strong', description: 'High stress parts' },
  { value: 80, label: 'Solid', description: 'Maximum strength' },
]

const PrintSettingsForm = ({ settings, onSettingsChange }: PrintSettingsFormProps) => {
  const updateSetting = <K extends keyof PrintSettings>(
    key: K,
    value: PrintSettings[K]
  ) => {
    onSettingsChange({ [key]: value })
  }

  return (
    <div className="space-y-8">
      {/* Layer Height */}
      <div className="space-y-3">
        <label className="flex items-center gap-2 font-semibold text-lg">
          <Layers className="w-5 h-5 text-muted" />
          Layer Height (Quality)
        </label>
        <div className="grid grid-cols-2 xl:grid-cols-5 gap-2 [&>:last-child]:col-span-2 xl:[&>:last-child]:col-span-1">
          {layerHeightOptions.map((option) => (
            <motion.button
              key={option.value}
              onClick={() => updateSetting('layerHeight', option.value)}
              className={`choice p-4 ${settings.layerHeight === option.value ? 'golden' : ''}`}
            >
              <div className="font-semibold">{option.label}</div>
              <div className="text-sm text-muted mt-0.5">{option.value}mm</div>
            </motion.button>
          ))}
        </div>
      </div>

      {/* Infill */}
      <div className="space-y-3">
        <label className="flex items-center gap-2 font-semibold text-lg">
          <Grid3X3 className="w-5 h-5 text-muted" />
          Infill Density (Strength)
        </label>
        <div className="grid grid-cols-2 xl:grid-cols-5 gap-2 [&>:last-child]:col-span-2 xl:[&>:last-child]:col-span-1">
          {infillPresets.map((option) => (
            <motion.button
              key={option.value}
              onClick={() => updateSetting('infillPercentage', option.value)}
              className={`choice p-4 ${settings.infillPercentage === option.value ? 'golden' : ''}`}
            >
              <div className="font-semibold">{option.label}</div>
              <div className="text-sm text-muted mt-0.5">{option.value}%</div>
            </motion.button>
          ))}
        </div>
        
        {/* Custom infill slider */}
        <div className="pt-2">
          <input
            type="range"
            min="5"
            max="100"
            step="5"
            value={settings.infillPercentage ?? STANDARD_PRINT.infillPercentage}
            onChange={(e) => updateSetting('infillPercentage', parseInt(e.target.value))}
            className="range"
          />
          <div className="flex justify-between text-sm text-faint mt-1">
            <span>5%</span>
            <span className="text-live font-medium">
              {settings.infillPercentage === undefined ? 'As in your files' : `${settings.infillPercentage}%`}
            </span>
            <span>100%</span>
          </div>
        </div>
      </div>

      {/* Wall strength */}
      <div className="space-y-3">
        <label className="flex items-center gap-2 font-semibold text-lg">
          <Shield className="w-5 h-5 text-muted" />
          Wall Strength
        </label>
        <div className="flex gap-3">
          {wallOptions.map((option) => {
            const isSelected = settings.wallCount === option.value
            return (
              <motion.button
                key={option.value}
                onClick={() => updateSetting('wallCount', option.value)}
                className={`choice flex-1 p-4 ${isSelected ? 'golden' : ''}`}
              >
                <div className="font-semibold text-lg">{option.label}</div>
                <div className="text-sm text-muted mt-1">
                  {option.description}
                </div>
              </motion.button>
            )
          })}
        </div>
      </div>

      {/* Support */}
      <div className="space-y-3">
        <label className="flex items-center gap-2 font-semibold text-lg">
          <Combine className="w-5 h-5 text-muted" />
          Support Structures
        </label>
        <div className="flex gap-3">
          <motion.button
            onClick={() => updateSetting('supportEnabled', false)}
            className={`choice flex-1 p-4 ${!settings.supportEnabled ? 'golden' : ''}`}
          >
            <div className="font-semibold text-lg">Automatic</div>
            <div className="text-sm text-muted mt-1">
              Added only if your model needs it
            </div>
          </motion.button>

          <motion.button
            onClick={() => updateSetting('supportEnabled', true)}
            className={`choice flex-1 p-4 ${settings.supportEnabled ? 'golden' : ''}`}
          >
            <div className="font-semibold text-lg">Always Add Support</div>
            <div className="text-sm text-muted mt-1">
              Under small overhangs as well
            </div>
          </motion.button>
        </div>
      </div>

      {/* Quantity */}
      <div className="space-y-3">
        <label className="flex items-center gap-2 font-semibold text-lg">
          <Hash className="w-5 h-5 text-muted" />
          Quantity
        </label>
        <div className="flex items-center gap-4">
          <motion.button
            onClick={() => updateSetting('quantity', Math.max(1, settings.quantity - 1))}
            className="w-14 h-14 rounded-full bg-sheet hover:bg-raised transition-colors flex items-center justify-center text-ink text-xl font-bold"
          >
            -
          </motion.button>
          
          <input
            type="number"
            min="1"
            max="100"
            value={settings.quantity}
            onChange={(e) => updateSetting('quantity', Math.max(1, Math.min(100, parseInt(e.target.value) || 1)))}
            className="field !w-24 text-center font-semibold !px-2"
          />
          
          <motion.button
            onClick={() => updateSetting('quantity', Math.min(100, settings.quantity + 1))}
            className="w-14 h-14 rounded-full bg-sheet hover:bg-raised transition-colors flex items-center justify-center text-ink text-xl font-bold"
          >
            +
          </motion.button>
          
          <span className="text-muted text-sm">
            {settings.quantity > 1 ? 'copies' : 'copy'}
          </span>
        </div>
      </div>
    </div>
  )
}

export default PrintSettingsForm
