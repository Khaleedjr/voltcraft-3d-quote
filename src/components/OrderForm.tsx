import { useState } from 'react'
import { motion } from 'framer-motion'
import { CustomerInfo, Material, PrintSettings, QuoteResult, FileAnalysis } from '../types'
import { formatPrice, formatPrintTime } from '../utils/quoteCalculator'
import { buildApiUrl } from '../utils/api'
import { Send, User, Mail, Phone, MapPin, MessageSquare, CheckCircle, Loader2 } from 'lucide-react'

interface OrderFormProps {
  fileName: string
  uploadedFile?: File | null
  analysis: FileAnalysis
  material: Material
  settings: PrintSettings
  quote: QuoteResult
}

const OrderForm = ({ fileName, uploadedFile, analysis, material, settings, quote }: OrderFormProps) => {
  const [formData, setFormData] = useState<CustomerInfo>({
    name: '',
    email: '',
    phone: '',
    address: '',
    notes: ''
  })
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isSubmitted, setIsSubmitted] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [referenceNumber, setReferenceNumber] = useState('')
  const [errors, setErrors] = useState<Partial<CustomerInfo>>({})

  const validateForm = (): boolean => {
    const newErrors: Partial<CustomerInfo> = {}
    
    if (!formData.name.trim()) {
      newErrors.name = 'Name is required'
    }
    
    if (!formData.email.trim()) {
      newErrors.email = 'Email is required'
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      newErrors.email = 'Invalid email address'
    }
    
    if (!formData.phone.trim()) {
      newErrors.phone = 'Phone number is required'
    }
    
    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (!validateForm()) return
    
    setIsSubmitting(true)
    setSubmitError(null)

    try {
      const payload = new FormData()

      payload.append('name', formData.name)
      payload.append('email', formData.email)
      payload.append('phone', formData.phone)
      payload.append('address', formData.address || '')
      payload.append('notes', formData.notes || '')
      payload.append('fileName', fileName)
      payload.append('materialName', material.shortName)
      payload.append('color', settings.color)
      payload.append('analysis', JSON.stringify(analysis))
      payload.append('settings', JSON.stringify(settings))
      payload.append('quote', JSON.stringify(quote))

      if (uploadedFile) {
        payload.append('modelFile', uploadedFile, uploadedFile.name)
      }

      const response = await fetch(buildApiUrl('/api/quote-request'), {
        method: 'POST',
        body: payload
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result?.error || 'Unable to submit your quote request right now.')
      }

      setReferenceNumber(result.referenceNumber || `VC-${Date.now().toString(36).toUpperCase()}`)
      setIsSubmitted(true)
    } catch (error) {
      const fallbackMessage = 'Unable to submit your quote request right now. Please try again.'
      setSubmitError(error instanceof Error ? error.message : fallbackMessage)
    } finally {
      setIsSubmitting(false)
    }
  }

  const updateField = (field: keyof CustomerInfo, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }))
    if (errors[field]) {
      setErrors(prev => ({ ...prev, [field]: undefined }))
    }
  }

  if (isSubmitted) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        className="text-center py-12"
      >
        <div className="w-20 h-20 rounded-full bg-earth/20 flex items-center justify-center mx-auto mb-6">
          <CheckCircle className="w-12 h-12 text-earth" />
        </div>
        <h3 className="text-2xl   font-bold   text-ink mb-2">
          Quote Request Submitted!
        </h3>
        <p className="text-muted mb-6 max-w-md mx-auto">
          Thank you for your interest. Your file and request details have been emailed to our team,
          and your estimate has also been sent to your inbox.
        </p>
        <div className="p-4 bg-sheet rounded-lg inline-block">
          <p className="text-sm text-muted">Reference Number</p>
          <p className="text-xl  text-live font-semibold">
            {referenceNumber || `VC-${Date.now().toString(36).toUpperCase()}`}
          </p>
        </div>
      </motion.div>
    )
  }

  return (
    <motion.form
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      onSubmit={handleSubmit}
      className="space-y-6"
    >
      <div className="flex items-center justify-between">
        <h3 className="text-xl   font-bold   text-ink">
          Submit Print Request
        </h3>
        <div className="text-right">
          <p className="text-sm text-muted">Estimated Total</p>
          <p className="text-xl  font-bold   text-live">{formatPrice(quote.totalCost)}</p>
        </div>
      </div>

      {/* Order Summary */}
      <div className="p-4 bg-ground rounded-lg text-sm">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div>
            <span className="text-faint">File</span>
            <p className="text-ink truncate">{fileName}</p>
          </div>
          <div>
            <span className="text-faint">Material</span>
            <p className="text-ink">{material.shortName} ({settings.color})</p>
          </div>
          <div>
            <span className="text-faint">Quantity</span>
            <p className="text-ink">{settings.quantity}</p>
          </div>
          <div>
            <span className="text-faint">Est. Time</span>
            <p className="text-ink">{formatPrintTime(quote.printTime)}</p>
          </div>
        </div>
      </div>

      {/* Contact Information */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-ink mb-2">
            <User className="w-4 h-4 inline mr-2" />
            Full Name *
          </label>
          <input
            type="text"
            value={formData.name}
            onChange={(e) => updateField('name', e.target.value)}
            className={`w-full px-4 py-3 bg-sheet border-2 rounded-lg text-ink placeholder-faint focus:outline-none transition-colors ${
              errors.name ? 'border-warn' : 'border-line focus:border-live'
            }`}
            placeholder="Your full name"
          />
          {errors.name && (
            <p className="text-warn text-sm mt-1">{errors.name}</p>
          )}
        </div>

        <div>
          <label className="block text-sm font-medium text-ink mb-2">
            <Mail className="w-4 h-4 inline mr-2" />
            Email Address *
          </label>
          <input
            type="email"
            value={formData.email}
            onChange={(e) => updateField('email', e.target.value)}
            className={`w-full px-4 py-3 bg-sheet border-2 rounded-lg text-ink placeholder-faint focus:outline-none transition-colors ${
              errors.email ? 'border-warn' : 'border-line focus:border-live'
            }`}
            placeholder="your@email.com"
          />
          {errors.email && (
            <p className="text-warn text-sm mt-1">{errors.email}</p>
          )}
        </div>

        <div>
          <label className="block text-sm font-medium text-ink mb-2">
            <Phone className="w-4 h-4 inline mr-2" />
            Phone Number *
          </label>
          <input
            type="tel"
            value={formData.phone}
            onChange={(e) => updateField('phone', e.target.value)}
            className={`w-full px-4 py-3 bg-sheet border-2 rounded-lg text-ink placeholder-faint focus:outline-none transition-colors ${
              errors.phone ? 'border-warn' : 'border-line focus:border-live'
            }`}
            placeholder="+234 xxx xxx xxxx"
          />
          {errors.phone && (
            <p className="text-warn text-sm mt-1">{errors.phone}</p>
          )}
        </div>

        <div>
          <label className="block text-sm font-medium text-ink mb-2">
            <MapPin className="w-4 h-4 inline mr-2" />
            Delivery Address
          </label>
          <input
            type="text"
            value={formData.address}
            onChange={(e) => updateField('address', e.target.value)}
            className="w-full px-4 py-3 bg-sheet border-2 border-line rounded-lg text-ink placeholder-faint focus:outline-none focus:border-live transition-colors"
            placeholder="Your address (optional)"
          />
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium text-ink mb-2">
          <MessageSquare className="w-4 h-4 inline mr-2" />
          Additional Notes
        </label>
        <textarea
          value={formData.notes}
          onChange={(e) => updateField('notes', e.target.value)}
          rows={3}
          className="w-full px-4 py-3 bg-sheet border-2 border-line rounded-lg text-ink placeholder-faint focus:outline-none focus:border-live transition-colors resize-none"
          placeholder="Any special requirements, preferred colors, or questions..."
        />
      </div>

      <div className="flex items-center gap-4">
        <motion.button
          type="submit"
          disabled={isSubmitting}
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          className="flex-1 flex items-center justify-center gap-2 px-6 py-4 bg-gold rounded-lg font-semibold text-live-ink hover:bg-gold-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" />
              Submitting...
            </>
          ) : (
            <>
              <Send className="w-5 h-5" />
              Submit Quote Request
            </>
          )}
        </motion.button>
      </div>

      {submitError && (
        <p className="text-warn text-sm text-center">{submitError}</p>
      )}

      <p className="text-faint text-xs text-center">
        By submitting this form, you agree to our terms of service. We'll contact you 
        within 24 hours to confirm your order and provide payment details.
      </p>
    </motion.form>
  )
}

export default OrderForm
