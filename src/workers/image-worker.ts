import { applyAdvancedAdjustments, applyBackgroundRemoval, getCanvasDimensions, type ImageSettings } from '../lib/image-processing'

type WorkerRequest = { file: Blob; sourceType: string; settings: ImageSettings }
type WorkerResponse = { type: 'success'; blob: Blob } | { type: 'error'; message: string }

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null
  postMessage: (message: WorkerResponse) => void
}

workerScope.onmessage = async ({ data }) => {
  try {
    const bitmap = await createImageBitmap(data.file)
    const dimensions = getCanvasDimensions(data.settings)
    const canvas = new OffscreenCanvas(dimensions.width, dimensions.height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('This browser cannot create a canvas in a worker.')

    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    if (data.settings.backgroundColor !== 'transparent') {
      context.fillStyle = data.settings.backgroundColor
      context.fillRect(0, 0, canvas.width, canvas.height)
    }
    const { brightness, contrast, saturation, exposure, blur, hue, grayscale, sepia, invert } = data.settings.adjustments
    context.filter = `brightness(${Math.max(0, 1 + brightness / 100) * Math.pow(2, exposure / 100)}) contrast(${Math.max(0, 1 + contrast / 100)}) saturate(${Math.max(0, 1 + saturation / 100)}) hue-rotate(${hue}deg) grayscale(${grayscale}%) sepia(${sepia}%) invert(${invert}%) blur(${blur}px)`
    context.translate(canvas.width / 2, canvas.height / 2)
    context.rotate(data.settings.rotation * Math.PI / 180)
    context.scale(data.settings.flipX ? -1 : 1, data.settings.flipY ? -1 : 1)
    context.drawImage(bitmap, data.settings.crop.x, data.settings.crop.y, data.settings.crop.width, data.settings.crop.height, -data.settings.width / 2, -data.settings.height / 2, data.settings.width, data.settings.height)
    bitmap.close()
    context.filter = 'none'
    if (data.settings.backgroundRemoval.enabled && data.settings.backgroundRemoval.mode === 'local') applyBackgroundRemoval(context, canvas.width, canvas.height, data.settings.backgroundRemoval.threshold, data.settings.backgroundRemoval.softness)
    applyAdvancedAdjustments(context, canvas.width, canvas.height, data.settings.adjustments)

    const mimeType = data.settings.outputFormat === 'original' ? data.sourceType : data.settings.outputFormat
    const qualityFormats = ['image/jpeg', 'image/webp', 'image/avif']
    const blob = await canvas.convertToBlob({ type: mimeType, quality: qualityFormats.includes(data.settings.outputFormat) ? data.settings.quality / 100 : undefined })
    workerScope.postMessage({ type: 'success', blob })
  } catch (reason: unknown) {
    workerScope.postMessage({ type: 'error', message: reason instanceof Error ? reason.message : 'This image could not be processed in a worker.' })
  }
}
