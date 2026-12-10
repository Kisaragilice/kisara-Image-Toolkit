import { describe, expect, it } from 'vitest'
import {
  AI_UPSCALE_TOOL,
  BACKGROUND_REMOVAL_TOOL,
  SERVER_CPU_TOOLS,
  browserBaseSettings,
  buildServerOptions,
  defaultServerOptions,
  isGpuTool,
  isServerTool,
  requiresManualTrigger,
} from './server-tools'
import type { ImageSettings } from './image-processing'

const settings = {
  outputFormat: 'image/webp',
  quality: 77,
  width: 640,
  height: 480,
  maintainAspectRatio: false,
  crop: { x: 10, y: 20, width: 300, height: 200 },
  canvasWidth: 1200,
  canvasHeight: 900,
  backgroundRemoval: { enabled: true, mode: 'ml', threshold: 34, softness: 8 },
} as unknown as ImageSettings

describe('server tool routing', () => {
  it('marks every CPU and GPU tool as server-side', () => {
    for (const tool of SERVER_CPU_TOOLS) {
      expect(isServerTool(tool)).toBe(true)
      expect(isGpuTool(tool)).toBe(false)
    }
    expect(isServerTool(AI_UPSCALE_TOOL)).toBe(true)
    expect(isGpuTool(AI_UPSCALE_TOOL)).toBe(true)
    expect(isServerTool('background-removal')).toBe(true)
    expect(isGpuTool('background-removal')).toBe(true)
    expect(isServerTool(BACKGROUND_REMOVAL_TOOL)).toBe(true)
    expect(isServerTool('remove-background')).toBe(false)
    expect(isServerTool('crop')).toBe(false)
  })

  it('only AI upscaling requires an explicit manual trigger', () => {
    expect(requiresManualTrigger(AI_UPSCALE_TOOL)).toBe(true)
    expect(requiresManualTrigger(BACKGROUND_REMOVAL_TOOL)).toBe(false)
    expect(requiresManualTrigger('compress')).toBe(false)
  })
})

describe('browserBaseSettings', () => {
  it('sends a lossless cropped PNG and disables local background removal', () => {
    const base = browserBaseSettings(settings)
    expect(base.width).toBe(300)
    expect(base.height).toBe(200)
    expect(base.canvasWidth).toBe(300)
    expect(base.canvasHeight).toBe(200)
    expect(base.outputFormat).toBe('image/png')
    expect(base.quality).toBe(100)
    expect(base.backgroundRemoval.enabled).toBe(false)
  })
})

describe('buildServerOptions', () => {
  it('maps browser settings onto the API payload', () => {
    expect(buildServerOptions('resize', settings, defaultServerOptions)).toEqual({
      format: 'webp',
      quality: 77,
      width: 640,
      height: 480,
      keep_aspect: false,
    })
  })

  it('sends filter-specific options', () => {
    expect(buildServerOptions('threshold', settings, defaultServerOptions)).toMatchObject({
      threshold: 128,
      threshold_method: 'otsu',
    })
    expect(buildServerOptions('sharpen', settings, defaultServerOptions)).toMatchObject({
      sharpen_amount: 100,
      sharpen_radius: 1.5,
    })
    expect(buildServerOptions('equalize', settings, defaultServerOptions)).toMatchObject({
      clip_limit: 2,
    })
  })

  it('keeps AI upscale output settings independent from the browser format', () => {
    const options = buildServerOptions(AI_UPSCALE_TOOL, settings, {
      ...defaultServerOptions,
      upscaleScale: 4,
      upscaleFormat: 'png',
      upscaleQuality: 90,
      upscaleTile: 512,
    })
    expect(options).toEqual({
      format: 'png',
      quality: 90,
      scale: 4,
      model: 'realesrgan-x4plus',
      tile: 512,
    })
  })

  it('forces transparent output formats for server background removal', () => {
    const options = buildServerOptions('background-removal', settings, {
      ...defaultServerOptions,
      removalAlphaMatting: true,
      removalQuality: 88,
    })
    expect(options).toEqual({ format: 'webp', quality: 88, alpha_matting: true })

    const png = buildServerOptions('background-removal', { ...settings, outputFormat: 'image/jpeg' }, defaultServerOptions)
    expect(png).toMatchObject({ format: 'png', quality: defaultServerOptions.removalQuality })
  })
})
