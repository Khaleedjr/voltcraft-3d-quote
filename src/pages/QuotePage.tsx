import { Suspense, useState, useEffect, useCallback, useMemo } from 'react'
import FileUpload, { type AnalyzedFile } from '../components/FileUpload'
import ColorSelector from '../components/ColorSelector'
import ManualDimensions from '../components/ManualDimensions'
import MaterialSelector from '../components/MaterialSelector'
import PrintSettingsForm from '../components/PrintSettingsForm'
import ActionBar from '../components/ActionBar'
import QuoteSummary from '../components/QuoteSummary'
import { Material, PrintSettings, FileAnalysis, QuoteResult } from '../types'
import { getDefaultMaterial } from '../data/materials'
import { calculateQuote, formatPrice, validateDimensions, BUILD_VOLUME } from '../utils/quoteCalculator'
import { getFileExtension } from '../utils/modelParser'
import { lazyWithRetry } from '../utils/lazyWithRetry'
import { getPaymentReturn } from '../components/PaymentReturn'
import { AlertTriangle, ChevronDown, Ruler, Upload } from 'lucide-react'

const ModelViewer = lazyWithRetry(() => import('../components/ModelViewer'))
const CheckoutForm = lazyWithRetry(() => import('../components/CheckoutForm'))
const PaymentReturn = lazyWithRetry(() => import('../components/PaymentReturn'))

type Step = 'upload' | 'configure' | 'order'
type InputMode = 'file' | 'manual'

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
  const [material, setMaterial] = useState<Material>(getDefaultMaterial())
  const [settings, setSettings] = useState<PrintSettings>({
    layerHeight: 0.2,
    infillPercentage: 20,
    supportEnabled: false,
    quantity: 1,
    color: getDefaultMaterial().colors[0],
    wallCount: 2
  })
  const [quote, setQuote] = useState<QuoteResult | null>(null)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [dimensionWarning, setDimensionWarning] = useState(false)
  const [modelScale, setModelScale] = useState(1.0) // 1.0 = 100% of original size

  const files = useMemo(() => fileAnalyses.map((entry) => entry.file), [fileAnalyses])
  const activeAnalysis = inputMode === 'file' ? fileAnalyses[0]?.analysis ?? null : manualAnalysis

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

  // Recalculate quote when settings or scale change
  useEffect(() => {
    if (scaledAnalysis && scaledAnalysis.isValid) {
      if (inputMode === 'file' && fileAnalyses.length > 0) {
        const breakdown = fileAnalyses.map(({ file, analysis: singleAnalysis }, index) => {
          const fileConfig = fileConfigs[index] || { scale: 1, material, color: material.colors[0] }
          const scaledSingleAnalysis = getScaledAnalysis(singleAnalysis, fileConfig.scale) as FileAnalysis
          const singleQuote = calculateQuote(scaledSingleAnalysis, fileConfig.material, settings)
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
        const newQuote = calculateQuote(scaledAnalysis, material, settings)
        setFileQuoteBreakdown([])
        setQuote(newQuote)
        setDimensionWarning(!validateDimensions(scaledAnalysis.dimensions))
      }
    } else {
      setFileQuoteBreakdown([])
      setQuote(null)
      setDimensionWarning(false)
    }
  }, [scaledAnalysis, material, settings, inputMode, modelScale, fileAnalyses, fileConfigs])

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
    ? (fileConfigs[selectedPreviewIndex]?.color || settings.color)
    : settings.color

  const updateSelectedFile = (changes: Partial<FileConfig>) => {
    setFileConfigs((prev) => ({
      ...prev,
      [selectedPreviewIndex]: {
        ...(prev[selectedPreviewIndex] ?? { scale: 1, material, color: material.colors[0] }),
        ...changes
      }
    }))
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
  const orderSettings: PrintSettings = {
    ...settings,
    color: describeChoice((item) => item.color, selectedColor)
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
              Upload your 3D model or enter dimensions manually to receive an instant price estimate.
            </p>
          )}

          {/* Progress steps. The open one has the colour of the page, so it reads as the tab of what is below. */}
          <div className="mt-6 lg:mt-8 -mx-4 sm:-mx-6 lg:mx-0 grid grid-cols-3 lg:max-w-[760px]">
            {[
              { key: 'upload', label: 'Model' },
              { key: 'configure', label: 'Configure' },
              { key: 'order', label: 'Order' }
            ].map((step) => {
              const reachable = step.key === 'upload' || (step.key === 'configure' ? Boolean(activeAnalysis) : Boolean(quote))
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
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="How to describe your model">
                {[
                  { mode: 'file' as const, label: 'Upload File', icon: Upload },
                  { mode: 'manual' as const, label: 'Enter Dimensions', icon: Ruler }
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

              {inputMode === 'file' ? (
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
          </div>
          {activeAnalysis && (
            <ActionBar>
              <button onClick={goToConfigure} className="btn btn-main w-full lg:w-auto">
                Continue to Configure
              </button>
            </ActionBar>
          )}
        </div>
      )}

      {currentStep === 'configure' && activeAnalysis && (
        <div>
          <div className="lg:grid lg:grid-cols-2 items-start">
            {/* What you are printing. On a desktop it stays in view while the options on the right are changed. */}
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
                      : `${activeAnalysis.dimensions.x} × ${activeAnalysis.dimensions.y} × ${activeAnalysis.dimensions.z} mm`}
                  </h2>
                  <button onClick={resetToUpload} className="link shrink-0 !py-1">
                    Change
                  </button>
                </div>
                <p className="mt-2 text-muted">
                  {inputMode === 'file'
                    ? `${(getFileExtension(files[selectedPreviewIndex]?.name || '') || 'model').toUpperCase()} file`
                    : 'Estimated from its dimensions'}
                  , {formatVolume(scaledAnalysis?.volume || 0)} cm³
                  {(selectedFileAnalysis?.plates?.length ?? 0) > 1 &&
                    `, ${selectedFileAnalysis?.plates?.filter((plate) => !plate.offPlate).length} plates`}
                </p>
              </div>

              <MaterialSelector
                selectedMaterial={selectedMaterial}
                onSelectMaterial={(newMaterial) => {
                  if (inputMode === 'file') {
                    updateSelectedFile({ material: newMaterial, color: matchColor(newMaterial, selectedColor) })
                  } else {
                    setMaterial(newMaterial)
                    setSettings((prev) => ({ ...prev, color: matchColor(newMaterial, prev.color) }))
                  }
                }}
              />

              <ColorSelector
                materialName={selectedMaterial.shortName}
                colors={selectedMaterial.colors}
                selected={selectedColor}
                onSelect={(color) => {
                  if (inputMode === 'file') updateSelectedFile({ color })
                  else setSettings((prev) => ({ ...prev, color }))
                }}
              />

              <div>
                <button
                  onClick={() => setShowAdvanced(!showAdvanced)}
                  aria-expanded={showAdvanced}
                  className="w-full flex items-center justify-between gap-4 py-2 text-left"
                >
                  <span>
                    <span className="display-3 block">Print Settings</span>
                    <span className="block mt-1 text-muted">
                      {settings.layerHeight}mm layer, {settings.infillPercentage}% infill
                    </span>
                  </span>
                  <ChevronDown className={`w-7 h-7 shrink-0 transition-transform duration-200 ${showAdvanced ? 'rotate-180' : ''}`} />
                </button>
                {showAdvanced && (
                  <div className="mt-5">
                    <PrintSettingsForm settings={settings} onSettingsChange={setSettings} />
                  </div>
                )}
              </div>

              {quote && scaledAnalysis && (
                <QuoteSummary
                  fileName={
                    inputMode === 'file'
                      ? (files.length > 1 ? `${files.length} models` : (files[0]?.name || 'model.stl'))
                      : 'Manual Dimensions'
                  }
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
          {quote && (
            <ActionBar>
              <p className="lg:flex items-baseline gap-4">
                <span className="block text-sm lg:text-base text-muted leading-tight">Total</span>
                <span className="block font-display text-4xl lg:text-5xl leading-none font-black tabular-nums">{formatPrice(quote.totalCost)}</span>
              </p>
              <button onClick={handleProceedToOrder} className="btn btn-main !px-5 min-[360px]:!px-7">
                Proceed to Order
              </button>
            </ActionBar>
          )}
        </div>
      )}

      {currentStep === 'order' && scaledAnalysis && quote && (
        <div className="wrap lg:pt-14 pb-16 lg:pb-24">
          <Suspense fallback={<div className="py-12 text-center text-sm text-faint">Loading checkout...</div>}>
            <CheckoutForm
              onQuantityChange={(quantity) => setSettings((prev) => ({ ...prev, quantity }))}
              fileName={
                inputMode === 'file'
                  ? (files.length > 1 ? `${files.length} models` : (files[0]?.name || 'model.stl'))
                  : 'Manual Dimensions Entry'
              }
              uploadedFiles={inputMode === 'file' ? files : []}
              analysis={scaledAnalysis}
              material={orderMaterial}
              settings={orderSettings}
              quote={quote}
            />
          </Suspense>
        </div>
      )}
    </>
  )
}

export default QuotePage
