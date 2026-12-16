import { it, expect } from 'vitest'
import { rotateRect } from '../src/geometry'

it.each([0, 90, 180, 270])('round trips a mark at %d degrees', (angle) => {
  const original = { x: 0.12, y: 0.64, w: 0.28, h: 0.04 }
  const back = rotateRect(rotateRect(original, angle), -angle)
  for (const key of ['x', 'y', 'w', 'h'] as const) expect(back[key]).toBeCloseTo(original[key])
})
