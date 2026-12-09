import { describe, expect, it } from 'vitest'
import { analyzePixels, rgbToHex } from './image-analysis'

describe('image analysis helpers', () => {
  it('converts RGB values to CSS hex colors', () => {
    expect(rgbToHex(184, 243, 74)).toBe('#b8f34a')
  })

  it('extracts luminance samples and dominant colors locally', () => {
    const pixels = new Uint8ClampedArray([
      255, 0, 0, 255, 255, 0, 0, 255,
      0, 0, 255, 255, 0, 0, 255, 255,
    ])
    const result = analyzePixels(pixels, 2, 2)
    expect(result.histogram.reduce((sum, value) => sum + value, 0)).toBe(1)
    expect(result.colors[0].hex).toBe('#ff0000')
  })
})
