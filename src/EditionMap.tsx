import { useLayoutEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import rajasthanOutline from './assets/rajasthan-outline.svg?raw'

export type KamanEdition = {
  id: string
  name: string
  coordinates: [number, number]
  color: string
  markerOffset?: [number, number]
  labelPosition?: 'above' | 'below'
  body: string
}

type EditionMapProps = {
  editions: KamanEdition[]
  identityVisible: boolean
  visible: boolean
  selected: KamanEdition
  onSelect: (edition: KamanEdition) => void
  artworkLayer: HTMLDivElement | null
}

function mapPoint([latitude, longitude]: KamanEdition['coordinates']) {
  return { x: 55 + (longitude - 69.4) * 35, y: 22 + (30.3 - latitude) * 39 }
}

const outlineBounds = { left: 57.28, top: 25.74, right: 364.64, bottom: 305.3 }
const outlinePath = new DOMParser().parseFromString(rajasthanOutline, 'image/svg+xml').querySelector('path')!.getAttribute('d')!
const markerOffsets: Record<string, number> = { bagru: -12, sanganer: 12 }
const mobileMarkerOffsets: Record<string, [number, number]> = { bagru: [40, 0], pipar: [-56, 0], sikar: [24, 0], sanganer: [0, 24] }
const referenceLamp = { centerX: 720, top: 208, height: 285 }
const referenceLayouts: Record<string, { x: number; y: number; width: number; headerGap?: number; aboveTitle?: boolean }> = {
  bagru: { x: 524, y: 88, width: 691.188 },
  pipar: { x: 188, y: 102, width: 689.094 },
  kota: { x: 524, y: 78, width: 691.188 },
  sikar: { x: 522, y: 88, width: 691.188 },
  sanganer: { x: 541, y: 108, width: 691.188 },
}
export default function EditionMap({ editions, identityVisible, visible, selected, onSelect, artworkLayer }: EditionMapProps) {
  const mapFocus = useRef<HTMLDivElement>(null)
  const selectedMarker = useRef<HTMLDivElement>(null)
  const previousEdition = useRef<string | null>(null)
  const layoutId = selected.id === 'barmer' ? 'pipar' : selected.id
  const reference = referenceLayouts[layoutId] ?? referenceLayouts.bagru
  const mapStyle = { '--edition-color': selected.color } as CSSProperties

  useLayoutEffect(() => {
    const focus = mapFocus.current
    const backdrop = focus?.closest<HTMLElement>('.edition-map-backdrop')
    const viewport = artworkLayer?.closest<HTMLElement>('.experience-sticky')
    const header = viewport?.querySelector<HTMLElement>('.site-header')
    const identity = viewport?.querySelector<HTMLElement>('.edition-identity')
    const narrative = viewport?.querySelector<HTMLElement>('.narrative')
    const artwork = focus?.querySelector<HTMLElement>('.edition-map-artwork')
    const outline = artwork?.querySelector<SVGPathElement>('.edition-map-outline > path')
    if (!backdrop || !focus || !viewport || !header || !identity || !narrative || !artwork || !outline) return
    let cancelled = false
    let revision = 0
    let fittedLayout = ''
    const entering = visible && previousEdition.current === null
    const leaving = !visible && previousEdition.current !== null
    focus.dataset.animate = String(visible && previousEdition.current !== null && previousEdition.current !== selected.id)
    previousEdition.current = visible ? selected.id : null
    focus.dataset.arrived = 'false'
    focus.dataset.drawing = 'false'
    backdrop.dataset.erasing = 'false'
    if (selectedMarker.current) selectedMarker.current.dataset.arrived = 'false'
    if (!visible) {
      focus.dataset.markers = 'false'
      if (!leaving) return
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        backdrop.dataset.erasing = 'done'
        return
      }
      backdrop.dataset.erasing = 'true'
      void Promise.allSettled(outline.getAnimations().map((animation) => animation.finished)).then(() => {
        if (!cancelled) backdrop.dataset.erasing = 'done'
      })
      return () => { cancelled = true }
    }
    if (entering) focus.dataset.markers = 'false'
    focus.dataset.drawing = String(entering)
    const fitMap = () => {
      if (cancelled) return
      const rect = viewport.getBoundingClientRect()
      const headerPadding = Math.max(0, -parseFloat(getComputedStyle(header, '::before').bottom) || 0)
      const area = { left: 16, right: rect.width - 16, top: header.getBoundingClientRect().bottom - rect.top + headerPadding + (reference.headerGap ?? 12), bottom: Math.min(rect.height - 16, narrative.getBoundingClientRect().top - rect.top - 12) }
      const style = getComputedStyle(viewport)
      const center = parseFloat(style.getPropertyValue('--lamp-center-y')) || rect.height * 0.38
      const bottom = parseFloat(style.getPropertyValue('--lamp-bottom-y')) || rect.height * 0.56
      const lampScale = parseFloat(style.getPropertyValue('--finished-lamp-scale')) || 1
      const mobile = rect.width <= 650
      const offsetValue = style.getPropertyValue('--finished-lamp-offset-y').trim()
      const offsetY = (parseFloat(offsetValue) || 0) * (offsetValue.endsWith('svh') ? rect.height / 100 : 1)
      const lampTop = center - (bottom - center) * lampScale + offsetY
      const relativeScale = 2 * (bottom - center) * lampScale / referenceLamp.height
      const desiredScale = reference.width * relativeScale / 420
      const desiredLeft = rect.width / 2 + (reference.x - referenceLamp.centerX) * relativeScale
      const desiredTop = lampTop + (reference.y - referenceLamp.top) * relativeScale
      let scale = Math.max(0.08, Math.min(desiredScale,
        (area.right - area.left) / (outlineBounds.right - outlineBounds.left),
        (area.bottom - area.top) / (outlineBounds.bottom - outlineBounds.top),
      ))
      let mapLeft = Math.max(area.left - outlineBounds.left * scale, Math.min(area.right - outlineBounds.right * scale, desiredLeft))
      let mapTop = Math.max(area.top - outlineBounds.top * scale, Math.min(area.bottom - outlineBounds.bottom * scale, desiredTop))
      if (mobile) {
        const mapBottom = Math.min(area.bottom, identity.getBoundingClientRect().top - rect.top - 24)
        const offsetRoom = layoutId === 'pipar' ? 20 : 0
        scale = Math.max(0.08, Math.min(desiredScale, (mapBottom - area.top - offsetRoom) / (outlineBounds.bottom - outlineBounds.top)))
        const markerCenters = editions.map((edition) => mapPoint(edition.coordinates).x * scale + (markerOffsets[edition.id] ?? 0))
        const labels = Array.from(focus.querySelectorAll<HTMLElement>('.edition-map-location-label'))
        const markerInset = Math.max(28, ...labels.map((label) => label.getBoundingClientRect().width / 2 + 4))
        mapLeft = Math.max(markerInset - Math.min(...markerCenters), Math.min(rect.width - markerInset - offsetRoom - Math.max(...markerCenters), desiredLeft))
        mapTop = Math.max(area.top - outlineBounds.top * scale, Math.min(mapBottom - offsetRoom - outlineBounds.bottom * scale, desiredTop))
      }
      if (reference.aboveTitle) {
        const titleTop = identity.getBoundingClientRect().top - rect.top
        mapTop = Math.max(16 - outlineBounds.top * scale, Math.min(mapTop, titleTop - 16 - outlineBounds.bottom * scale))
      }
      if (selected.id === 'barmer') {
        mapLeft += 20
        mapTop += 20
      }
      if (selected.id === 'kota') {
        mapLeft += 20
        mapTop += 20
      }
      const layout = [mapLeft, mapTop, scale].map((value) => value.toFixed(3)).join(':')
      if (layout === fittedLayout) return
      fittedLayout = layout
      const currentRevision = ++revision
      focus.dataset.arrived = 'false'
      focus.style.setProperty('--map-left', `${mapLeft}px`)
      focus.style.setProperty('--map-top', `${mapTop}px`)
      focus.style.setProperty('--map-width', `${scale * 420}px`)
      focus.style.setProperty('--map-path-scale', `${scale}`)
      const foreground = selectedMarker.current
      for (const edition of editions) {
        const marker = artwork.querySelector<HTMLElement>(`.edition-map-location[data-location="${edition.id}"]`)
        if (!marker) continue
        const point = mapPoint(edition.coordinates)
        const label = marker.querySelector<HTMLElement>('.edition-map-location-label')
        const inset = Math.max(22, (label?.getBoundingClientRect().width || 0) / 2 + 4)
        const [offsetX, offsetY] = mobile ? mobileMarkerOffsets[edition.id] ?? [0, 0] : [0, 0]
        const baseX = mapLeft + point.x * scale
        const desiredX = baseX + (markerOffsets[edition.id] ?? 0) + offsetX
        const markerX = mobile ? Math.max(inset, Math.min(rect.width - inset, desiredX)) : desiredX
        marker.style.setProperty('--marker-offset-x', `${markerX - baseX}px`)
        marker.style.setProperty('--marker-offset-y', `${offsetY}px`)
        if (foreground && edition.id === selected.id) {
          foreground.dataset.arrived = 'false'
          foreground.style.setProperty('--marker-x', `${markerX}px`)
          foreground.style.setProperty('--marker-y', `${mapTop + point.y * scale + offsetY}px`)
        }
      }
      const animations = [...focus.getAnimations(), ...artwork.getAnimations(), ...outline.getAnimations()]
      void Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
        if (!cancelled && currentRevision === revision) {
          focus.dataset.drawing = 'false'
          focus.dataset.arrived = 'true'
          focus.dataset.markers = 'true'
          if (foreground) foreground.dataset.arrived = 'true'
        }
      })
    }
    fitMap()
    const resize = new ResizeObserver(fitMap)
    resize.observe(viewport)
    resize.observe(header)
    resize.observe(identity)
    const framing = new MutationObserver(fitMap)
    framing.observe(viewport, { attributes: true, attributeFilter: ['style'] })
    return () => { cancelled = true; resize.disconnect(); framing.disconnect() }
  }, [artworkLayer, editions, layoutId, reference, selected.coordinates, selected.id, visible])

  return (
    <section className="edition-browser" aria-label="Kaman editions" inert={!identityVisible}>
    <div className="edition-identity">
    <h2 className="edition-title" aria-live="polite"><span>KAMAN</span><strong>{selected.name}</strong></h2>
    <div className="edition-selection" role="group" aria-label="Choose a Kaman edition" inert={!identityVisible}>
      {editions.map((edition) => <button key={edition.id} className="edition-swatch" type="button" aria-label={`Select ${edition.name} edition`} aria-pressed={selected.id === edition.id} title={`${edition.name} edition`} style={{ '--edition-color': edition.color } as CSSProperties} onClick={() => onSelect(edition)} />)}
    </div>
    </div>
      {artworkLayer && createPortal(<div ref={mapFocus} className="edition-map-focus" style={mapStyle}>
        <div className="edition-map-artwork">
          <svg viewBox="0 0 420 320" className="edition-map-outline" role="img" aria-label={`Map of Rajasthan showing ${selected.name}`}><path d={outlinePath} pathLength={1} vectorEffect="non-scaling-stroke" /></svg>
          {editions.map((edition) => {
            const location = mapPoint(edition.coordinates)
            const style = { '--marker-x': `${location.x / 420 * 100}%`, '--marker-y': `${location.y / 320 * 100}%`, '--marker-offset-x': `${markerOffsets[edition.id] ?? 0}px`, '--edition-color': edition.color } as CSSProperties
            return <button key={edition.id} className="edition-map-location" type="button" data-location={edition.id} data-selected={selected.id === edition.id} style={style} aria-label={`Select ${edition.name} on map`} aria-pressed={selected.id === edition.id} onClick={(event) => {
              if (!event.detail) { onSelect(edition); return }
              const markers = Array.from(event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>('.edition-map-location'))
              const nearest = markers.reduce((closest, candidate) => {
                const before = closest.getBoundingClientRect()
                const after = candidate.getBoundingClientRect()
                return Math.hypot(after.left + after.width / 2 - event.clientX, after.top + after.height / 2 - event.clientY)
                  < Math.hypot(before.left + before.width / 2 - event.clientX, before.top + before.height / 2 - event.clientY) ? candidate : closest
              }, event.currentTarget)
              onSelect(editions.find((candidate) => candidate.id === nearest.dataset.location) ?? edition)
            }}><svg className="edition-map-location-dot" viewBox="0 0 14 14" aria-hidden="true"><circle className="edition-map-location-ring" cx="7" cy="7" r="6" /><circle className="edition-map-location-center" cx="7" cy="7" r="3" /></svg><span className="edition-map-location-label" aria-hidden="true">{edition.name}</span></button>
          })}
        </div>
      </div>, artworkLayer)}
      {artworkLayer?.parentElement && createPortal(<div ref={selectedMarker} className="edition-map-selected" data-active={visible} style={mapStyle} aria-hidden="true">
        <svg className="edition-map-location-dot" viewBox="0 0 14 14"><circle className="edition-map-location-ring" cx="7" cy="7" r="6" /><circle className="edition-map-location-center" cx="7" cy="7" r="3" /></svg>
        <span className="edition-map-location-label">{selected.name}</span>
      </div>, artworkLayer.parentElement)}
    </section>
  )
}