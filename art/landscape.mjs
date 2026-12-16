// Original landscape for the sample PDF. Render ink and paper directly at print resolution.
import { writeFileSync, mkdirSync } from 'node:fs'

mkdirSync('tmp', { recursive: true })
const scale = 3
const width = 504 * scale,
  height = 672 * scale
let seed = 227
function random() {
  seed = (1664525 * seed + 1013904223) >>> 0
  return seed / 4294967296
}
const table = Float32Array.from({ length: 512 ** 2 }, () => random() - 0.5)
const mix = (x, y, t) => x + (y - x) * t
function noise(x, y) {
  const x0 = Math.floor(x),
    y0 = Math.floor(y)
  const a = x0 & 511,
    b = (x0 + 1) & 511
  const i = (y0 & 511) << 9,
    j = ((y0 + 1) & 511) << 9
  return mix(mix(table[i + a], table[i + b], x - x0), mix(table[j + a], table[j + b], x - x0), y - y0)
}
function detail(x, y, size, persistence = 0.56) {
  let total = 0,
    amp = 1
  for (let i = 0; i < 9; i++) {
    total += amp * noise(x / size + i * 19, y / size + 10 * i)
    amp *= persistence
    size /= 2.03
  }
  return total
}
const profiles = [
  [[331, 309, 298, 292, 279, 304, 325, 342, 350, 330, 319, 308, 321, 294, 277, 287, 275], 186, 24],
  [[298, 306, 321, 333, 331, 315, 346, 359, 368, 362, 358, 344, 334, 316, 302, 299, 316], 136, 23],
  [[350, 345, 339, 357, 374, 383, 378, 393, 377, 355, 349, 330, 334, 347, 337, 320, 301], 94, 18],
  [[337, 361, 371, 374, 405, 411, 416, 420, 435, 443, 431, 420, 411, 395, 381, 390, 382], 55, 16],
  [[461, 457, 464, 448, 452, 448, 433, 423, 421, 403, 395, 388, 378, 367, 358, 342, 340], 34, 13],
  [[392, 405, 410, 431, 435, 463, 481, 490, 485, 509, 524, 534, 541, 534, 525, 523, 510], 16, 8],
  [[597, 554, 547, 532, 516, 523, 507, 494, 476, 480, 469, 478, 461, 449, 436, 427, 428], 4, 6],
]
function paint(index) {
  const pixels = new Uint8ClampedArray(width * height * 3)
  for (let u = 0; u < width; u++) {
    const x = u / scale
    const px = index === 1 ? 504 - x : x
    const ridges = profiles.map(([points, tone, rough], i) => {
      const s = (px / 504) * (points.length - 1)
      const n = Math.floor(s)
      const y =
        mix(points[n], points[n + 1] ?? points[n], s - n) +
        rough * detail(px, 120 * i + 31 + index * 5, 23, 0.62)
      return [y, tone]
    })
    for (let v = 0; v < height; v++) {
      const offset = (v * width + u) * 3,
        y = v / scale
      const grain = random() + random() + random() - 1.5
      const fuzz = detail(x, y, 35)
      let r = 248,
        g = 245,
        b = 236,
        spread = 6
      if (Math.hypot(px - 377, y - 282) < 78 + 0.38 * fuzz && index === 0) {
        r = 249
        g = 79
        b = 32
        spread = 19
      }
      for (let i = ridges.length - 1; i >= 0; i--) {
        const [top, tone] = ridges[i]
        const d = y - top
        if (d < 0) continue
        const flank = i % 2 ? -1 : 1
        const rock = detail(x + y * flank * 0.68 + fuzz * 6, y * 0.4 + i * 48, 10, 0.65)
        const light = detail(x + y * flank * 0.47, y * 0.43 + i * 48, 34, 0.6)
        const mist = Math.max(0, Math.min(1, (d - 7) / 70 + fuzz * 0.38))
        const base = tone + (rock * 70 + light * 104) * Math.min(1, tone / 113)
        const shade = mix(base, 236, mist * (i < 5 ? 0.78 : i === 5 ? 0.24 : 0))
        r = shade + 13
        g = shade + 14
        b = shade + 12
        spread = 18 + Math.min(tone, 55) * 0.63
        break
      }
      if (y > 484 + 0.27 * x + 24 * detail(x, 1, 44)) {
        r = 15
        g = 16
        b = 15
        spread = 8
      }
      const ink = grain * spread + fuzz * 3
      pixels[offset] = r + ink
      pixels[offset + 1] = g + ink
      pixels[offset + 2] = b + ink
    }
  }
  // Bring the tree line into focus in the two nearest layers.
  for (let i = 0; i < 1300; i++) {
    const x = random() * 504,
      h = Math.pow(random(), 3) * 60 + 11
    const y = 491 + 0.27 * x + 24 * detail(x, 1, 44)
    const k = Math.round(random() * 13) + 10
    for (let j = 0; j < h * scale; j++) {
      const radius = (j * 0.126 + 0.4) * (random() * 0.85 + 0.26)
      const center = x * scale
      for (let dx = -radius; dx <= radius; dx++) {
        if (random() < 0.17 && Math.abs(dx) > 1.4) continue
        const u = Math.trunc(center + dx),
          v = Math.round((y - h) * scale + j + Math.abs(dx) * 0.5)
        if (u >= 0 && u < width && v < height) {
          const p = (u + v * width) * 3
          pixels[p] = k
          pixels[p + 1] = k + 1
          pixels[p + 2] = k
        }
      }
    }
  }
  writeFileSync(
    'tmp/range' + index + '.ppm',
    Buffer.concat([Buffer.from('P6\n' + width + ' ' + height + '\n255\n'), Buffer.from(pixels.buffer)]),
  )
}
paint(0)
paint(1)
