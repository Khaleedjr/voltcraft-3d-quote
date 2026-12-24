import { useEffect, useState } from 'react'
import { nameModel } from '../data/names'
import { buildSign, loadReadySign, type SignGeometry } from './signGeometry'

export interface SignRequest {
  english: string
  /** Empty when the spelling is not known yet; the sign is then shown without it. */
  arabic: string
  /** Set when this name has a finished design. */
  readySlug?: string
}

/** Loads or draws a sign. The previous one stays until the next is ready. */
export const useSign = ({ english, arabic, readySlug }: SignRequest, delay = 0) => {
  const [sign, setSign] = useState<SignGeometry | null>(null)
  const [state, setState] = useState<'loading' | 'done' | 'failed'>('loading')

  useEffect(() => {
    if (!english) {
      setSign(null)
      setState('done')
      return
    }
    let cancelled = false
    setState('loading')
    const timer = setTimeout(() => {
      const design = readySlug ? loadReadySign(nameModel(readySlug)) : buildSign(english, arabic)
      design.then(
        (result) => {
          if (cancelled) return
          setSign(result)
          setState('done')
        },
        (error) => {
          console.error('Name sign preview failed', error)
          if (cancelled) return
          setSign(null)
          setState('failed')
        }
      )
    }, delay)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [english, arabic, readySlug, delay])

  useEffect(
    () => () => {
      sign?.body.dispose()
      sign?.letters.dispose()
    },
    [sign]
  )

  return { sign, state }
}
