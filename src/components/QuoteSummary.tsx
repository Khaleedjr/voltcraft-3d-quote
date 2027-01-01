import { useState, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import { FileAnalysis, Material, PrintSettings, QuoteResult } from '../types'
import { summarizeChoice } from '../data/materials'
import { STANDARD_PRINT } from '../data/standardPrint'
import { formatPrice, formatPrintTime } from '../utils/quoteCalculator'
import { whatsappLink } from '../utils/contact'
import { drawQuote, type QuoteSheet } from '../utils/quoteImage'
import { buildApiUrl, getApiErrorMessage, isAbortTimeoutError, parseApiResponse, sendForm, sendPicture } from '../utils/api'
import { Clock, Scale, Ruler, Layers, MessageCircle, Mail } from 'lucide-react'
import SaveQuote from './SaveQuote'

interface QuoteSummaryProps {
  /** The button that moves on to the order. */
  action?: ReactNode
  /** A setting was changed and the new price is not there yet. */
  isUpdating?: boolean
  /** A picture of the model for the saved quote. */
  takePhotos?: () => Promise<HTMLCanvasElement[][]>
  fileName: string
  uploadedFiles?: File[]
  analysis: FileAnalysis
  material: Material
  settings: PrintSettings
  quote: QuoteResult
  fileBreakdown?: Array<{
    fileName: string
    materialShortName?: string
    analysis: FileAnalysis
    quote: QuoteResult
  }>
}

const QuoteSummary = ({ action, isUpdating = false, takePhotos, fileName, uploadedFiles = [], analysis, material, settings, quote, fileBreakdown = [] }: QuoteSummaryProps) => {
  const plateCount = analysis.plates?.filter((plate) => !plate.offPlate).length ?? 0
  const dimensionsLabel =
    fileBreakdown.length > 1 ? 'Largest dimensions' : (analysis.plates?.length ?? 0) > 1 ? 'Largest plate' : 'Dimensions'

  const copies = settings.quantity > 1 ? `for ${settings.quantity} copies` : 'per unit'
  const { layerHeight, infill, walls } = settings.inWords ?? {
    layerHeight: `${settings.layerHeight}mm`,
    infill: `${settings.infillPercentage}%`,
    walls: String(settings.wallCount ?? STANDARD_PRINT.wallCount)
  }
  const filesNote = (item: (typeof fileBreakdown)[number]) =>
    [item.materialShortName, `${item.quote.weight}g`, formatPrintTime(item.quote.printTime)].filter(Boolean).join(', ')

  // Somebody who typed only the grams has not told us how to print it or how big it is.
  const isByWeight = Boolean(analysis.givenWeight)
  const details = [
    { label: 'Material', value: summarizeChoice(material.shortName) },
    { label: 'Colour', value: summarizeChoice(settings.color) },
    { label: 'Quantity', value: String(settings.quantity) },
    ...(isByWeight
      ? []
      : [
          { label: 'Layer height', value: summarizeChoice(layerHeight) },
          { label: 'Infill', value: summarizeChoice(infill) },
          { label: 'Walls', value: summarizeChoice(walls) },
          ...(plateCount > 1 ? [{ label: 'Build plates', value: String(plateCount) }] : []),
          {
            label: fileBreakdown.length > 1 || plateCount > 1 ? 'Largest (mm)' : 'Size (mm)',
            value: [analysis.dimensions.x, analysis.dimensions.y, analysis.dimensions.z].map((side) => Math.round(side * 10) / 10).join(' × ')
          }
        ]),
    { label: 'Weight', value: `${quote.weight}g` },
    { label: 'Print time', value: formatPrintTime(quote.printTime) }
  ]

  const getSheet = async (): Promise<QuoteSheet> => {
    // For every file, its build plates. Without them the quote is still complete.
    const photos = (await takePhotos?.().catch(() => [])) ?? []
    return {
      item: fileName.replace(/\.(stl|obj|3mf)$/i, ''),
      total: formatPrice(quote.totalCost),
      totalNote: 'Includes material and printing service',
      rows: details,
      files: fileBreakdown.length > 1
        ? fileBreakdown.map((item, index) => ({
            name: item.fileName,
            note: filesNote(item),
            price: formatPrice(item.quote.totalCost),
            pictures: photos[index] ?? []
          }))
        : [],
      pictures: fileBreakdown.length > 1 ? [] : photos[0] ?? []
    }
  }

  const [estimateEmail, setEstimateEmail] = useState('')
  const [isSendingEstimate, setIsSendingEstimate] = useState(false)
  const [estimateEmailError, setEstimateEmailError] = useState('')
  const [estimateEmailSuccess, setEstimateEmailSuccess] = useState('')

  const handleWhatsAppQuote = async () => {
    const message = `
Hello Voltcraft,

I would like to proceed with this 3D print quote:

${isByWeight ? 'Order' : 'File'}: ${fileName}
${details.map(({ label, value }) => `${label}: ${value}`).join('\n')}
Estimated Total: ${formatPrice(quote.totalCost)}

Please confirm next steps. Thank you.
    `.trim()

    // Prefer native share with file attachment when supported (best on mobile devices).
    if (uploadedFiles.length > 0 && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const shareData: ShareData = {
        title: 'Voltcraft Quote Request',
        text: message,
        files: uploadedFiles
      }

      const canShareFiles = typeof navigator.canShare === 'function'
        ? navigator.canShare({ files: uploadedFiles })
        : true

      if (canShareFiles) {
        try {
          await navigator.share(shareData)
          return
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') {
            return
          }
        }
      }
    }

    const targetUrl = whatsappLink(message)

    const openedWindow = window.open(targetUrl, '_blank', 'noopener,noreferrer')

    // Fallback for aggressive popup blockers.
    if (!openedWindow) {
      window.location.href = targetUrl
    }
  }

  const handleEstimateEmail = async () => {
    const normalizedEmail = estimateEmail.trim().toLowerCase()

    setEstimateEmailError('')
    setEstimateEmailSuccess('')

    if (!normalizedEmail) {
      setEstimateEmailError('Please enter an email address.')
      return
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setEstimateEmailError('Please enter a valid email address.')
      return
    }

    setIsSendingEstimate(true)

    try {
      const payload = new FormData()
      payload.append('recipientEmail', normalizedEmail)
      payload.append('fileName', fileName)
      payload.append('materialName', material.shortName)
      payload.append('settings', JSON.stringify(settings))
      payload.append('analysis', JSON.stringify(analysis))
      payload.append('quote', JSON.stringify(quote))

      // The quote as a picture. If that does not work, the email has it in words.
      const picture = await getSheet()
        .then((sheet) => drawQuote(sheet, 'email'))
        .then(sendPicture)
        .catch(() => null)
      if (picture) payload.append('picture', picture)

      // The model files stay here: the customer has them already, and uploading them made this fail on slow connections.
      const response = await sendForm(buildApiUrl('/api/send-estimate'), payload)

      const { data, rawText } = await parseApiResponse(response)

      if (!response.ok) {
        throw new Error(getApiErrorMessage({
          response,
          data,
          rawText,
          fallback: 'Could not send estimate email at the moment.'
        }))
      }

      if (!data) {
        throw new Error('Server returned an invalid response. Check API configuration and try again.')
      }

      setEstimateEmailSuccess('Estimate sent successfully. Please check your inbox.')
    } catch (error) {
      if (isAbortTimeoutError(error)) {
        setEstimateEmailError('Request timed out. Please try again in a few seconds.')
        return
      }

      const fallbackMessage = 'Could not send estimate email at the moment.'
      setEstimateEmailError(error instanceof Error ? error.message : fallbackMessage)
    } finally {
      setIsSendingEstimate(false)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-3"
    >
      {/* Main Quote Card */}
      <div>
        <div className="panel p-5 sm:p-7">
          <div className="flex items-center justify-between mb-4">
            <h3 className="display-3">Your Quote</h3>
          </div>
          
          {/* Total Price */}
          <div className="py-2">
            <p className="text-muted text-sm mb-2">Estimated Total</p>
            <motion.div
              key={quote.totalCost}
              initial={{ opacity: 0.4 }}
              animate={{ opacity: 1 }}
              className={`font-display text-7xl leading-none font-black tabular-nums ${isUpdating ? '!opacity-40' : ''}`}
            >
              {formatPrice(quote.totalCost)}
            </motion.div>
            <p className="text-muted text-sm mt-2">
              {copies}, includes material and printing service
            </p>
          </div>

          {action}

          {fileBreakdown.length > 0 && (
            <div className="mt-6 space-y-3">
              <p className="text-sm font-medium text-ink">Per-file pricing</p>
              <div className="space-y-2">
                {fileBreakdown.map((item, index) => (
                  <div
                    key={`${item.fileName}-${index}`}
                    className="p-4 rounded-lg bg-ground"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-medium text-ink truncate">
                        {index + 1}. {item.fileName}
                      </p>
                      <p className="text-sm font-semibold text-ink whitespace-nowrap">
                        {formatPrice(item.quote.totalCost)}
                      </p>
                    </div>
                    <p className="mt-1 text-sm text-faint">
                      {item.materialShortName ? `${item.materialShortName}, ` : ''}
                      {item.analysis.volume < 10 ? item.analysis.volume : Math.round(item.analysis.volume)} cm³, {item.quote.weight}g, {formatPrintTime(item.quote.printTime)}
                    </p>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between pt-2">
                <p className="text-sm font-medium text-ink">Grand Total</p>
                <p className="text-base font-bold text-ink">{formatPrice(quote.totalCost)}</p>
              </div>
            </div>
          )}
        </div>
      </div>
      
      {/* Details Grid */}
      <div className="panel p-5 sm:px-7 sm:py-6 grid grid-cols-2 gap-x-4 gap-y-5">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="min-w-0"
        >
          <div className="flex items-center gap-2 text-muted text-sm mb-1">
            <Clock className="w-4 h-4 flex-shrink-0 text-muted" />
            <span className="truncate">Print Time</span>
          </div>
          <div className="font-display text-3xl leading-tight font-extrabold">
            {formatPrintTime(quote.printTime)}
          </div>
        </motion.div>
        
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 }}
          className="min-w-0"
        >
          <div className="flex items-center gap-2 text-muted text-sm mb-1">
            <Scale className="w-4 h-4 flex-shrink-0 text-muted" />
            <span className="truncate">Weight</span>
          </div>
          <div className="font-display text-3xl leading-tight font-extrabold">
            {quote.weight}g
          </div>
          {quote.hasSupport && quote.supportWeight ? (
            <div className="text-sm text-faint mt-1">
              incl. {quote.supportWeight}g support
            </div>
          ) : null}
        </motion.div>
        
        {!isByWeight && (
        <>
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="min-w-0"
        >
          <div className="flex items-center gap-2 text-muted text-sm mb-1">
            <Ruler className="w-4 h-4 flex-shrink-0 text-muted" />
            <span className="truncate">Volume</span>
          </div>
          <div className="font-display text-3xl leading-tight font-extrabold">
            {analysis.volume} cm³
          </div>
        </motion.div>
        
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25 }}
          className="min-w-0"
        >
          <div className="flex items-center gap-2 text-muted text-sm mb-1">
            <Layers className="w-4 h-4 flex-shrink-0 text-muted" />
            <span className="truncate">Triangles</span>
          </div>
          <div className="font-display text-3xl leading-tight font-extrabold">
            {analysis.triangleCount.toLocaleString()}
          </div>
        </motion.div>
        </>
        )}
      </div>
      
      {/* Model Info */}
      <div className="panel p-5 sm:px-7 sm:py-6">
        <h4 className="display-3 mb-4">
          Print Configuration
        </h4>
        
        <div className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <span className="text-faint">{isByWeight ? 'Order' : 'File'}</span>
            <p className="text-ink font-medium truncate">{fileName}</p>
          </div>
          <div>
            <span className="text-faint">Material</span>
            <p className="text-ink font-medium">{summarizeChoice(material.shortName)}</p>
          </div>
          <div>
            <span className="text-faint">Colour</span>
            <p className="text-ink font-medium">{summarizeChoice(settings.color)}</p>
          </div>
          {plateCount > 1 && (
            <div>
              <span className="text-faint">Build plates</span>
              <p className="text-ink font-medium">{plateCount}</p>
            </div>
          )}
          {!isByWeight && (
          <>
          <div>
            <span className="text-faint">Layer Height</span>
            <p className="text-ink font-medium">{summarizeChoice(layerHeight)}</p>
          </div>
          <div>
            <span className="text-faint">Infill</span>
            <p className="text-ink font-medium">{summarizeChoice(infill)}</p>
          </div>
          </>
          )}
        </div>
        
        {!isByWeight && (
        <div className="mt-4 space-y-1">
          <div>
            <span className="text-faint text-sm">{dimensionsLabel}: </span>
            <span className="text-ink text-sm font-medium">
              {analysis.dimensions.x} × {analysis.dimensions.y} × {analysis.dimensions.z} mm
            </span>
          </div>
          <div>
            <span className="text-faint text-sm">Walls: </span>
            <span className="text-ink text-sm font-medium">
              {walls === '2' ? 'Standard (2)' : walls === '3' ? 'Strong (3)' : summarizeChoice(walls)}
            </span>
          </div>
        </div>
        )}
      </div>
      
      {/* Disclaimer */}
      <p className="text-faint text-sm text-center">
        * This is an estimated quote. Final price may vary based on model complexity and 
        post-processing requirements. Quote valid for 7 days.
      </p>

      <SaveQuote getSheet={getSheet} disabled={isUpdating} />

      <button
        type="button"
        onClick={handleWhatsAppQuote}
        disabled={isUpdating}
        className="btn btn-soft w-full"
      >
        <MessageCircle className="w-5 h-5" />
        Send Quote via WhatsApp
      </button>

      <div className="panel p-5 sm:px-7 sm:py-6 space-y-3">
        <p className="text-sm font-medium text-ink">
          Prefer email? Send this estimate to your inbox.
        </p>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="email"
            value={estimateEmail}
            onChange={(event) => setEstimateEmail(event.target.value)}
            placeholder="you@example.com"
            className="flex-1 min-w-0 field"
          />

          <button
            type="button"
            onClick={handleEstimateEmail}
            disabled={isSendingEstimate || isUpdating}
            className="btn shrink-0 !px-4 bg-raised text-ink hover:bg-line"
          >
            <Mail className="w-4 h-4 shrink-0" />
            {isSendingEstimate ? 'Sending...' : 'Email Estimate'}
          </button>
        </div>

        {estimateEmailError && (
          <p className="text-warn text-sm">{estimateEmailError}</p>
        )}

        {estimateEmailSuccess && (
          <p className="text-earth text-sm">{estimateEmailSuccess}</p>
        )}
      </div>

      {uploadedFiles.length > 0 && (
        <p className="text-faint text-sm text-center">
          On supported mobile devices, this will open share options with your model file(s) attached.
        </p>
      )}
    </motion.div>
  )
}

export default QuoteSummary
