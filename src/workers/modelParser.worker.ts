import { ModelFileError, parseModelBuffer, type SupportedModelFormat } from '../utils/modelGeometry'

const scope = self as unknown as {
  postMessage: (message: unknown, transfer?: Transferable[]) => void
  onmessage: ((event: MessageEvent<{ format: SupportedModelFormat; file: File }>) => void) | null
}

scope.onmessage = async ({ data }) => {
  // Tells the page the worker itself loaded, so a later failure is the file's.
  scope.postMessage({ type: 'started' })
  try {
    const model = parseModelBuffer(data.format, await data.file.arrayBuffer())
    const transfer = model.meshes.flatMap((mesh) => [mesh.positions.buffer, mesh.indices.buffer] as ArrayBuffer[])
    scope.postMessage({ type: 'done', model }, transfer)
  } catch (error) {
    scope.postMessage({ type: 'failed', message: error instanceof ModelFileError ? error.message : null })
  }
}
