import { afterEach, describe, expect, it, vi } from 'vitest'
import { assertDecodableImage } from './api'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('download result validation', () => {
  it('rejects an empty result blob', async () => {
    await expect(assertDecodableImage(new Blob([], { type: 'image/png' }))).rejects.toThrow(/empty/i)
  })

  it('rejects a blob that cannot be decoded as an image', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('bad image')))
    await expect(assertDecodableImage(new Blob(['not an image'], { type: 'image/png' }))).rejects.toThrow(
      /could not be decoded/i,
    )
  })

  it('accepts a blob that decodes to a non-empty bitmap', async () => {
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 64, height: 48, close }))
    await expect(assertDecodableImage(new Blob(['image'], { type: 'image/png' }))).resolves.toBeUndefined()
    expect(close).toHaveBeenCalled()
  })

  it('rejects a decoded bitmap with zero dimensions', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 0, height: 0, close: vi.fn() }))
    await expect(assertDecodableImage(new Blob(['image'], { type: 'image/png' }))).rejects.toThrow(
      /could not be decoded/i,
    )
  })
})
