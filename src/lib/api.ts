/** Browser client for the Kisara FastAPI job API. */

const rawBase = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api'
export const API_BASE = rawBase.replace(/\/+$/, '')

export type JobStatus = 'queued' | 'processing' | 'success' | 'error' | 'cancelled'

export type JobResult = {
  width: number
  height: number
  format: string
  filename: string
  mime: string
  engine: string
  model?: string
  device?: string
  elapsed_ms?: number
}

export type ServerJobState = {
  job_id: string
  status: JobStatus | string
  tool?: string | null
  progress: number
  stage?: string | null
  error?: string | null
  created_at?: string | null
  result?: JobResult | null
  download_url?: string | null
}

export type UpscalerStatus = {
  available: boolean
  binary_available: boolean
  binary: string
  models_dir: string
  models: string[]
  gpu_available: boolean
  devices: Array<{ index: number; name: string; type: string }>
  device_mode: string
  cpu_fallback: boolean
  max_input_pixels: number
  max_input_side: number
}

export type Health = {
  status: string
  version: string
  redis: boolean
  queues: Record<string, number>
  upscaler: UpscalerStatus
  removal?: {
    available: boolean
    engine: string
    model: string
    device: string
    providers: string[]
    model_dir?: string
  }
  limits: {
    max_upload_bytes: number
    max_image_pixels: number
    max_image_side: number
    job_ttl_seconds: number
    cpu_tools: string[]
    gpu_tools: string[]
  }
}

export type JobCreated = {
  job_id: string
  status: JobStatus
  tool: string
  queue: string
  poll_url: string
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path
  if (path.startsWith('/api/')) {
    if (API_BASE === '/api') return path
    return `${API_BASE}${path.slice(4)}`
  }
  if (path.startsWith('/')) return path
  return `${API_BASE}/${path}`
}

async function readError(response: Response): Promise<string> {
  try {
    const data = await response.json() as { detail?: unknown }
    if (typeof data.detail === 'string') return data.detail
    if (Array.isArray(data.detail)) {
      return data.detail
        .map((entry) => {
          if (entry && typeof entry === 'object' && 'msg' in entry) return String((entry as { msg: unknown }).msg)
          return String(entry)
        })
        .join(', ')
    }
    if (data.detail) return JSON.stringify(data.detail)
  } catch {
    // Fall through to status text.
  }
  return response.statusText || `Server error (${response.status})`
}

export async function fetchHealth(signal?: AbortSignal): Promise<Health> {
  const response = await fetch(resolveApiUrl('/api/health'), { signal, cache: 'no-store' })
  if (!response.ok) throw new Error(await readError(response))
  return response.json() as Promise<Health>
}

export async function createServerJob(
  file: Blob,
  filename: string,
  tool: string,
  options: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<JobCreated> {
  const form = new FormData()
  form.append('file', file, filename)
  form.append('tool', tool)
  form.append('options', JSON.stringify(options))
  const response = await fetch(resolveApiUrl('/api/jobs'), {
    method: 'POST',
    body: form,
    signal,
  })
  if (!response.ok) throw new Error(await readError(response))
  return response.json() as Promise<JobCreated>
}

export async function fetchJob(jobId: string, signal?: AbortSignal): Promise<ServerJobState> {
  const response = await fetch(resolveApiUrl(`/api/jobs/${encodeURIComponent(jobId)}`), {
    signal,
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(await readError(response))
  return response.json() as Promise<ServerJobState>
}

function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Cancelled', 'AbortError'))
      return
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    function onAbort() {
      window.clearTimeout(timer)
      reject(new DOMException('Cancelled', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export async function waitForJob(
  jobId: string,
  options: { signal?: AbortSignal; onUpdate?: (state: ServerJobState) => void; intervalMs?: number },
): Promise<ServerJobState> {
  const interval = options.intervalMs ?? 800
  for (;;) {
    const state = await fetchJob(jobId, options.signal)
    options.onUpdate?.(state)
    if (state.status === 'success') return state
    if (state.status === 'error' || state.status === 'cancelled') {
      throw new Error(state.error || (state.status === 'cancelled' ? 'Processing was cancelled.' : 'Processing failed.'))
    }
    await abortableDelay(interval, options.signal)
  }
}

export async function downloadJobResult(downloadUrl: string, signal?: AbortSignal): Promise<Blob> {
  const response = await fetch(resolveApiUrl(downloadUrl), { signal, cache: 'no-store' })
  if (!response.ok) throw new Error(await readError(response))
  const contentType = (response.headers.get('content-type') || '').toLowerCase()
  if (contentType.includes('text/html') || contentType.startsWith('application/json')) {
    throw new Error('The server returned an error page instead of an image. Refresh and run the job again.')
  }
  const blob = await response.blob()
  if (blob.size === 0) {
    throw new Error('The server returned an empty image. Please run the job again.')
  }
  const type = blob.type || contentType
  if (type && !type.startsWith('image/')) {
    throw new Error(`The server returned an unexpected file type (${type || 'unknown'}).`)
  }
  return blob
}

/** Reject empty or undecodable blobs before they reach the preview/exporter. */
export async function assertDecodableImage(blob: Blob): Promise<void> {
  if (!blob.size) throw new Error('The result image is empty.')
  let bitmap: ImageBitmap | null = null
  try {
    bitmap = await createImageBitmap(blob)
    if (!bitmap.width || !bitmap.height) throw new Error('zero dimensions')
  } catch {
    throw new Error('The result image could not be decoded. Please run the job again.')
  } finally {
    bitmap?.close()
  }
}

export async function cancelServerJob(jobId: string): Promise<void> {
  try {
    await fetch(resolveApiUrl(`/api/jobs/${encodeURIComponent(jobId)}`), {
      method: 'DELETE',
      cache: 'no-store',
      keepalive: true,
    })
  } catch {
    // Best effort. The worker also uses a short result TTL.
  }
}
