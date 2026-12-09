export type ColorSwatch = { hex: string; count: number }
export type ImageAnalysis = {
  histogram: number[]
  colors: ColorSwatch[]
  width: number
  height: number
}

function toHex(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')
}

export function rgbToHex(red: number, green: number, blue: number): string {
  return `#${toHex(red)}${toHex(green)}${toHex(blue)}`
}

export function analyzePixels(pixels: Uint8ClampedArray, width: number, height: number): ImageAnalysis {
  const histogram = Array.from({ length: 32 }, () => 0)
  const buckets = new Map<string, number>()
  for (let index = 0; index < pixels.length; index += 16) {
    const red = pixels[index]
    const green = pixels[index + 1]
    const blue = pixels[index + 2]
    const alpha = pixels[index + 3]
    if (alpha < 16) continue
    const luminance = Math.round((red * .2126 + green * .7152 + blue * .0722) / 8)
    histogram[Math.max(0, Math.min(31, luminance))] += 1
    const key = `${Math.round(red / 32) * 32},${Math.round(green / 32) * 32},${Math.round(blue / 32) * 32}`
    buckets.set(key, (buckets.get(key) ?? 0) + 1)
  }
  const colors = [...buckets.entries()]
    .sort(([, first], [, second]) => second - first)
    .slice(0, 8)
    .map(([key, count]) => {
      const [red, green, blue] = key.split(',').map(Number)
      return { hex: rgbToHex(red, green, blue), count }
    })
  return { histogram, colors, width, height }
}

export async function analyzeImage(url: string): Promise<ImageAnalysis> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image()
    element.onload = () => resolve(element)
    element.onerror = () => reject(new Error('The image could not be analyzed in this browser.'))
    element.src = url
  })
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 800 / Math.max(image.naturalWidth, image.naturalHeight))
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('This browser cannot analyze the image.')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return analyzePixels(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
}

export async function sampleImageColor(url: string, x: number, y: number): Promise<string> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image()
    element.onload = () => resolve(element)
    element.onerror = () => reject(new Error('The image color could not be sampled.'))
    element.src = url
  })
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('This browser cannot sample image colors.')
  context.drawImage(image, 0, 0)
  const pixel = context.getImageData(Math.max(0, Math.min(canvas.width - 1, Math.round(x))), Math.max(0, Math.min(canvas.height - 1, Math.round(y))), 1, 1).data
  return rgbToHex(pixel[0], pixel[1], pixel[2])
}
