import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import { CustomerInfo, FileAnalysis, Material, PrintSettings, QuoteResult } from '../types'
import { formatPrice, formatPrintTime } from '../utils/quoteCalculator'
import { buildApiUrl, fetchWithTimeout, getApiErrorMessage, getUploadTimeout, isAbortTimeoutError, parseApiResponse } from '../utils/api'
import { FREE_DELIVERY_THRESHOLD_NGN, PICKUP_ZONE_ID, SHIPPING_ZONES, getShippingZoneById } from '../data/shippingRates'
import { summarizeChoice } from '../data/materials'
import { CheckCircle, CreditCard, Loader2, Store, Truck, Wallet } from 'lucide-react'

interface CheckoutFormProps {
  fileName: string
  uploadedFiles?: File[]
  analysis: FileAnalysis
  material: Material
  settings: PrintSettings
  quote: QuoteResult
  onQuantityChange?: (quantity: number) => void
  /** What `fileName` is called on screen. */
  itemLabel?: string
  /** A picture and details of the item, shown above the prices. */
  itemSummary?: ReactNode
  /** The page Paystack sends the customer back to. */
  returnPath?: string
  paystackOnly?: boolean
  /** Added to our own copy of the order email. */
  workshopNote?: string
}

interface SolanaInvoice {
  reference: string
  paymentUrl: string
  qrUrl: string
  amountSol: number
  solToNgnRate: number
}

interface PaymentSuccess {
  referenceNumber: string
  paymentMethod: string
}

const INITIAL_FORM_DATA: CustomerInfo = {
  name: '',
  email: '',
  phone: '',
  address: '',
  city: '',
  state: '',
  country: 'Nigeria',
  postalCode: '',
  notes: ''
}

// Matches the attachment limit in server/index.js
const LARGE_UPLOAD_BYTES = 14 * 1024 * 1024

const CheckoutForm = ({
  fileName,
  uploadedFiles = [],
  analysis,
  material,
  settings,
  quote,
  onQuantityChange,
  itemLabel = 'File',
  itemSummary,
  returnPath = '/quote',
  paystackOnly = false,
  workshopNote = ''
}: CheckoutFormProps) => {
  const uploadSize = uploadedFiles.reduce((sum, file) => sum + file.size, 0)
  const [formData, setFormData] = useState<CustomerInfo>(INITIAL_FORM_DATA)
  const [shippingZoneId, setShippingZoneId] = useState<string>(SHIPPING_ZONES[0]?.id || '')
  const [deliveryMethod, setDeliveryMethod] = useState<'delivery' | 'pickup'>('delivery')
  const [errors, setErrors] = useState<Partial<Record<keyof CustomerInfo | 'shippingZone', string>>>({})
  const [isPaystackLoading, setIsPaystackLoading] = useState(false)
  const [isSolanaLoading, setIsSolanaLoading] = useState(false)
  const [isSolanaVerifying, setIsSolanaVerifying] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [solanaInvoice, setSolanaInvoice] = useState<SolanaInvoice | null>(null)
  const [paymentSuccess, setPaymentSuccess] = useState<PaymentSuccess | null>(null)

  const isPickup = deliveryMethod === 'pickup'
  // Pickup rides through the same shipping plumbing as a zero-fee "zone".
  const effectiveZoneId = isPickup ? PICKUP_ZONE_ID : shippingZoneId

  const selectedShippingZone = useMemo(() => {
    return getShippingZoneById(effectiveZoneId)
  }, [effectiveZoneId])

  const isFreeDeliveryEligible = quote.totalCost >= FREE_DELIVERY_THRESHOLD_NGN
  const baseShippingFee = selectedShippingZone?.fee || 0
  const shippingFee = isFreeDeliveryEligible ? 0 : baseShippingFee
  const totalWithShipping = quote.totalCost + shippingFee

  const paymentReference = useMemo(() => {
    if (typeof window === 'undefined') {
      return null
    }

    const params = new URLSearchParams(window.location.search)
    return {
      provider: params.get('payment'),
      reference: params.get('reference') || params.get('trxref')
    }
  }, [])

  useEffect(() => {
    const verifyPaystackRedirect = async () => {
      if (!paymentReference || paymentReference.provider !== 'paystack' || !paymentReference.reference) {
        return
      }

      try {
        setIsPaystackLoading(true)
        setSubmitError(null)

        const response = await fetchWithTimeout(buildApiUrl('/api/payments/paystack/verify'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reference: paymentReference.reference })
        }, 30000)

        const { data, rawText } = await parseApiResponse(response)

        if (!response.ok) {
          throw new Error(getApiErrorMessage({
            response,
            data,
            rawText,
            fallback: 'Unable to verify Paystack payment right now.'
          }))
        }

        if (!data) {
          throw new Error('Server returned an invalid response. Check API configuration and try again.')
        }

        setPaymentSuccess({
          referenceNumber: String(data.referenceNumber || ''),
          paymentMethod: 'Paystack'
        })

        const cleanUrl = `${window.location.origin}${window.location.pathname}`
        window.history.replaceState({}, document.title, cleanUrl)
      } catch (error) {
        if (isAbortTimeoutError(error)) {
          setSubmitError('Verification timed out. Please try again in a few seconds.')
          return
        }

        setSubmitError(error instanceof Error ? error.message : 'Unable to verify Paystack payment right now.')
      } finally {
        setIsPaystackLoading(false)
      }
    }

    void verifyPaystackRedirect()
  }, [paymentReference])

  const updateField = (field: keyof CustomerInfo, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }))
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }))
    }
  }

  const validateForm = () => {
    const nextErrors: Partial<Record<keyof CustomerInfo | 'shippingZone', string>> = {}

    if (!formData.name.trim()) nextErrors.name = 'Full name is required.'
    if (!formData.email.trim()) {
      nextErrors.email = 'Email address is required.'
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      nextErrors.email = 'Please enter a valid email address.'
    }
    if (!formData.phone.trim()) nextErrors.phone = 'Phone number is required.'
    if (!isPickup) {
      if (!formData.address?.trim()) nextErrors.address = 'Shipping address is required.'
      if (!formData.city?.trim()) nextErrors.city = 'City is required.'
      if (!formData.state?.trim()) nextErrors.state = 'State/Province is required.'
      if (!formData.country?.trim()) nextErrors.country = 'Country is required.'
      if (!shippingZoneId || !selectedShippingZone) nextErrors.shippingZone = 'Please select a shipping zone.'
    }

    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  const createOrderPayload = () => {
    const payload = new FormData()

    payload.append('name', formData.name)
    payload.append('email', formData.email)
    payload.append('phone', formData.phone)
    payload.append('address', formData.address || '')
    payload.append('city', formData.city || '')
    payload.append('state', formData.state || '')
    payload.append('country', formData.country || '')
    payload.append('postalCode', formData.postalCode || '')
    payload.append('notes', formData.notes || '')
    payload.append('shippingZone', effectiveZoneId)
    payload.append('fileName', fileName)
    payload.append('workshopNote', workshopNote)
    payload.append('materialName', material.shortName)
    payload.append('color', settings.color)
    payload.append('analysis', JSON.stringify(analysis))
    payload.append('settings', JSON.stringify(settings))
    payload.append('quote', JSON.stringify(quote))

    for (const uploadedFile of uploadedFiles) {
      payload.append('modelFiles', uploadedFile, uploadedFile.name)
    }

    return payload
  }

  const handlePaystackPayment = async () => {
    if (!validateForm()) return

    try {
      setIsPaystackLoading(true)
      setSubmitError(null)

      const payload = createOrderPayload()
      payload.append('callbackUrl', `${window.location.origin}${returnPath}?payment=paystack`)

      const response = await fetchWithTimeout(buildApiUrl('/api/payments/paystack/initialize'), {
        method: 'POST',
        body: payload
      }, getUploadTimeout(uploadedFiles))

      const { data, rawText } = await parseApiResponse(response)

      if (!response.ok) {
        throw new Error(getApiErrorMessage({
          response,
          data,
          rawText,
          fallback: 'Unable to initialize Paystack payment right now.'
        }))
      }

      if (!data) {
        throw new Error('Server returned an invalid response. Check API configuration and try again.')
      }

      const authorizationUrl = data.authorizationUrl

      if (typeof authorizationUrl !== 'string' || !authorizationUrl) {
        throw new Error('No Paystack authorization URL returned.')
      }

      window.location.href = authorizationUrl
    } catch (error) {
      if (isAbortTimeoutError(error)) {
        setSubmitError('Payment initialization timed out. Please try again.')
        setIsPaystackLoading(false)
        return
      }

      setSubmitError(error instanceof Error ? error.message : 'Unable to initialize Paystack payment right now.')
      setIsPaystackLoading(false)
    }
  }

  const handleCreateSolanaInvoice = async () => {
    if (!validateForm()) return

    try {
      setIsSolanaLoading(true)
      setSubmitError(null)

      const payload = createOrderPayload()

      const response = await fetchWithTimeout(buildApiUrl('/api/payments/solana/create'), {
        method: 'POST',
        body: payload
      }, getUploadTimeout(uploadedFiles))

      const { data, rawText } = await parseApiResponse(response)

      if (!response.ok) {
        throw new Error(getApiErrorMessage({
          response,
          data,
          rawText,
          fallback: 'Unable to create Solana payment invoice right now.'
        }))
      }

      if (!data) {
        throw new Error('Server returned an invalid response. Check API configuration and try again.')
      }

      const reference = data.reference
      const paymentUrl = data.paymentUrl
      const qrUrl = data.qrUrl
      const amountSol = Number(data.amountSol)
      const solToNgnRate = Number(data.solToNgnRate)

      if (typeof reference !== 'string' || typeof paymentUrl !== 'string' || typeof qrUrl !== 'string') {
        throw new Error('Incomplete Solana invoice response from server.')
      }

      setSolanaInvoice({
        reference,
        paymentUrl,
        qrUrl,
        amountSol,
        solToNgnRate
      })
    } catch (error) {
      if (isAbortTimeoutError(error)) {
        setSubmitError('Creating Solana invoice timed out. Please try again.')
        return
      }

      setSubmitError(error instanceof Error ? error.message : 'Unable to create Solana payment invoice right now.')
    } finally {
      setIsSolanaLoading(false)
    }
  }

  const handleVerifySolanaPayment = async () => {
    if (!solanaInvoice) return

    try {
      setIsSolanaVerifying(true)
      setSubmitError(null)

      const response = await fetchWithTimeout(buildApiUrl('/api/payments/solana/verify'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference: solanaInvoice.reference })
      }, 90000)

      const { data, rawText } = await parseApiResponse(response)

      if (!response.ok) {
        throw new Error(getApiErrorMessage({
          response,
          data,
          rawText,
          fallback: 'Unable to verify Solana payment right now.'
        }))
      }

      if (!data) {
        throw new Error('Server returned an invalid response. Check API configuration and try again.')
      }

      if (!data.paid) {
        throw new Error('Payment not found yet. Wait a few seconds and verify again.')
      }

      setPaymentSuccess({
        referenceNumber: String(data.referenceNumber || ''),
        paymentMethod: 'Solana Pay'
      })
    } catch (error) {
      if (isAbortTimeoutError(error)) {
        setSubmitError('Verification is taking longer than expected. Wait a bit and click verify again.')
        return
      }

      setSubmitError(error instanceof Error ? error.message : 'Unable to verify Solana payment right now.')
    } finally {
      setIsSolanaVerifying(false)
    }
  }

  if (paymentSuccess) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="text-center py-12"
      >
        <div className="w-20 h-20 rounded-full bg-earth/20 flex items-center justify-center mx-auto mb-6">
          <CheckCircle className="w-12 h-12 text-earth" />
        </div>
        <h3 className="display-2 mb-3">Payment Received!</h3>
        <p className="text-muted max-w-md mx-auto mb-6">
          Your order has been placed successfully. We have received your payment and shipping details.
          A confirmation email has been sent to you.
        </p>
        <div className="inline-block rounded-lg bg-sheet p-5 text-left">
          <p className="text-sm text-faint">Order Reference</p>
          <p className="text-lg font-semibold text-live">{paymentSuccess.referenceNumber}</p>
          <p className="text-sm text-faint mt-2">Payment Method</p>
          <p className="text-sm font-medium text-ink">{paymentSuccess.paymentMethod}</p>
        </div>
      </motion.div>
    )
  }

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_420px] xl:grid-cols-[minmax(0,1fr)_480px] gap-x-12 xl:gap-x-20 items-start">
      <aside className="panel -mx-4 sm:-mx-6 lg:mx-0 lg:order-last lg:sticky lg:top-8">
        {itemSummary}
        <div className={`px-4 sm:px-6 lg:px-7 pb-7 ${itemSummary ? '' : 'pt-7'}`}>
          <dl className="space-y-3">
            <div className={itemSummary ? 'sr-only' : ''}>
              <dt className="text-sm text-muted">{itemLabel}</dt>
              <dd className="font-display text-3xl leading-tight font-extrabold break-words">{fileName}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Material</dt>
              <dd className="font-semibold text-right">{summarizeChoice(material.shortName)} ({summarizeChoice(settings.color)})</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted">Quantity</dt>
              <dd>
                {onQuantityChange ? (
                <div className="inline-flex items-center rounded-full bg-ground overflow-hidden">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() => onQuantityChange(Math.max(1, settings.quantity - 1))}
                    disabled={settings.quantity <= 1}
                    className="w-11 h-11 flex items-center justify-center text-lg font-bold leading-none text-ink hover:bg-raised disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={settings.quantity}
                    onChange={(e) => {
                      const n = Math.round(Number(e.target.value))
                      onQuantityChange(Number.isFinite(n) ? Math.min(100, Math.max(1, n)) : 1)
                    }}
                    className="w-10 h-11 text-base text-center bg-transparent text-ink font-medium focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    onClick={() => onQuantityChange(Math.min(100, settings.quantity + 1))}
                    disabled={settings.quantity >= 100}
                    className="w-11 h-11 flex items-center justify-center text-lg font-bold leading-none text-ink hover:bg-raised disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    +
                  </button>
                </div>
                ) : (
                  <span className="font-semibold">{settings.quantity}</span>
                )}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Est. Time</dt>
              <dd className="font-semibold">{formatPrintTime(quote.printTime)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Print Subtotal</dt>
              <dd className="font-semibold tabular-nums">{formatPrice(quote.totalCost)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Shipping Fee</dt>
              <dd className="font-semibold tabular-nums text-right">
                {isPickup
                  ? 'FREE (Pickup)'
                  : isFreeDeliveryEligible
                  ? `FREE (was ${formatPrice(baseShippingFee)})`
                  : formatPrice(shippingFee)}
              </dd>
            </div>
            <div className="pt-3 flex flex-wrap items-baseline justify-between gap-x-4">
              <dt className="display-3">Grand Total</dt>
              <dd className="font-display text-5xl leading-none font-black tabular-nums">{formatPrice(totalWithShipping)}</dd>
            </div>
          </dl>
        </div>
      </aside>

      <div className="pt-9 lg:pt-0 space-y-10 lg:space-y-12">
        {uploadSize > LARGE_UPLOAD_BYTES && (
          <p className="golden rounded-lg p-5">
            Your files are large ({Math.round(uploadSize / (1024 * 1024))} MB), so checkout can take a few minutes on a
            slow connection. If they don&apos;t fit in our email, your confirmation will ask you for a download link.
          </p>
        )}

        <section>
          <h2 className="display-3 mb-5">Your details</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-5">
            {[
              { key: 'name', label: 'Full Name *', type: 'text', placeholder: 'Your full name', deliveryOnly: false },
              { key: 'email', label: 'Email Address *', type: 'email', placeholder: 'you@example.com', deliveryOnly: false },
              { key: 'phone', label: 'Phone Number *', type: 'tel', placeholder: '+234 xxx xxx xxxx', deliveryOnly: false },
              { key: 'address', label: 'Street Address *', type: 'text', placeholder: 'House number and street', deliveryOnly: true },
              { key: 'city', label: 'City *', type: 'text', placeholder: 'Lagos', deliveryOnly: true },
              { key: 'state', label: 'State/Province *', type: 'text', placeholder: 'Lagos State', deliveryOnly: true },
              { key: 'country', label: 'Country *', type: 'text', placeholder: 'Nigeria', deliveryOnly: true },
              { key: 'postalCode', label: 'Postal Code', type: 'text', placeholder: '100001', deliveryOnly: true }
            ].filter((field) => !field.deliveryOnly || !isPickup).map((field) => (
              <div key={field.key}>
                <label className="block font-semibold mb-2">
                  {field.label}
                </label>
                <input
                  type={field.type}
                  value={formData[field.key as keyof CustomerInfo] || ''}
                  onChange={(event) => updateField(field.key as keyof CustomerInfo, event.target.value)}
                  className={`field ${errors[field.key as keyof CustomerInfo] ? '!border-warn' : ''}`}
                  placeholder={field.placeholder}
                />
                {errors[field.key as keyof CustomerInfo] && (
                  <p className="text-warn text-sm mt-1.5 pl-6">{errors[field.key as keyof CustomerInfo]}</p>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-4">
          <h2 className="display-3">Delivery Method *</h2>
          <div className="grid grid-cols-2 gap-3">
            {[
              { method: 'delivery' as const, icon: Truck, title: 'Deliver to me', text: 'Shipped to your address' },
              { method: 'pickup' as const, icon: Store, title: 'Pickup', text: 'Collect, no delivery fee' }
            ].map(({ method, icon: Icon, title, text }) => (
              <button
                key={method}
                type="button"
                aria-pressed={deliveryMethod === method}
                onClick={() => setDeliveryMethod(method)}
                className={`choice p-4 sm:p-6 ${deliveryMethod === method ? 'golden' : ''}`}
              >
                <Icon className="w-7 h-7 mb-3" strokeWidth={1.75} />
                <span className="block text-lg leading-tight font-semibold">{title}</span>
                <span className="block text-muted mt-1">{text}</span>
              </button>
            ))}
          </div>

          {isPickup ? (
            <div className="panel rounded-lg p-5 text-muted flex items-start gap-2">
              <Store className="w-4 h-4 text-muted flex-shrink-0 mt-0.5" />
              <span>Pick up from our workshop. We&apos;ll email you as soon as your order is printed and ready to collect.</span>
            </div>
          ) : (
            <div>
              <label className="block font-semibold mb-2">
                Shipping Zone *
              </label>
              <select
                value={shippingZoneId}
                onChange={(event) => {
                  setShippingZoneId(event.target.value)
                  if (errors.shippingZone) {
                    setErrors((prev) => ({ ...prev, shippingZone: undefined }))
                  }
                }}
                className={`field ${errors.shippingZone ? '!border-warn' : ''}`}
              >
                {SHIPPING_ZONES.map((zone) => (
                  <option key={zone.id} value={zone.id}>
                    {zone.label} - {formatPrice(zone.fee)}
                  </option>
                ))}
              </select>
              <p className="text-sm text-muted mt-2 pl-6">Delivery takes {getShippingZoneById(shippingZoneId)?.eta}.</p>
              {errors.shippingZone && <p className="text-warn text-sm mt-1.5 pl-6">{errors.shippingZone}</p>}
            </div>
          )}
        </section>

        <div>
          <label className="block font-semibold mb-2">Additional Notes</label>
          <textarea
            value={formData.notes || ''}
            onChange={(event) => updateField('notes', event.target.value)}
            rows={3}
            className="field resize-none"
            placeholder="Delivery instructions, color preferences, or special requirements."
          />
        </div>

        <section>
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
            <h2 className="display-3">{paystackOnly ? 'Payment' : 'Payment Methods'}</h2>
            <p>
              <span className="text-muted">Total to Pay </span>
              <span className="font-display text-3xl leading-none font-black tabular-nums">{formatPrice(totalWithShipping)}</span>
            </p>
          </div>
          <p className="mt-2 mb-5 text-muted">
            {isFreeDeliveryEligible
              ? `You unlocked free delivery for orders above ${formatPrice(FREE_DELIVERY_THRESHOLD_NGN)}.`
              : `Shipping fee is included in checkout total. Free delivery applies above ${formatPrice(FREE_DELIVERY_THRESHOLD_NGN)}.`}
          </p>
          <div className={`grid grid-cols-1 gap-3 ${paystackOnly ? '' : 'sm:grid-cols-2'}`}>
            <button
              type="button"
              onClick={handlePaystackPayment}
              disabled={isPaystackLoading || isSolanaLoading || isSolanaVerifying}
              className="btn btn-main min-h-[64px]"
            >
              {isPaystackLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <CreditCard className="w-4 h-4" />}
              {isPaystackLoading ? 'Preparing Paystack...' : 'Pay with Paystack'}
            </button>

            {!paystackOnly && (
              <button
                type="button"
                onClick={handleCreateSolanaInvoice}
                disabled={isPaystackLoading || isSolanaLoading || isSolanaVerifying}
                className="btn btn-soft min-h-[64px]"
              >
                {isSolanaLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wallet className="w-4 h-4" />}
                {isSolanaLoading ? 'Creating Invoice...' : 'Pay with Solana Pay'}
              </button>
            )}
          </div>
        </section>

        {solanaInvoice && (
          <div className="panel rounded-lg p-6 space-y-3">
            <h4 className="display-3">Solana Pay Invoice</h4>
            <p className="text-muted">
              Send exactly <strong>{solanaInvoice.amountSol} SOL</strong> using the QR code or wallet link below, then click verify.
            </p>
            <p className="text-sm text-muted">
              Live rate used: 1 SOL = {formatPrice(solanaInvoice.solToNgnRate)}
            </p>
            <div className="flex flex-col sm:flex-row gap-4 sm:items-center">
              <img src={solanaInvoice.qrUrl} alt="Solana Pay QR" className="w-40 h-40 rounded-md" />
              <div className="space-y-2">
                <a
                  href={solanaInvoice.paymentUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-main"
                >
                  Open in Wallet
                </a>
                <p className="text-sm text-muted break-all max-w-xs">Reference: {solanaInvoice.reference}</p>
                <button
                  type="button"
                  onClick={handleVerifySolanaPayment}
                  disabled={isSolanaVerifying || isPaystackLoading || isSolanaLoading}
                  className="btn btn-soft"
                >
                  {isSolanaVerifying ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                  {isSolanaVerifying ? 'Verifying...' : 'I Have Paid, Verify'}
                </button>
              </div>
            </div>
          </div>
        )}

        {submitError && <p className="text-warn font-semibold" role="alert">{submitError}</p>}

        <p className="text-faint text-sm">
          By paying, you authorize Voltcraft to process this order and ship it to the provided address.
        </p>
      </div>
    </div>
  )
}

export default CheckoutForm
