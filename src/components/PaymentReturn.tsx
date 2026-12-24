import { useCallback, useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { CheckCircle, Loader2, AlertTriangle } from 'lucide-react'
import { buildApiUrl, fetchWithTimeout, getApiErrorMessage, isAbortTimeoutError, parseApiResponse } from '../utils/api'

export interface PaymentReturnInfo {
  provider: string
  reference: string
}

/**
 * Detects a payment provider redirect back to the site, e.g.
 * /quote?payment=paystack&reference=VCPS-... (Paystack also sends trxref).
 * Returns null when the current URL is a normal visit.
 */
export const getPaymentReturn = (): PaymentReturnInfo | null => {
  if (typeof window === 'undefined') return null
  const params = new URLSearchParams(window.location.search)
  const provider = params.get('payment')
  const reference = params.get('reference') || params.get('trxref')
  if (provider === 'paystack' && reference) {
    return { provider, reference }
  }
  return null
}

type Status = 'verifying' | 'success' | 'error'

interface Props {
  info: PaymentReturnInfo
  /** Where the customer ordered from. */
  backTo?: string
}

/**
 * Verifies a payment on redirect-return, at the page level, so it works even
 * on a fresh reload where the checkout form is no longer mounted. Previously
 * verification lived inside CheckoutForm, which only renders on the final
 * wizard step, so returning from Paystack left the order unconfirmed.
 */
const PaymentReturn = ({ info, backTo = '/quote' }: Props) => {
  const [status, setStatus] = useState<Status>('verifying')
  const [referenceNumber, setReferenceNumber] = useState<string>('')
  const [errorMessage, setErrorMessage] = useState<string>('')

  const verify = useCallback(async () => {
    setStatus('verifying')
    setErrorMessage('')

    try {
      const response = await fetchWithTimeout(
        buildApiUrl('/api/payments/paystack/verify'),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reference: info.reference })
        },
        30000
      )

      const { data, rawText } = await parseApiResponse(response)

      if (!response.ok) {
        throw new Error(
          getApiErrorMessage({ response, data, rawText, fallback: 'Unable to verify your payment right now.' })
        )
      }

      if (!data) {
        throw new Error('The server returned an unexpected response while verifying your payment.')
      }

      setReferenceNumber(String(data.referenceNumber || ''))
      setStatus('success')

      // Drop the ?payment=... params so a refresh does not re-verify.
      const cleanUrl = `${window.location.origin}${window.location.pathname}`
      window.history.replaceState({}, document.title, cleanUrl)
    } catch (error) {
      if (isAbortTimeoutError(error)) {
        setErrorMessage('Verification timed out. Your payment may still have gone through. Try again in a few seconds.')
      } else {
        setErrorMessage(error instanceof Error ? error.message : 'Unable to verify your payment right now.')
      }
      setStatus('error')
    }
  }, [info.reference])

  useEffect(() => {
    void verify()
  }, [verify])

  return (
    <section className="golden gold-top">
      <div className="wrap max-w-[760px] min-h-[62svh] py-14 lg:py-20 flex flex-col justify-center text-center">
        {status === 'verifying' && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="py-6">
            <Loader2 className="w-14 h-14 text-live animate-spin mx-auto mb-5" />
            <h2 className="display-2 mb-4">Confirming your payment…</h2>
            <p className="text-muted">
              Please wait, this only takes a moment. Do not close this tab.
            </p>
          </motion.div>
        )}

        {status === 'success' && (
          <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="py-4">
            <div className="w-20 h-20 rounded-full bg-sheet flex items-center justify-center mx-auto mb-6">
              <CheckCircle className="w-12 h-12 text-earth" />
            </div>
            <h2 className="display-2 mb-5">Payment received!</h2>
            <p className="text-lg text-muted max-w-md mx-auto mb-7">
              Your order is confirmed. A confirmation email is on its way with your order details.
            </p>
            {referenceNumber && (
              <div className="inline-block rounded-lg bg-sheet px-7 py-4 mb-6">
                <p className="text-sm text-faint">Order Reference</p>
                <p className="font-display text-3xl font-extrabold tabular-nums">{referenceNumber}</p>
              </div>
            )}
            <div>
              <a
                href={backTo}
                className="btn btn-main"
              >
                Start a new order
              </a>
            </div>
          </motion.div>
        )}

        {status === 'error' && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="py-4">
            <div className="w-20 h-20 rounded-full bg-sheet flex items-center justify-center mx-auto mb-6">
              <AlertTriangle className="w-11 h-11 text-live" />
            </div>
            <h2 className="display-2 mb-5">We couldn&apos;t confirm the payment</h2>
            <p className="text-muted max-w-md mx-auto mb-2">{errorMessage}</p>
            <p className="text-faint text-sm max-w-md mx-auto mb-6">
              If you were charged, keep this reference and contact us:{' '}
              <span className="font-semibold text-ink break-all">{info.reference}</span>
            </p>
            <div className="flex items-center justify-center gap-3 flex-wrap">
              <button
                onClick={() => void verify()}
                className="btn btn-main"
              >
                Try again
              </button>
              <a
                href={backTo}
                className="btn btn-soft"
              >
                Go back
              </a>
            </div>
          </motion.div>
        )}
      </div>
    </section>
  )
}

export default PaymentReturn
