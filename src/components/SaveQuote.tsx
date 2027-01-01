import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Download, Loader2, Printer, X } from 'lucide-react'
import { drawQuote, type QuoteSheet } from '../utils/quoteImage'

interface SaveQuoteProps {
  /** Asked for when the button is pressed, so the picture shows the model as it is now. */
  getSheet: () => Promise<QuoteSheet>
  disabled?: boolean
}

// On an iPhone only the share menu can put a picture into Photos.
const isIPhone = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

const fileNameOf = (item: string): string => {
  const name = item.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
  return `voltcraft-quote-${name.slice(0, 40) || 'print'}.png`
}

const SaveQuote = ({ getSheet, disabled }: SaveQuoteProps) => {
  const dialog = useRef<HTMLDialogElement>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [picture, setPicture] = useState<{ file: File; url: string } | null>(null)
  const [hasFailed, setHasFailed] = useState(false)

  useEffect(() => {
    if (!picture) return
    return () => URL.revokeObjectURL(picture.url)
  }, [picture])

  const open = async () => {
    setPicture(null)
    setHasFailed(false)
    setIsOpen(true)
    dialog.current?.showModal()
    try {
      const sheet = await getSheet()
      const blob = await drawQuote(sheet)
      const file = new File([blob], fileNameOf(sheet.item), { type: 'image/png' })
      setPicture({ file, url: URL.createObjectURL(file) })
    } catch {
      setHasFailed(true)
    }
  }

  const save = async () => {
    if (!picture) return
    if (isIPhone && navigator.canShare?.({ files: [picture.file] })) {
      try {
        await navigator.share({ files: [picture.file] })
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }
    const link = document.createElement('a')
    link.href = picture.url
    link.download = picture.file.name
    document.body.append(link)
    link.click()
    link.remove()
  }

  return (
    <>
      <button type="button" onClick={open} disabled={disabled} className="btn btn-soft w-full">
        <Download className="w-5 h-5" />
        Save or Print Quote
      </button>

      <dialog
        ref={dialog}
        onClose={() => setIsOpen(false)}
        onClick={(event) => event.target === dialog.current && dialog.current.close()}
        aria-label="Your quote"
        className="page w-[min(36rem,100vw)] max-w-none max-h-[100dvh] sm:max-h-[calc(100dvh-3rem)] p-0 backdrop:bg-black/60"
      >
        <div className="max-h-[100dvh] sm:max-h-[calc(100dvh-3rem)] flex flex-col">
          <div className="shrink-0 pl-4 sm:pl-6 pr-2 sm:pr-3 py-2 flex items-center justify-between">
            <h2 className="display-3">Your Quote</h2>
            <button
              type="button"
              aria-label="Close"
              onClick={() => dialog.current?.close()}
              className="w-12 h-12 flex items-center justify-center rounded-full hover:bg-raised"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
          <div className="min-h-0 overflow-y-auto bg-raised px-4 sm:px-6 py-4 sm:py-6">
            {picture ? (
              <img src={picture.url} alt="Your quote as it will be saved" className="block w-full h-auto" />
            ) : (
              <div className="aspect-[1080/1528] bg-ground flex items-center justify-center px-6 text-center" role="status">
                {hasFailed ? (
                  'The quote could not be drawn on this device. You can send it by email or WhatsApp instead.'
                ) : (
                  <Loader2 className="w-7 h-7 animate-spin text-muted" aria-label="Drawing your quote" />
                )}
              </div>
            )}
          </div>
          <div className="shrink-0 px-4 sm:px-6 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] flex gap-2">
            <button type="button" onClick={save} disabled={!picture} className="btn btn-main flex-1 !px-4">
              <Download className="w-5 h-5" />
              Save Image
            </button>
            {typeof window.print === 'function' && (
              <button type="button" onClick={() => window.print()} disabled={!picture} className="btn btn-soft flex-1 !px-4">
                <Printer className="w-5 h-5" />
                Print
              </button>
            )}
          </div>
        </div>
      </dialog>

      {/* The only thing on the paper while the quote is open. */}
      {isOpen && picture && createPortal(<img src={picture.url} alt="" className="print-only" />, document.body)}
    </>
  )
}

export default SaveQuote
