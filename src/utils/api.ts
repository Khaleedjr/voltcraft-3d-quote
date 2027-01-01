const getDefaultApiBaseUrl = (): string => {
  if (typeof window === 'undefined') {
    return ''
  }

  const host = window.location.hostname
  if (host === 'localhost' || host === '127.0.0.1') {
    return 'http://localhost:3001'
  }

  return ''
}

const rawApiBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim() || getDefaultApiBaseUrl()
const normalizedApiBaseUrl = rawApiBaseUrl.replace(/\/$/, '')

export const buildApiUrl = (path: string): string => {
  if (!path.startsWith('/')) {
    throw new Error('API path must start with "/".')
  }

  return normalizedApiBaseUrl ? `${normalizedApiBaseUrl}${path}` : path
}

export interface ParsedApiResponse {
  data: Record<string, unknown> | null
  rawText: string
}

export const parseApiResponse = async (response: Response): Promise<ParsedApiResponse> => {
  const rawText = await response.text()

  if (!rawText) {
    return { data: null, rawText: '' }
  }

  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>
    return { data: parsed, rawText }
  } catch {
    return { data: null, rawText }
  }
}

export const getApiErrorMessage = ({
  response,
  data,
  rawText,
  fallback
}: {
  response: Response
  data: Record<string, unknown> | null
  rawText: string
  fallback: string
}): string => {
  const apiError = data?.error
  if (typeof apiError === 'string' && apiError.trim()) {
    return apiError
  }

  const apiMessage = data?.message
  if (typeof apiMessage === 'string' && apiMessage.trim()) {
    return apiMessage
  }

  const responseLooksLikeHtml = rawText.trim().startsWith('<')
  if (responseLooksLikeHtml) {
    return 'The API returned HTML instead of JSON. Check VITE_API_BASE_URL and ensure the backend API is running.'
  }

  if (response.status === 404) {
    return `API endpoint not found (404) at ${response.url}. Check VITE_API_BASE_URL and backend deployment routes.`
  }

  if (!response.ok) {
    return `Request failed (${response.status}). Please try again.`
  }

  return fallback
}

export const fetchWithTimeout = async (
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 30000
): Promise<Response> => {
  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs)

  try {
    return await fetch(input, {
      ...init,
      signal: controller.signal
    })
  } finally {
    window.clearTimeout(timeoutId)
  }
}

const PATIENCE_MS = 90000

/**
 * Sends a form that may carry model files. On a slow connection a few megabytes take minutes,
 * so there is no limit on the whole: it only gives up when nothing has moved for a while.
 */
export const sendForm = (url: string, form: FormData | Blob): Promise<Response> =>
  new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    let timer = 0
    const keepWaiting = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => request.abort(), PATIENCE_MS)
    }

    request.upload.onprogress = keepWaiting
    request.onload = () => resolve(new Response(request.responseText || null, { status: request.status }))
    request.onerror = () => reject(new Error('The connection dropped. Please check your internet and try again.'))
    request.onabort = () => reject(new DOMException('Timed out', 'AbortError'))
    request.onloadend = () => window.clearTimeout(timer)

    request.open('POST', url)
    request.send(form)
    keepWaiting()
  })

/** Puts the picture of a quote online, so an email can show it, and gives its name there. */
export const sendPicture = async (picture: Blob): Promise<string | null> => {
  const response = await sendForm('/api/quote-pictures', picture)
  const { data } = await parseApiResponse(response)
  return response.ok && typeof data?.name === 'string' ? data.name : null
}

/** The server sleeps when nobody uses it and needs up to a minute to get up, so call it before it is needed. */
export const wakeServer = (): void => {
  void fetch(buildApiUrl('/api/health')).catch(() => {})
}

export const isAbortTimeoutError = (error: unknown): boolean => {
  return error instanceof DOMException && error.name === 'AbortError'
}
