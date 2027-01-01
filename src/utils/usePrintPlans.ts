import { useEffect, useState } from 'react'
import type { FileAnalysis } from '../types'
import { sliceBlock, sliceModel } from './modelParser'
import type { PlatePlan } from './modelGeometry'

interface Piece {
  file: File | null // null for a block of which only the size is known
  size: FileAnalysis['dimensions'] // mm, at 100%
  scale: number
}

interface Found {
  request: string
  pieces: string
  plans: Array<PlatePlan[] | null>
}

// Far bigger than the printer: the price is a rough one until it is scaled down.
const MOST_MM = 320

const fileNumbers = new WeakMap<File, number>()
let filesSeen = 0
const numberOf = (file: File): number => {
  if (!fileNumbers.has(file)) fileNumbers.set(file, (filesSeen += 1))
  return fileNumbers.get(file)!
}

/**
 * How much plastic every piece takes, worked out again when the layer height, the walls or the size
 * change. `plans` is null until the first answer. A piece that could not be worked out is null in it.
 * Without a layer height or walls, each piece is printed as its file says.
 */
export const usePrintPlans = (pieces: Piece[], layerHeight?: number, walls?: number) => {
  const [found, setFound] = useState<Found | null>(null)
  const names = pieces.map(({ file, size }) => (file ? numberOf(file) : `${size.x}x${size.y}x${size.z}`)).join()
  const request = `${names} ${pieces.map(({ scale }) => scale).join()} ${layerHeight} ${walls}`

  useEffect(() => {
    if (pieces.length === 0) return
    const stop = new AbortController()
    const measure = async () => {
      const plans: Found['plans'] = []
      // One at a time, to spare the memory of a phone.
      for (const { file, size, scale } of pieces) {
        const settings = { layerHeight, walls, scale }
        const isTooBig = Math.max(size.x, size.y, size.z) * scale > MOST_MM
        try {
          plans.push(
            isTooBig ? null : await (file ? sliceModel(file, settings, stop.signal) : sliceBlock(size, settings, stop.signal))
          )
        } catch {
          plans.push(null)
        }
        if (stop.signal.aborted) return
      }
      setFound({ request, pieces: names, plans })
    }
    // Wait until a slider that is being dragged comes to rest.
    const timer = setTimeout(measure, 150)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
    // `request` holds everything that matters in `pieces`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request])

  return {
    plans: found?.pieces === names ? found.plans : null,
    isMeasuring: pieces.length > 0 && found?.request !== request
  }
}
