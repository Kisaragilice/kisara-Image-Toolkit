import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent, type PointerEvent, type ReactNode, type RefObject } from 'react'
import JSZip from 'jszip'
import {
  ACCEPTED_TYPES,
  extensionForType,
  formatBytes,
  isSupportedImage,
  loadImage,
  MAX_FILE_SIZE,
} from './lib/files'
import {
  getCanvasDimensions,
  getOutputMimeType,
  getSavingsPercent,
  renderImage,
  supportsQuality,
  type Adjustments,
  type BackgroundRemoval,
  type CropRect,
  type ImageSettings,
  type OutputFormat,
  type Rotation,
} from './lib/image-processing'
import { analyzeImage, type ImageAnalysis, sampleImageColor } from './lib/image-analysis'
import { pngToIco, pngsToIco } from './lib/ico'
import { renderImageInWorker } from './lib/worker-processing'
import { ML_MODEL_SIZE_LABEL, removeBackgroundWithModel } from './lib/ml-background-removal'
import { createKisaraProject, openKisaraProject } from './lib/project'
import { getSmartOptimizeSettings } from './lib/smart-optimize'
import { useI18n } from './lib/i18n'
import {
  cancelServerJob,
  createServerJob,
  downloadJobResult,
  fetchHealth,
  waitForJob,
  assertDecodableImage,
  type Health,
  type ServerJobState,
} from './lib/api'
import {
  browserBaseSettings,
  buildServerOptions,
  defaultServerOptions,
  isGpuTool,
  isServerTool,
  requiresManualTrigger,
  type ServerToolOptions,
} from './lib/server-tools'
import { isToolEnabled, isToolSectionEnabled } from './lib/features'

type IconName =
  | 'arrow'
  | 'check'
  | 'chart'
  | 'chevron'
  | 'code'
  | 'close'
  | 'compare'
  | 'download'
  | 'expand'
  | 'file'
  | 'folder'
  | 'grid'
  | 'globe'
  | 'github'
  | 'image'
  | 'instagram'
  | 'layers'
  | 'lock'
  | 'minus'
  | 'plus'
  | 'palette'
  | 'refresh'
  | 'shield'
  | 'spark'
  | 'sun'
  | 'upload'
  | 'wand'
  | 'twitter'
  | 'youtube'
  | 'discord'
  | 'cpu'
  | 'gpu'
  | 'moon'

type Tool = { id: string; label: string; icon: IconName; section: string }
type UploadedImage = {
  id: string
  file: File
  url: string
  width: number
  height: number
}
type BatchStatus = 'queued' | 'processing' | 'success' | 'failed' | 'cancelled'
type BatchItem = { id: string; name: string; status: BatchStatus; error?: string; detail?: string }
type CropHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
type ServerPhase = 'idle' | 'queued' | 'processing' | 'success' | 'error' | 'cancelled'
type ServerResult = {
  blob: Blob
  url: string
  jobId: string
  width: number
  height: number
  mime: string
  filename: string
  engine?: string
  device?: string
  elapsedMs?: number
}

const tools: Tool[] = [
  { id: 'compress', label: 'Compress', icon: 'spark', section: 'Core' },
  { id: 'resize', label: 'Resize', icon: 'expand', section: 'Core' },
  { id: 'canvas', label: 'Canvas resize', icon: 'grid', section: 'Core' },
  { id: 'convert', label: 'Convert', icon: 'refresh', section: 'Core' },
  { id: 'crop', label: 'Crop', icon: 'grid', section: 'Core' },
  { id: 'rotate', label: 'Rotate & flip', icon: 'refresh', section: 'Edit' },
  { id: 'adjust', label: 'Adjust', icon: 'sun', section: 'Edit' },
  { id: 'grayscale', label: 'Grayscale', icon: 'image', section: 'Server CPU' },
  { id: 'equalize', label: 'Histogram equalize', icon: 'chart', section: 'Server CPU' },
  { id: 'denoise', label: 'Denoise', icon: 'shield', section: 'Server CPU' },
  { id: 'threshold', label: 'Threshold', icon: 'compare', section: 'Server CPU' },
  { id: 'sharpen', label: 'Sharpen', icon: 'spark', section: 'Server CPU' },
  { id: 'metadata', label: 'Metadata / EXIF', icon: 'lock', section: 'Advanced' },
  { id: 'base64', label: 'Image → Base64', icon: 'code', section: 'Advanced' },
  { id: 'base64-image', label: 'Base64 → Image', icon: 'image', section: 'Advanced' },
  { id: 'color-picker', label: 'Color picker', icon: 'palette', section: 'Advanced' },
  { id: 'comparison', label: 'Image comparison', icon: 'compare', section: 'Advanced' },
  { id: 'colors', label: 'Dominant colors', icon: 'layers', section: 'Advanced' },
  { id: 'histogram', label: 'Histogram', icon: 'chart', section: 'Advanced' },
  { id: 'palette', label: 'Palette extraction', icon: 'palette', section: 'Advanced' },
  { id: 'svg-rasterize', label: 'SVG rasterize', icon: 'code', section: 'Advanced' },
  { id: 'ico', label: 'ICO generation', icon: 'image', section: 'Advanced' },
  { id: 'favicon', label: 'Favicon generator', icon: 'spark', section: 'Advanced' },
  { id: 'youtube', label: 'YouTube thumbnail', icon: 'youtube', section: 'Social / Web' },
  { id: 'instagram-post', label: 'Instagram post', icon: 'instagram', section: 'Social / Web' },
  { id: 'instagram-story', label: 'Instagram story', icon: 'instagram', section: 'Social / Web' },
  { id: 'x-image', label: 'X/Twitter image', icon: 'twitter', section: 'Social / Web' },
  { id: 'discord', label: 'Discord icon', icon: 'discord', section: 'Social / Web' },
  { id: 'github-preview', label: 'GitHub social preview', icon: 'github', section: 'Social / Web' },
  { id: 'og-image', label: 'Open Graph image', icon: 'globe', section: 'Social / Web' },
  { id: 'ai-upscale', label: 'AI Upscaler', icon: 'gpu', section: 'AI' },
  { id: 'background-removal', label: 'AI Background Remover', icon: 'wand', section: 'AI' },
  { id: 'remove-background', label: 'Remove background', icon: 'wand', section: 'AI' },
  { id: 'export', label: 'Export', icon: 'download', section: 'Export' },
]

const MIN_ZOOM = 1
const MAX_ZOOM = 8
const ZOOM_STEP = 1.25

const sectionMeta: Record<string, { icon: IconName; description: string }> = {
  Core: { icon: 'expand', description: 'prepareFiles' },
  Edit: { icon: 'sun', description: 'tunePixels' },
  'Server CPU': { icon: 'cpu', description: 'serverCpuTools' },
  Advanced: { icon: 'layers', description: 'inspectConvert' },
  'Social / Web': { icon: 'globe', description: 'publishSizes' },
  AI: { icon: 'gpu', description: 'gpuTools' },
  Export: { icon: 'download', description: 'saveResult' },
}

const outputFormats: Array<{ value: OutputFormat; label: string }> = [
  { value: 'original', label: 'Original' },
  { value: 'image/jpeg', label: 'JPG' },
  { value: 'image/png', label: 'PNG' },
  { value: 'image/webp', label: 'WebP' },
  { value: 'image/avif', label: 'AVIF' },
]

function initialSettings(image: UploadedImage): ImageSettings {
  return {
    width: image.width,
    height: image.height,
    maintainAspectRatio: true,
    quality: 82,
    outputFormat: 'image/webp',
    crop: { x: 0, y: 0, width: image.width, height: image.height },
    rotation: 0,
    flipX: false,
    flipY: false,
    canvasWidth: image.width,
    canvasHeight: image.height,
    backgroundColor: 'transparent',
    adjustments: { brightness: 0, contrast: 0, saturation: 0, exposure: 0, blur: 0, sharpen: 0, hue: 0, temperature: 0, grayscale: 0, sepia: 0, invert: 0, pixelate: 0, vignette: 0 },
    backgroundRemoval: { enabled: false, mode: 'local', threshold: 34, softness: 8 },
  }
}

const emptySettings: ImageSettings = {
  width: 0,
  height: 0,
  maintainAspectRatio: true,
  quality: 82,
  outputFormat: 'image/webp',
  crop: { x: 0, y: 0, width: 1, height: 1 },
  rotation: 0,
  flipX: false,
  flipY: false,
  canvasWidth: 0,
  canvasHeight: 0,
  backgroundColor: 'transparent',
  adjustments: { brightness: 0, contrast: 0, saturation: 0, exposure: 0, blur: 0, sharpen: 0, hue: 0, temperature: 0, grayscale: 0, sepia: 0, invert: 0, pixelate: 0, vignette: 0 },
  backgroundRemoval: { enabled: false, mode: 'local', threshold: 34, softness: 8 },
}

function filenameWithoutExtension(name: string): string {
  return name.replace(/\.[^/.]+$/, '')
}

function settingsForBatchImage(settings: ImageSettings, image: UploadedImage): ImageSettings {
  const x = Math.max(0, Math.min(image.width - 1, settings.crop.x))
  const y = Math.max(0, Math.min(image.height - 1, settings.crop.y))
  const crop = {
    x,
    y,
    width: Math.max(1, Math.min(image.width - x, settings.crop.width)),
    height: Math.max(1, Math.min(image.height - y, settings.crop.height)),
  }
  return { ...settings, crop }
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function getInfoPage(): 'features' | 'privacy' | null {
  if (typeof window === 'undefined') return null
  const queryPage = new URLSearchParams(window.location.search).get('page')
  const page = queryPage ?? window.location.hash.slice(1)
  return page === 'features' || page === 'privacy' ? page : null
}

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }
  const paths: Record<IconName, ReactNode> = {
    arrow: <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    chart: <><path d="M4 19V5" /><path d="M4 19h16" /><path d="m7 15 3-4 3 2 4-6" /></>,
    chevron: <path d="m6 9 6 6 6-6" />,
    code: <><path d="m8 9-3 3 3 3" /><path d="m16 9 3 3-3 3" /><path d="m14 5-4 14" /></>,
    close: <><path d="m6 6 12 12" /><path d="m18 6-12 12" /></>,
    compare: <><path d="M12 4v16" /><path d="M7 7H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h2" /><path d="M17 7h2a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-2" /></>,
    download: <><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></>,
    expand: <><path d="M8 3H3v5" /><path d="M3 3l6 6" /><path d="M16 3h5v5" /><path d="m21 3-6 6" /><path d="M8 21H3v-5" /><path d="m3 21 6-6" /><path d="M16 21h5v-5" /><path d="m21 21-6-6" /></>,
    file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></>,
    folder: <><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></>,
    globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.4 2.5 3.5 5.5 3.5 9s-1.1 6.5-3.5 9c-2.4-2.5-3.5-5.5-3.5-9S9.6 5.5 12 3z" /></>,
    github: <><path d="M9 19c-4 .9-4-2-5-2m10 4v-3.5c0-1 .1-1.4-.5-2 1.8-.2 3.5-.9 3.5-4a3.1 3.1 0 0 0-.8-2.2A2.9 2.9 0 0 0 16 7c-.2-.5-.7-1.5-2-1.5-.8 0-1.5.5-2 1.5a6.8 6.8 0 0 0-4 0c-.5-1-1.2-1.5-2-1.5C4.7 5.5 4.2 6.5 4 7a2.9 2.9 0 0 0-.2 2.3A3.1 3.1 0 0 0 3 11.5c0 3.1 1.7 3.8 3.5 4-.6.6-.6 1.2-.5 2V21" /></>,
    grid: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M4 9h16M9 4v16" /></>,
    image: <><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" /></>,
    layers: <><path d="m12 3 9 5-9 5-9-5z" /><path d="m3 12 9 5 9-5" /><path d="m3 16 9 5 9-5" /></>,
    lock: <><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
    minus: <path d="M5 12h14" />,
    plus: <><path d="M12 5v14" /><path d="M5 12h14" /></>,
    palette: <><path d="M12 3a9 9 0 0 0 0 18h1.3a1.7 1.7 0 0 0 1.2-2.9 1.7 1.7 0 0 1 1.2-2.9H18A3 3 0 0 0 21 12a9 9 0 0 0-9-9z" /><circle cx="7.5" cy="10" r=".8" /><circle cx="10" cy="6.8" r=".8" /><circle cx="14" cy="6.8" r=".8" /></>,
    refresh: <><path d="M20 11a8.1 8.1 0 0 0-15.5-2M4 5v4h4" /><path d="M4 13a8.1 8.1 0 0 0 15.5 2M20 19v-4h-4" /></>,
    shield: <><path d="M12 3 20 6v5c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10V6z" /><path d="m8.5 12 2.2 2.2 4.8-4.8" /></>,
    spark: <><path d="m12 3-1.3 5.7L5 10l5.7 1.3L12 17l1.3-5.7L19 10l-5.7-1.3z" /><path d="m19 16-.5 2.5L16 19l2.5.5L19 22l.5-2.5L22 19l-2.5-.5z" /></>,
    sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></>,
    upload: <><path d="M12 16V4" /><path d="m7 9 5-5 5 5" /><path d="M5 20h14" /></>,
    wand: <><path d="m15 4 5 5" /><path d="m13 6 5 5L8 21H3v-5z" /><path d="m4 4 1 2 2 1-2 1-1 2-1-2-2-1 2-1z" /></>,
    youtube: <><rect x="3" y="6" width="18" height="12" rx="3" /><path d="m10 9 5 3-5 3z" /></>,
    instagram: <><rect x="4" y="4" width="16" height="16" rx="4" /><circle cx="12" cy="12" r="3.5" /><circle cx="17.2" cy="6.8" r=".7" fill="currentColor" stroke="none" /></>,
    twitter: <path d="M20 7.2c-.6.3-1.3.5-2 .6a3.5 3.5 0 0 0-6 2.4v.8A8.6 8.6 0 0 1 4 7s-2 4 2 6a4.3 4.3 0 0 1-2-.6c0 2 1.4 3.4 3.5 3.8A3.5 3.5 0 0 1 5 17c2 1.3 4.4 1.8 6.8 1.2 5.8-1.5 8.4-7 8.2-11z" />,
    discord: <><path d="M7 7.5A14 14 0 0 1 12 6a14 14 0 0 1 5 1.5 16 16 0 0 1 2 9.5 14 14 0 0 1-4 2l-1-1.5a8 8 0 0 0 2-1M5 17a14 14 0 0 0 4 2l1-1.5a8 8 0 0 1-2-1" /><circle cx="9" cy="12" r="1" /><circle cx="15" cy="12" r="1" /></>,
    cpu: <><rect x="7" y="7" width="10" height="10" rx="1" /><path d="M9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4" /><rect x="10" y="10" width="4" height="4" rx=".5" /></>,
    gpu: <><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="10" cy="12" r="2.5" /><path d="M16 10h2M16 14h2M7 6V4M12 6V4M17 6V4M7 18v2M12 18v2M17 18v2" /></>,
    moon: <path d="M20 15.2A8.5 8.5 0 0 1 8.8 4 8.5 8.5 0 1 0 20 15.2z" />,
  }
  return <svg {...common}>{paths[name]}</svg>
}

function Logo({ compact = false }: { compact?: boolean }) {
  return <a className={`brand ${compact ? 'brand-compact' : ''}`} href="./" aria-label="Kisara home">
    <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" />
    {!compact && <span>Kisara</span>}
  </a>
}

type Theme = 'dark' | 'light'

function readTheme(): Theme {
  if (typeof window === 'undefined') return 'dark'
  const stored = window.localStorage.getItem('kisara-theme')
  if (stored === 'light' || stored === 'dark') return stored
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

function ThemeSwitcher() {
  const [theme, setTheme] = useState<Theme>(readTheme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    window.localStorage.setItem('kisara-theme', theme)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f4f4ef' : '#0d0d0f')
  }, [theme])

  return <button
    className="icon-button theme-switcher"
    type="button"
    aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
    title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
    onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
  >
    <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
  </button>
}

function App() {
  const { t } = useI18n()
  const [images, setImages] = useState<UploadedImage[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [infoPage, setInfoPage] = useState<'features' | 'privacy' | null>(getInfoPage)
  const [activeTool, setActiveTool] = useState('compress')
  const selectTool = useCallback((id: string) => {
    const tool = tools.find((item) => item.id === id)
    if (!tool || !isToolEnabled(tool)) return
    setActiveTool(id)
  }, [])
  const [error, setError] = useState('')
  const [isDragging, setIsDragging] = useState(false)
  const [comparison, setComparison] = useState(50)
  const [settings, setSettings] = useState<ImageSettings>(emptySettings)
  const [settingsHistory, setSettingsHistory] = useState<{ past: ImageSettings[]; future: ImageSettings[] }>({ past: [], future: [] })
  const [settingsImageId, setSettingsImageId] = useState<string | null>(null)
  const [processedUrl, setProcessedUrl] = useState<string | null>(null)
  const [outputBlob, setOutputBlob] = useState<Blob | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)
  const [processingError, setProcessingError] = useState('')
  const [mlProgress, setMlProgress] = useState(0)
  const [mlStage, setMlStage] = useState('')
  const [exportName, setExportName] = useState('')
  const [batchItems, setBatchItems] = useState<BatchItem[]>([])
  const [batchProgress, setBatchProgress] = useState(0)
  const [batchProcessing, setBatchProcessing] = useState(false)
  const [batchError, setBatchError] = useState('')
  const [analysis, setAnalysis] = useState<ImageAnalysis | null>(null)
  const [base64Data, setBase64Data] = useState('')
  const [pickedColor, setPickedColor] = useState('#f5c542')
  const [projectName, setProjectName] = useState('untitled-project')
  const [serverBase, setServerBase] = useState<{ imageId: string; blob: Blob } | null>(null)
  const [serverResult, setServerResult] = useState<ServerResult | null>(null)
  const [serverPhase, setServerPhase] = useState<ServerPhase>('idle')
  const [serverProgress, setServerProgress] = useState(0)
  const [serverStage, setServerStage] = useState('')
  const [serverError, setServerError] = useState('')
  const [serverHealth, setServerHealth] = useState<Health | null>(null)
  const [serverHealthError, setServerHealthError] = useState('')
  const [serverOptions, setServerOptions] = useState<ServerToolOptions>(defaultServerOptions)
  const [upscaleNonce, setUpscaleNonce] = useState(0)
  const batchController = useRef<AbortController | null>(null)
  const processedUrlRef = useRef<string | null>(null)
  const serverResultRef = useRef<ServerResult | null>(null)
  const serverJobIdRef = useRef<string | null>(null)
  const serverAbortRef = useRef<AbortController | null>(null)
  const lastAiNonceRef = useRef(0)
  const imagesRef = useRef<UploadedImage[]>([])
  const fileInput = useRef<HTMLInputElement>(null)
  const projectInput = useRef<HTMLInputElement>(null)
  const pendingProject = useRef<{ imageId: string; settings: ImageSettings; exportName: string } | null>(null)
  const activeImage = images.find((image) => image.id === activeId) ?? images[0]

  useEffect(() => {
    const onHashChange = () => setInfoPage(getInfoPage())
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  useEffect(() => {
    if (!activeImage) return
    const pending = pendingProject.current?.imageId === activeImage.id ? pendingProject.current : null
    if (pending) pendingProject.current = null
    setSettings(pending?.settings ?? initialSettings(activeImage))
    setSettingsHistory({ past: [], future: [] })
    setSettingsImageId(activeImage.id)
    setExportName(pending?.exportName || filenameWithoutExtension(activeImage.file.name))
    setComparison(50)
    setMlProgress(0)
    setMlStage('')
    setAnalysis(null)
    setBase64Data('')
    setPickedColor('#f5c542')
    serverAbortRef.current?.abort()
    serverJobIdRef.current = null
    setServerBase(null)
    setServerPhase('idle')
    setServerProgress(0)
    setServerStage('')
    setServerError('')
    if (serverResultRef.current) {
      URL.revokeObjectURL(serverResultRef.current.url)
      serverResultRef.current = null
    }
    setServerResult(null)
  }, [activeImage?.id])

  useEffect(() => {
    if (!activeImage || settingsImageId !== activeImage.id || !settings.width || !settings.height) return
    let cancelled = false
    const serverMode = isServerTool(activeTool)
    setIsProcessing(true)
    setProcessingError('')
    setMlProgress(settings.backgroundRemoval.mode === 'ml' ? 0 : 1)
    setMlStage(settings.backgroundRemoval.mode === 'ml' ? 'Preparing local model' : '')
    const baseSettings = serverMode ? browserBaseSettings(settings) : settings
    const renderSettings = !serverMode && baseSettings.backgroundRemoval.mode === 'ml'
      ? { ...baseSettings, outputFormat: 'image/png' as const, backgroundRemoval: { ...baseSettings.backgroundRemoval, enabled: false } }
      : baseSettings
    const renderTask = renderImage(activeImage.url, activeImage.file.type, renderSettings)
      .then((blob) => !serverMode && baseSettings.backgroundRemoval.enabled && baseSettings.backgroundRemoval.mode === 'ml'
        ? removeBackgroundWithModel(blob, (progress, stage) => {
          if (!cancelled) {
            setMlProgress(progress)
            setMlStage(stage)
          }
        })
        : blob)
    void renderTask
      .then((blob) => {
        if (cancelled) return
        const nextUrl = URL.createObjectURL(blob)
        if (processedUrlRef.current) URL.revokeObjectURL(processedUrlRef.current)
        processedUrlRef.current = nextUrl
        setProcessedUrl(nextUrl)
        setOutputBlob(blob)
        if (serverMode) setServerBase({ imageId: activeImage.id, blob })
        setIsProcessing(false)
      })
      .catch((reason: unknown) => {
        if (cancelled) return
        setOutputBlob(null)
        setIsProcessing(false)
        setProcessingError(reason instanceof Error ? reason.message : 'The image could not be processed in this browser.')
        setMlStage('')
      })
    return () => { cancelled = true }
  }, [activeImage, activeTool, settings, settingsImageId])

  useEffect(() => {
    if (!activeImage || !['colors', 'palette', 'histogram'].includes(activeTool)) return
    let cancelled = false
    void analyzeImage(processedUrl ?? activeImage.url).then((result) => {
      if (!cancelled) setAnalysis(result)
    }).catch(() => {
      if (!cancelled) setAnalysis(null)
    })
    return () => { cancelled = true }
  }, [activeImage, activeTool, processedUrl])

  useEffect(() => {
    if (!outputBlob || activeTool !== 'base64') return
    let cancelled = false
    const reader = new FileReader()
    reader.onload = () => {
      if (!cancelled && typeof reader.result === 'string') setBase64Data(reader.result)
    }
    reader.readAsDataURL(outputBlob)
    return () => { cancelled = true }
  }, [activeTool, outputBlob])

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    const refresh = () => {
      fetchHealth(controller.signal)
        .then((health) => {
          if (!active) return
          setServerHealth(health)
          setServerHealthError('')
        })
        .catch((reason: unknown) => {
          if (!active || controller.signal.aborted) return
          setServerHealth(null)
          setServerHealthError(reason instanceof Error ? reason.message : 'Server is unreachable.')
        })
    }
    refresh()
    const timer = window.setInterval(refresh, 30_000)
    return () => {
      active = false
      window.clearInterval(timer)
      controller.abort()
    }
  }, [])

  useEffect(() => {
    serverAbortRef.current?.abort()
    serverJobIdRef.current = null
    setServerPhase('idle')
    setServerProgress(0)
    setServerStage('')
    setServerError('')
    if (serverResultRef.current) {
      URL.revokeObjectURL(serverResultRef.current.url)
      serverResultRef.current = null
    }
    setServerResult(null)
  }, [activeTool])

  const serverOptionsKey = isServerTool(activeTool)
    ? JSON.stringify(buildServerOptions(activeTool, settings, serverOptions))
    : ''

  useEffect(() => {
    if (!isServerTool(activeTool) || !activeImage) return
    if (!serverBase || serverBase.imageId !== activeImage.id) return

    const isAi = requiresManualTrigger(activeTool)
    if (isAi) {
      // AI upscaling is expensive: only start when the user explicitly asks.
      if (upscaleNonce === lastAiNonceRef.current) return
      lastAiNonceRef.current = upscaleNonce
    }

    const controller = new AbortController()
    serverAbortRef.current?.abort()
    serverAbortRef.current = controller
    const options = buildServerOptions(activeTool, settings, serverOptions)
    const jobFile = serverBase.blob
    const filename = activeImage.file.name
    let jobId: string | null = null
    const delay = isAi ? 0 : 650

    const timer = window.setTimeout(() => {
      setServerPhase('queued')
      setServerProgress(0)
      setServerStage('Sending to server')
      setServerError('')
      if (serverResultRef.current) {
        URL.revokeObjectURL(serverResultRef.current.url)
        serverResultRef.current = null
      }
      setServerResult(null)

      void (async () => {
        try {
          const created = await createServerJob(jobFile, filename, activeTool, options, controller.signal)
          jobId = created.job_id
          serverJobIdRef.current = jobId
          setServerPhase('processing')
          const finalState = await waitForJob(jobId, {
            signal: controller.signal,
            onUpdate: (state: ServerJobState) => {
              if (controller.signal.aborted) return
              setServerPhase(state.status === 'queued' ? 'queued' : 'processing')
              setServerProgress(Math.max(0, Math.min(100, state.progress || 0)))
              setServerStage(state.stage || 'Processing')
            },
          })
          if (!finalState.result || !finalState.download_url) {
            throw new Error('The server did not return a downloadable result.')
          }
          setServerProgress(98)
          setServerStage('Downloading result')
          const blob = await downloadJobResult(finalState.download_url, controller.signal)
          if (controller.signal.aborted) return
          await assertDecodableImage(blob)
          if (controller.signal.aborted) return
          const result: ServerResult = {
            blob,
            url: URL.createObjectURL(blob),
            jobId: finalState.job_id,
            width: finalState.result.width,
            height: finalState.result.height,
            mime: finalState.result.mime,
            filename: finalState.result.filename,
            engine: finalState.result.engine,
            device: finalState.result.device,
            elapsedMs: finalState.result.elapsed_ms,
          }
          if (serverResultRef.current) URL.revokeObjectURL(serverResultRef.current.url)
          serverResultRef.current = result
          setServerResult(result)
          setServerPhase('success')
          setServerProgress(100)
          setServerStage(finalState.result.device === 'cpu-vulkan' ? 'Ready (CPU fallback)' : 'Ready')
          jobId = null
          serverJobIdRef.current = null
        } catch (reason: unknown) {
          if (controller.signal.aborted) return
          if (reason instanceof DOMException && reason.name === 'AbortError') return
          setServerPhase('error')
          setServerError(reason instanceof Error ? reason.message : 'Server processing failed.')
          setServerStage('')
          jobId = null
          serverJobIdRef.current = null
        }
      })()
    }, delay)

    return () => {
      const wasRunning = !controller.signal.aborted
      window.clearTimeout(timer)
      controller.abort()
      if (jobId) void cancelServerJob(jobId)
      if (serverAbortRef.current === controller) serverAbortRef.current = null
      serverJobIdRef.current = null
      if (wasRunning) {
        // Options changed or the effect was torn down while a job was active.
        // Drop the stale "processing" state so the user can run it again.
        setServerPhase((phase) => (phase === 'queued' || phase === 'processing') ? 'idle' : phase)
        setServerProgress(0)
        setServerStage('')
      }
    }
  }, [activeTool, activeImage, serverBase, serverOptionsKey, upscaleNonce])

  useEffect(() => () => {
    if (processedUrlRef.current) URL.revokeObjectURL(processedUrlRef.current)
    if (serverResultRef.current) URL.revokeObjectURL(serverResultRef.current.url)
  }, [])

  const addFiles = useCallback(async (files: File[]) => {
    setError('')
    const nextImages: UploadedImage[] = []
    for (const file of files) {
      if (!isSupportedImage(file)) {
         setError(`${file.name} is not supported. Choose PNG, JPG, WebP, AVIF, or SVG.`)
        continue
      }
      if (file.size > MAX_FILE_SIZE) {
        setError(`${file.name} is larger than 25 MB and cannot be processed safely in the browser.`)
        continue
      }
      try {
        const image = await loadImage(file)
        nextImages.push({ id: `${file.name}-${file.lastModified}-${Math.random()}`, file, ...image })
      } catch {
        setError(`${file.name} could not be decoded by this browser.`)
      }
    }
    if (nextImages.length) {
      setImages((current) => {
        const next = [...current, ...nextImages]
        imagesRef.current = next
        return next
      })
      setActiveId((current) => current ?? nextImages[0].id)
      setProjectName((current) => current === 'untitled-project' ? filenameWithoutExtension(nextImages[0].file.name) : current)
    }
  }, [])

  async function onProjectFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    try {
      const project = await openKisaraProject(file)
      const nextImages: UploadedImage[] = []
      try {
        for (const imageFile of project.images) {
          const image = await loadImage(imageFile)
          nextImages.push({ id: `${imageFile.name}-${imageFile.lastModified}-${Math.random()}`, file: imageFile, ...image })
        }
      } catch (reason: unknown) {
        nextImages.forEach((image) => URL.revokeObjectURL(image.url))
        throw reason
      }

      batchController.current?.abort()
      imagesRef.current.forEach((image) => URL.revokeObjectURL(image.url))
      if (processedUrlRef.current) URL.revokeObjectURL(processedUrlRef.current)
      processedUrlRef.current = null
      pendingProject.current = {
        imageId: nextImages[project.activeImageIndex].id,
        settings: project.settings,
        exportName: project.exportName,
      }
      imagesRef.current = nextImages
      setImages(nextImages)
      setActiveId(nextImages[project.activeImageIndex].id)
      const restoredTool = tools.find((item) => item.id === project.activeTool)
      setActiveTool(restoredTool && isToolEnabled(restoredTool) ? project.activeTool : 'compress')
      setProjectName(project.projectName || 'untitled-project')
      setSettingsHistory({ past: [], future: [] })
      setProcessedUrl(null)
      setOutputBlob(null)
      setProcessingError('')
      setBatchItems([])
      setBatchProgress(0)
      setBatchProcessing(false)
      setBatchError('')
      setError('')
    } catch {
      setError(t('projectOpenError'))
    }
  }

  async function saveProject() {
    if (!images.length || !activeImage || isProcessing) return
    try {
      const projectBlob = await createKisaraProject(images.map((image) => ({
        file: image.file,
        name: image.file.name,
        type: image.file.type,
        lastModified: image.file.lastModified,
        width: image.width,
        height: image.height,
      })), {
        projectName,
        activeImageIndex: Math.max(0, images.findIndex((image) => image.id === activeImage.id)),
        activeTool,
        exportName,
        settings,
      })
      const safeName = projectName.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'kisara-image-toolkit-project'
      downloadBlob(projectBlob, `${safeName}.kisara`)
    } catch {
      setError(t('projectSaveError'))
    }
  }

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const pastedImages = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith('image/'))
      if (pastedImages.length) void addFiles(pastedImages)
    }
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('paste', onPaste)
    }
  }, [addFiles])

  useEffect(() => () => {
    imagesRef.current.forEach((image) => URL.revokeObjectURL(image.url))
  }, [])

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files) void addFiles(Array.from(event.target.files))
    event.target.value = ''
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setIsDragging(false)
    void addFiles(Array.from(event.dataTransfer.files))
  }

  function resetProject() {
    batchController.current?.abort()
    serverAbortRef.current?.abort()
    if (serverJobIdRef.current) void cancelServerJob(serverJobIdRef.current)
    serverJobIdRef.current = null
    images.forEach((image) => URL.revokeObjectURL(image.url))
    imagesRef.current = []
    setImages([])
    setActiveId(null)
    pendingProject.current = null
    setProjectName('untitled-project')
    setActiveTool('compress')
    setError('')
    setSettingsImageId(null)
    setSettingsHistory({ past: [], future: [] })
    setOutputBlob(null)
    setProcessedUrl(null)
    setProcessingError('')
    setBatchItems([])
    setBatchProgress(0)
    setBatchProcessing(false)
    setBatchError('')
    setServerBase(null)
    setServerPhase('idle')
    setServerProgress(0)
    setServerStage('')
    setServerError('')
    if (serverResultRef.current) {
      URL.revokeObjectURL(serverResultRef.current.url)
      serverResultRef.current = null
    }
    setServerResult(null)
    if (processedUrlRef.current) {
      URL.revokeObjectURL(processedUrlRef.current)
      processedUrlRef.current = null
    }
  }

  function commitSettings(updater: (current: ImageSettings) => ImageSettings) {
    setSettings((current) => {
      const next = updater(current)
      if (JSON.stringify(current) === JSON.stringify(next)) return current
      setSettingsHistory((history) => ({ past: [...history.past, current].slice(-50), future: [] }))
      return next
    })
  }

  function updateSettings(patch: Partial<ImageSettings>) {
    commitSettings((current) => ({ ...current, ...patch }))
  }

  function updateDimension(field: 'width' | 'height', value: number) {
    if (!activeImage) return
    const nextValue = Math.max(1, Math.round(value) || 1)
    commitSettings((current) => {
       if (!current.maintainAspectRatio) return { ...current, [field]: nextValue, canvasWidth: field === 'width' ? nextValue : current.canvasWidth, canvasHeight: field === 'height' ? nextValue : current.canvasHeight }
       if (field === 'width') {
         const height = Math.max(1, Math.round(nextValue * activeImage.height / activeImage.width))
         return { ...current, width: nextValue, height, canvasWidth: nextValue, canvasHeight: height }
       }
       const width = Math.max(1, Math.round(nextValue * activeImage.width / activeImage.height))
       return { ...current, height: nextValue, width, canvasWidth: width, canvasHeight: nextValue }
    })
  }

  function updateScale(percent: number) {
    if (!activeImage) return
    const scale = percent / 100
     const width = Math.max(1, Math.round(activeImage.width * scale))
     const height = Math.max(1, Math.round(activeImage.height * scale))
     commitSettings((current) => ({ ...current, width, height, canvasWidth: width, canvasHeight: height }))
  }

  function updateCrop(patch: Partial<CropRect>) {
    if (!activeImage) return
    commitSettings((current) => {
      const nextX = Math.max(0, Math.min(activeImage.width - 1, Math.round(patch.x ?? current.crop.x)))
      const nextY = Math.max(0, Math.min(activeImage.height - 1, Math.round(patch.y ?? current.crop.y)))
      const nextWidth = Math.max(1, Math.min(activeImage.width - nextX, Math.round(patch.width ?? current.crop.width)))
      const nextHeight = Math.max(1, Math.min(activeImage.height - nextY, Math.round(patch.height ?? current.crop.height)))
       return { ...current, width: nextWidth, height: nextHeight, canvasWidth: nextWidth, canvasHeight: nextHeight, crop: { x: nextX, y: nextY, width: nextWidth, height: nextHeight } }
    })
  }

  function applyCropAspect(aspect: number | null) {
    if (!activeImage) return
    if (aspect === null) {
      updateCrop({ x: 0, y: 0, width: activeImage.width, height: activeImage.height })
      return
    }
    const sourceRatio = activeImage.width / activeImage.height
    const width = sourceRatio >= aspect ? Math.round(activeImage.height * aspect) : activeImage.width
    const height = sourceRatio >= aspect ? activeImage.height : Math.round(activeImage.width / aspect)
    updateCrop({ x: Math.round((activeImage.width - width) / 2), y: Math.round((activeImage.height - height) / 2), width, height })
  }

  const undo = useCallback(() => {
    setSettingsHistory((history) => {
      const previous = history.past.at(-1)
      if (!previous) return history
      setSettings(previous)
      return { past: history.past.slice(0, -1), future: [settings, ...history.future] }
    })
  }, [settings])

  const redo = useCallback(() => {
    setSettingsHistory((history) => {
      const next = history.future[0]
      if (!next) return history
      setSettings(next)
      return { past: [...history.past, settings], future: history.future.slice(1) }
    })
  }, [settings])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z') return
      const target = event.target as HTMLElement | null
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable) return
      event.preventDefault()
      if (event.shiftKey) redo()
      else undo()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [redo, undo])

  function smartOptimize() {
    commitSettings((current) => getSmartOptimizeSettings(current))
    setActiveTool('compress')
  }

  function exportImage() {
    const blob = isServerTool(activeTool) ? serverResult?.blob : outputBlob
    if (!blob || isProcessing || (isServerTool(activeTool) && (serverPhase === 'queued' || serverPhase === 'processing'))) return
    const mimeType = isServerTool(activeTool)
      ? serverResult?.mime ?? 'image/png'
      : settings.backgroundRemoval.enabled && settings.backgroundRemoval.mode === 'ml'
        ? 'image/png'
        : getOutputMimeType(settings.outputFormat, activeImage.file.type)
    const extension = extensionForType(mimeType).toLowerCase()
    const safeName = exportName.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'kisara-export'
    downloadBlob(blob, `${safeName}.${extension}`)
  }

  async function exportIco() {
    if (!activeImage || isProcessing) return
    try {
      const png = await renderImage(activeImage.url, activeImage.file.type, { ...settings, width: 256, height: 256, canvasWidth: 256, canvasHeight: 256, outputFormat: 'image/png' })
      downloadBlob(await pngToIco(png, 256), `${filenameWithoutExtension(activeImage.file.name)}.ico`)
    } catch (reason: unknown) {
      setProcessingError(reason instanceof Error ? reason.message : 'ICO could not be generated in this browser.')
    }
  }

  async function exportFavicon() {
    if (!activeImage || isProcessing) return
    try {
      const sizes = [16, 32, 48]
      const pngs = await Promise.all(sizes.map(async (size) => ({ size, blob: await renderImage(activeImage.url, activeImage.file.type, { ...settings, width: size, height: size, canvasWidth: size, canvasHeight: size, outputFormat: 'image/png' }) })))
      downloadBlob(await pngsToIco(pngs), `${filenameWithoutExtension(activeImage.file.name)}-favicon.ico`)
    } catch (reason: unknown) {
      setProcessingError(reason instanceof Error ? reason.message : 'Favicon could not be generated in this browser.')
    }
  }

  function importBase64(value: string) {
    const match = value.trim().match(/^data:(image\/[a-z+.-]+);base64,([\s\S]+)$/i)
    if (!match) {
      setError('Paste a valid image data URL.')
      return
    }
    try {
      const binary = atob(match[2])
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
      void addFiles([new File([bytes], 'base64-image', { type: match[1] })])
    } catch {
      setError('The Base64 image could not be decoded.')
    }
  }

  function sampleColor(event: PointerEvent<HTMLDivElement>) {
    if (!activeImage) return
    const image = event.currentTarget.querySelector('.preview-image') as HTMLImageElement | null
    if (!image) return
    const bounds = image.getBoundingClientRect()
    const x = (event.clientX - bounds.left) / bounds.width * image.naturalWidth
    const y = (event.clientY - bounds.top) / bounds.height * image.naturalHeight
    if (x < 0 || y < 0 || x > image.naturalWidth || y > image.naturalHeight) return
    void sampleImageColor(processedUrl ?? activeImage.url, x, y).then((color) => setPickedColor(color)).catch(() => undefined)
  }

  async function exportBatch() {
    if (batchProcessing || images.length < 2) return
    const controller = new AbortController()
    batchController.current = controller
    setBatchProcessing(true)
    setBatchError('')
    setBatchProgress(0)
    setBatchItems(images.map((image) => ({ id: image.id, name: image.file.name, status: 'queued' })))
    const zip = new JSZip()
    let completed = 0
    const usedNames = new Map<string, number>()

    for (const image of images) {
      if (controller.signal.aborted) break
      setBatchItems((current) => current.map((item) => item.id === image.id ? { ...item, status: 'processing' } : item))
      try {
        const imageSettings = settingsForBatchImage(settings, image)
        let blob: Blob
        let mimeType: string
        let detail: string | undefined
        if (isServerTool(activeTool)) {
          const baseBlob = await renderImageInWorker(
            image.file,
            browserBaseSettings(imageSettings),
            controller.signal,
          )
          const created = await createServerJob(
            baseBlob,
            image.file.name,
            activeTool,
            buildServerOptions(activeTool, imageSettings, serverOptions),
            controller.signal,
          )
          try {
            const finalState = await waitForJob(created.job_id, {
              signal: controller.signal,
              onUpdate: (state) => {
                const share = (completed + state.progress / 100) / images.length
                setBatchProgress(Math.round(share * 100))
              },
            })
            if (!finalState.result || !finalState.download_url) {
              throw new Error('The server did not return a batch result.')
            }
            blob = await downloadJobResult(finalState.download_url, controller.signal)
            await assertDecodableImage(blob)
            mimeType = finalState.result.mime
            detail = `${finalState.result.width}×${finalState.result.height} · ${formatBytes(blob.size)}${finalState.result.device ? ` · ${finalState.result.device}` : ''}`
          } catch (reason) {
            void cancelServerJob(created.job_id)
            throw reason
          }
        } else {
          const renderSettings = imageSettings.backgroundRemoval.mode === 'ml'
            ? { ...imageSettings, outputFormat: 'image/png' as const, backgroundRemoval: { ...imageSettings.backgroundRemoval, enabled: false } }
            : imageSettings
          const renderedBlob = await renderImageInWorker(image.file, renderSettings, controller.signal)
          blob = imageSettings.backgroundRemoval.enabled && imageSettings.backgroundRemoval.mode === 'ml'
            ? await removeBackgroundWithModel(renderedBlob, (progress) => setBatchProgress(Math.round((completed + progress) / images.length * 100)))
            : renderedBlob
          mimeType = imageSettings.backgroundRemoval.enabled && imageSettings.backgroundRemoval.mode === 'ml' ? 'image/png' : getOutputMimeType(imageSettings.outputFormat, image.file.type)
          detail = formatBytes(blob.size)
        }
        const extension = extensionForType(mimeType).toLowerCase()
        const baseName = `${filenameWithoutExtension(image.file.name)}.${extension}`
        const seen = usedNames.get(baseName) ?? 0
        usedNames.set(baseName, seen + 1)
        const name = seen === 0 ? baseName : `${filenameWithoutExtension(image.file.name)}-${seen + 1}.${extension}`
        zip.file(name, blob)
        completed += 1
        setBatchProgress(Math.round(completed / images.length * 100))
        setBatchItems((current) => current.map((item) => item.id === image.id ? { ...item, status: 'success', detail } : item))
      } catch (reason: unknown) {
        if (reason instanceof DOMException && reason.name === 'AbortError') {
          setBatchItems((current) => current.map((item) => item.status === 'queued' || item.status === 'processing' ? { ...item, status: 'cancelled' } : item))
          setBatchError('Batch processing was cancelled.')
          setBatchProcessing(false)
          batchController.current = null
          return
        }
        const message = reason instanceof Error ? reason.message : 'This image could not be processed.'
        setBatchItems((current) => current.map((item) => item.id === image.id ? { ...item, status: 'failed', error: message } : item))
        setBatchError('Some images could not be processed. You can still download the successful files.')
      }
    }

    if (!controller.signal.aborted && completed > 0) {
      try {
        const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' })
        downloadBlob(zipBlob, 'kisara-export.zip')
      } catch {
        setBatchError('The ZIP file could not be created in this browser.')
      }
    }
    setBatchProcessing(false)
    batchController.current = null
  }

  function cancelBatch() {
    batchController.current?.abort()
  }

  function cancelCurrentServerJob() {
    serverAbortRef.current?.abort()
    if (serverJobIdRef.current) void cancelServerJob(serverJobIdRef.current)
    serverJobIdRef.current = null
    setServerPhase('cancelled')
    setServerProgress(0)
    setServerStage('Cancelled')
    setServerError('')
  }

  function runUpscale() {
    if (!serverHealth?.upscaler.available) {
      setServerPhase('error')
      setServerError(serverHealthError || 'AI upscaler is not available on the server yet.')
      return
    }
    setUpscaleNonce((value) => value + 1)
  }

  const serverMode = isServerTool(activeTool)
  const serverBusy = serverPhase === 'queued' || serverPhase === 'processing'
  const effectiveOutputBlob = serverMode ? serverResult?.blob ?? null : outputBlob
  const effectiveProcessedUrl = serverMode ? serverResult?.url ?? processedUrl : processedUrl
  const effectiveDimensions = serverMode && serverResult
    ? { width: serverResult.width, height: serverResult.height }
    : null
  const effectiveMimeType = serverMode ? serverResult?.mime ?? null : null
  const workspaceBusy = isProcessing || (serverMode && serverBusy)

  if (!activeImage) {
    if (infoPage) return <InfoPage page={infoPage} />
    return <Landing error={error} isDragging={isDragging} fileInput={fileInput} projectInput={projectInput} onFileChange={onFileChange} onProjectFileChange={onProjectFileChange} onDrop={onDrop} onDragState={setIsDragging} />
  }

  return <Workspace
    images={images}
    activeImage={activeImage}
    activeTool={activeTool}
    projectName={projectName}
    batchError={batchError}
    batchItems={batchItems}
    batchProcessing={batchProcessing}
    batchProgress={batchProgress}
    analysis={analysis}
    base64Data={base64Data}
    comparison={comparison}
    error={error}
    fileInput={fileInput}
    projectInput={projectInput}
    onProjectFileChange={onProjectFileChange}
    exportName={exportName}
    isProcessing={workspaceBusy}
    outputBlob={effectiveOutputBlob}
    processedUrl={effectiveProcessedUrl}
    processingError={processingError}
    mlProgress={mlProgress}
    mlStage={mlStage}
    pickedColor={pickedColor}
    settings={settings}
    effectiveDimensions={effectiveDimensions}
    effectiveMimeType={effectiveMimeType}
    serverPhase={serverPhase}
    serverProgress={serverProgress}
    serverStage={serverStage}
    serverError={serverError}
    serverHealth={serverHealth}
    serverHealthError={serverHealthError}
    serverOptions={serverOptions}
    onServerOptionChange={(patch) => setServerOptions((current) => ({ ...current, ...patch }))}
    onUpscale={runUpscale}
    onCancelServer={cancelCurrentServerJob}
    onComparisonChange={setComparison}
    onColorPick={setPickedColor}
    onCancelBatch={cancelBatch}
    onCropAspectChange={applyCropAspect}
    onCropChange={updateCrop}
    onFileChange={onFileChange}
    onReset={resetProject}
    onExport={exportImage}
    onExportFavicon={() => void exportFavicon()}
    onExportIco={() => void exportIco()}
    onExportBatch={() => void exportBatch()}
    onSaveProject={() => void saveProject()}
    onRedo={redo}
    onExportNameChange={setExportName}
    onScaleChange={updateScale}
    onSettingsChange={updateSettings}
    onSmartOptimize={smartOptimize}
    onUndo={undo}
    canRedo={settingsHistory.future.length > 0}
    canUndo={settingsHistory.past.length > 0}
    onRotationChange={(rotation) => updateSettings({ rotation })}
    onDimensionChange={updateDimension}
    onSelectImage={setActiveId}
    onSelectTool={selectTool}
    onBase64Import={importBase64}
    onCanvasSample={sampleColor}
  />
}

type UploadProps = {
  error: string
  isDragging: boolean
  fileInput: RefObject<HTMLInputElement | null>
  projectInput: RefObject<HTMLInputElement | null>
  onFileChange: (event: ChangeEvent<HTMLInputElement>) => void
  onProjectFileChange: (event: ChangeEvent<HTMLInputElement>) => void
  onDrop: (event: DragEvent<HTMLDivElement>) => void
  onDragState: (dragging: boolean) => void
}

function UploadZone({ error, isDragging, fileInput, onFileChange, onDrop, onDragState }: UploadProps) {
  const { t } = useI18n()
  return <>
    <div
      id="upload-area"
      className={`upload-zone ${isDragging ? 'is-dragging' : ''}`}
      onDragEnter={(event) => { event.preventDefault(); onDragState(true) }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={() => onDragState(false)}
      onDrop={onDrop}
    >
      <div className="upload-icon"><Icon name="upload" size={22} /></div>
      <strong>{t('dropImages')}</strong>
      <span>{t('chooseFromDevice')}</span>
      <button className="button button-primary" type="button" onClick={() => fileInput.current?.click()}>
        <Icon name="folder" size={16} /> {t('chooseImages')}
      </button>
      <small>{t('supportedUpload')} <i /> Up to 25 MB each</small>
    </div>
    {error && <p className="error-message" role="alert"><Icon name="close" size={15} /> {error}</p>}
    <input ref={fileInput} className="visually-hidden" type="file" accept={ACCEPTED_TYPES.join(',')} multiple onChange={onFileChange} />
  </>
}

function Landing(props: UploadProps) {
  const { t } = useI18n()
  return <main className="landing-shell">
    <a className="skip-link" href="#upload-area">Skip to image upload</a>
    <header className="landing-nav">
      <Logo />
      <nav className="nav-links" aria-label="Main navigation">
        <a href="./?page=features">{t('features')}</a>
        <a href="./?page=privacy">{t('privacy')}</a>
        <a href="https://github.com/Kisaragilice/kisara-Image-Toolkit" target="_blank" rel="noreferrer">{t('github')} <Icon name="arrow" size={14} /></a>
        <a className="nav-site-button" href="https://github.com/Kisaragilice/kisara-Image-Toolkit" target="_blank" rel="noreferrer">{t('repository')} <Icon name="arrow" size={13} /></a>
      </nav>
      <div className="landing-nav-actions"><ThemeSwitcher /><span className="local-pill"><span /> {t('local')}</span></div>
    </header>
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-copy">
        <p className="eyebrow"><span className="eyebrow-line" /> {t('eyebrow')}</p>
        <h1 id="hero-title">{t('heroTitle')}<br /><em>{t('heroTitleAccent')}</em></h1>
        <p className="hero-description">{t('heroDescription')}</p>
        <div className="hero-actions">
          <button className="button button-primary button-large" type="button" onClick={() => props.fileInput.current?.click()}>{t('chooseImage')} <Icon name="arrow" size={17} /></button>
          <button className="button button-secondary button-large" type="button" onClick={() => props.projectInput.current?.click()}>{t('openProject')} <Icon name="folder" size={16} /></button>
          <a className="button button-secondary button-large" href="https://github.com/Kisaragilice/kisara-Image-Toolkit" target="_blank" rel="noreferrer">{t('visitWebsite')} <Icon name="arrow" size={17} /></a>
          <button className="button button-ghost button-large" type="button" onClick={() => props.fileInput.current?.click()}>{t('tryDemo')} <span className="shortcut">⌘ K</span></button>
        </div>
        <div className="trust-row"><Icon name="lock" size={15} /><span>{t('trust')}</span><span className="trust-divider" /> <span>{t('freeForever')}</span></div>
      </div>
      <div className="hero-upload-wrap">
        <div className="hero-glow" />
        <div className="format-card format-card-top"><span className="format-dot dot-lime" /><span>Self-hosted jobs</span><strong>Temporary files</strong></div>
        <UploadZone {...props} />
        <input ref={props.projectInput} className="visually-hidden" type="file" accept=".kisara,application/zip" onChange={props.onProjectFileChange} />
        <div className="format-card format-card-bottom"><span className="mini-stack"><i /><i /><i /></span><span>Works with your files</span><strong>PNG · JPG · AVIF</strong></div>
      </div>
    </section>
    <section className="landing-footer">
      <div className="footer-note"><span className="section-number">01</span><span>{t('workspaceFooter')}</span></div>
      <a className="footer-repository" href="https://github.com/Kisaragilice/kisara-Image-Toolkit" target="_blank" rel="noreferrer">{t('repository')} <Icon name="arrow" size={13} /></a>
      <div className="supported-formats"><span>{t('supportedFormats')}</span><strong>PNG</strong><strong>JPEG</strong><strong>WebP</strong><strong>AVIF</strong></div>
    </section>
  </main>
}

function InfoPage({ page }: { page: 'features' | 'privacy' }) {
  const { t } = useI18n()
  const isFeatures = page === 'features'
  const allFeatureCards: Array<{ title: string; text: string; icon: IconName; section?: string }> = [
    { title: 'featureCore', text: 'featureCoreText', icon: 'expand' },
    { title: 'featureEdit', text: 'featureEditText', icon: 'sun' },
    { title: 'featureAdvanced', text: 'featureAdvancedText', icon: 'layers', section: 'Advanced' },
    { title: 'featureSocial', text: 'featureSocialText', icon: 'globe', section: 'Social / Web' },
    { title: 'featureBatch', text: 'featureBatchText', icon: 'layers' },
    { title: 'featureAi', text: 'featureAiText', icon: 'wand' },
    { title: 'featureOffline', text: 'featureOfflineText', icon: 'lock' },
    { title: 'featureProjects', text: 'featureProjectsText', icon: 'folder' },
    { title: 'featurePrivacy', text: 'featurePrivacyText', icon: 'shield' },
    { title: 'featureFree', text: 'featureFreeText', icon: 'check' },
  ]
  const featureCards = allFeatureCards.filter((card) => !card.section || isToolSectionEnabled(card.section))
  return <main className="info-page">
    <header className="landing-nav info-nav">
      <Logo />
      <nav className="nav-links" aria-label="Information navigation">
        <a className={isFeatures ? 'is-current' : ''} href="./?page=features">{t('features')}</a>
        <a className={!isFeatures ? 'is-current' : ''} href="./?page=privacy">{t('privacy')}</a>
        <a href="https://github.com/Kisaragilice/kisara-Image-Toolkit" target="_blank" rel="noreferrer">{t('github')} <Icon name="arrow" size={14} /></a>
      </nav>
      <div className="info-nav-actions"><ThemeSwitcher /><a className="button button-secondary info-back" href="./">{t('openKisara')} <Icon name="arrow" size={14} /></a></div>
    </header>
    <section className="info-hero" aria-labelledby="info-title">
      <a className="info-back-link" href="./"><Icon name="arrow" size={14} /> {t('backWorkspace')}</a>
      <p className="eyebrow"><span className="eyebrow-line" /> Kisara / {isFeatures ? t('features') : t('privacy')}</p>
      <h1 id="info-title">{isFeatures ? <>{t('featuresPageTitle')}<br /><em>{t('featuresPageAccent')}</em></> : <>{t('privacyPageTitle')}<br /><em>{t('privacyPageAccent')}</em></>}</h1>
      <p className="info-lead">{isFeatures ? t('featuresLead') : t('privacyLead')}</p>
    </section>
    {isFeatures ? <section className="info-grid" aria-label="Kisara features">
      {featureCards.map((card, index) => <InfoCard key={card.title} index={String(index + 1).padStart(2, '0')} title={t(card.title)} text={t(card.text)} icon={card.icon} />)}
    </section> : <section className="privacy-content" aria-label="Kisara privacy policy">
      <div className="privacy-statement"><span className="privacy-mark"><Icon name="lock" size={22} /></span><div><p className="section-kicker">{t('privacyShort')}</p><h2>{t('privacyShortTitle')}</h2><p>{t('privacyShortText')}</p></div></div>
       <div className="privacy-columns"><div><p className="section-kicker">{t('whatKisaraDoes')}</p><ul><li>{t('privacyDoes1')}</li><li>{t('privacyDoes2')}</li><li>{t('privacyDoes3')}</li><li>{t('privacyDoes4')}</li><li>{t('privacyDoes5')}</li></ul></div><div><p className="section-kicker">{t('whatKisaraDoesNot')}</p><ul><li>{t('privacyNot1')}</li><li>{t('privacyNot2')}</li><li>{t('privacyNot3')}</li><li>{t('privacyNot4')}</li></ul></div></div>
       <div className="privacy-facts"><article><span className="section-kicker">01</span><h3>{t('privacyMethodTitle')}</h3><p>{t('privacyMethodText')}</p></article><article><span className="section-kicker">02</span><h3>{t('privacyStorageTitle')}</h3><p>{t('privacyStorageText')}</p></article><article><span className="section-kicker">03</span><h3>{t('privacyNetworkTitle')}</h3><p>{t('privacyNetworkText')}</p></article></div>
       <div className="privacy-note"><Icon name="spark" size={17} /><p>{t('aiPrivacyNote')}</p></div>
    </section>}
    <footer className="info-footer"><span>{t('freeSoftwareNotice')}</span><a href="https://github.com/Kisaragilice/kisara-Image-Toolkit" target="_blank" rel="noreferrer">GitHub Repository <Icon name="arrow" size={13} /></a></footer>
  </main>
}

function InfoCard({ index, title, text, icon }: { index: string; title: string; text: string; icon: IconName }) {
  return <article className="info-card"><div className="info-card-top"><span>{index}</span><Icon name={icon} size={18} /></div><h2>{title}</h2><p>{text}</p></article>
}

type WorkspaceProps = {
  images: UploadedImage[]
  activeImage: UploadedImage
  activeTool: string
  projectName: string
  batchError: string
  batchItems: BatchItem[]
  batchProcessing: boolean
  batchProgress: number
  analysis: ImageAnalysis | null
  base64Data: string
  canRedo: boolean
  canUndo: boolean
  comparison: number
  error: string
  exportName: string
  fileInput: RefObject<HTMLInputElement | null>
  projectInput: RefObject<HTMLInputElement | null>
  isProcessing: boolean
  outputBlob: Blob | null
  processedUrl: string | null
  processingError: string
  mlProgress: number
  mlStage: string
  pickedColor: string
  settings: ImageSettings
  effectiveDimensions: { width: number; height: number } | null
  effectiveMimeType: string | null
  serverPhase: ServerPhase
  serverProgress: number
  serverStage: string
  serverError: string
  serverHealth: Health | null
  serverHealthError: string
  serverOptions: ServerToolOptions
  onServerOptionChange: (patch: Partial<ServerToolOptions>) => void
  onUpscale: () => void
  onCancelServer: () => void
  onComparisonChange: (value: number) => void
  onColorPick: (value: string) => void
  onCropAspectChange: (aspect: number | null) => void
  onCropChange: (patch: Partial<CropRect>) => void
  onDimensionChange: (field: 'width' | 'height', value: number) => void
  onCancelBatch: () => void
  onExport: () => void
  onExportFavicon: () => void
  onExportIco: () => void
  onExportBatch: () => void
  onSaveProject: () => void
  onRedo: () => void
  onExportNameChange: (name: string) => void
  onFileChange: (event: ChangeEvent<HTMLInputElement>) => void
  onProjectFileChange: (event: ChangeEvent<HTMLInputElement>) => void
  onReset: () => void
  onScaleChange: (percent: number) => void
  onSettingsChange: (patch: Partial<ImageSettings>) => void
  onSmartOptimize: () => void
  onUndo: () => void
  onRotationChange: (rotation: Rotation) => void
  onSelectImage: (id: string) => void
  onSelectTool: (id: string) => void
  onBase64Import: (value: string) => void
  onCanvasSample: (event: PointerEvent<HTMLDivElement>) => void
}

function Workspace({ images, activeImage, activeTool, analysis, base64Data, batchError, batchItems, batchProcessing, batchProgress, canRedo, canUndo, comparison, error, exportName, fileInput, projectInput, isProcessing, outputBlob, processedUrl, processingError, mlProgress, mlStage, pickedColor, projectName, settings, effectiveDimensions, effectiveMimeType, serverPhase, serverProgress, serverStage, serverError, serverHealth, serverHealthError, serverOptions, onServerOptionChange, onUpscale, onCancelServer, onComparisonChange, onColorPick, onCropAspectChange, onCropChange, onDimensionChange, onCancelBatch, onExport, onExportFavicon, onExportIco, onExportBatch, onSaveProject, onExportNameChange, onFileChange, onProjectFileChange, onReset, onRedo, onScaleChange, onSettingsChange, onRotationChange, onSelectImage, onSelectTool, onSmartOptimize, onUndo, onBase64Import, onCanvasSample }: WorkspaceProps) {
  const { t } = useI18n()
  const enabledTools = tools.filter(isToolEnabled)
  const currentTool = enabledTools.find((tool) => tool.id === activeTool) ?? enabledTools[0]
  const sections = [...new Set(enabledTools.map((tool) => tool.section))]
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({})
  const translationKey = (value: string) => value === 'Social / Web' ? 'socialWeb' : value.toLowerCase().replace(/[- ]([a-z])/g, (_, letter: string) => letter.toUpperCase()).replace('/', '')
  const previewUrl = activeTool === 'crop' ? activeImage.url : processedUrl ?? activeImage.url
  const outputSize = outputBlob ? formatBytes(outputBlob.size) : isProcessing ? 'Processing...' : '—'
  const savings = outputBlob ? getSavingsPercent(activeImage.file.size, outputBlob.size) : null
  const outputDimensions = effectiveDimensions ?? getCanvasDimensions(settings)
  const outputMimeType = effectiveMimeType ?? (settings.backgroundRemoval.enabled && settings.backgroundRemoval.mode === 'ml' ? 'image/png' : getOutputMimeType(settings.outputFormat, activeImage.file.type))
  const serverMode = isServerTool(activeTool)
  const translatedTool = t(translationKey(currentTool.id))

  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const stageRef = useRef<HTMLDivElement | null>(null)
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 })
  const [naturalSize, setNaturalSize] = useState({ width: 1, height: 1 })
  const [naturalLoaded, setNaturalLoaded] = useState(false)
  const activePointers = useRef(new Map<number, { x: number; y: number }>())
  const dragState = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null)
  const pinchState = useRef<{ distance: number; zoom: number; panX: number; panY: number; midX: number; midY: number } | null>(null)

  useEffect(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }, [activeImage.id])

  useEffect(() => {
    const element = stageRef.current
    if (!element) return
    const measure = () => setStageSize({ width: element.clientWidth, height: element.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    let cancelled = false
    setNaturalLoaded(false)
    const image = new Image()
    image.onload = () => {
      if (!cancelled && image.naturalWidth && image.naturalHeight) {
        setNaturalSize({ width: image.naturalWidth, height: image.naturalHeight })
        setNaturalLoaded(true)
      }
    }
    image.src = previewUrl
    return () => { cancelled = true }
  }, [previewUrl])

  const compactStage = stageSize.width > 0 && stageSize.width <= 620
  const maxFrameWidth = stageSize.width * (compactStage ? 0.9 : 0.73)
  const maxFrameHeight = compactStage
    ? stageSize.height * 0.82
    : Math.min(stageSize.height * 0.78, typeof window === 'undefined' ? 500 : window.innerHeight * 0.52, 500)
  const fitScale = stageSize.width > 0 && stageSize.height > 0
    ? Math.min(maxFrameWidth / naturalSize.width, maxFrameHeight / naturalSize.height, 1)
    : 1
  const frameWidth = Math.max(1, naturalSize.width * fitScale * zoom)
  const frameHeight = Math.max(1, naturalSize.height * fitScale * zoom)
  const frameReady = naturalLoaded && stageSize.width > 0 && stageSize.height > 0

  const clampPan = (value: { x: number; y: number }, zoomValue: number) => {
    const width = naturalSize.width * fitScale * zoomValue
    const height = naturalSize.height * fitScale * zoomValue
    const maxX = Math.max(0, (width - stageSize.width) / 2)
    const maxY = Math.max(0, (height - stageSize.height) / 2)
    return { x: Math.min(maxX, Math.max(-maxX, value.x)), y: Math.min(maxY, Math.max(-maxY, value.y)) }
  }

  const updateZoom = (next: number) => {
    const value = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next))
    setZoom(value)
    setPan((current) => clampPan(current, value))
  }

  const resetView = () => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }

  const pointerDistance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)
  const pointerMidpoint = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

  function onStagePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (activeTool === 'crop') return
    if ((event.target as HTMLElement).closest('.comparison-control')) return
    activePointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (activePointers.current.size === 1) {
      dragState.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y }
      pinchState.current = null
    } else if (activePointers.current.size === 2) {
      const [first, second] = [...activePointers.current.values()]
      const midpoint = pointerMidpoint(first, second)
      pinchState.current = { distance: Math.max(1, pointerDistance(first, second)), zoom, panX: pan.x, panY: pan.y, midX: midpoint.x, midY: midpoint.y }
      dragState.current = null
    }
    if (zoom > 1 || activePointers.current.size > 1) {
      for (const pointerId of activePointers.current.keys()) {
        if (!event.currentTarget.hasPointerCapture(pointerId)) event.currentTarget.setPointerCapture(pointerId)
      }
    }
  }

  function onStagePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!activePointers.current.has(event.pointerId)) return
    activePointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (activePointers.current.size >= 2 && pinchState.current) {
      const [first, second] = [...activePointers.current.values()]
      const start = pinchState.current
      const distance = Math.max(1, pointerDistance(first, second))
      const midpoint = pointerMidpoint(first, second)
      const targetZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, start.zoom * (distance / start.distance)))
      const ratio = targetZoom / start.zoom
      const bounds = event.currentTarget.getBoundingClientRect()
      const centerX = bounds.left + bounds.width / 2
      const centerY = bounds.top + bounds.height / 2
      const nextPan = {
        x: (midpoint.x - centerX) - ratio * ((start.midX - centerX) - start.panX),
        y: (midpoint.y - centerY) - ratio * ((start.midY - centerY) - start.panY),
      }
      setZoom(targetZoom)
      setPan(clampPan(nextPan, targetZoom))
    } else if (activePointers.current.size === 1 && dragState.current && zoom > 1) {
      const start = dragState.current
      setPan(clampPan({ x: start.panX + (event.clientX - start.x), y: start.panY + (event.clientY - start.y) }, zoom))
    }
  }

  function onStagePointerEnd(event: PointerEvent<HTMLDivElement>) {
    activePointers.current.delete(event.pointerId)
    if (activePointers.current.size < 2) pinchState.current = null
    if (activePointers.current.size === 0) {
      dragState.current = null
    } else if (activePointers.current.size === 1) {
      const [remaining] = [...activePointers.current.values()]
      dragState.current = { x: remaining.x, y: remaining.y, panX: pan.x, panY: pan.y }
    }
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }
  return <main className="workspace-shell">
    <a className="skip-link" href="#workspace-canvas">Skip to image canvas</a>
    <header className="workspace-topbar">
      <Logo compact />
      <div className="project-breadcrumb"><span>{t('projects')}</span><Icon name="chevron" size={13} /><strong title={projectName}>{projectName}</strong></div>
      <div className="topbar-actions">
        <span className={`server-badge ${serverHealth ? (serverHealth.status === 'ok' ? 'is-online' : 'is-warn') : serverHealthError ? 'is-offline' : 'is-checking'}`} title={serverHealthError || serverHealth?.status || ''}>
          <span /> {serverHealth ? (serverHealth.status === 'ok' ? t('serverOnline') : t('serverDegraded')) : serverHealthError ? t('serverOffline') : t('serverChecking')}
        </span>
        <span className="saved-status"><span /> {t('savedLocally')}</span>
        <button className="button button-secondary project-action" type="button" onClick={() => projectInput.current?.click()}>{t('openProject')} <Icon name="folder" size={14} /></button>
        <button className="button button-primary project-action" type="button" disabled={isProcessing} onClick={onSaveProject}>{t('saveProject')} <Icon name="download" size={14} /></button>
        <button className="icon-button" aria-label="Undo" type="button" disabled={!canUndo} onClick={onUndo}><Icon name="refresh" size={17} /></button>
        <button className="icon-button redo-button" aria-label="Redo" type="button" disabled={!canRedo} onClick={onRedo}><Icon name="refresh" size={17} /></button>
        <ThemeSwitcher /><button className="button button-secondary" type="button" onClick={onReset}>{t('newProject')} <span className="shortcut">⌘ N</span></button>
      </div>
    </header>
    <div className="workspace-body">
      <aside className="tool-sidebar" aria-label="Image tools">
        <div className="sidebar-label">{t('tools')}</div>
          {sections.map((section) => {
            const sectionTools = enabledTools.filter((tool) => tool.section === section)
            const collapsed = collapsedSections[section] ?? false
            const meta = sectionMeta[section]
            return <div className={`tool-group ${collapsed ? 'is-collapsed' : ''}`} key={section}>
              <button className="tool-section-heading" type="button" aria-expanded={!collapsed} onClick={() => setCollapsedSections((current) => ({ ...current, [section]: !collapsed }))}>
                <span className="tool-section-heading-copy"><Icon name={meta.icon} size={13} /><span><strong>{t(translationKey(section))}</strong><small>{t(meta.description)}</small></span></span>
                <span className="tool-section-heading-meta"><b>{sectionTools.length}</b><Icon name="chevron" size={12} /></span>
              </button>
              {!collapsed && sectionTools.map((tool) => <button key={tool.id} className={`tool-button ${activeTool === tool.id ? 'is-active' : ''}`} aria-pressed={activeTool === tool.id} onClick={() => onSelectTool(tool.id)} title={tool.label} type="button">
                <Icon name={tool.icon} size={17} /><span>{t(translationKey(tool.id))}</span>{isGpuTool(tool.id) ? <small>GPU</small> : isServerTool(tool.id) ? <small>CPU</small> : tool.id === 'remove-background' ? <small>LOCAL</small> : null}
              </button>)}
            </div>
          })}
        <div className="sidebar-bottom"><div className="privacy-card"><Icon name="lock" size={15} /><span><strong>{t('privateByDesign')}</strong><small>{t('serverPrivacyShort')}</small></span></div></div>
      </aside>
      <section id="workspace-canvas" className="canvas-panel" aria-label="Image preview" aria-busy={isProcessing}>
        <div className="canvas-toolbar">
          <div className="image-tabs">
            {images.map((image, index) => <button key={image.id} className={`image-tab ${image.id === activeImage.id ? 'is-active' : ''}`} aria-label={`Select ${image.file.name}`} aria-pressed={image.id === activeImage.id} onClick={() => onSelectImage(image.id)} type="button" title={image.file.name}>
              <img src={image.url} alt="" /><span>{index + 1}</span>
            </button>)}
            <button className="add-image-button" type="button" aria-label="Add images" onClick={() => fileInput.current?.click()}><Icon name="plus" size={16} /></button>
          </div>
          <div className="canvas-controls">
            <button className="icon-button" aria-label="Zoom out" type="button" disabled={zoom <= MIN_ZOOM} onClick={() => updateZoom(zoom / ZOOM_STEP)}><Icon name="minus" size={16} /></button>
            <span className="zoom-value">{Math.round(zoom * 100)}%</span>
            <button className="icon-button" aria-label="Zoom in" type="button" disabled={zoom >= MAX_ZOOM} onClick={() => updateZoom(zoom * ZOOM_STEP)}><Icon name="plus" size={16} /></button>
            <span className="control-divider" />
            <button className="view-button" type="button" aria-label="Reset zoom and position" onClick={resetView}>Reset <Icon name="refresh" size={13} /></button>
          </div>
          </div>
           <div
             ref={stageRef}
             className={`canvas-stage checkerboard ${activeTool === 'color-picker' ? 'is-sampling' : ''} ${zoom > 1 ? 'is-zoomed' : ''}`}
             onPointerDown={activeTool === 'color-picker' ? onCanvasSample : onStagePointerDown}
             onPointerMove={onStagePointerMove}
             onPointerUp={onStagePointerEnd}
             onPointerCancel={onStagePointerEnd}
           >
            <div
              className={`image-frame ${frameReady ? '' : 'is-measuring'}`}
              style={{ width: `${frameWidth}px`, height: `${frameHeight}px`, transform: `translate3d(${pan.x}px, ${pan.y}px, 0)` }}
            >
              <img className="preview-image" src={previewUrl} alt={activeImage.file.name} draggable={false} />
              <div className="comparison-overlay" style={{ clipPath: `inset(0 ${Math.max(0, 100 - comparison)}% 0 0)` }}><img className="preview-image" src={activeImage.url} alt="Original image comparison" draggable={false} /></div>
              <div className="comparison-handle" style={{ left: `${comparison}%` }}><span><Icon name="compare" size={14} /></span></div>
              {activeTool === 'crop' && <CropOverlay crop={settings.crop} imageWidth={activeImage.width} imageHeight={activeImage.height} onCropChange={onCropChange} />}
            </div>
            <label className="comparison-control"><span>{t('original')}</span><input type="range" min="0" max="100" value={comparison} onChange={(event) => onComparisonChange(Number(event.target.value))} aria-label="Before and after comparison" /><span>{t('preview')}</span></label>
            {serverMode && (serverPhase === 'queued' || serverPhase === 'processing') && <div className="canvas-processing"><span className="processing-pulse" /><div><strong>{serverPhase === 'queued' ? t('queued') : serverStage || t('serverProcessing')}</strong><small>{serverProgress}%</small></div><div className="canvas-progress-track"><span style={{ width: `${serverProgress}%` }} /></div></div>}
          </div>
          <div className="canvas-footer"><span><Icon name="image" size={14} /> {outputDimensions.width} × {outputDimensions.height}px</span><span className="footer-dot" /><span>{extensionForType(outputMimeType)}</span><span className="footer-dot" /><span>{outputSize}</span>{savings !== null && <><span className="footer-dot" /><span className="savings-text">-{savings}%</span></>}</div>
        </section>
      <aside className="settings-panel" aria-label={`${translatedTool} settings`}>
         <div className="settings-heading"><div><span className="settings-kicker">{t(translationKey(currentTool.section))}</span><h2>{translatedTool}</h2></div><span className="panel-indicator" aria-hidden="true"><Icon name={serverMode ? (isGpuTool(activeTool) ? 'gpu' : 'cpu') : 'layers'} size={15} /></span></div>
         {serverMode && <div className={`server-context-strip ${isGpuTool(activeTool) ? 'is-gpu' : ''}`}><Icon name={isGpuTool(activeTool) ? 'gpu' : 'cpu'} size={14} /><span><strong>{isGpuTool(activeTool) ? t('gpuProcessing') : t('cpuProcessing')}</strong><small>{activeTool === 'background-removal' ? t('serverRemovalProcessingHint') : isGpuTool(activeTool) ? t('gpuProcessingHint') : t('cpuProcessingHint')}</small></span></div>}
         {activeTool === 'compress' && <CompressSettings settings={settings} outputSize={outputSize} activeImage={activeImage} onSettingsChange={onSettingsChange} onSmartOptimize={onSmartOptimize} />}
         {activeTool === 'resize' && <ResizeSettings settings={settings} onDimensionChange={onDimensionChange} onScaleChange={onScaleChange} onSettingsChange={onSettingsChange} />}
         {activeTool === 'canvas' && <CanvasSettings settings={settings} onSettingsChange={onSettingsChange} onDimensionChange={onDimensionChange} />}
        {activeTool === 'convert' && <ConvertSettings settings={settings} onSettingsChange={onSettingsChange} />}
        {activeTool === 'crop' && <CropSettings crop={settings.crop} onCropAspectChange={onCropAspectChange} onCropChange={onCropChange} />}
        {activeTool === 'rotate' && <RotateSettings settings={settings} onRotationChange={onRotationChange} onSettingsChange={onSettingsChange} />}
         {activeTool === 'adjust' && <AdjustSettings adjustments={settings.adjustments} onAdjustmentChange={(patch) => onSettingsChange({ adjustments: { ...settings.adjustments, ...patch } })} />}
         {activeTool === 'grayscale' && <ServerInfoCard tool="grayscale" />}
         {activeTool === 'equalize' && <EqualizeSettings options={serverOptions} onChange={onServerOptionChange} />}
         {activeTool === 'denoise' && <DenoiseSettings options={serverOptions} onChange={onServerOptionChange} />}
         {activeTool === 'threshold' && <ThresholdSettings options={serverOptions} onChange={onServerOptionChange} />}
         {activeTool === 'sharpen' && <SharpenSettings options={serverOptions} onChange={onServerOptionChange} />}
         {activeTool === 'ai-upscale' && <UpscaleSettings options={serverOptions} health={serverHealth} healthError={serverHealthError} phase={serverPhase} progress={serverProgress} stage={serverStage} error={serverError} disabled={isProcessing} onOptionsChange={onServerOptionChange} onRun={onUpscale} onCancel={onCancelServer} />}
         {activeTool === 'metadata' && <MetadataSettings />}
         {activeTool === 'base64' && <Base64Settings value={base64Data} />}
         {activeTool === 'base64-image' && <Base64ImportSettings onImport={onBase64Import} />}
         {activeTool === 'color-picker' && <ColorPickerSettings color={pickedColor} onColorPick={onColorPick} />}
         {activeTool === 'comparison' && <ComparisonSettings />}
         {activeTool === 'colors' && <AnalysisSettings analysis={analysis} mode="colors" />}
         {activeTool === 'palette' && <AnalysisSettings analysis={analysis} mode="palette" />}
         {activeTool === 'histogram' && <AnalysisSettings analysis={analysis} mode="histogram" />}
         {activeTool === 'svg-rasterize' && <SvgSettings settings={settings} onSettingsChange={onSettingsChange} />}
         {activeTool === 'ico' && <IcoSettings onExport={onExportIco} />}
         {activeTool === 'favicon' && <IcoSettings onExport={onExportFavicon} favicon />}
         {['youtube', 'instagram-post', 'instagram-story', 'x-image', 'discord', 'github-preview', 'og-image'].includes(activeTool) && <SocialSettings tool={activeTool} settings={settings} onSettingsChange={onSettingsChange} />}
        {activeTool === 'remove-background' && <BackgroundSettings backgroundRemoval={settings.backgroundRemoval} isProcessing={isProcessing} mlProgress={mlProgress} mlStage={mlStage} processingError={processingError} onBackgroundChange={(patch) => onSettingsChange({ outputFormat: patch.mode === 'ml' ? 'image/png' : settings.outputFormat, backgroundRemoval: { ...settings.backgroundRemoval, ...patch } })} />}
        {activeTool === 'background-removal' && <ServerBackgroundSettings options={serverOptions} health={serverHealth} healthError={serverHealthError} onOptionsChange={onServerOptionChange} />}
        {activeTool === 'export' && <ExportSettings exportName={exportName} onExportNameChange={onExportNameChange} settings={settings} onSettingsChange={onSettingsChange} />}
        {serverMode && activeTool !== 'ai-upscale' && <ServerProgressCard phase={serverPhase} progress={serverProgress} stage={serverStage} error={serverError} onCancel={onCancelServer} />}
         {!['compress', 'resize', 'canvas', 'convert', 'crop', 'rotate', 'adjust', 'grayscale', 'equalize', 'denoise', 'threshold', 'sharpen', 'ai-upscale', 'background-removal', 'metadata', 'base64', 'base64-image', 'color-picker', 'comparison', 'colors', 'palette', 'histogram', 'svg-rasterize', 'ico', 'favicon', 'youtube', 'instagram-post', 'instagram-story', 'x-image', 'discord', 'github-preview', 'og-image', 'remove-background', 'export'].includes(activeTool) && <ToolPlaceholder tool={currentTool} />}
        {processingError && <p className="processing-error" role="alert" aria-live="assertive"><Icon name="close" size={14} /> {processingError}</p>}
        {images.length > 1 && <BatchQueue items={batchItems} progress={batchProgress} isProcessing={batchProcessing} error={batchError} onCancel={onCancelBatch} />}
        <div className="settings-export"><div className="output-line"><span>{t('optimizedSize')}</span><strong>{outputSize}</strong></div><button className="button button-primary export-button" type="button" disabled={!outputBlob || isProcessing} onClick={onExport}><Icon name="download" size={16} /> {isProcessing ? t('processing') : t('exportImage')} <Icon name="arrow" size={15} /></button><p>{t(serverMode ? 'processedOnServer' : 'processingLocally')}</p></div>
        {images.length > 1 && <button className="button button-secondary batch-export-button" type="button" disabled={batchProcessing} onClick={onExportBatch}><Icon name="layers" size={16} /> {batchProcessing ? `${t('processing')} ${batchProgress}%` : t('downloadZip')}</button>}
      </aside>
    </div>
    {error && <div className="workspace-error" role="alert" aria-live="assertive"><Icon name="close" size={15} /> {error}</div>}
    <input ref={fileInput} className="visually-hidden" type="file" accept={ACCEPTED_TYPES.join(',')} multiple onChange={onFileChange} />
    <input ref={projectInput} className="visually-hidden" type="file" accept=".kisara,application/zip" onChange={onProjectFileChange} />
    <button className="mobile-add" type="button" onClick={() => fileInput.current?.click()} aria-label="Add image"><Icon name="plus" size={21} /></button>
  </main>
}

function CropOverlay({ crop, imageWidth, imageHeight, onCropChange }: { crop: CropRect; imageWidth: number; imageHeight: number; onCropChange: (patch: Partial<CropRect>) => void }) {
  const drag = useRef<{ handle: CropHandle; startX: number; startY: number; startCrop: CropRect } | null>(null)
  const handles: CropHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
  const cropStyle = { left: `${crop.x / imageWidth * 100}%`, top: `${crop.y / imageHeight * 100}%`, width: `${crop.width / imageWidth * 100}%`, height: `${crop.height / imageHeight * 100}%` }

  function startDrag(event: PointerEvent<HTMLButtonElement>, handle: CropHandle) {
    event.preventDefault()
    event.stopPropagation()
    drag.current = { handle, startX: event.clientX, startY: event.clientY, startCrop: crop }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return
    const surface = event.currentTarget.getBoundingClientRect()
    const deltaX = (event.clientX - drag.current.startX) / surface.width * imageWidth
    const deltaY = (event.clientY - drag.current.startY) / surface.height * imageHeight
    const start = drag.current.startCrop
    let left = start.x
    let top = start.y
    let right = start.x + start.width
    let bottom = start.y + start.height
    const handle = drag.current.handle
    if (handle.includes('w')) left = Math.max(0, Math.min(right - 1, start.x + deltaX))
    if (handle.includes('e')) right = Math.min(imageWidth, Math.max(left + 1, start.x + start.width + deltaX))
    if (handle.includes('n')) top = Math.max(0, Math.min(bottom - 1, start.y + deltaY))
    if (handle.includes('s')) bottom = Math.min(imageHeight, Math.max(top + 1, start.y + start.height + deltaY))
    onCropChange({ x: Math.round(left), y: Math.round(top), width: Math.round(right - left), height: Math.round(bottom - top) })
  }

  function endDrag() {
    drag.current = null
  }

  return <div className="crop-interaction-surface" onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
    <div className="crop-box" style={cropStyle}>
      <div className="crop-grid-lines" aria-hidden="true" />
      {handles.map((handle) => <button key={handle} className={`crop-handle crop-handle-${handle}`} data-testid={`crop-handle-${handle}`} aria-label={`Resize crop ${handle}`} type="button" onPointerDown={(event) => startDrag(event, handle)} />)}
    </div>
  </div>
}

function FormatOptions({ settings, onSettingsChange }: { settings: ImageSettings; onSettingsChange: (patch: Partial<ImageSettings>) => void }) {
  const mlRequiresPng = settings.backgroundRemoval.enabled && settings.backgroundRemoval.mode === 'ml'
  const { t } = useI18n()
  return <>
    <span className="field-label">{t('outputFormat')}</span>
    <div className="format-options format-options-wide">
      {outputFormats.map((format) => <button key={format.value} className={`format-option ${settings.outputFormat === format.value ? 'is-selected' : ''}`} type="button" disabled={mlRequiresPng && format.value !== 'image/png'} onClick={() => onSettingsChange({ outputFormat: format.value })} aria-pressed={settings.outputFormat === format.value}>
        {format.value === 'original' ? t('original') : format.label}{settings.outputFormat === format.value && <Icon name="check" size={14} />}
      </button>)}
    </div>
  </>
}

function QualityControl({ settings, onSettingsChange }: { settings: ImageSettings; onSettingsChange: (patch: Partial<ImageSettings>) => void }) {
  const { t } = useI18n()
  if (!supportsQuality(settings.outputFormat)) return null
  const qualityDescription = settings.quality < 60 ? t('smallerFile') : settings.quality > 88 ? t('higherQuality') : t('balanced')
  return <>
    <label className="field-label" htmlFor="quality">{t('quality')} <span>{qualityDescription}</span></label>
    <div className="quality-row"><input id="quality" type="range" min="1" max="100" value={settings.quality} onChange={(event) => onSettingsChange({ quality: Number(event.target.value) })} /><strong>{settings.quality}</strong></div>
    <div className="quality-scale"><span>{t('smallerFile')}</span><span>{t('higherQuality')}</span></div>
  </>
}

function CompressSettings({ settings, outputSize, activeImage, onSettingsChange, onSmartOptimize }: { settings: ImageSettings; outputSize: string; activeImage: UploadedImage; onSettingsChange: (patch: Partial<ImageSettings>) => void; onSmartOptimize: () => void }) {
  const { t } = useI18n()
  return <div className="settings-content">
    <p className="settings-intro">{t('compressIntro')}</p>
    <button className="smart-optimize-button" type="button" onClick={onSmartOptimize}><Icon name="spark" size={15} /><span><strong>{t('smartOptimize')}</strong><small>{t('smartOptimizeHint')}</small></span><Icon name="arrow" size={14} /></button>
    <QualityControl settings={settings} onSettingsChange={onSettingsChange} />
    <div className="setting-divider" />
    <FormatOptions settings={settings} onSettingsChange={onSettingsChange} />
    <div className="setting-divider" />
    <div className="info-row"><span>{t('originalSize')}</span><strong>{formatBytes(activeImage.file.size)}</strong></div>
    <div className="info-row"><span>{t('optimizedSize')}</span><strong>{outputSize}</strong></div>
  </div>
}

function ResizeSettings({ settings, onDimensionChange, onScaleChange, onSettingsChange }: { settings: ImageSettings; onDimensionChange: (field: 'width' | 'height', value: number) => void; onScaleChange: (percent: number) => void; onSettingsChange: (patch: Partial<ImageSettings>) => void }) {
  const { t } = useI18n()
  const presets = [25, 50, 75, 100]
  return <div className="settings-content">
    <p className="settings-intro">{t('resizeIntro')}</p>
    <div className="dimension-grid">
      <label className="dimension-field">{t('width')} <input type="number" min="1" value={settings.width} onChange={(event) => onDimensionChange('width', Number(event.target.value))} /><span>px</span></label>
      <label className="dimension-field">{t('height')} <input type="number" min="1" value={settings.height} onChange={(event) => onDimensionChange('height', Number(event.target.value))} /><span>px</span></label>
    </div>
    <button className={`lock-toggle ${settings.maintainAspectRatio ? 'is-locked' : ''}`} type="button" onClick={() => onSettingsChange({ maintainAspectRatio: !settings.maintainAspectRatio })}><Icon name="lock" size={14} /> {t('aspectRatio')}</button>
    <div className="setting-divider" />
    <span className="field-label">{t('scale')}</span>
    <div className="preset-options">{presets.map((preset) => <button key={preset} className="preset-button" type="button" onClick={() => onScaleChange(preset)}>{preset}%</button>)}</div>
    <div className="preset-options preset-pixels"><button type="button" onClick={() => onDimensionChange('width', 1920)}>1920px</button><button type="button" onClick={() => onDimensionChange('width', 1280)}>1280px</button><button type="button" onClick={() => onDimensionChange('width', 720)}>720px</button></div>
  </div>
}

function ConvertSettings({ settings, onSettingsChange }: { settings: ImageSettings; onSettingsChange: (patch: Partial<ImageSettings>) => void }) {
  const { t } = useI18n()
  return <div className="settings-content">
    <p className="settings-intro">{t('outputFormat')}</p>
    <FormatOptions settings={settings} onSettingsChange={onSettingsChange} />
    <div className="setting-divider" />
    <QualityControl settings={settings} onSettingsChange={onSettingsChange} />
  </div>
}

function ServerInfoCard({ tool }: { tool: string }) {
  const { t } = useI18n()
  const descriptions: Record<string, string> = {
    grayscale: t('grayscaleIntro'),
  }
  return <div className="settings-content">
    <p className="settings-intro">{descriptions[tool] ?? t('serverCpuIntro')}</p>
    <div className="metadata-clean-card"><Icon name="cpu" size={15} /><span><strong>{t('serverCpuTitle')}</strong><small>{t('serverCpuIntro')}</small></span></div>
  </div>
}

function ServerSlider({ id, label, value, min, max, step = 1, suffix = '', onChange }: { id: string; label: string; value: number; min: number; max: number; step?: number; suffix?: string; onChange: (value: number) => void }) {
  return <label className="adjustment-control" htmlFor={id}><span>{label}</span><div><input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} /><strong>{value}{suffix}</strong></div></label>
}

function EqualizeSettings({ options, onChange }: { options: ServerToolOptions; onChange: (patch: Partial<ServerToolOptions>) => void }) {
  const { t } = useI18n()
  return <div className="settings-content adjustments-content">
    <p className="settings-intro">{t('equalizeIntro')}</p>
    <ServerSlider id="equalize-clip" label={t('clipLimit')} value={options.equalizeClip} min={0.5} max={10} step={0.5} onChange={(value) => onChange({ equalizeClip: value })} />
    <p className="settings-note">{t('equalizeHint')}</p>
  </div>
}

function DenoiseSettings({ options, onChange }: { options: ServerToolOptions; onChange: (patch: Partial<ServerToolOptions>) => void }) {
  const { t } = useI18n()
  return <div className="settings-content adjustments-content">
    <p className="settings-intro">{t('denoiseIntro')}</p>
    <ServerSlider id="denoise-strength" label={t('strength')} value={options.denoiseStrength} min={1} max={30} onChange={(value) => onChange({ denoiseStrength: value })} />
    <p className="settings-note">{t('denoiseHint')}</p>
  </div>
}

function ThresholdSettings({ options, onChange }: { options: ServerToolOptions; onChange: (patch: Partial<ServerToolOptions>) => void }) {
  const { t } = useI18n()
  return <div className="settings-content">
    <p className="settings-intro">{t('thresholdIntro')}</p>
    <span className="field-label">{t('thresholdMethod')}</span>
    <div className="preset-options preset-pixels">
      {(['otsu', 'binary', 'adaptive'] as const).map((method) => <button key={method} className={options.thresholdMethod === method ? 'is-selected' : ''} type="button" onClick={() => onChange({ thresholdMethod: method })}>{method === 'otsu' ? 'Otsu' : method === 'binary' ? t('binary') : t('adaptive')}</button>)}
    </div>
    {options.thresholdMethod !== 'otsu' && <div className="setting-divider" />}
    {options.thresholdMethod !== 'otsu' && <ServerSlider id="threshold-value" label={options.thresholdMethod === 'adaptive' ? t('adaptiveOffset') : t('thresholdValue')} value={options.thresholdValue} min={0} max={255} onChange={(value) => onChange({ thresholdValue: value })} />}
    <p className="settings-note">{t('thresholdHint')}</p>
  </div>
}

function SharpenSettings({ options, onChange }: { options: ServerToolOptions; onChange: (patch: Partial<ServerToolOptions>) => void }) {
  const { t } = useI18n()
  return <div className="settings-content adjustments-content">
    <p className="settings-intro">{t('sharpenIntro')}</p>
    <ServerSlider id="sharpen-amount" label={t('amount')} value={options.sharpenAmount} min={0} max={300} step={5} suffix="%" onChange={(value) => onChange({ sharpenAmount: value })} />
    <ServerSlider id="sharpen-radius" label={t('radius')} value={options.sharpenRadius} min={0.3} max={10} step={0.1} suffix="px" onChange={(value) => onChange({ sharpenRadius: value })} />
    <p className="settings-note">{t('sharpenHint')}</p>
  </div>
}

function ServerProgressCard({ phase, progress, stage, error, onCancel }: { phase: ServerPhase; progress: number; stage: string; error: string; onCancel: () => void }) {
  const { t } = useI18n()
  if (phase === 'idle') return null
  const active = phase === 'queued' || phase === 'processing'
  return <div className={`server-progress-card is-${phase}`} aria-live="polite">
    <div className="batch-heading"><span className="field-label">{active ? t('serverProcessing') : phase === 'success' ? t('serverReady') : t('serverStatus')}</span>{active && <button className="batch-cancel" type="button" onClick={onCancel}>{t('cancel')}</button>}</div>
    <div className="batch-progress"><span style={{ width: `${phase === 'success' ? 100 : progress}%` }} /></div>
    <small>{stage || (phase === 'queued' ? t('queued') : '')} {active ? `· ${progress}%` : ''}</small>
    {error && <p className="batch-error" role="alert">{error}</p>}
  </div>
}

function UpscaleSettings({ options, health, healthError, phase, progress, stage, error, disabled, onOptionsChange, onRun, onCancel }: { options: ServerToolOptions; health: Health | null; healthError: string; phase: ServerPhase; progress: number; stage: string; error: string; disabled: boolean; onOptionsChange: (patch: Partial<ServerToolOptions>) => void; onRun: () => void; onCancel: () => void }) {
  const { t } = useI18n()
  const available = health?.upscaler.available ?? false
  const models = health?.upscaler.models?.length ? health.upscaler.models : [options.upscaleModel]
  const deviceMode = health?.upscaler.device_mode ?? 'auto'
  const deviceName = health?.upscaler.gpu_available
    ? health.upscaler.devices.find((device) => !device.name.toLowerCase().includes('llvmpipe'))?.name ?? 'GPU'
    : deviceMode === 'cpu' ? t('cpuFallback') : t('gpuWorkerAuto')
  const busy = phase === 'queued' || phase === 'processing'
  return <div className="settings-content">
    <p className="settings-intro">{t('upscaleIntro')}</p>
    <div className="local-ai-card"><Icon name="gpu" size={16} /><div><strong>{available ? `Real-ESRGAN · ${deviceName}` : t('upscalerUnavailable')}</strong><small>{available ? t('upscaleEngineHint') : (healthError || t('upscalerUnavailableHint'))}</small></div></div>
    <span className="field-label">{t('upscaleScale')}</span>
    <div className="ai-mode-options">
      <button className={options.upscaleScale === 2 ? 'is-selected' : ''} type="button" onClick={() => onOptionsChange({ upscaleScale: 2 })}>2×</button>
      <button className={options.upscaleScale === 4 ? 'is-selected' : ''} type="button" onClick={() => onOptionsChange({ upscaleScale: 4 })}>4×</button>
    </div>
    <label className="field-label" htmlFor="upscale-model">{t('model')}</label>
    <select className="text-input server-select" id="upscale-model" value={options.upscaleModel} onChange={(event) => onOptionsChange({ upscaleModel: event.target.value })}>
      {models.map((model) => <option key={model} value={model}>{model === 'auto' ? 'Auto · 2× x2plus / 4× x4plus' : model}</option>)}
    </select>
    <div className="setting-divider" />
    <span className="field-label">{t('tileSize')}</span>
    <div className="preset-options"><button className={options.upscaleTile === 0 ? 'is-selected' : ''} type="button" onClick={() => onOptionsChange({ upscaleTile: 0 })}>Auto</button><button className={options.upscaleTile === 256 ? 'is-selected' : ''} type="button" onClick={() => onOptionsChange({ upscaleTile: 256 })}>256</button><button className={options.upscaleTile === 384 ? 'is-selected' : ''} type="button" onClick={() => onOptionsChange({ upscaleTile: 384 })}>384</button><button className={options.upscaleTile === 512 ? 'is-selected' : ''} type="button" onClick={() => onOptionsChange({ upscaleTile: 512 })}>512</button></div>
    <div className="setting-divider" />
    <span className="field-label">{t('outputFormat')}</span>
    <div className="preset-options preset-pixels">{(['png', 'jpeg', 'webp'] as const).map((format) => <button key={format} className={options.upscaleFormat === format ? 'is-selected' : ''} type="button" onClick={() => onOptionsChange({ upscaleFormat: format })}>{format.toUpperCase()}</button>)}</div>
    {options.upscaleFormat !== 'png' && <div className="upscale-quality"><ServerSlider id="upscale-quality" label={t('quality')} value={options.upscaleQuality} min={1} max={100} onChange={(value) => onOptionsChange({ upscaleQuality: value })} /></div>}
    <div className="upscale-action">
      {busy ? <button className="button button-secondary wide-button" type="button" onClick={onCancel}>{t('cancel')}</button> : <button className="button button-primary wide-button" type="button" disabled={!available || disabled} onClick={onRun}><Icon name="spark" size={16} /> {t('runUpscale')}</button>}
    </div>
    <ServerProgressCard phase={phase} progress={progress} stage={stage} error={error} onCancel={onCancel} />
    <p className="settings-note">{t('upscaleHint')}</p>
  </div>
}

function ExportSettings({ exportName, settings, onExportNameChange, onSettingsChange }: { exportName: string; settings: ImageSettings; onExportNameChange: (name: string) => void; onSettingsChange: (patch: Partial<ImageSettings>) => void }) {
  const { t } = useI18n()
  return <div className="settings-content">
    <p className="settings-intro">{t('exportImage')}</p>
    <label className="field-label" htmlFor="filename">{t('filename')}</label>
    <input className="text-input" id="filename" value={exportName} onChange={(event) => onExportNameChange(event.target.value)} />
    <div className="metadata-clean-card" data-testid="metadata-status"><Icon name="check" size={15} /><span><strong>{t('metadataCleaned')}</strong><small>{t('metadataDescription')}</small></span></div>
    <div className="setting-divider" />
    <FormatOptions settings={settings} onSettingsChange={onSettingsChange} />
    <div className="setting-divider" />
    <QualityControl settings={settings} onSettingsChange={onSettingsChange} />
  </div>
}

function CropSettings({ crop, onCropAspectChange, onCropChange }: { crop: CropRect; onCropAspectChange: (aspect: number | null) => void; onCropChange: (patch: Partial<CropRect>) => void }) {
  const { t } = useI18n()
  const ratios: Array<{ label: string; value: number | null }> = [
    { label: 'Free', value: null },
    { label: '1:1', value: 1 },
    { label: '4:3', value: 4 / 3 },
    { label: '16:9', value: 16 / 9 },
    { label: '3:2', value: 3 / 2 },
  ]
  return <div className="settings-content">
    <p className="settings-intro">{t('cropIntro')}</p>
    <span className="field-label">{t('aspectRatio')}</span>
    <div className="preset-options crop-ratios">{ratios.map((ratio) => <button key={ratio.label} type="button" onClick={() => onCropAspectChange(ratio.value)}>{ratio.label}</button>)}</div>
    <div className="setting-divider" />
    <div className="dimension-grid crop-fields">
      <label className="dimension-field">X <input type="number" min="0" value={crop.x} onChange={(event) => onCropChange({ x: Number(event.target.value) })} /><span>px</span></label>
      <label className="dimension-field">Y <input type="number" min="0" value={crop.y} onChange={(event) => onCropChange({ y: Number(event.target.value) })} /><span>px</span></label>
      <label className="dimension-field">{t('width')} <input type="number" min="1" value={crop.width} onChange={(event) => onCropChange({ width: Number(event.target.value) })} /><span>px</span></label>
      <label className="dimension-field">{t('height')} <input type="number" min="1" value={crop.height} onChange={(event) => onCropChange({ height: Number(event.target.value) })} /><span>px</span></label>
    </div>
    <button className="button button-ghost crop-reset" type="button" onClick={() => onCropAspectChange(null)}>{t('resetCrop')}</button>
  </div>
}

function RotateSettings({ settings, onRotationChange, onSettingsChange }: { settings: ImageSettings; onRotationChange: (rotation: Rotation) => void; onSettingsChange: (patch: Partial<ImageSettings>) => void }) {
  const { t } = useI18n()
  const angles: Rotation[] = [0, 90, 180, 270]
  return <div className="settings-content">
    <p className="settings-intro">{t('rotateIntro')}</p>
    <span className="field-label">Rotation</span>
    <div className="preset-options rotation-options">{angles.map((angle) => <button className={settings.rotation === angle ? 'is-selected' : ''} key={angle} type="button" onClick={() => onRotationChange(angle)}>{angle}°</button>)}</div>
    <div className="setting-divider" />
    <span className="field-label">{t('flip')}</span>
    <div className="flip-options"><button className={`flip-button ${settings.flipX ? 'is-selected' : ''}`} type="button" onClick={() => onSettingsChange({ flipX: !settings.flipX })}><Icon name="compare" size={15} /> {t('horizontal')}</button><button className={`flip-button ${settings.flipY ? 'is-selected' : ''}`} type="button" onClick={() => onSettingsChange({ flipY: !settings.flipY })}><Icon name="compare" size={15} /> {t('vertical')}</button></div>
  </div>
}

function AdjustmentSlider({ id, label, value, min, max, onChange }: { id: string; label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  return <label className="adjustment-control" htmlFor={id}><span>{label}</span><div><input id={id} type="range" min={min} max={max} value={value} onChange={(event) => onChange(Number(event.target.value))} /><strong>{value > 0 ? `+${value}` : value}</strong></div></label>
}

function AdjustSettings({ adjustments, onAdjustmentChange }: { adjustments: Adjustments; onAdjustmentChange: (patch: Partial<Adjustments>) => void }) {
  const { t } = useI18n()
  return <div className="settings-content adjustments-content">
    <p className="settings-intro">{t('adjustIntro')}</p>
    <AdjustmentSlider id="brightness" label={t('brightness')} value={adjustments.brightness} min={-100} max={100} onChange={(value) => onAdjustmentChange({ brightness: value })} />
    <AdjustmentSlider id="contrast" label={t('contrast')} value={adjustments.contrast} min={-100} max={100} onChange={(value) => onAdjustmentChange({ contrast: value })} />
    <AdjustmentSlider id="saturation" label={t('saturation')} value={adjustments.saturation} min={-100} max={100} onChange={(value) => onAdjustmentChange({ saturation: value })} />
    <AdjustmentSlider id="exposure" label={t('exposure')} value={adjustments.exposure} min={-100} max={100} onChange={(value) => onAdjustmentChange({ exposure: value })} />
    <AdjustmentSlider id="blur" label={t('blur')} value={adjustments.blur} min={0} max={20} onChange={(value) => onAdjustmentChange({ blur: value })} />
    <AdjustmentSlider id="sharpen" label={t('sharpen')} value={adjustments.sharpen} min={0} max={100} onChange={(value) => onAdjustmentChange({ sharpen: value })} />
    <AdjustmentSlider id="hue" label={t('hue')} value={adjustments.hue} min={-180} max={180} onChange={(value) => onAdjustmentChange({ hue: value })} />
    <AdjustmentSlider id="temperature" label={t('temperature')} value={adjustments.temperature} min={-100} max={100} onChange={(value) => onAdjustmentChange({ temperature: value })} />
    <AdjustmentSlider id="grayscale" label={t('grayscale')} value={adjustments.grayscale} min={0} max={100} onChange={(value) => onAdjustmentChange({ grayscale: value })} />
    <AdjustmentSlider id="sepia" label={t('sepia')} value={adjustments.sepia} min={0} max={100} onChange={(value) => onAdjustmentChange({ sepia: value })} />
    <AdjustmentSlider id="invert" label={t('invert')} value={adjustments.invert} min={0} max={100} onChange={(value) => onAdjustmentChange({ invert: value })} />
    <AdjustmentSlider id="pixelate" label={t('pixelate')} value={adjustments.pixelate} min={0} max={100} onChange={(value) => onAdjustmentChange({ pixelate: value })} />
    <AdjustmentSlider id="vignette" label={t('vignette')} value={adjustments.vignette} min={0} max={100} onChange={(value) => onAdjustmentChange({ vignette: value })} />
  </div>
}

function CanvasSettings({ settings, onSettingsChange }: { settings: ImageSettings; onSettingsChange: (patch: Partial<ImageSettings>) => void; onDimensionChange: (field: 'width' | 'height', value: number) => void }) {
  const { t } = useI18n()
  return <div className="settings-content">
    <p className="settings-intro">{t('canvasIntro')}</p>
    <div className="dimension-grid">
      <label className="dimension-field">{t('width')} <input type="number" min="1" value={settings.canvasWidth} onChange={(event) => onSettingsChange({ canvasWidth: Math.max(1, Number(event.target.value) || 1) })} /><span>px</span></label>
      <label className="dimension-field">{t('height')} <input type="number" min="1" value={settings.canvasHeight} onChange={(event) => onSettingsChange({ canvasHeight: Math.max(1, Number(event.target.value) || 1) })} /><span>px</span></label>
    </div>
    <div className="setting-divider" />
    <label className="field-label" htmlFor="canvas-background">{t('backgroundColor')}</label>
    <div className="background-options"><button type="button" className={settings.backgroundColor === 'transparent' ? 'is-selected' : ''} onClick={() => onSettingsChange({ backgroundColor: 'transparent' })}>{t('transparent')}</button><label className="color-input"><input id="canvas-background" type="color" value={settings.backgroundColor === 'transparent' ? '#ffffff' : settings.backgroundColor} onChange={(event) => onSettingsChange({ backgroundColor: event.target.value })} />{settings.backgroundColor === 'transparent' ? t('chooseColor') : settings.backgroundColor}</label></div>
  </div>
}

function MetadataSettings() {
  const { t } = useI18n()
  return <div className="settings-content"><p className="settings-intro">{t('metadataIntro')}</p><div className="metadata-clean-card metadata-large"><Icon name="check" size={17} /><span><strong>{t('metadataCleaned')}</strong><small>{t('metadataDescription')}</small></span></div><p className="settings-note">{t('metadataNote')}</p></div>
}

function Base64Settings({ value }: { value: string }) {
  const { t } = useI18n()
  async function copy() {
    if (value && navigator.clipboard) await navigator.clipboard.writeText(value)
  }
  return <div className="settings-content"><p className="settings-intro">{t('base64Intro')}</p><textarea className="base64-output" value={value || t('processing')} readOnly aria-label="Base64 output" /><button className="button button-secondary wide-button" type="button" disabled={!value} onClick={() => void copy()}>{t('copyBase64')}</button></div>
}

function Base64ImportSettings({ onImport }: { onImport: (value: string) => void }) {
  const { t } = useI18n()
  const [value, setValue] = useState('')
  return <div className="settings-content"><p className="settings-intro">{t('base64ImportIntro')}</p><textarea className="base64-output" value={value} onChange={(event) => setValue(event.target.value)} placeholder="data:image/png;base64,..." aria-label="Base64 input" /><button className="button button-primary wide-button" type="button" disabled={!value.trim()} onClick={() => onImport(value)}>{t('importBase64')}</button></div>
}

function ColorPickerSettings({ color, onColorPick }: { color: string; onColorPick: (color: string) => void }) {
  const { t } = useI18n()
  return <div className="settings-content"><p className="settings-intro">{t('colorPickerIntro')}</p><div className="picked-color" style={{ backgroundColor: color }}><span>{color.toUpperCase()}</span></div><label className="color-input color-input-full"><input type="color" value={color} onChange={(event) => onColorPick(event.target.value)} />{t('chooseColor')}</label><p className="settings-note">{t('colorPickerHint')}</p></div>
}

function ComparisonSettings() {
  const { t } = useI18n()
  return <div className="settings-content"><p className="settings-intro">{t('comparisonIntro')}</p><div className="metadata-clean-card"><Icon name="compare" size={15} /><span><strong>{t('beforeAfter')}</strong><small>{t('comparisonHint')}</small></span></div></div>
}

function AnalysisSettings({ analysis, mode }: { analysis: ImageAnalysis | null; mode: 'colors' | 'palette' | 'histogram' }) {
  const { t } = useI18n()
  if (!analysis) return <div className="settings-content"><p className="settings-intro">{t('analysisLoading')}</p></div>
  if (mode === 'histogram') {
    const max = Math.max(...analysis.histogram, 1)
    return <div className="settings-content"><p className="settings-intro">{t('histogramIntro')}</p><div className="histogram" aria-label="Image histogram">{analysis.histogram.map((value, index) => <span key={index} style={{ height: `${Math.max(3, value / max * 100)}%` }} />)}</div><small className="analysis-meta">{analysis.width} × {analysis.height}px</small></div>
  }
  return <div className="settings-content"><p className="settings-intro">{mode === 'palette' ? t('paletteIntro') : t('colorsIntro')}</p><div className="swatch-grid">{analysis.colors.map((color) => <div className="analysis-swatch" key={color.hex}><span style={{ backgroundColor: color.hex }} /><div><strong>{color.hex.toUpperCase()}</strong><small>{color.count} {t('samples')}</small></div></div>)}</div></div>
}

function SvgSettings({ settings, onSettingsChange }: { settings: ImageSettings; onSettingsChange: (patch: Partial<ImageSettings>) => void }) {
  const { t } = useI18n()
  return <div className="settings-content"><p className="settings-intro">{t('svgIntro')}</p><div className="metadata-clean-card"><Icon name="check" size={15} /><span><strong>{t('localRasterize')}</strong><small>{t('svgHint')}</small></span></div><button className="button button-secondary wide-button" type="button" onClick={() => onSettingsChange({ outputFormat: 'image/png' })}>{settings.outputFormat === 'image/png' ? t('pngSelected') : t('rasterizeToPng')}</button></div>
}

function IcoSettings({ onExport, favicon = false }: { onExport: () => void; favicon?: boolean }) {
  const { t } = useI18n()
  return <div className="settings-content"><p className="settings-intro">{favicon ? t('faviconIntro') : t('icoIntro')}</p><div className="metadata-clean-card"><Icon name="check" size={15} /><span><strong>{t('localGeneration')}</strong><small>{favicon ? t('faviconSizes') : t('icoHint')}</small></span></div><button className="button button-primary wide-button" type="button" onClick={onExport}>{favicon ? t('downloadFavicon') : t('downloadIco')} <Icon name="download" size={14} /></button></div>
}

const SOCIAL_PRESETS: Record<string, { width: number; height: number }> = {
  youtube: { width: 1280, height: 720 },
  'instagram-post': { width: 1080, height: 1080 },
  'instagram-story': { width: 1080, height: 1920 },
  'x-image': { width: 1600, height: 900 },
  discord: { width: 512, height: 512 },
  'github-preview': { width: 1280, height: 640 },
  'og-image': { width: 1200, height: 630 },
}

function SocialSettings({ tool, settings, onSettingsChange }: { tool: string; settings: ImageSettings; onSettingsChange: (patch: Partial<ImageSettings>) => void }) {
  const { t } = useI18n()
  const preset = SOCIAL_PRESETS[tool]
  const selected = settings.canvasWidth === preset.width && settings.canvasHeight === preset.height
  return <div className="settings-content"><p className="settings-intro">{t('socialIntro')}</p><div className="social-size-card"><strong>{preset.width} × {preset.height}</strong><small>{t(tool)}</small></div><button className={`button ${selected ? 'button-secondary' : 'button-primary'} wide-button`} type="button" onClick={() => onSettingsChange({ width: preset.width, height: preset.height, canvasWidth: preset.width, canvasHeight: preset.height, outputFormat: 'image/png', backgroundColor: '#ffffff' })}>{selected ? t('presetApplied') : t('applyPreset')}</button><div className="setting-divider" /><label className="field-label" htmlFor="social-background">{t('backgroundColor')}</label><label className="color-input color-input-full"><input id="social-background" type="color" value={settings.backgroundColor === 'transparent' ? '#ffffff' : settings.backgroundColor} onChange={(event) => onSettingsChange({ backgroundColor: event.target.value })} />{settings.backgroundColor === 'transparent' ? t('chooseColor') : settings.backgroundColor}</label></div>
}

function BackgroundSettings({ backgroundRemoval, isProcessing, mlProgress, mlStage, processingError, onBackgroundChange }: { backgroundRemoval: BackgroundRemoval; isProcessing: boolean; mlProgress: number; mlStage: string; processingError: string; onBackgroundChange: (patch: Partial<BackgroundRemoval>) => void }) {
  const { t } = useI18n()
  const isMl = backgroundRemoval.mode === 'ml'
  return <div className="settings-content">
    <p className="settings-intro">{t('backgroundIntro')}</p>
    <div className="ai-mode-options"><button className={isMl ? '' : 'is-selected'} type="button" aria-pressed={!isMl} onClick={() => onBackgroundChange({ mode: 'local', enabled: true })}>{t('fastCutout')}</button><button className={isMl ? 'is-selected' : ''} type="button" aria-pressed={isMl} onClick={() => onBackgroundChange({ mode: 'ml', enabled: true })}>{t('aiModel')}</button></div>
    <div className="local-ai-card"><span className="format-dot dot-lime" /><div><strong>{isMl ? 'WebGPU / WASM inference' : t('runsOnDevice')}</strong><small>{isMl ? `${ML_MODEL_SIZE_LABEL}. Cached after download.` : t('noModelDownload')}</small></div></div>
    <button className={`button ${backgroundRemoval.enabled ? 'button-secondary' : 'button-primary'} background-toggle`} type="button" disabled={isProcessing} onClick={() => onBackgroundChange({ enabled: !backgroundRemoval.enabled })}>{backgroundRemoval.enabled ? (isMl ? t('aiRemovalOn') : t('backgroundRemovalOn')) : (isMl ? t('runAi') : t('removeBackground'))} <Icon name={backgroundRemoval.enabled ? 'check' : 'wand'} size={15} /></button>
    {isMl && backgroundRemoval.enabled && <div className="ml-progress" aria-live="polite"><div className="batch-progress"><span style={{ width: `${Math.round(mlProgress * 100)}%` }} /></div><small>{processingError || (isProcessing ? (mlStage || t('processingLocally')) : t('modelReady'))}</small></div>}
    {!isMl && backgroundRemoval.enabled && <>
      <div className="setting-divider" />
      <AdjustmentSlider id="background-threshold" label="Color tolerance" value={backgroundRemoval.threshold} min={1} max={100} onChange={(value) => onBackgroundChange({ threshold: value })} />
      <AdjustmentSlider id="background-softness" label="Edge softness" value={backgroundRemoval.softness} min={0} max={40} onChange={(value) => onBackgroundChange({ softness: value })} />
    </>}
    <p className="settings-note">{t('aiLegalNote')}</p>
  </div>
}

function ServerBackgroundSettings({ options, health, healthError, onOptionsChange }: { options: ServerToolOptions; health: Health | null; healthError: string; onOptionsChange: (patch: Partial<ServerToolOptions>) => void }) {
  const { t } = useI18n()
  const removal = health?.removal
  const available = removal?.available ?? false
  const device = removal?.device ?? 'cpu'
  const deviceLabel = device === 'vulkan' || device === 'cuda' || device === 'rocm' ? 'GPU' : 'CPU'
  return <div className="settings-content">
    <p className="settings-intro">{t('serverRemovalIntro')}</p>
    <div className="local-ai-card"><Icon name="wand" size={16} /><div><strong>{available ? `${removal?.model ?? 'isnet-general-use'} · ${deviceLabel}` : t('serverRemovalUnavailable')}</strong><small>{available ? t('serverRemovalHint') : (healthError || t('serverRemovalUnavailableHint'))}</small></div></div>
    <span className="field-label">{t('alphaMatting')}</span>
    <div className="ai-mode-options"><button className={!options.removalAlphaMatting ? 'is-selected' : ''} type="button" onClick={() => onOptionsChange({ removalAlphaMatting: false })}>{t('off')}</button><button className={options.removalAlphaMatting ? 'is-selected' : ''} type="button" onClick={() => onOptionsChange({ removalAlphaMatting: true })}>{t('on')}</button></div>
    <div className="local-ai-card"><Icon name="check" size={16} /><div><strong>{t('transparentOutput')}</strong><small>{t('serverRemovalOutputHint')}</small></div></div>
    <p className="settings-note">{t('serverRemovalPrivacy')}</p>
  </div>
}

function BatchQueue({ items, progress, isProcessing, error, onCancel }: { items: BatchItem[]; progress: number; isProcessing: boolean; error: string; onCancel: () => void }) {
  const { t } = useI18n()
  const statusLabel: Record<BatchStatus, string> = { queued: t('queued'), processing: t('processing'), success: t('ready'), failed: t('failed'), cancelled: t('cancelled') }
  return <div className="batch-queue">
    <div className="batch-heading"><div><span className="field-label">Batch queue</span><small>{items.length ? `${items.filter((item) => item.status === 'success').length} / ${items.length} ${t('ready').toLowerCase()}` : 'Multiple images selected'}</small></div>{isProcessing && <button className="batch-cancel" type="button" onClick={onCancel}>{t('cancel')}</button>}</div>
    {isProcessing && <div className="batch-progress"><span style={{ width: `${progress}%` }} /></div>}
    {items.length > 0 && <div className="batch-list" role="list">{items.map((item) => <div className="batch-item" key={item.id} role="listitem" title={item.error}><span className={`batch-status batch-status-${item.status}`}><Icon name={item.status === 'success' ? 'check' : item.status === 'failed' ? 'close' : item.status === 'processing' ? 'refresh' : 'file'} size={12} /></span><span className="batch-name">{item.name}</span><small>{statusLabel[item.status]}{item.detail ? ` · ${item.detail}` : ''}</small></div>)}</div>}
    {error && <p className="batch-error" role="alert">{error}</p>}
  </div>
}

function ToolPlaceholder({ tool }: { tool: Tool }) {
  return <div className="tool-placeholder"><div className="placeholder-icon"><Icon name={tool.icon} size={21} /></div><h3>{tool.label} controls</h3><p>Select a setting to preview changes on your image.</p></div>
}

export default App
