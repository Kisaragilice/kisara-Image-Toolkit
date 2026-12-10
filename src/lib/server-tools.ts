export type ServerCpuTool =
  | 'compress'
  | 'resize'
  | 'convert'
  | 'grayscale'
  | 'equalize'
  | 'denoise'
  | 'threshold'
  | 'sharpen'
  | 'background-removal'

export const SERVER_CPU_TOOLS: ServerCpuTool[] = [
  'compress',
  'resize',
  'convert',
  'grayscale',
  'equalize',
  'denoise',
  'threshold',
  'sharpen',
]

export const AI_UPSCALE_TOOL = 'ai-upscale'
export const BACKGROUND_REMOVAL_TOOL = 'background-removal'
// Both AI tools run on the GPU worker. Background removal uses NCNN Vulkan
// with a CPU fallback, so it no longer competes with CPU-queue jobs.
export const SERVER_GPU_TOOLS = [AI_UPSCALE_TOOL, BACKGROUND_REMOVAL_TOOL]
export const SERVER_TOOLS = new Set<string>([...SERVER_CPU_TOOLS, ...SERVER_GPU_TOOLS])

export function isServerTool(tool: string): boolean {
  return SERVER_TOOLS.has(tool)
}

export function isGpuTool(tool: string): boolean {
  return tool === AI_UPSCALE_TOOL || tool === BACKGROUND_REMOVAL_TOOL
}

/**
 * AI upscaling is expensive, so it only starts when the user explicitly asks.
 * Background removal auto-runs like the other server tools once a base render
 * is ready.
 */
export function requiresManualTrigger(tool: string): boolean {
  return tool === AI_UPSCALE_TOOL
}

export type ServerToolOptions = {
  equalizeClip: number
  denoiseStrength: number
  thresholdValue: number
  thresholdMethod: 'otsu' | 'binary' | 'adaptive'
  sharpenAmount: number
  sharpenRadius: number
  upscaleScale: 2 | 4
  upscaleModel: string
  upscaleTile: number
  upscaleFormat: 'png' | 'jpeg' | 'webp' | 'avif'
  upscaleQuality: number
  removalAlphaMatting: boolean
  removalQuality: number
}

export const defaultServerOptions: ServerToolOptions = {
  equalizeClip: 2,
  denoiseStrength: 10,
  thresholdValue: 128,
  thresholdMethod: 'otsu',
  sharpenAmount: 100,
  sharpenRadius: 1.5,
  upscaleScale: 2,
  upscaleModel: 'realesrgan-x4plus',
  upscaleTile: 256,
  upscaleFormat: 'png',
  upscaleQuality: 92,
  removalAlphaMatting: true,
  removalQuality: 92,
}

export type ServerOptionPayload = {
  format: 'png' | 'jpeg' | 'webp' | 'avif'
  quality: number
  width?: number
  height?: number
  keep_aspect?: boolean
  clip_limit?: number
  strength?: number
  threshold?: number
  threshold_method?: 'otsu' | 'binary' | 'adaptive'
  sharpen_amount?: number
  sharpen_radius?: number
  scale?: 2 | 4
  model?: string
  tile?: number
  alpha_matting?: boolean
}

function serverFormat(outputFormat: string): 'png' | 'jpeg' | 'webp' | 'avif' {
  if (outputFormat === 'original') return 'png'
  const value = outputFormat.replace('image/', '')
  return value === 'jpeg' || value === 'webp' || value === 'avif' ? value : 'png'
}

/**
 * Produce the browser-side base image for a server tool.
 *
 * Crop, rotation, flip and pixel adjustments remain in the browser. Server
 * tools receive a lossless PNG at the cropped source size, then apply resize,
 * conversion, filters or AI upscaling on the server.
 */
export function browserBaseSettings<T extends {
  crop: { width: number; height: number }
  backgroundRemoval: { enabled: boolean }
  outputFormat: string
  quality: number
}>(settings: T): T {
  const width = Math.max(1, Math.round(settings.crop.width))
  const height = Math.max(1, Math.round(settings.crop.height))
  return {
    ...settings,
    width,
    height,
    canvasWidth: width,
    canvasHeight: height,
    outputFormat: 'image/png',
    quality: 100,
    backgroundRemoval: { ...settings.backgroundRemoval, enabled: false },
  }
}

export function buildServerOptions(
  tool: string,
  settings: { outputFormat: string; quality: number; width: number; height: number; maintainAspectRatio: boolean },
  extras: ServerToolOptions,
): ServerOptionPayload {
  const format = serverFormat(settings.outputFormat)
  const base: ServerOptionPayload = { format, quality: settings.quality }

  switch (tool) {
    case 'compress':
    case 'convert':
      return base
    case 'resize':
      return {
        ...base,
        width: Math.max(1, Math.round(settings.width)),
        height: Math.max(1, Math.round(settings.height)),
        keep_aspect: settings.maintainAspectRatio,
      }
    case 'grayscale':
      return base
    case 'equalize':
      return { ...base, clip_limit: extras.equalizeClip }
    case 'denoise':
      return { ...base, strength: extras.denoiseStrength }
    case 'threshold':
      return {
        ...base,
        threshold: extras.thresholdValue,
        threshold_method: extras.thresholdMethod,
      }
    case 'sharpen':
      return {
        ...base,
        sharpen_amount: extras.sharpenAmount,
        sharpen_radius: extras.sharpenRadius,
      }
    case AI_UPSCALE_TOOL:
      return {
        format: extras.upscaleFormat,
        quality: extras.upscaleQuality,
        scale: extras.upscaleScale,
        model: extras.upscaleModel,
        tile: extras.upscaleTile,
      }
    case 'background-removal':
      return {
        format: settings.outputFormat === 'image/webp' ? 'webp' : 'png',
        quality: extras.removalQuality,
        alpha_matting: extras.removalAlphaMatting,
      }
    default:
      return base
  }
}

export function serverToolName(tool: string): string {
  return tool === AI_UPSCALE_TOOL ? 'ai-upscale' : tool
}
