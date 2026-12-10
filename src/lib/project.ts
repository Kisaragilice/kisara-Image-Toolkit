import JSZip from 'jszip'
import type { ImageSettings } from './image-processing'

export const KISARA_PROJECT_FORMAT = 'kisara-image-toolkit-project'
export const KISARA_PROJECT_VERSION = 1

export type ProjectImage = {
  file: Blob
  name: string
  type: string
  lastModified: number
  width: number
  height: number
}

export type KisaraProject = {
  projectName: string
  activeImageIndex: number
  activeTool: string
  exportName: string
  settings: ImageSettings
  images: File[]
}

type ProjectManifest = {
  format: typeof KISARA_PROJECT_FORMAT
  version: typeof KISARA_PROJECT_VERSION
  projectName: string
  activeImageIndex: number
  activeTool: string
  exportName: string
  settings: ImageSettings
  images: Array<{
    path: string
    name: string
    type: string
    lastModified: number
    width: number
    height: number
  }>
}

export async function createKisaraProject(
  images: ProjectImage[],
  state: Omit<KisaraProject, 'images'>,
): Promise<Blob> {
  const zip = new JSZip()
  const manifest: ProjectManifest = {
    format: KISARA_PROJECT_FORMAT,
    version: KISARA_PROJECT_VERSION,
    projectName: state.projectName,
    activeImageIndex: state.activeImageIndex,
    activeTool: state.activeTool,
    exportName: state.exportName,
    settings: state.settings,
    images: images.map((image, index) => ({
      path: `images/${index}`,
      name: image.name,
      type: image.type,
      lastModified: image.lastModified,
      width: image.width,
      height: image.height,
    })),
  }

  zip.file('manifest.json', JSON.stringify(manifest, null, 2))
  const imageData = await Promise.all(images.map((image) => image.file.arrayBuffer()))
  imageData.forEach((data, index) => zip.file(`images/${index}`, data))
  return zip.generateAsync({ type: 'blob', compression: 'STORE' })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isImageSettings(value: unknown): value is ImageSettings {
  if (!isRecord(value)) return false
  const adjustmentKeys = ['brightness', 'contrast', 'saturation', 'exposure', 'blur', 'sharpen', 'hue', 'temperature', 'grayscale', 'sepia', 'invert', 'pixelate', 'vignette']
  const adjustments = value.adjustments
  const crop = value.crop
  const backgroundRemoval = value.backgroundRemoval
  return typeof value.width === 'number'
    && typeof value.height === 'number'
    && typeof value.maintainAspectRatio === 'boolean'
    && typeof value.quality === 'number'
    && ['original', 'image/png', 'image/jpeg', 'image/webp', 'image/avif'].includes(value.outputFormat as string)
    && isRecord(crop)
    && ['x', 'y', 'width', 'height'].every((key) => typeof crop[key] === 'number')
    && typeof value.rotation === 'number'
    && [0, 90, 180, 270].includes(value.rotation)
    && typeof value.flipX === 'boolean'
    && typeof value.flipY === 'boolean'
    && typeof value.canvasWidth === 'number'
    && typeof value.canvasHeight === 'number'
    && typeof value.backgroundColor === 'string'
    && isRecord(adjustments)
    && adjustmentKeys.every((key) => typeof adjustments[key] === 'number')
    && isRecord(backgroundRemoval)
    && typeof backgroundRemoval.enabled === 'boolean'
    && (backgroundRemoval.mode === 'local' || backgroundRemoval.mode === 'ml')
    && typeof backgroundRemoval.threshold === 'number'
    && typeof backgroundRemoval.softness === 'number'
}

function isManifest(value: unknown): value is ProjectManifest {
  if (!isRecord(value)) return false
  return value.format === KISARA_PROJECT_FORMAT
    && value.version === KISARA_PROJECT_VERSION
    && typeof value.projectName === 'string'
    && typeof value.activeImageIndex === 'number'
    && typeof value.activeTool === 'string'
    && typeof value.exportName === 'string'
    && isImageSettings(value.settings)
    && Array.isArray(value.images)
    && value.images.length > 0
    && value.images.every((image) => isRecord(image)
      && typeof image.path === 'string'
      && typeof image.name === 'string'
      && typeof image.type === 'string'
      && typeof image.lastModified === 'number'
      && typeof image.width === 'number'
      && typeof image.height === 'number')
}

export async function openKisaraProject(file: Blob): Promise<KisaraProject> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  const manifestFile = zip.file('manifest.json')
  if (!manifestFile) throw new Error('The project manifest is missing.')

  const parsed: unknown = JSON.parse(await manifestFile.async('string'))
  if (!isManifest(parsed)) throw new Error('This is not a valid Kisara project.')

  const images = await Promise.all(parsed.images.map(async (image) => {
    const imageFile = zip.file(image.path)
    if (!imageFile) throw new Error(`The project image "${image.name}" is missing.`)
    const blob = await imageFile.async('blob')
    return new File([blob], image.name, { type: image.type, lastModified: image.lastModified })
  }))

  return {
    projectName: parsed.projectName,
    activeImageIndex: Math.max(0, Math.min(images.length - 1, Math.floor(parsed.activeImageIndex))),
    activeTool: parsed.activeTool,
    exportName: parsed.exportName,
    settings: parsed.settings,
    images,
  }
}
