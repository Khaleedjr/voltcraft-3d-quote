import { Suspense, useState, useEffect, useCallback, useMemo } from 'react'
import FileUpload, { type AnalyzedFile } from '../components/FileUpload'
import ColorSelector from '../components/ColorSelector'
import ManualDimensions from '../components/ManualDimensions'
import WeightEntry from '../components/WeightEntry'
import QuantityPicker from '../components/QuantityPicker'
import MaterialSelector from '../components/MaterialSelector'
import PrintSettingsForm from '../components/PrintSettingsForm'
import ActionBar from '../components/ActionBar'
import QuoteSummary from '../components/QuoteSummary'
import { Material, PrintSettings, FileAnalysis, QuoteResult } from '../types'
import { getColorSwatch, getDefaultMaterial } from '../data/materials'
import { calculateQuote, formatPrice, validateDimensions, BUILD_VOLUME } from '../utils/quoteCalculator'
import { getFileExtension } from '../utils/modelParser'
import { usePrintPlans } from '../utils/usePrintPlans'
import { wakeServer } from '../utils/api'
import { STANDARD_PRINT } from '../data/standardPrint'
import { lazyWithRetry } from '../utils/lazyWithRetry'
import { getPaymentReturn } from '../components/PaymentReturn'
import { AlertTriangle, ChevronDown, Ruler, Scale, Upload } from 'lucide-react'

const ModelViewer = lazyWithRetry(() => import('../components/ModelViewer'))
const CheckoutForm = lazyWithRetry(() => import('../components/CheckoutForm'))
const PaymentReturn = lazyWithRetry(() => import('../components/PaymentReturn'))

type Step = 'upload' | 'configure' | 'order'
type InputMode = 'file' | 'manual' | 'weight'

interface FileQuoteBreakdownItem {
  file: File
  analysis: FileAnalysis
  material: Material
  color: string
  quote: QuoteResult
}

interface FileConfig {
  scale: number
  material: Material
  color: string
}

// Switching material keeps the colour when the new material also comes in it.
const matchColor = (material: Material, color: string): string =>
  material.colors.includes(color) ? color : material.colors[0]

const round2 = (value: number): number => Math.round(value * 100) / 100

/** How to print. The customer may leave these to the files, which can each have been saved with their own. */
type PrintChoice = 'layerHeight' | 'infillPercentage' | 'wallCount'
type Choices = Omit<PrintSettings, PrintChoice> & Partial<Pick<PrintSettings, PrintChoice>>
const LEFT_TO_THE_FILES = { layerHeight: undefined, infillPercentage: undefined, wallCount: undefined }

/** Everything the objects in a file say about one setting, from low to high. */
const savedIn = (analysis: FileAnalysis | undefined, choice: PrintChoice): number[] => {
  const saved = analysis?.saved?.length ? analysis.saved : [{}]
  return Array.from(new Set(saved.map((settings) => settings[choice] ?? STANDARD_PRINT[choice]))).sort((a, b) => a - b)
}

const span = (values: number[], unit = ''): string =>
  values.length > 1 ? `${values[0]}${unit} to ${values[values.length - 1]}${unit}` : `${values[0]}${unit}`

// Small parts would otherwise show as "0 cm³"
const formatVolume = (value: number): number => (value < 10 ? round2(value) : Math.round(value))

const QuotePage = () => {
  // Detect a payment provider redirect (e.g. returning from Paystack) so we
  // can verify it at page level, regardless of which wizard step we're on.
  const paymentReturn = useMemo(() => getPaymentReturn(), [])
  const [currentStep, setCurrentStep] = useState<Step>('upload')
  const [inputMode, setInputMode] = useState<InputMode>('file')
  const [fileAnalyses, setFileAnalyses] = useState<AnalyzedFile[]>([])
  const [fileConfigs, setFileConfigs] = useState<Record<number, FileConfig>>({})
  const [fileQuoteBreakdown, setFileQuoteBreakdown] = useState<FileQuoteBreakdownItem[]>([])
  const [selectedPreviewIndex, setSelectedPreviewIndex] = useState(0)
  const [manualAnalysis, setManualAnalysis] = useState<FileAnalysis | null>(null)
  const [grams, setGrams] = useState(0)
  const [material, setMaterial] = useState<Material>(getDefaultMaterial())
  const [choices, setChoices] = useState<Choices>({
    supportEnabled: false,
    quantity: 1,
    color: getDefaultMaterial().colors[0]
  })
  const [quote, setQuote] = useState<QuoteResult | null>(null)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [dimensionWarning, setDimensionWarning] = useState(false)
  const [modelScale, setModelScale] = useState(1.0) // 1.0 = 100% of original size

  const files = useMemo(() => fileAnalyses.map((entry) => entry.file), [fileAnalyses])
  const weightAnalysis = useMemo<FileAnalysis | null>(
    () =>
      grams > 0
        ? {
            givenWeight: grams,
            volume: round2(grams / material.density),
            dimensions: { x: 0, y: 0, z: 0 },
            triangleCount: 0,
            isValid: true,
            errors: []
          }
        : null,
    [grams, material]
  )
  const activeAnalysis = { file: fileAnalyses[0]?.analysis ?? null, manual: manualAnalysis, weight: weightAnalysis }[inputMode]

  // What each setting is now: the customer's choice, or else what the files say.
  const analyses = inputMode === 'file' ? fileAnalyses.map((entry) => entry.analysis) : []
  const valuesOf = (choice: PrintChoice, analysis?: FileAnalysis): number[] => {
    const chosen = choices[choice]
    if (chosen !== undefined) return [chosen]
    return Array.from(new Set((analysis ? [analysis] : analyses.length > 0 ? analyses : [undefined]).flatMap((one) => savedIn(one, choice)))).sort((x, y) => x - y)
  }
  const settingsFor = (analysis?: FileAnalysis): PrintSettings => ({
    ...choices,
    layerHeight: valuesOf('layerHeight', analysis)[0],
    infillPercentage: valuesOf('infillPercentage', analysis)[0],
    wallCount: valuesOf('wallCount', analysis)[0]
  })

  // Calculate max scale that fits printer
  const getMaxScale = (baseAnalysis: FileAnalysis | null): number => {
    if (!baseAnalysis) return 2.0
    const { x, y, z } = baseAnalysis.dimensions
    const maxByX = x > 0 ? BUILD_VOLUME.x / x : 2.0
    const maxByY = y > 0 ? BUILD_VOLUME.y / y : 2.0
    const maxByZ = z > 0 ? BUILD_VOLUME.z / z : 2.0
    // Round down to a whole percent; never 0, however large the model is
    return Math.max(0.01, Math.floor(Math.min(maxByX, maxByY, maxByZ) * 100) / 100)
  }

  const getScaledAnalysis = (baseAnalysis: FileAnalysis | null, scale: number): FileAnalysis | null => {
    if (!baseAnalysis) return null
    
    const scaleDimensions = ({ x, y, z }: FileAnalysis['dimensions']) => ({
      x: round2(x * scale),
      y: round2(y * scale),
      z: round2(z * scale)
    })

    // Volume scales cubically, surface area quadratically
    const scaledVolume = round2(baseAnalysis.volume * (scale ** 3))

    return {
      ...baseAnalysis,
      dimensions: scaleDimensions(baseAnalysis.dimensions),
      plates: baseAnalysis.plates?.map((plate) => ({
        ...plate,
        volume: round2(plate.volume * (scale ** 3)),
        dimensions: scaleDimensions(plate.dimensions)
      })),
      volume: scaledVolume,
      surfaceArea: baseAnalysis.surfaceArea ? baseAnalysis.surfaceArea * (scale ** 2) : undefined,
      supportVolume: baseAnalysis.supportVolume ? baseAnalysis.supportVolume * (scale ** 3) : undefined
    }
  }

  const selectedFileAnalysis = inputMode === 'file' ? fileAnalyses[selectedPreviewIndex]?.analysis || null : null
  const selectedFileScale = inputMode === 'file'
    ? (fileConfigs[selectedPreviewIndex]?.scale ?? 1)
    : modelScale

  const maxModelScale = useMemo(
    () => getMaxScale(inputMode === 'file' ? selectedFileAnalysis : activeAnalysis),
    [inputMode, selectedFileAnalysis, activeAnalysis]
  )

  const selectedScaledAnalysis = useMemo(
    () => inputMode === 'file'
      ? getScaledAnalysis(selectedFileAnalysis, selectedFileScale)
      : getScaledAnalysis(activeAnalysis, modelScale),
    [inputMode, selectedFileAnalysis, selectedFileScale, activeAnalysis, modelScale]
  )

  const scaledAnalysis = useMemo(() => {
    if (inputMode === 'file' && fileAnalyses.length > 0) {
      const scaledPerFile = fileAnalyses
        .map((entry, index) => getScaledAnalysis(entry.analysis, fileConfigs[index]?.scale ?? 1))
        .filter((entry): entry is FileAnalysis => Boolean(entry))

      if (scaledPerFile.length === 0) {
        return null
      }

      return {
        volume: round2(scaledPerFile.reduce((sum, entry) => sum + entry.volume, 0)),
        surfaceArea: scaledPerFile.reduce((sum, entry) => sum + (entry.surfaceArea || 0), 0),
        supportVolume: scaledPerFile.reduce((sum, entry) => sum + (entry.supportVolume || 0), 0),
        needsSupport: scaledPerFile.some((entry) => entry.needsSupport),
        dimensions: {
          x: Math.max(...scaledPerFile.map((entry) => entry.dimensions.x)),
          y: Math.max(...scaledPerFile.map((entry) => entry.dimensions.y)),
          z: Math.max(...scaledPerFile.map((entry) => entry.dimensions.z))
        },
        triangleCount: scaledPerFile.reduce((sum, entry) => sum + entry.triangleCount, 0),
        partCount: scaledPerFile.reduce((sum, entry) => sum + (entry.partCount || 1), 0),
        plates: scaledPerFile.flatMap((entry) => entry.plates || []),
        isValid: true,
        errors: []
      }
    }

    return getScaledAnalysis(activeAnalysis, modelScale)
  }, [inputMode, fileAnalyses, fileConfigs, activeAnalysis, modelScale])

  const pieces = {
    file: fileAnalyses.map(({ file, analysis }, index) => ({
      file,
      size: analysis.dimensions,
      scale: fileConfigs[index]?.scale ?? 1
    })),
    manual: manualAnalysis ? [{ file: null, size: manualAnalysis.dimensions, scale: modelScale }] : [],
    weight: []
  }[inputMode]
  const { plans, isMeasuring } = usePrintPlans(pieces, choices.layerHeight, choices.wallCount)
  const plansFor = (index: number) => {
    const found = plans?.[index] ?? null
    return choices.infillPercentage === undefined ? found : found?.map((plan) => ({ ...plan, infillPercentage: undefined })) ?? null
  }

  useEffect(wakeServer, [])

  // Recalculate quote when settings or scale change
  useEffect(() => {
    if (scaledAnalysis && scaledAnalysis.isValid && isMeasuring && !plans) {
      // No price before the weight is known: a first guess would change a moment later.
      setFileQuoteBreakdown([])
      setQuote(null)
      setDimensionWarning(!validateDimensions(scaledAnalysis.dimensions))
    } else if (scaledAnalysis && scaledAnalysis.isValid) {
      if (inputMode === 'file' && fileAnalyses.length > 0) {
        const breakdown = fileAnalyses.map(({ file, analysis: singleAnalysis }, index) => {
          const fileConfig = fileConfigs[index] || { scale: 1, material, color: material.colors[0] }
          const scaledSingleAnalysis = getScaledAnalysis(singleAnalysis, fileConfig.scale) as FileAnalysis
          const singleQuote = calculateQuote(scaledSingleAnalysis, fileConfig.material, settingsFor(singleAnalysis), plansFor(index))
          return {
            file,
            analysis: scaledSingleAnalysis,
            material: fileConfig.material,
            color: fileConfig.color,
            quote: singleQuote
          }
        })

        setFileQuoteBreakdown(breakdown)

        const aggregatedQuote: QuoteResult = {
          materialCost: breakdown.reduce((sum, item) => sum + item.quote.materialCost, 0),
          printTime: breakdown.reduce((sum, item) => sum + item.quote.printTime, 0),
          laborCost: breakdown.reduce((sum, item) => sum + item.quote.laborCost, 0),
          totalCost: breakdown.reduce((sum, item) => sum + item.quote.totalCost, 0),
          weight: Math.round(breakdown.reduce((sum, item) => sum + item.quote.weight, 0) * 10) / 10,
          supportWeight: Math.round(breakdown.reduce((sum, item) => sum + (item.quote.supportWeight || 0), 0) * 10) / 10,
          hasSupport: breakdown.some((item) => item.quote.hasSupport)
        }

        setQuote(aggregatedQuote)
        setDimensionWarning(
          breakdown.some((entry) => !validateDimensions(entry.analysis.dimensions))
        )
      } else {
        const newQuote = calculateQuote(scaledAnalysis, material, settingsFor(), plansFor(0))
        setFileQuoteBreakdown([])
        setQuote(newQuote)
        setDimensionWarning(!validateDimensions(scaledAnalysis.dimensions))
      }
    } else {
      setFileQuoteBreakdown([])
      setQuote(null)
      setDimensionWarning(false)
    }
  }, [scaledAnalysis, material, choices, inputMode, modelScale, fileAnalyses, fileConfigs, plans, isMeasuring])

  const handleFilesAnalyzed = useCallback((entries: AnalyzedFile[]) => {
    const defaultMaterial = getDefaultMaterial()
    setFileAnalyses(entries)
    setFileConfigs(
      Object.fromEntries(
        entries.map((_, index) => [index, { scale: 1, material: defaultMaterial, color: defaultMaterial.colors[0] }])
      )
    )
    setSelectedPreviewIndex(0)
    setInputMode('file')
    // A 3MF from a slicer brings its own print settings. Any other file is printed in the standard way.
    setChoices((prev) => ({ ...prev, ...LEFT_TO_THE_FILES }))
    // Stay on upload step to show 3D preview first - user clicks to continue
  }, [])

  const handleManualDimensionsChange = useCallback((newAnalysis: FileAnalysis | null) => {
    setManualAnalysis(newAnalysis)
    if (newAnalysis && newAnalysis.isValid) {
      setInputMode('manual')
    }
  }, [])

  const goToConfigure = () => {
    setCurrentStep('configure')
    window.scrollTo({ top: 0 })
  }

  const handleProceedToOrder = () => {
    setCurrentStep('order')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const resetToUpload = () => {
    setFileAnalyses([])
    setFileConfigs({})
    setFileQuoteBreakdown([])
    setManualAnalysis(null)
    setGrams(0)
    setQuote(null)
    setCurrentStep('upload')
    setModelScale(1.0)
    setSelectedPreviewIndex(0)
  }

  const viewerDimensions = inputMode === 'file'
    ? (selectedScaledAnalysis?.dimensions || selectedFileAnalysis?.dimensions)
    : (scaledAnalysis?.dimensions || activeAnalysis?.dimensions)

  const selectedMaterial = inputMode === 'file'
    ? (fileConfigs[selectedPreviewIndex]?.material || material)
    : material
  const selectedColor = inputMode === 'file'
    ? (fileConfigs[selectedPreviewIndex]?.color || choices.color)
    : choices.color

  const updateSelectedFile = (changes: Partial<FileConfig>) => {
    setFileConfigs((prev) => ({
      ...prev,
      [selectedPreviewIndex]: {
        ...(prev[selectedPreviewIndex] ?? { scale: 1, material, color: material.colors[0] }),
        ...changes
      }
    }))
  }

  const chooseMaterial = (next: Material) => {
    setMaterial(next)
    setChoices((prev) => ({ ...prev, color: matchColor(next, prev.color) }))
  }

  const filament = getColorSwatch(choices.color)

  const orderName = {
    file: files.length > 1 ? `${files.length} models` : files[0]?.name || 'model.stl',
    manual: 'Manual Dimensions',
    weight: `Print of ${grams} g`
  }[inputMode]
  const isFileSetting =
    analyses.some(({ saved }) => saved?.some(({ infillPercentage, wallCount }) => infillPercentage !== undefined || wallCount !== undefined)) &&
    choices.layerHeight === undefined && choices.infillPercentage === undefined && choices.wallCount === undefined
  const onlyValue = (choice: PrintChoice): number | undefined => {
    const values = valuesOf(choice)
    return values.length === 1 ? values[0] : undefined
  }

  // What the customer is ordering, in words. Files can differ in material and
  // colour, so spell it out per file whenever they do.
  const describeChoice = (pick: (item: FileQuoteBreakdownItem) => string, fallback: string): string => {
    if (inputMode !== 'file' || fileQuoteBreakdown.length === 0) return fallback
    const choices = fileQuoteBreakdown.map(pick)
    return choices.every((choice) => choice === choices[0])
      ? choices[0]
      : fileQuoteBreakdown.map((item, index) => `${index + 1}. ${item.file.name}: ${choices[index]}`).join('; ')
  }
  const orderMaterial: Material = {
    ...selectedMaterial,
    shortName: describeChoice((item) => item.material.shortName, selectedMaterial.shortName)
  }
  const inWords = (choice: PrintChoice, unit?: string): string =>
    describeChoice((item) => span(valuesOf(choice, item.analysis), unit), span(valuesOf(choice), unit))
  const orderSettings: PrintSettings = {
    ...settingsFor(),
    color: describeChoice((item) => item.color, selectedColor),
    inWords: {
      layerHeight: inWords('layerHeight', 'mm'),
      infill: inWords('infillPercentage', '%'),
      walls: inWords('wallCount')
    }
  }

  // Returning from a payment provider: verify and show status at page level,
  // independent of the wizard step (which resets to 'upload' on a fresh load).
  if (paymentReturn) {
    return (
      <Suspense fallback={<div className="min-h-[60vh] flex items-center justify-center text-faint">Confirming your payment…</div>}>
        <PaymentReturn info={paymentReturn} />
      </Suspense>
    )
  }

  const takePhotos = async () => {
    if (inputMode !== 'file') return []
    const { photographModels } = await import('../utils/modelPhoto')
    return photographModels(fileQuoteBreakdown.map(({ file, color }) => ({ file, swatch: getColorSwatch(color) })))
  }

  const loadingPreview = <div className="h-full flex items-center justify-center bg-sheet text-sm text-faint">Loading 3D preview...</div>

  const fileTabs = inputMode === 'file' && files.length > 1 && (
    <div className="p-4 sm:px-6 lg:px-10 flex flex-wrap gap-2">
      {files.map((previewFile, index) => (
        <button
          key={previewFile.name + index}
          onClick={() => setSelectedPreviewIndex(index)}
          className={`max-w-full truncate px-4 min-h-[44px] !rounded-full font-semibold choice ${selectedPreviewIndex === index ? 'golden' : ''}`}
        >
          {index + 1}. {previewFile.name}
        </button>
      ))}
    </div>
  )

  return (
    <>
      <section className="golden gold-top">
        <div className="wrap pt-3 lg:pt-5">
          <h1 className="display-2">{currentStep === 'order' ? 'Checkout & Shipping' : 'Get Your Instant Quote'}</h1>
          {currentStep === 'upload' && (
            <p className="mt-3 lg:mt-4 text-lg lg:text-xl text-muted max-w-[60ch]">
              Upload your 3D model, or enter its size or its grams, to get an instant price.
            </p>
          )}

          {/* Progress steps. The open one has the colour of the page, so it reads as the tab of what is below. */}
          <div className="mt-6 lg:mt-8 -mx-4 sm:-mx-6 lg:mx-0 grid grid-cols-3 lg:max-w-[760px]">
            {[
              { key: 'upload', label: 'Model' },
              { key: 'configure', label: 'Configure' },
              { key: 'order', label: 'Order' }
            ].map((step) => {
              const reachable = step.key === 'upload' || (step.key === 'configure' ? Boolean(activeAnalysis) : Boolean(quote) && !isMeasuring)
              return (
                <button
                  key={step.key}
                  type="button"
                  onClick={() => setCurrentStep(step.key as Step)}
                  disabled={!reachable}
                  aria-current={currentStep === step.key ? 'step' : undefined}
                  className={`h-16 lg:h-20 px-2 font-display font-black uppercase leading-none text-2xl min-[360px]:text-[1.625rem] lg:text-[2.75rem] transition-colors disabled:cursor-not-allowed ${
                    currentStep === step.key ? 'page' : reachable ? 'hover:bg-sheet' : 'text-faint'
                  }`}
                >
                  {step.label}
                </button>
              )
            })}
          </div>
        </div>
      </section>

      {currentStep === 'upload' && (
        <div>
          <div className="lg:grid lg:grid-cols-2">
            <div className="px-4 sm:px-6 lg:px-10 pt-6 lg:pt-10 pb-8 lg:pb-14 space-y-6">
              <div
                className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 gap-2 [&>:last-child]:col-span-2 sm:[&>:last-child]:col-span-1 lg:[&>:last-child]:col-span-2 xl:[&>:last-child]:col-span-1"
                role="group"
                aria-label="How to describe your model"
              >
                {[
                  { mode: 'file' as const, label: 'Upload File', icon: Upload },
                  { mode: 'manual' as const, label: 'Enter Dimensions', icon: Ruler },
                  { mode: 'weight' as const, label: 'Enter Grams', icon: Scale }
                ].map(({ mode, label, icon: Icon }) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={inputMode === mode}
                    onClick={() => setInputMode(mode)}
                    className={`choice !rounded-full min-h-[56px] px-2 flex items-center justify-center gap-2 font-semibold whitespace-nowrap ${inputMode === mode ? 'golden' : ''}`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {label}
                  </button>
                ))}
              </div>

              {inputMode === 'weight' ? (
                <WeightEntry grams={grams} onGramsChange={setGrams} material={material} onMaterialChange={chooseMaterial} />
              ) : inputMode === 'file' ? (
                <FileUpload
                  files={files}
                  onFilesAnalyzed={handleFilesAnalyzed}
                  onClear={resetToUpload}
                  isAnalyzing={isAnalyzing}
                  setIsAnalyzing={setIsAnalyzing}
                />
              ) : (
                <ManualDimensions onDimensionsChange={handleManualDimensionsChange} />
              )}
            </div>

            {inputMode === 'weight' ? (
              <div className="hidden lg:block panel px-10 py-10 min-h-[clamp(520px,calc(100svh-300px),760px)]">
                {quote ? (
                  <>
                    <p className="text-lg text-muted">
                      {grams.toLocaleString('en-NG')} g in {material.shortName}
                    </p>
                    <p className="display-1 tabular-nums mt-3">{formatPrice(quote.totalCost)}</p>
                  </>
                ) : (
                  <p className="text-lg text-muted">Your price will appear here</p>
                )}
              </div>
            ) : (
            <div className={activeAnalysis ? '' : 'hidden lg:block'}>
              <div className="lg:sticky lg:top-0">
                <div className="h-[340px] md:h-[500px] lg:h-[clamp(520px,calc(100svh-300px),760px)]">
                  <Suspense fallback={loadingPreview}>
                    <ModelViewer
                      file={inputMode === 'file' ? files[selectedPreviewIndex] ?? null : null}
                      dimensions={viewerDimensions}
                      className="h-full"
                    />
                  </Suspense>
                </div>
                {fileTabs}
              </div>
            </div>
            )}
          </div>
          {activeAnalysis && (
            <ActionBar>
              {inputMode === 'weight' && quote ? (
                <>
                  <p className="lg:hidden" role="status">
                    <span className="block text-sm text-muted leading-tight">Total</span>
                    <span className="block font-display text-4xl leading-none font-black tabular-nums">{formatPrice(quote.totalCost)}</span>
                  </p>
                  <button onClick={goToConfigure} className="btn btn-main">
                    Continue
                  </button>
                </>
              ) : (
                <button onClick={goToConfigure} className="btn btn-main w-full lg:w-auto">
                  Continue to Configure
                </button>
              )}
            </ActionBar>
          )}
        </div>
      )}

      {currentStep === 'configure' && activeAnalysis && (
        <div>
          <div className="lg:grid lg:grid-cols-2 items-start">
            {/* What you are printing. On a desktop it stays in view while the options on the right are changed. */}
            {inputMode === 'weight' ? (
              <div
                className="hidden lg:block lg:sticky lg:top-0 px-10 py-10 min-h-[clamp(520px,calc(100svh-90px),900px)] transition-colors duration-300"
                style={{ backgroundColor: filament.wall, color: filament.onWall }}
              >
                <p className="display-1 !normal-case !text-inherit tabular-nums">{grams.toLocaleString('en-NG')} g</p>
                <p className="mt-4 text-lg">
                  {material.shortName}, {choices.color}
                </p>
              </div>
            ) : (
            <div className="lg:sticky lg:top-0">
              <div className="h-[300px] md:h-[440px] lg:h-[clamp(320px,calc(100svh-500px),560px)]">
                <Suspense fallback={loadingPreview}>
                  <ModelViewer
                    file={inputMode === 'file' ? files[selectedPreviewIndex] ?? null : null}
                    dimensions={viewerDimensions}
                    scale={inputMode === 'file' ? selectedFileScale : 1}
                    color={selectedColor}
                    className="h-full"
                  />
                </Suspense>
              </div>
              {fileTabs}
              <div className="px-4 sm:px-6 lg:px-10 pt-6">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <h2 className="display-3 min-w-0 break-words">
                    Scale {Math.round(selectedFileScale * 100)}%
                  </h2>
                  <span className="text-muted">Largest that fits: {Math.round(maxModelScale * 100)}%</span>
                </div>
                <input
                  type="range"
                  aria-label={inputMode === 'file' ? `Scale of ${files[selectedPreviewIndex]?.name || 'selected file'}` : 'Model scale'}
                  min={Math.min(0.25, maxModelScale)}
                  max={maxModelScale}
                  step="0.01"
                  value={selectedFileScale}
                  onChange={(e) => {
                    const nextScale = Number(e.target.value)
                    if (inputMode === 'file') {
                      updateSelectedFile({ scale: nextScale })
                    } else {
                      setModelScale(nextScale)
                    }
                  }}
                  className="range mt-2"
                />
                <dl className="mt-2 grid grid-cols-2 gap-4">
                  <div>
                    <dt className="text-sm text-muted">{(selectedScaledAnalysis?.plates?.length ?? 0) > 1 ? 'Largest plate' : 'Size'}</dt>
                    <dd className="font-semibold">
                      {Math.round(viewerDimensions?.x || 0)} × {Math.round(viewerDimensions?.y || 0)} × {Math.round(viewerDimensions?.z || 0)} mm
                    </dd>
                  </div>
                  <div>
                    <dt className="text-sm text-muted">Printer can fit</dt>
                    <dd className="font-semibold">
                      {BUILD_VOLUME.x} × {BUILD_VOLUME.y} × {BUILD_VOLUME.z} mm
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
            )}

            <div className="px-4 sm:px-6 lg:px-10 pt-8 lg:pt-10 pb-10 lg:pb-16 space-y-10">
              {dimensionWarning && (
                <div className="golden rounded-lg p-5 flex items-start gap-3" role="alert">
                  <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-1" />
                  <div>
                    <p className="font-semibold">Model exceeds build volume</p>
                    <p className="text-muted mt-1">
                      {inputMode === 'file' && files.length > 1
                        ? 'One or more selected files currently exceed build volume. Switch file tabs and reduce the scale for each oversized file.'
                        : `Your model dimensions (${Math.round(selectedScaledAnalysis?.dimensions.x || 0)} × ${Math.round(selectedScaledAnalysis?.dimensions.y || 0)} × ${Math.round(selectedScaledAnalysis?.dimensions.z || 0)} mm) exceed our printer's build volume (${BUILD_VOLUME.x} × ${BUILD_VOLUME.y} × ${BUILD_VOLUME.z} mm). Use the scale slider to reduce the size.`}
                    </p>
                  </div>
                </div>
              )}

              <div>
                <div className="flex items-start justify-between gap-4">
                  <h2 className="display-3 min-w-0 break-words !normal-case">
                    {inputMode === 'file'
                      ? (files.length > 1 ? `${files.length} models uploaded` : files[0]?.name)
                      : inputMode === 'weight'
                        ? orderName
                        : `${activeAnalysis.dimensions.x} × ${activeAnalysis.dimensions.y} × ${activeAnalysis.dimensions.z} mm`}
                  </h2>
                  <button onClick={resetToUpload} className="link shrink-0 !py-1">
                    Change
                  </button>
                </div>
                {inputMode !== 'weight' && (
                <p className="mt-2 text-muted">
                  {inputMode === 'file'
                    ? `${(getFileExtension(files[selectedPreviewIndex]?.name || '') || 'model').toUpperCase()} file`
                    : 'Estimated from its dimensions'}
                  , {formatVolume(scaledAnalysis?.volume || 0)} cm³
                  {(selectedFileAnalysis?.plates?.length ?? 0) > 1 &&
                    `, ${selectedFileAnalysis?.plates?.filter((plate) => !plate.offPlate).length} plates`}
                </p>
                )}
              </div>

              <MaterialSelector
                selectedMaterial={selectedMaterial}
                onSelectMaterial={(newMaterial) => {
                  if (inputMode === 'file') {
                    updateSelectedFile({ material: newMaterial, color: matchColor(newMaterial, selectedColor) })
                  } else {
                    chooseMaterial(newMaterial)
                  }
                }}
              />

              <ColorSelector
                materialName={selectedMaterial.shortName}
                colors={selectedMaterial.colors}
                selected={selectedColor}
                onSelect={(color) => {
                  if (inputMode === 'file') updateSelectedFile({ color })
                  else setChoices((prev) => ({ ...prev, color }))
                }}
              />

              {inputMode === 'weight' ? (
              <div className="flex items-center justify-between gap-4">
                <h3 className="display-3">Quantity</h3>
                <QuantityPicker quantity={choices.quantity} onChange={(quantity) => setChoices((prev) => ({ ...prev, quantity }))} />
              </div>
              ) : (
              <div>
                <button
                  onClick={() => setShowAdvanced(!showAdvanced)}
                  aria-expanded={showAdvanced}
                  className="w-full flex items-center justify-between gap-4 py-2 text-left"
                >
                  <span>
                    <span className="display-3 block">Print Settings</span>
                    <span className="block mt-1 text-muted">
                      {span(valuesOf('layerHeight'), 'mm')} layer, {span(valuesOf('infillPercentage'), '%')} infill, {span(valuesOf('wallCount'))} walls
                      {isFileSetting && ` (from your ${files.length > 1 ? 'files' : 'file'})`}
                    </span>
                  </span>
                  <ChevronDown className={`w-7 h-7 shrink-0 transition-transform duration-200 ${showAdvanced ? 'rotate-180' : ''}`} />
                </button>
                {showAdvanced && (
                  <div className="mt-5">
                    <PrintSettingsForm
                      settings={{
                        ...choices,
                        layerHeight: onlyValue('layerHeight'),
                        infillPercentage: onlyValue('infillPercentage'),
                        wallCount: onlyValue('wallCount')
                      }}
                      onSettingsChange={(changes) => setChoices((prev) => ({ ...prev, ...changes }))}
                    />
                  </div>
                )}
              </div>
              )}

              {quote && scaledAnalysis && (
                <QuoteSummary
                  isUpdating={isMeasuring}
                  takePhotos={takePhotos}
                  fileName={orderName}
                  uploadedFiles={inputMode === 'file' ? files : []}
                  analysis={scaledAnalysis}
                  material={orderMaterial}
                  settings={orderSettings}
                  quote={quote}
                  fileBreakdown={fileQuoteBreakdown.map((item) => ({
                    fileName: item.file.name,
                    materialShortName: `${item.material.shortName} ${item.color}`,
                    analysis: item.analysis,
                    quote: item.quote
                  }))}
                />
              )}
            </div>
          </div>
          <ActionBar>
            {quote ? (
              <p className="lg:flex items-baseline gap-4" aria-busy={isMeasuring}>
                <span className="block text-sm lg:text-base text-muted leading-tight">Total</span>
                <span className={`block font-display text-4xl lg:text-5xl leading-none font-black tabular-nums transition-opacity ${isMeasuring ? 'opacity-40' : ''}`}>
                  {formatPrice(quote.totalCost)}
                </span>
              </p>
            ) : (
              <p className="text-muted" role="status">Working out the price...</p>
            )}
            <button onClick={handleProceedToOrder} disabled={!quote || isMeasuring} className="btn btn-main !px-5 min-[360px]:!px-7">
              Proceed to Order
            </button>
          </ActionBar>
        </div>
      )}

      {currentStep === 'order' && scaledAnalysis && quote && (
        <div className="wrap lg:pt-14 pb-16 lg:pb-24">
          <Suspense fallback={<div className="py-12 text-center text-sm text-faint">Loading checkout...</div>}>
            <CheckoutForm
              itemLabel={inputMode === 'file' ? undefined : 'Order'}
              onQuantityChange={(quantity) => setChoices((prev) => ({ ...prev, quantity }))}
              fileName={orderName}
              uploadedFiles={inputMode === 'file' ? files : []}
              analysis={scaledAnalysis}
              material={orderMaterial}
              settings={orderSettings}
              quote={quote}
              workshopNote={inputMode === 'file' ? undefined : 'No file with this order. Ask the customer for the model before printing.'}
            />
          </Suspense>
        </div>
      )}
    </>
  )
}

export default QuotePage
