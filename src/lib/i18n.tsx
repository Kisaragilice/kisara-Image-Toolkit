import { createContext, useContext, type ReactNode } from 'react'

type Dictionary = Record<string, string>

const english: Dictionary = {
  features: 'Features', privacy: 'Privacy', github: 'GitHub', repository: 'GitHub Repository', local: 'self-hosted', aiLegalNote: 'Local cutout and on-device AI run in your browser. The server AI option uploads a temporary copy to your own Kisara server and deletes it automatically.', workspaceFooter: 'One workspace for every image.', supportedFormats: 'Supported formats',
  eyebrow: 'A quieter image workflow', heroTitle: 'Free image tools.', heroTitleAccent: 'Server-strong.', heroDescription: 'Crop, rotate and preview in your browser. Compress, convert, filter and AI-upscale on your own Kisara server.', chooseImage: 'Choose image', tryDemo: 'Try a demo', visitWebsite: 'GitHub Repository', trust: 'Browser editing + self-hosted processing.', freeForever: 'Free forever',
  dropImages: 'Drop your images here', chooseFromDevice: 'or choose from your device', chooseImages: 'Choose images', supportedUpload: 'PNG · JPG · WebP · AVIF · SVG',
  projects: 'Projects', untitled: 'Untitled project', savedLocally: 'Temporary workspace', serverOnline: 'Server ready', serverDegraded: 'Queue offline', serverOffline: 'Server offline', serverChecking: 'Checking server', openProject: 'Open project', saveProject: 'Save project', projectOpenError: 'The Kisara project could not be opened.', projectSaveError: 'The Kisara project could not be saved.', newProject: 'New project', tools: 'Tools', privateByDesign: 'Temporary by design', nothingLeaves: 'Temporary files are deleted automatically.',
  optimize: 'Optimize', edit: 'Edit', ai: 'AI', export: 'Export', compress: 'Compress', resize: 'Resize', convert: 'Convert', crop: 'Crop', rotate: 'Rotate & flip', adjust: 'Adjust', removeBackground: 'Remove background',
  compressIntro: 'Reduce file size while keeping your image looking sharp.', smartOptimize: 'Smart Optimize', smartOptimizeHint: 'Choose format, size and quality automatically.', outputFormat: 'Output format', quality: 'Quality', originalSize: 'Original size', optimizedSize: 'Optimized size',
  resizeIntro: 'Set exact dimensions or scale your image proportionally.', cropIntro: 'Frame the part of your image you want to keep.', rotateIntro: 'Rotate your image or mirror it along an axis.', adjustIntro: 'Fine-tune the image without changing the original file.',
  backgroundIntro: 'Remove backgrounds locally. Your image stays on this device during processing.', fastCutout: 'Fast cutout', aiModel: 'AI model', runsOnDevice: 'Runs on this device', noModelDownload: 'No model download required.', runAi: 'Run local AI removal', aiRemovalOn: 'AI removal on', backgroundRemovalOn: 'Background removal on', serverRemovalIntro: 'Remove the background with a real AI model on your Kisara server. The result is a transparent PNG or WebP.', serverRemovalUnavailable: 'Server background removal unavailable', serverRemovalUnavailableHint: 'Rebuild the backend image to install the AI background-removal model.', serverRemovalHint: 'ISNet · NCNN GPU when available · auto-runs when selected', serverRemovalProcessingHint: 'ISNet · NCNN Vulkan with CPU fallback', alphaMatting: 'Edge refinement (alpha matting)', transparentOutput: 'Transparent output', serverRemovalOutputHint: 'PNG or WebP with an alpha channel.', serverRemovalPrivacy: 'A temporary copy is uploaded to your own server and deleted automatically after the retention window.', off: 'Off', on: 'On', backgroundRemoval: 'AI Background Remover',
  processingLocally: 'Processing locally...', modelReady: 'Model result ready', exportImage: 'Export image', processing: 'Processing...', downloadZip: 'Download all as ZIP',
  original: 'Original', preview: 'Preview', backWorkspace: 'Back to workspace', openKisara: 'Open Kisara', featuresPageTitle: 'A sharper workflow.', featuresPageAccent: 'Nothing extra.', privacyPageTitle: 'Your images stay', privacyPageAccent: 'on your server.', balanced: 'Balanced', smallerFile: 'Smaller file', higherQuality: 'Higher quality',
  featuresLead: 'A self-hosted image toolkit: browser-fast crop, rotate and preview, plus server-side CPU and GPU jobs for the heavy work.', privacyLead: 'Kisara keeps lightweight editing in your browser and sends only heavy jobs to your own server. Temporary files are deleted automatically.', privacyShort: 'The short version', privacyShortTitle: 'Browser editing, self-hosted processing.', privacyShortText: 'Crop, rotate, flip, brightness, contrast and previews happen in your browser. Compress, resize, convert, filters and AI upscaling run on your Kisara server. Uploaded files are temporary and deleted after the configured retention window.', whatKisaraDoes: 'What Kisara does', whatKisaraDoesNot: 'What Kisara does not do', aiPrivacyNote: 'Server AI background removal runs on your own Kisara server and returns a transparent PNG or WebP. Temporary uploads are deleted automatically.',
  privacyDoes1: 'Reads files you explicitly choose, paste or drop.', privacyDoes2: 'Creates temporary local object URLs for previews.', privacyDoes3: 'Crops, rotates, flips and previews pixels in the browser.', privacyDoes4: 'Sends heavy jobs to your self-hosted server over the same origin.', privacyDoes5: 'Deletes temporary uploads and results after the retention window.', privacyNot1: 'Sends images to a third-party processing service.', privacyNot2: 'Creates accounts, profiles or image histories.', privacyNot3: 'Uses analytics, tracking pixels or advertising identifiers.', privacyNot4: 'Keeps uploaded source images permanently.',
  privacyMethodTitle: 'Browser-first processing', privacyMethodText: 'Crop, rotate, flip, brightness, contrast and previews use the File API and Canvas in your browser.', privacyStorageTitle: 'Temporary by default', privacyStorageText: 'Server uploads and results are deleted after the configured retention window. Object URLs live only for the current workspace.', privacyNetworkTitle: 'One private server', privacyNetworkText: 'Heavy jobs are sent only to the Kisara backend bundled with this deployment. There is no third-party image service.',
  featureCore: 'Browser + server processing', featureCoreText: 'Crop, rotate, flip and preview in the browser. Resize, compress, convert and filter PNG, JPG, WebP and AVIF files on your own Kisara server.', featureEdit: 'Pixel editing', featureEditText: 'Tune brightness, contrast, saturation, exposure, hue, temperature, blur, sharpen, grayscale, sepia, invert, pixelate and vignette.', featureAdvanced: 'Advanced toolkit', featureAdvancedText: 'Remove EXIF metadata, convert to and from Base64, sample colors, extract palettes, inspect histograms and compare before and after.', featureSocial: 'Social and web presets', featureSocialText: 'Prepare standard YouTube, Instagram, X/Twitter, Discord, GitHub social preview and Open Graph canvas sizes.', featureBatch: 'Batch queue', featureBatchText: 'Apply the same settings across a queue, process files in workers and download one ZIP. Server tools use the same queue.', featureAi: 'Real AI upscaling', featureAiText: 'AI upscaling uses Real-ESRGAN NCNN Vulkan on your server GPU. Server AI background removal uses the ISNet model through NCNN Vulkan with a CPU fallback, while local cutout and on-device AI stay available in the browser.', featureOffline: 'Installable PWA', featureOfflineText: 'The shell is cached so browser-side editing keeps working after a reload. Server tools need the Kisara server.', featureProjects: 'Portable projects', featureProjectsText: 'Save source images and editing settings together as a .kisara file, then reopen the editable project on this device or another one.', featurePrivacy: 'Privacy by design', featurePrivacyText: 'No account, image history or tracking. Heavy jobs go only to your self-hosted server and temporary files are deleted automatically.', featureFree: 'Free Software', featureFreeText: 'Kisara is released under AGPL-3.0 with third-party license notices included in the repository.',
  freeSoftwareNotice: 'Kisara is Free Software.', width: 'Width', height: 'Height', aspectRatio: 'Aspect ratio', scale: 'Scale', flip: 'Flip', horizontal: 'Horizontal', vertical: 'Vertical', resetCrop: 'Reset crop', brightness: 'Brightness', contrast: 'Contrast', saturation: 'Saturation', exposure: 'Exposure', blur: 'Blur', sharpen: 'Sharpen', hue: 'Hue', temperature: 'Temperature', grayscale: 'Grayscale', sepia: 'Sepia', invert: 'Invert', pixelate: 'Pixelate', vignette: 'Vignette', filename: 'Filename', queued: 'Queued', ready: 'Ready', failed: 'Failed', cancelled: 'Cancelled', cancel: 'Cancel', metadataCleaned: 'Metadata removed', metadataDescription: 'EXIF and GPS data are removed locally on export.',
  core: 'Core', advanced: 'Advanced', socialWeb: 'Social / Web', prepareFiles: 'Prepare files', tunePixels: 'Tune pixels', inspectConvert: 'Inspect and convert', publishSizes: 'Publish-ready sizes', onDeviceTools: 'On-device tools', saveResult: 'Save your result', canvas: 'Canvas resize', metadata: 'Metadata / EXIF', base64: 'Image → Base64', base64Image: 'Base64 → Image', colorPicker: 'Color picker', comparison: 'Image comparison', colors: 'Dominant colors', histogram: 'Histogram', palette: 'Palette extraction', svgRasterize: 'SVG rasterize', ico: 'ICO generation', favicon: 'Favicon generator', youtube: 'YouTube thumbnail', instagramPost: 'Instagram post', instagramStory: 'Instagram story', xImage: 'X/Twitter image', discord: 'Discord icon', githubPreview: 'GitHub social preview', ogImage: 'Open Graph image', canvasIntro: 'Resize the output canvas without stretching your image.', backgroundColor: 'Background color', transparent: 'Transparent', chooseColor: 'Choose a color', metadataIntro: 'Canvas export removes embedded EXIF, GPS and application metadata by default.', metadataNote: 'No metadata is read or sent to a server.', base64Intro: 'Create a data URL from the current local preview.', base64ImportIntro: 'Paste a data URL to add it as a local image.', copyBase64: 'Copy Base64', importBase64: 'Import image', colorPickerIntro: 'Click the preview to sample a pixel color.', colorPickerHint: 'Sampling is performed locally from the preview.', comparisonIntro: 'Drag the divider in the preview to inspect original and processed pixels.', beforeAfter: 'Before / after', comparisonHint: 'The comparison slider is always available below the canvas.', analysisLoading: 'Analyzing pixels locally...', histogramIntro: 'Luminance distribution of the current preview.', paletteIntro: 'The most frequent colors in the current preview.', colorsIntro: 'Dominant colors detected from the current preview.', svgIntro: 'Rasterize an SVG already loaded in the workspace to a PNG.', localRasterize: 'Local SVG rasterization', svgHint: 'No server or external conversion service is used.', pngSelected: 'PNG selected', rasterizeToPng: 'Use PNG output', icoIntro: 'Wrap the current PNG render in a browser-compatible ICO file.', faviconIntro: 'Generate a compact 32px local favicon.', localGeneration: 'Generated on this device', icoHint: 'The image pixels never leave your browser.', faviconSizes: '32px ICO favicon, ready for browser tabs.', downloadIco: 'Download ICO', downloadFavicon: 'Download favicon', socialIntro: 'Prepare a standard social image canvas locally.', applyPreset: 'Apply preset', presetApplied: 'Preset applied', samples: 'samples',
  serverCpu: 'Server CPU',
  serverCpuTools: 'OpenCV filters',
  gpuTools: 'GPU accelerated',
  aiUpscale: 'AI Upscaler',
  equalize: 'Histogram equalize',
  denoise: 'Denoise',
  threshold: 'Threshold',
  serverPrivacyShort: 'Server jobs are temporary',
  processedOnServer: 'Processed on your Kisara server · temporary files auto-deleted',
  cpuProcessing: 'Server CPU processing',
  cpuProcessingHint: 'OpenCV + Pillow · queued worker',
  gpuProcessing: 'Server GPU processing',
  gpuProcessingHint: 'Real-ESRGAN · NCNN Vulkan',
  serverCpuTitle: 'Server-side CPU processing',
  serverCpuIntro: 'This tool runs on the Kisara server with OpenCV. Your browser sends a temporary file and downloads the result.',
  grayscaleIntro: 'Convert colors to a luminance grayscale image on the server.',
  equalizeIntro: 'Improve local contrast with CLAHE histogram equalization.',
  equalizeHint: 'Best for low-contrast photos and scanned documents.',
  clipLimit: 'Clip limit',
  denoiseIntro: 'Reduce sensor noise with OpenCV non-local means.',
  denoiseHint: 'Higher strength removes more noise but takes longer.',
  strength: 'Strength',
  thresholdIntro: 'Create a black-and-white image using Otsu, fixed or adaptive thresholding.',
  thresholdMethod: 'Method',
  binary: 'Fixed',
  adaptive: 'Adaptive',
  thresholdValue: 'Threshold',
  adaptiveOffset: 'Adaptive offset',
  thresholdHint: 'Otsu chooses the threshold automatically from the histogram.',
  sharpenIntro: 'Apply an unsharp mask to restore edge detail.',
  amount: 'Amount',
  radius: 'Radius',
  sharpenHint: 'Use a small radius for crisp details, larger for softer images.',
  upscaleIntro: 'Upscale with Real-ESRGAN NCNN Vulkan on the server GPU. No fake resize.',
  upscalerUnavailable: 'AI upscaler unavailable',
  upscalerUnavailableHint: 'The GPU worker or model volume is not ready yet.',
  upscaleEngineHint: 'Real neural upscaling · 2× or 4× · temporary files',
  cpuFallback: 'CPU fallback (Vulkan)', gpuWorkerAuto: 'GPU worker (auto / CPU fallback)',
  upscaleScale: 'Scale',
  model: 'Model',
  tileSize: 'Tile size',
  runUpscale: 'Run AI upscale',
  upscaleHint: 'Large images are processed in tiles to control VRAM. The input limit is set by the server administrator.',
  serverProcessing: 'Processing on server',
  serverReady: 'Result ready',
  serverStatus: 'Server status',
}

type I18nValue = { t: (key: string) => string }
const I18nContext = createContext<I18nValue | null>(null)

// The UI ships in English only; this provider keeps the translation lookup in one place.
export function LanguageProvider({ children }: { children: ReactNode }) {
  return <I18nContext.Provider value={{ t: (key) => english[key] ?? key }}>{children}</I18nContext.Provider>
}

// The hook intentionally lives beside the provider so components share one context.
// eslint-disable-next-line react-refresh/only-export-components
export function useI18n(): I18nValue {
  const value = useContext(I18nContext)
  if (!value) throw new Error('useI18n must be used inside LanguageProvider')
  return value
}
