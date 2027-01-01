import { ModelFileError, parseModelBuffer, slicePlates, type SliceJob, type SupportedModelFormat } from '../utils/modelGeometry'

type Task = { format: SupportedModelFormat; file: File } | { slice: SliceJob }

const scope = self as unknown as {
  postMessage: (message: unknown, transfer?: Transferable[]) => void
  onmessage: ((event: MessageEvent<Task>) => void) | null
}

scope.onmessage = async ({ data }) => {
  // Tells the page the worker itself loaded, so a later failure is the file's.
  scope.postMessage({ type: 'started' })
  try {
    if ('slice' in data) {
      scope.postMessage({ type: 'done', result: slicePlates(data.slice) })
      return
    }
    const model = parseModelBuffer(data.format, await data.file.arrayBuffer())
    const transfer = model.meshes.flatMap((mesh) => [mesh.positions.buffer, mesh.indices.buffer] as ArrayBuffer[])
    scope.postMessage({ type: 'done', result: model }, transfer)
  } catch (error) {
    scope.postMessage({ type: 'failed', message: error instanceof ModelFileError ? error.message : null })
  }
}
