import { describe, expect, it } from 'vitest'
import { createPixoraProject, openPixoraProject } from './project'
import type { ImageSettings } from './image-processing'

const settings: ImageSettings = {
  width: 2,
  height: 1,
  maintainAspectRatio: true,
  quality: 82,
  outputFormat: 'image/webp',
  crop: { x: 0, y: 0, width: 2, height: 1 },
  rotation: 0,
  flipX: false,
  flipY: false,
  canvasWidth: 2,
  canvasHeight: 1,
  backgroundColor: 'transparent',
  adjustments: { brightness: 0, contrast: 0, saturation: 0, exposure: 0, blur: 0, sharpen: 0, hue: 0, temperature: 0, grayscale: 0, sepia: 0, invert: 0, pixelate: 0, vignette: 0 },
  backgroundRemoval: { enabled: false, mode: 'local', threshold: 34, softness: 8 },
}

describe('Pixora projects', () => {
  it('round-trips project settings and source files locally', async () => {
    const archive = await createPixoraProject([
      { file: new Blob(['image-data'], { type: 'image/png' }), name: 'sample.png', type: 'image/png', lastModified: 42, width: 2, height: 1 },
    ], { projectName: 'sample', activeImageIndex: 0, activeTool: 'adjust', exportName: 'edited', settings })

    const project = await openPixoraProject(archive)
    expect(project.projectName).toBe('sample')
    expect(project.activeTool).toBe('adjust')
    expect(project.settings).toEqual(settings)
    expect(project.images[0].name).toBe('sample.png')
    expect(project.images[0].type).toBe('image/png')
    expect(await project.images[0].text()).toBe('image-data')
  })
})
