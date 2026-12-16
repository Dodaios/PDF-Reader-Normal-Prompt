import type { Point, Size, Rect } from './types'

export function rotate({ x, y }: Point, degrees: number): Point {
  switch ((degrees + 360) % 360) {
    case 90:
      return { x: 1 - y, y: x }
    case 180:
      return { x: 1 - x, y: 1 - y }
    case 270:
      return { x: y, y: 1 - x }
    default:
      return { x, y }
  }
}

export function rotateRect(rect: Rect, degrees: number) {
  const a = rotate(rect, degrees)
  const b = rotate({ x: rect.x + rect.w, y: rect.y + rect.h }, degrees)
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  }
}

export function dimensions(size: Size, rotation: number) {
  return rotation % 180 === 0 ? size : { width: size.height, height: size.width }
}

export function relativeRect(r: DOMRect, box: DOMRect): Rect {
  const x = Math.max(0, (r.left - box.left) / box.width),
    y = Math.max(0, (r.top - box.top) / box.height)
  return { x, y, w: Math.min(1 - x, r.width / box.width), h: Math.min(1 - y, r.height / box.height) }
}
export function position(r: Rect) {
  return {
    left: r.x * 100 + '%',
    top: r.y * 100 + '%',
    width: r.w * 100 + '%',
    height: r.h * 100 + '%',
  }
}
export function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(n, max))
}
