import { useState, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import type { Book, PageInfo, Section, Preference } from './types'
import { outline, readPage } from './pdf'

export function useIndex({ pdf, firstSize }: Book) {
  const [index, setIndex] = useState<{ pdf: Book['pdf']; pages: PageInfo[] }>()
  const [sections, setSections] = useState<Section[]>([])
  useEffect(() => {
    let active = true
    void outline(pdf)
      .then((items) => {
        if (active) setSections(items)
      })
      .catch(() => {})
    async function read() {
      const result: PageInfo[] = []
      let lastUpdate = 0
      for (let n = 1; n <= pdf.numPages && active; n++) {
        try {
          result.push(await readPage(await pdf.getPage(n)))
        } catch {
          result.push({ ...firstSize, text: '', lines: [], failed: true })
        }
        if (active && (n === pdf.numPages || performance.now() - lastUpdate > 120)) {
          lastUpdate = performance.now()
          setIndex({ pdf, pages: result.slice() })
          await new Promise((resolve) => setTimeout(resolve, 0))
        }
      }
    }
    void read()
    return () => {
      active = false
    }
  }, [pdf, firstSize])
  return { pages: index?.pdf === pdf ? index.pages : [], sections }
}

export function useMedia(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const media = matchMedia(query)
    const update = () => setMatches(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])
  return matches
}

export function useSize(ref: RefObject<HTMLElement | null>) {
  const [size, resize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const node = ref.current!
    const update = () => resize({ width: node.clientWidth, height: node.clientHeight })
    const observer = new ResizeObserver(update)
    observer.observe(node)
    update()
    return () => observer.disconnect()
  }, [ref])
  return size
}

export function useNear(ref: RefObject<HTMLElement | null>, margin = 300) {
  const [near, reset] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => reset(entry.isIntersecting), {
      rootMargin: margin + 'px 0px',
    })
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [ref, margin])
  return near
}

export function useReading(book: Book) {
  const [prefs, setPrefs] = useState<Preference>(() => {
    try {
      const data = JSON.parse(localStorage.getItem(book.key) ?? 'null')
      if (
        data &&
        Array.isArray(data.marks) &&
        Array.isArray(data.bookmarks) &&
        Number.isInteger(data.page) &&
        data.page > 0 &&
        data.page <= book.pdf.numPages
      )
        return data
    } catch {
      /* Storage can be disabled. */
    }
    return { page: 1, bookmarks: [], marks: [] }
  })
  const [saved, setSaved] = useState(true)
  useEffect(() => {
    try {
      localStorage.setItem(book.key, JSON.stringify(prefs))
      setSaved(true)
    } catch {
      setSaved(false)
    }
  }, [book.key, prefs])
  const initial = useRef(prefs.page)
  return { prefs, setPrefs, initial, saved }
}
