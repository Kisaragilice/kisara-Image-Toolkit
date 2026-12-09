export async function pngToIco(png: Blob, size = 32): Promise<Blob> {
  return pngsToIco([{ size, blob: png }])
}

export async function pngsToIco(images: Array<{ size: number; blob: Blob }>): Promise<Blob> {
  const bytes = await Promise.all(images.map(async ({ size, blob }) => ({ size, data: new Uint8Array(await blob.arrayBuffer()) })))
  const directorySize = 6 + bytes.length * 16
  const header = new ArrayBuffer(directorySize)
  const view = new DataView(header)
  view.setUint16(0, 0, true)
  view.setUint16(2, 1, true)
  view.setUint16(4, bytes.length, true)
  let offset = directorySize
  bytes.forEach(({ size, data }, index) => {
    const entry = 6 + index * 16
    view.setUint8(entry, size >= 256 ? 0 : size)
    view.setUint8(entry + 1, size >= 256 ? 0 : size)
    view.setUint8(entry + 2, 0)
    view.setUint8(entry + 3, 0)
    view.setUint16(entry + 4, 1, true)
    view.setUint16(entry + 6, 32, true)
    view.setUint32(entry + 8, data.length, true)
    view.setUint32(entry + 12, offset, true)
    offset += data.length
  })
  return new Blob([header, ...bytes.map(({ data }) => data)], { type: 'image/x-icon' })
}
