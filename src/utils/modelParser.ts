import type { FileAnalysis } from '../types'
import type { ParsedModel, SupportedModelFormat } from './modelGeometry'

export type { ModelPlate, ParsedModel, SupportedModelFormat } from './modelGeometry'

export const getFileExtension = (fileName: string): SupportedModelFormat | '' => {
  const extension = fileName.includes('.') ? fileName.split('.').pop()!.toLowerCase() : ''
  return extension === 'stl' || extension === 'obj' || extension === '3mf' ? extension : ''
}

export const isValidFileType = (file: File): boolean => Boolean(getFileExtension(file.name))

const TOO_COMPLEX = 'This model is too detailed for this device to open. Try simplifying the mesh, or send it to us on WhatsApp.'

type WorkerReply =
  | { type: 'started' }
  | { type: 'done'; model: ParsedModel }
  | { type: 'failed'; message: string | null }

const parseOnPage = async (format: SupportedModelFormat, file: File): Promise<ParsedModel> => {
  const { parseModelBuffer } = await import('./modelGeometry')
  return parseModelBuffer(format, await file.arrayBuffer())
}

// One short-lived worker per file, so its memory is freed as soon as it ends.
const parseInWorker = (format: SupportedModelFormat, file: File): Promise<ParsedModel> =>
  new Promise((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('../workers/modelParser.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      parseOnPage(format, file).then(resolve, reject)
      return
    }

    let started = false
    worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      if (data.type === 'started') {
        started = true
        return
      }
      worker.terminate()
      if (data.type === 'done') resolve(data.model)
      else reject(new Error(data.message ?? TOO_COMPLEX))
    }
    worker.onerror = () => {
      worker.terminate()
      // Never started: the worker script could not load, so parse here instead.
      if (started) reject(new Error(TOO_COMPLEX))
      else parseOnPage(format, file).then(resolve, reject)
    }
    worker.postMessage({ format, file })
  })

const cache = new WeakMap<File, Promise<ParsedModel>>()

/** Read a model file. The quote and the preview share one cached result. */
export const parseModel = (file: File): Promise<ParsedModel> => {
  const cached = cache.get(file)
  if (cached) return cached

  const format = getFileExtension(file.name)
  const result = format
    ? parseInWorker(format, file)
    : Promise.reject(new Error('Unsupported file type. Please upload STL, OBJ, or 3MF files.'))
  cache.set(file, result)
  result.catch(() => cache.delete(file))
  return result
}

export const analyzeModelFile = async (file: File): Promise<FileAnalysis> => (await parseModel(file)).analysis
