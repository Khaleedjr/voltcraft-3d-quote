let webgl: boolean | undefined
/** False when the browser or device can't draw 3D, so a page can show something else. */
export const canDraw3D = (): boolean => {
  if (webgl === undefined) {
    const context =
      document.createElement('canvas').getContext('webgl2') ?? document.createElement('canvas').getContext('webgl')
    webgl = context !== null
    context?.getExtension('WEBGL_lose_context')?.loseContext()
  }
  return webgl
}

export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
