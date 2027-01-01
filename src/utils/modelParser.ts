import type { FileAnalysis } from '../types'
import type { ParsedModel, PlatePlan, SliceJob, SupportedModelFormat } from './modelGeometry'

export type { ModelPlate, ParsedModel, SupportedModelFormat } from './modelGeometry'

export const getFileExtension = (fileName: string): SupportedModelFormat | '' => {
  const extension = fileName.includes('.') ? fileName.split('.').pop()!.toLowerCase() : ''
  return extension === 'stl' || extension === 'obj' || extension === '3mf' ? extension : ''
}

export const isValidFileType = (file: File): boolean => Boolean(getFileExtension(file.name))

const TOO_COMPLEX = 'This model is too detailed for this device to open. Try simplifying the mesh, or send it to us on WhatsApp.'

type WorkerReply<Result> =
  | { type: 'started' }
  | { type: 'done'; result: Result }
  | { type: 'failed'; message: string | null }

// One short-lived worker per task, so its memory is freed as soon as it ends.
const runInWorker = <Result>(task: unknown, onPage: () => Promise<Result>, signal?: AbortSignal): Promise<Result> =>
  new Promise((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('../workers/modelParser.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      onPage().then(resolve, reject)
      return
    }

    let started = false
    worker.onmessage = ({ data }: MessageEvent<WorkerReply<Result>>) => {
      if (data.type === 'started') {
        started = true
        return
      }
      worker.terminate()
      if (data.type === 'done') resolve(data.result)
      else reject(new Error(data.message ?? TOO_COMPLEX))
    }
    worker.onerror = () => {
      worker.terminate()
      // Never started: the worker script could not load, so do it here instead.
      if (started) reject(new Error(TOO_COMPLEX))
      else onPage().then(resolve, reject)
    }
    signal?.addEventListener('abort', () => {
      worker.terminate()
      reject(new DOMException('No longer needed', 'AbortError'))
    })
    worker.postMessage(task)
  })

const cache = new WeakMap<File, Promise<ParsedModel>>()

/** Read a model file. The quote and the preview share one cached result. */
export const parseModel = (file: File): Promise<ParsedModel> => {
  const cached = cache.get(file)
  if (cached) return cached

  const format = getFileExtension(file.name)
  const result = format
    ? runInWorker({ format, file }, async () => {
        const { parseModelBuffer } = await import('./modelGeometry')
        return parseModelBuffer(format, await file.arrayBuffer())
      })
    : Promise.reject(new Error('Unsupported file type. Please upload STL, OBJ, or 3MF files.'))
  cache.set(file, result)
  result.catch(() => cache.delete(file))
  return result
}

export const analyzeModelFile = async (file: File): Promise<FileAnalysis> => (await parseModel(file)).analysis

const slice = (job: SliceJob, signal: AbortSignal): Promise<PlatePlan[]> =>
  runInWorker({ slice: job }, async () => (await import('./modelGeometry')).slicePlates(job), signal)

const sliced = new WeakMap<File, Map<string, PlatePlan[]>>()

/** How much plastic each build plate of a file takes with these settings. */
export const sliceModel = async (file: File, settings: SliceJob['settings'], signal: AbortSignal): Promise<PlatePlan[]> => {
  const key = `${settings.layerHeight}/${settings.walls}/${settings.scale}`
  const known = sliced.get(file) ?? new Map<string, PlatePlan[]>()
  sliced.set(file, known)
  const plans = known.get(key)
  if (plans) return plans

  const { meshes, plates } = await parseModel(file)
  const result = await slice({ meshes, plates: plates.map(({ parts }) => ({ parts })), settings }, signal)
  known.set(key, result)
  return result
}

/** The same for a solid block of which only the size is known, in mm. */
export const sliceBlock = (size: FileAnalysis['dimensions'], settings: SliceJob['settings'], signal: AbortSignal): Promise<PlatePlan[]> => {
  const positions = new Float32Array(24)
  for (let corner = 0; corner < 8; corner += 1) {
    positions[corner * 3] = corner & 1 ? size.x : 0
    positions[corner * 3 + 1] = corner & 2 ? size.y : 0
    positions[corner * 3 + 2] = corner & 4 ? size.z : 0
  }
  const indices = new Uint32Array([
    0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5
  ])
  const parts = [{ mesh: 0, transform: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0] }]
  return slice({ meshes: [{ positions, indices }], plates: [{ parts }], settings }, signal)
}
