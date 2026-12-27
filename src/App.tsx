import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { ArrowDown, ArrowUp, ArrowUpRight } from 'lucide-react'
import EditionMap from './EditionMap'
import type { KamanEdition } from './EditionMap'
import { createEditionTheme } from './editionTheme'
import { hasAdminHint, updateBagBadges } from './shop/core'
import './product.css'
import { archCurlEnd, archCurlStart, architectureDetailOpacity, centralWindowLayout, centralWindowPattern, vectorArchPath, vectorTiltEnd } from './architectureLayout'

const LampScene = lazy(() => import('./LampScene'))
const scrollCheckpoints = [0, 0.075, 0.98]
const finalCheckpoint = scrollCheckpoints[scrollCheckpoints.length - 1]
const openingTransitionMs = 2400
const architectureTransitionMs = 4000
const movingArchTransitionMs = 2400
const archGatherTransitionMs = 929
const archCurlTransitionMs = movingArchTransitionMs - archGatherTransitionMs
const architectureGatherSpeed = architectureTransitionMs * (archCurlStart - 0.093) / (0.125 - scrollCheckpoints[1]) / archGatherTransitionMs
const rimMorphTransitionMs = 80
const detailsTransitionMs = 900
const toggleGrowMs = 180
const toggleOnDelayMs = 40
const toggleSwitchMs = 120
const toggleOffMs = toggleSwitchMs + 20
const toggleShrinkMs = 140
const assetBase = import.meta.env.BASE_URL
type TogglePhase = 'hidden' | 'growing' | 'ready' | 'turning-off' | 'shrinking'

function easeOpening(value: number) {
  return value ** 3 * (value * (value * 6 - 15) + 10)
}

function easePrinting(value: number) {
  return value * (0.8 + value * (1.4 - 1.2 * value))
}

function easeReturning(value: number) {
  return value * (1.2 + value * (0.6 - 0.8 * value))
}

function returningTimeFor(distance: number) {
  let lower = 0
  let upper = 1
  for (let sample = 0; sample < 28; sample++) {
    const middle = (lower + upper) / 2
    if (easeReturning(middle) < distance) lower = middle
    else upper = middle
  }
  return (lower + upper) / 2
}

const kamanEditions: KamanEdition[] = [
  {
    id: 'bagru',
    name: 'Bagru',
    coordinates: [26.82, 75.55],
    color: '#02144c',
    markerOffset: [-24, 0],
    body: 'Indigo and white, inspired by Bagru block printing, give the lamp its quiet daytime character. By night, warm light glows through the shade, bringing a softer rhythm to the room.',
  },
  {
    id: 'pipar',
    name: 'Pipar',
    coordinates: [26.39, 73.54],
    color: '#376886',
    markerOffset: [-10, 24],
    body: 'Blue and white give this Pipar test edition a cooler daytime character. By night, warm light glows through the shade, bringing a softer rhythm to the room.',
  },
  {
    id: 'kota',
    name: 'Kota',
    coordinates: [25.18, 75.83],
    color: '#647991',
    body: 'Slate blue and white give this Kota test edition a cooler daytime character. By night, light glows through the shade, bringing a softer rhythm to the room.',
  },
  {
    id: 'sikar',
    name: 'Sikar',
    coordinates: [27.61, 75.14],
    color: '#4f725f',
    labelPosition: 'above',
    body: 'Green and white give this Sikar test edition a quiet daytime character. By night, warm light glows through the shade, bringing a softer rhythm to the room.',
  },
  {
    id: 'barmer',
    name: 'Barmer',
    coordinates: [25.75, 71.39],
    color: '#b78b42',
    body: 'Ochre and white give this Barmer test edition a warmer daytime character. By night, light glows through the shade, bringing a softer rhythm to the room.',
  },
  {
    id: 'sanganer',
    name: 'Sanganer',
    coordinates: [26.82, 75.78],
    color: '#b46548',
    markerOffset: [22, -16],
    labelPosition: 'above',
    body: 'Terracotta and white give this Sanganer test edition a warmer daytime character. By night, light glows through the shade, bringing a softer rhythm to the room.',
  },
]

const chapters = [
  { label: 'MAKING', title: <>Old arches.<br />New ways.</>, body: 'Named after Rajasthani arches, Kaman brings four identical forms together around one centre. The lamp is 3D printed in PLA, a contemporary process for an architectural form.' },
  { label: 'VIBE', title: null, body: kamanEditions[0].body },
]

// Header icons: Phosphor Light (MIT), same as the policy pages.
const USER_PATH = 'M229.19,213c-15.81-27.32-40.63-46.49-69.47-54.62a70,70,0,1,0-63.44,0C67.44,166.5,42.62,185.67,26.81,213a6,6,0,1,0,10.38,6C56.4,185.81,90.34,166,128,166s71.6,19.81,90.81,53a6,6,0,1,0,10.38-6ZM70,96a58,58,0,1,1,58,58A58.07,58.07,0,0,1,70,96Z'
const BAG_PATH = 'M234.47,70.73A14.09,14.09,0,0,0,223.92,66H174V64a46,46,0,0,0-92,0v2H32.08a14,14,0,0,0-14,15.64l14.25,120a14.06,14.06,0,0,0,14,12.36H209.67a14.06,14.06,0,0,0,14-12.36l14.25-120A14,14,0,0,0,234.47,70.73ZM94,64a34,34,0,0,1,68,0v2H94ZM211.73,200.23a2,2,0,0,1-2.06,1.77H46.33a2,2,0,0,1-2.06-1.77L30,80.23a1.92,1.92,0,0,1,.49-1.53,2.07,2.07,0,0,1,1.58-.7H223.92a2.07,2.07,0,0,1,1.58.7,1.92,1.92,0,0,1,.49,1.53Z'
function HeaderIcon({ d }: { d: string }) {
  return <svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d={d} /></svg>
}

function Wordmark({ onHome }: { onHome?: () => void }) {
  return <a className="wordmark" href="#home" onClick={(event) => { if (onHome) { event.preventDefault(); onHome() } }} aria-label="25.four home"><i className="wordmark-symbol" aria-hidden="true"><img src={`${assetBase}studio-mark.svg`} alt="" /></i><span>25.<b>four</b></span></a>
}

const HeroArtwork = memo(function HeroArtwork({ ready, color }: { ready: boolean; color: string }) {
  const [layoutHeight, setLayoutHeight] = useState(window.innerHeight)
  const [coverHeight, setCoverHeight] = useState(window.innerHeight)
  useLayoutEffect(() => {
    if (ready) return
    const measure = () => {
      setLayoutHeight(document.querySelector<HTMLElement>('.story-presentation')?.offsetHeight ?? window.innerHeight)
      setCoverHeight(document.querySelector<HTMLElement>('.landing')?.offsetHeight ?? window.innerHeight)
    }
    measure()
    addEventListener('resize', measure)
    return () => removeEventListener('resize', measure)
  }, [ready])
  if (ready) return null
  const theme = createEditionTheme(color)
  const opening = centralWindowLayout(window.innerWidth, layoutHeight, coverHeight)
  const pattern = centralWindowPattern(opening.windowWidth, opening.windowHeight, opening.closeZoom)
  const sourceHeight = pattern.sourceHeight
  const path = `${vectorArchPath}L1370.03 ${sourceHeight}L553.976 ${sourceHeight}Z`
  return (
    <div className="hero-graphic" aria-hidden="true" style={{ width: opening.windowWidth * opening.closeZoom, height: opening.windowHeight * opening.closeZoom, aspectRatio: 'auto', background: 'none' }}>
      <svg className="hero-motifs" viewBox={`553.976 0 ${1370.03 - 553.976} ${sourceHeight}`} style={{ mask: 'none' }}>
        <defs>
          <clipPath id="window-pattern-clip"><path d={path} /></clipPath>
          <mask id="window-pattern-mask" maskUnits="userSpaceOnUse" x={553.976} y={0} width={1370.03 - 553.976} height={sourceHeight} style={{ maskType: 'alpha' }}>
            <image href={pattern.maskUrl} x={553.976} y={0} width={1370.03 - 553.976} height={sourceHeight} preserveAspectRatio="none" />
          </mask>
          <mask id="window-shadow-mask" maskUnits="userSpaceOnUse" x={553.976} y={0} width={1370.03 - 553.976} height={sourceHeight} style={{ maskType: 'alpha' }}>
            <image href={pattern.shadowUrl} x={553.976} y={0} width={1370.03 - 553.976} height={sourceHeight} preserveAspectRatio="none" />
          </mask>
        </defs>
        <path d={path} fill={theme.inset} />
        <path d={path} fill={theme.ink} mask="url(#window-pattern-mask)" />
        <g opacity="0.1" clipPath="url(#window-pattern-clip)" mask="url(#window-pattern-mask)">{pattern.motifs.map((motif) => <image key={`${motif.x}:${motif.y}`} href={`${assetBase}kaman-motif-white.svg`} x={motif.x} y={motif.y} width={motif.size} height={motif.size} />)}</g>
        <path d={path} fill={theme.shadow} opacity={pattern.shadowOpacity} mask="url(#window-shadow-mask)" />
      </svg>
    </div>
  )
})

function App() {
  const [reducedMotion, setReducedMotion] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [modelReady, setModelReady] = useState(false)
  const [progress, setProgress] = useState(0)
  const [{ activeChapter, copyReturning }, setChapter] = useState({ activeChapter: 0, copyReturning: false })
  const [returningToMaking, setReturningToMaking] = useState(false)
  const [selectedEdition, setSelectedEdition] = useState(kamanEditions[0])
  useEffect(() => { updateBagBadges() }, [])
  useLayoutEffect(() => {
    const theme = createEditionTheme(selectedEdition.color)
    const root = document.documentElement
    root.style.setProperty('--theme-accent', theme.accent)
    root.style.setProperty('--theme-ink', theme.ink)
    root.dataset.edition = selectedEdition.id
  }, [selectedEdition.color, selectedEdition.id])
  const [mapArtworkLayer, setMapArtworkLayer] = useState<HTMLDivElement | null>(null)
  const [lampEnabled, setLampEnabled] = useState(false)
  const [togglePhase, setTogglePhase] = useState<TogglePhase>('hidden')
  const [mapAvailable, setMapAvailable] = useState(false)
  const togglePhaseRef = useRef<TogglePhase>('hidden')
  const toggleExit = useRef<() => void>(() => {})
  const handleModelReady = useCallback(() => setModelReady(true), [])
  const checkpointNavigation = useRef<(top: number) => void>((top) => window.scrollTo({ top, behavior: 'instant' }))
  const story = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const section = story.current
    if (!section) return
    const measure = () => {
      const phone = matchMedia('(max-width: 650px) and (pointer: coarse)').matches
      section.style.setProperty('--scene-screen-height', phone ? `${window.screen.height}px` : '0px')
    }
    measure()
    addEventListener('resize', measure)
    return () => removeEventListener('resize', measure)
  }, [])
  const entrance = reducedMotion ? Number(progress > 0.004) : Math.min(1, progress / scrollCheckpoints[1])
  const heroOpacity = Math.max(0, 1 - entrance / 0.3)
  const storyOpacity = Math.max(0, Math.min(1, (entrance - 0.93) / 0.07))
  const showLampControls = progress >= 0.9
  const showEditionIdentity = showLampControls && !returningToMaking && togglePhase === 'ready'
  const showEditionMap = showLampControls && !returningToMaking && togglePhase === 'ready' && mapAvailable
  const lightOn = progress >= 0.9 && lampEnabled
  const complete = progress >= 0.9 || (reducedMotion && entrance >= 1)
  const centered = entrance >= 0.65
  const nextSectionLabel = showLampControls ? 'View specifications' : 'Continue to warm light'

  useLayoutEffect(() => {
    if (!showLampControls || returningToMaking || togglePhase !== 'ready') return
    const stage = story.current?.querySelector<HTMLElement>('.model-stage')
    if (!stage) return
    let cancelled = false
    void Promise.allSettled(stage.getAnimations().map((animation) => animation.finished)).then(() => {
      if (!cancelled) setMapAvailable(true)
    })
    return () => { cancelled = true }
  }, [showLampControls, returningToMaking, togglePhase])

  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReducedMotion(preference.matches)
    preference.addEventListener('change', update)
    return () => preference.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    let frame = 0
    let motionFrame = 0
    let motionTimer = 0
    let settleTimer = 0
    let lightTimer = 0
    let exitingControls = false
    let exitDestination = 0
    let moving = false
    let direction = 0
    let motionStart = 0
    let lastWheel = 0
    let finishedAt = 0
    let wheelDistance = 0
    let touchStart = 0
    let touchHorizontal = 0
    let touchHandled = false
    let touchEligible = false
    let touchCaptured = false
    let touchAtDetails = false
    const bounds = () => {
      const section = story.current!
      const origin = section.getBoundingClientRect().top + scrollY
      const span = section.offsetHeight - (section.querySelector<HTMLElement>('.experience-sticky')?.offsetHeight ?? innerHeight)
      return { origin, span, end: origin + span, positions: [...scrollCheckpoints.map((value) => origin + span * value), origin + section.offsetHeight] }
    }
    const inside = () => { const section = bounds(); return scrollY >= section.origin - 2 && scrollY <= section.end + 2 }
    const changeTogglePhase = (phase: TogglePhase) => {
      togglePhaseRef.current = phase
      setTogglePhase(phase)
      if (phase !== 'ready') setMapAvailable(false)
    }
    const hideControls = () => {
      clearTimeout(lightTimer)
      lightTimer = 0
      setLampEnabled(false)
      changeTogglePhase('hidden')
    }
    const revealControls = () => {
      setReturningToMaking(false)
      clearTimeout(lightTimer)
      setLampEnabled(false)
      changeTogglePhase('growing')
      const activate = () => {
        lightTimer = 0
        setLampEnabled(true)
        changeTogglePhase('ready')
        setChapter((current) => current.activeChapter === 1 ? current : { activeChapter: 1, copyReturning: false })
      }
      if (reducedMotion) activate()
      else lightTimer = window.setTimeout(activate, toggleGrowMs + toggleOnDelayMs)
    }
    const updateProgress = (next: number) => {
      setProgress(Math.min(Math.max(0, next), finalCheckpoint))
      if (next < 0.9) {
        exitingControls = false
        if (togglePhaseRef.current !== 'hidden') hideControls()
      } else if (modelReady && !exitingControls && (togglePhaseRef.current === 'hidden' || togglePhaseRef.current === 'turning-off' || togglePhaseRef.current === 'shrinking' || togglePhaseRef.current === 'growing' && !lightTimer)) revealControls()
      setChapter((current) => {
        const activeChapter = reducedMotion ? Number(next >= 0.9) : architectureDetailOpacity(next) > 0.001 ? 0 : current.activeChapter
        return activeChapter === current.activeChapter ? current : { activeChapter, copyReturning: activeChapter === 0 && direction < 0 }
      })
    }
    const animateTo = (destination: number) => {
      const section = bounds()
      const target = Math.max(0, Math.min(destination, document.documentElement.scrollHeight - innerHeight))
      const targetProgress = (target - section.origin) / section.span
      if (exitingControls && !reducedMotion && targetProgress < 0.9 && (togglePhaseRef.current === 'turning-off' || togglePhaseRef.current === 'shrinking')) {
        exitDestination = target
        return
      }
      cancelAnimationFrame(motionFrame)
      cancelAnimationFrame(frame)
      frame = 0
      clearTimeout(motionTimer)
      clearTimeout(settleTimer)
      const start = scrollY
      const startProgress = (start - section.origin) / section.span
      direction = Math.sign(target - start)
      const returning = direction < 0 && targetProgress < 0.9
      setReturningToMaking(returning)
      if (returning) setChapter((current) => current.activeChapter === 0 ? current : { activeChapter: 0, copyReturning: true })
      if (targetProgress >= 0.9) {
        exitingControls = false
        if (togglePhaseRef.current === 'turning-off' || togglePhaseRef.current === 'shrinking') {
          clearTimeout(lightTimer)
          lightTimer = 0
          updateProgress(startProgress)
        }
      }
      if (reducedMotion || Math.abs(target - start) < 2) {
        window.scrollTo({ top: target, behavior: 'instant' })
        updateProgress(targetProgress)
        moving = false
        finishedAt = performance.now()
        return
      }
      moving = true
      motionStart = performance.now()
      if (startProgress >= 0.9 && targetProgress < 0.9 && togglePhaseRef.current !== 'hidden') {
        exitingControls = true
        exitDestination = target
        clearTimeout(lightTimer)
        setLampEnabled(false)
        changeTogglePhase('turning-off')
        if (document.activeElement instanceof HTMLElement && document.activeElement.closest('.lamp-controls')) document.activeElement.blur()
        lightTimer = window.setTimeout(() => {
          lightTimer = 0
          changeTogglePhase('shrinking')
        }, toggleOffMs)
        motionTimer = window.setTimeout(finishControlsExit, toggleOffMs + toggleShrinkMs + 100)
        return
      }
      const openingTravel = Math.max(startProgress, targetProgress) <= scrollCheckpoints[1] + 0.001
      const detailsTravel = Math.min(startProgress, targetProgress) >= finalCheckpoint - 0.001 && Math.max(startProgress, targetProgress) > 1.001
      const printingTravel = !openingTravel && targetProgress > 0.06 && Math.min(startProgress, targetProgress) < 0.84 && Math.max(startProgress, targetProgress) > 0.24 && Math.max(startProgress, targetProgress) <= 1.001
      const baseDuration = Math.max(900, Math.min(1700, Math.abs(target - start) * 0.75)) / 0.75
      const regularDuration = openingTravel ? openingTransitionMs : detailsTravel ? detailsTransitionMs : baseDuration * (printingTravel ? 2 : 1)
      const vectorTravel = printingTravel && direction > 0 && startProgress < 0.18 && targetProgress > 0.18
      const architectureTravel = vectorTravel && startProgress < archCurlStart
      const architectureTarget = section.origin + section.span * archCurlStart
      const architectureOriginalDuration = architectureTravel ? architectureTransitionMs * Math.max(0, archCurlStart - startProgress) / (0.125 - scrollCheckpoints[1]) : 0
      const gatherLeadDuration = architectureTravel ? architectureTransitionMs * Math.max(0, 0.093 - startProgress) / (0.125 - scrollCheckpoints[1]) : 0
      const architectureDuration = gatherLeadDuration + (architectureOriginalDuration - gatherLeadDuration) / architectureGatherSpeed
      const curlTarget = section.origin + section.span * archCurlEnd
      const curlDuration = vectorTravel ? archCurlTransitionMs * Math.max(0, Math.min(1, (archCurlEnd - Math.max(startProgress, archCurlStart)) / (archCurlEnd - archCurlStart))) : 0
      const vectorTarget = section.origin + section.span * vectorTiltEnd
      const profileDuration = vectorTravel ? rimMorphTransitionMs * Math.max(0, Math.min(1, (vectorTiltEnd - Math.max(startProgress, archCurlEnd)) / (vectorTiltEnd - archCurlEnd))) : 0
      const vectorDuration = curlDuration + profileDuration
      const remainingDuration = vectorTravel ? regularDuration * (target - vectorTarget) / (target - start) : regularDuration
      const duration = architectureDuration + vectorDuration + remainingDuration
      const easeTravel = openingTravel ? easeOpening : printingTravel ? easePrinting : (value: number) => value * value * (3 - 2 * value)
      const reverse = target < start
      const reverseArches = reverse && !openingTravel && startProgress > 0.093 && targetProgress < archCurlEnd
      const archEntry = section.origin + section.span * Math.min(startProgress, archCurlEnd)
      const archExit = section.origin + section.span * Math.max(targetProgress, 0.093)
      const archStartTime = reverseArches ? returningTimeFor((start - archEntry) / (start - target)) * duration : 0
      const archEndTime = reverseArches ? returningTimeFor((start - archExit) / (start - target)) * duration : 0
      const archTime = archEndTime - archStartTime
      const reverseArchDuration = reverseArches ? Math.max(archTime * 2, movingArchTransitionMs * (archEntry - archExit) / (section.span * (archCurlEnd - 0.093))) : 0
      const extraArchTime = reverseArchDuration - archTime
      const advance = (now: number) => {
        const elapsedTime = Math.max(0, now - motionStart)
        let sourceTime = elapsedTime
        if (reverseArches && elapsedTime > archStartTime) {
          const travel = Math.min(1, (elapsedTime - archStartTime) / reverseArchDuration)
          sourceTime = elapsedTime < archEndTime + extraArchTime
            ? archStartTime + archTime * travel
            : elapsedTime - extraArchTime
        }
        const elapsed = Math.min(1, sourceTime / duration)
        const eased = reverse ? easeReturning(elapsed) : easeTravel(elapsed)
        const position = vectorTravel
          ? elapsedTime < architectureDuration
            ? start + (architectureTarget - start) * ((elapsedTime <= gatherLeadDuration ? elapsedTime : gatherLeadDuration + (elapsedTime - gatherLeadDuration) * architectureGatherSpeed) / architectureOriginalDuration)
            : elapsedTime < architectureDuration + curlDuration
              ? (architectureTravel ? architectureTarget : start) + (curlTarget - (architectureTravel ? architectureTarget : start)) * ((elapsedTime - architectureDuration) / curlDuration)
              : elapsedTime < architectureDuration + vectorDuration
                ? Math.max(start, curlTarget) + (vectorTarget - Math.max(start, curlTarget)) * ((elapsedTime - architectureDuration - curlDuration) / profileDuration)
                : vectorTarget + (target - vectorTarget) * easePrinting(Math.min(1, (elapsedTime - architectureDuration - vectorDuration) / remainingDuration))
          : start + (target - start) * eased
        window.scrollTo({ top: position, behavior: 'instant' })
        updateProgress((position - section.origin) / section.span)
        if (elapsed < 1) motionFrame = requestAnimationFrame(advance)
        else { moving = false; finishedAt = now }
      }
      motionFrame = requestAnimationFrame(advance)
    }
    function finishControlsExit() {
      if (togglePhaseRef.current !== 'shrinking') return
      clearTimeout(motionTimer)
      changeTogglePhase('hidden')
      animateTo(exitDestination)
    }
    toggleExit.current = finishControlsExit
    checkpointNavigation.current = animateTo
    const step = (nextDirection: number) => {
      const positions = bounds().positions
      const target = nextDirection > 0 ? positions.find((position) => position > scrollY + 3) : positions.findLast((position) => position < scrollY - 3)
      if (target !== undefined) animateTo(target)
    }
    const measure = () => {
      frame = 0
      if (moving || (finishedAt > 0 && performance.now() - finishedAt < 220) || !story.current) return
      const section = bounds()
      const next = Math.max(0, Math.min(1, (scrollY - section.origin) / section.span))
      updateProgress(next)
    }
    let lastScroll = scrollY
    const schedule = () => {
      const previous = lastScroll
      lastScroll = scrollY
      if (moving) return
      // Scrolling back up out of the specifications: stop at the lamp instead of letting momentum run on to the top.
      const positions = bounds().positions
      const details = positions[positions.length - 1]
      if (previous >= details - 2 && scrollY < details - 2) { animateTo(positions[positions.length - 2]); return }
      if (!frame) frame = requestAnimationFrame(measure)
      clearTimeout(settleTimer)
      settleTimer = window.setTimeout(() => {
        if (moving || (finishedAt > 0 && performance.now() - finishedAt < 220) || !inside()) return
        const target = bounds().positions.reduce((closest, position) => Math.abs(position - scrollY) < Math.abs(closest - scrollY) ? position : closest)
        if (Math.abs(target - scrollY) > 3) animateTo(target)
      }, 180)
    }
    const wheel = (event: WheelEvent) => {
      if (!modelReady || event.ctrlKey || Math.abs(event.deltaY) < 0.5 || Math.abs(event.deltaX) > Math.abs(event.deltaY) || (!inside() && !moving)) return
      if (event.target instanceof HTMLElement && event.target.closest('.edition-map,dialog,input,textarea,select,[contenteditable="true"]')) return
      event.preventDefault()
      const now = performance.now()
      const gap = now - lastWheel
      lastWheel = now
      const nextDirection = Math.sign(event.deltaY)
      if (moving) {
        if (nextDirection !== direction && Math.abs(event.deltaY) >= 12 && now - motionStart > 180) step(nextDirection)
        return
      }
      if (gap < 140 && now - finishedAt < 220 && Math.abs(event.deltaY) < 48) return
      wheelDistance = gap > 180 ? event.deltaY : wheelDistance + event.deltaY
      if (Math.abs(wheelDistance) >= 12) { step(Math.sign(wheelDistance)); wheelDistance = 0 }
    }
    const startTouch = (event: TouchEvent) => {
      touchStart = event.touches[0]?.clientY ?? 0
      touchHorizontal = event.touches[0]?.clientX ?? 0
      const section = bounds()
      touchAtDetails = Math.abs(scrollY - section.positions[section.positions.length - 1]) <= 2
      const onMap = event.target instanceof Element && Boolean(event.target.closest('.edition-map'))
      touchEligible = !onMap && modelReady && event.touches.length === 1 && (inside() || moving || touchAtDetails)
      touchCaptured = false
      touchHandled = moving || performance.now() - finishedAt < 220
    }
    const moveTouch = (event: TouchEvent) => {
      if (!touchEligible || event.touches.length !== 1) return
      const vertical = touchStart - event.touches[0].clientY
      if (!touchCaptured) {
        if (Math.abs(event.touches[0].clientX - touchHorizontal) > Math.abs(vertical)) return
        if (touchAtDetails && !moving && vertical > 0) return
        if (Math.abs(vertical) <= 24) return
        touchCaptured = true
      }
      event.preventDefault()
      if (!touchHandled && Math.abs(vertical) > 24) { touchHandled = true; step(Math.sign(vertical)) }
    }
    const endTouch = () => { touchEligible = false; touchCaptured = false; touchHandled = false }
    const keyboard = (event: KeyboardEvent) => {
      if (!modelReady || (!inside() && !moving) || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.target instanceof HTMLElement && event.target.closest('.edition-map,button,a,input,textarea,select,[contenteditable="true"]')) return
      if (!['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', ' ', 'Home', 'End'].includes(event.key)) return
      event.preventDefault()
      if (event.key === 'Home') animateTo(0)
      else if (event.key === 'End') animateTo(document.documentElement.scrollHeight - innerHeight)
      else step(['ArrowUp', 'PageUp'].includes(event.key) || event.key === ' ' && event.shiftKey ? -1 : 1)
    }
    addEventListener('scroll', schedule, { passive: true })
    addEventListener('resize', schedule)
    addEventListener('wheel', wheel, { passive: false })
    addEventListener('touchstart', startTouch, { passive: true })
    addEventListener('touchmove', moveTouch, { passive: false })
    addEventListener('touchend', endTouch, { passive: true })
    addEventListener('touchcancel', endTouch, { passive: true })
    addEventListener('keydown', keyboard)
    measure()
    return () => {
      removeEventListener('scroll', schedule)
      removeEventListener('resize', schedule)
      removeEventListener('wheel', wheel)
      removeEventListener('touchstart', startTouch)
      removeEventListener('touchmove', moveTouch)
      removeEventListener('touchend', endTouch)
      removeEventListener('touchcancel', endTouch)
      removeEventListener('keydown', keyboard)
      cancelAnimationFrame(frame)
      cancelAnimationFrame(motionFrame)
      clearTimeout(motionTimer)
      clearTimeout(settleTimer)
      clearTimeout(lightTimer)
    }
  }, [modelReady, reducedMotion])

  function goToChapter(index: number) {
    if (!story.current) return
    const bounds = story.current.getBoundingClientRect()
    const position = scrollCheckpoints[index + 1]
    const frameHeight = story.current.querySelector<HTMLElement>('.experience-sticky')?.offsetHeight ?? innerHeight
    checkpointNavigation.current(scrollY + bounds.top + (bounds.height - frameHeight) * position)
  }

  function advanceStory() {
    if (!showLampControls) goToChapter(1)
    else if (story.current) checkpointNavigation.current(scrollY + story.current.getBoundingClientRect().bottom)
  }

  function restartPresentation() {
    checkpointNavigation.current(0)
  }

  return (
    <>
      <a className="skip-link" href="#details">Skip to specifications</a>
      <main>
        <section className="experience" id="home" ref={story} data-guided={modelReady} aria-label={`Kaman, the ${selectedEdition.name} edition`}>
          <div className="experience-sticky" data-chapter={activeChapter + 1} data-returning={returningToMaking} data-presentation={entrance.toFixed(4)} data-view={entrance >= 0.99 ? 'story' : 'opening'} data-complete={complete} data-centered={centered} data-lit={lightOn} data-editions={showLampControls} data-identity-visible={showEditionIdentity} data-map-visible={showEditionMap} style={{ '--entrance': entrance } as CSSProperties}>
            <header className="site-header"><Wordmark onHome={restartPresentation} /><div className="header-actions">{hasAdminHint() && <a className="header-link" href="/admin/">Orders</a>}<a className="header-link" href={`${assetBase}shop/kaman/?edition=${selectedEdition.id}`}>Shop now <ArrowUpRight size={18} /></a><a className="header-icon" href="/account/" aria-label="Your account"><HeaderIcon d={USER_PATH} /></a><a className="header-icon header-bag" href="/bag/" aria-label="Bag"><HeaderIcon d={BAG_PATH} /></a></div></header>
            <section className="landing" aria-labelledby="product-title" inert={entrance > 0.6} style={{ visibility: entrance < 1 ? 'visible' : 'hidden' }}>
              <HeroArtwork ready={modelReady} color={selectedEdition.color} />
              <div className="hero-type" style={{ opacity: heroOpacity }}>
                <div className="hero-lockup">
                  <p className="hero-poem"><span>Rooted in Rajasthan.</span><span>Arches. Finery. Warmth.</span></p>
                  <h1 className="product-title" id="product-title">KAMAN</h1>
                  <div className="landing-bottom"><a className="discover-link" href="#making" title="Discover Kaman" aria-label="Discover Kaman" onClick={(event) => { event.preventDefault(); goToChapter(0) }}><ArrowDown size={22} /></a></div>
                </div>
              </div>
            </section>
            <div className="edition-map-backdrop" ref={setMapArtworkLayer} aria-hidden={!showEditionMap} inert={!showEditionMap} />
            <div className="edition-map-stage" aria-hidden={!showEditionIdentity} inert={!showEditionIdentity}>
              <EditionMap editions={kamanEditions} identityVisible={showEditionIdentity} visible={showEditionMap} selected={selectedEdition} onSelect={setSelectedEdition} artworkLayer={mapArtworkLayer} />
            </div>
            <section className="story-presentation" id="making" aria-label="The story of Kaman" inert={entrance < 0.6} style={{ opacity: storyOpacity, visibility: storyOpacity > 0 ? 'visible' : 'hidden' }}>
              <div className="lamp-controls" data-phase={togglePhase} inert={togglePhase !== 'ready'} style={{ '--toggle-grow': `${toggleGrowMs}ms`, '--toggle-shrink': `${toggleShrinkMs}ms`, '--toggle-switch': `${toggleSwitchMs}ms` } as CSSProperties}><button className="lamp-switch" type="button" role="switch" aria-label="Lamp light" aria-checked={lightOn} title={lightOn ? 'Turn lamp off' : 'Turn lamp on'} disabled={!modelReady} onClick={() => { if (togglePhase === 'ready') setLampEnabled((enabled) => !enabled) }} onTransitionEnd={(event) => { if (event.target === event.currentTarget && event.propertyName === 'transform' && togglePhase === 'shrinking') toggleExit.current() }}><span className="lamp-switch-track" aria-hidden="true"><span className="lamp-switch-thumb" /></span></button></div>
              <div className={`narrative ${showLampControls ? 'narrative--with-switch' : ''}`}>
                <div className="chapter-label"><span>0{activeChapter + 1}</span><span>{chapters[activeChapter].label}</span></div>
                <div className={`chapter-copy${copyReturning ? ' chapter-copy--returning' : ''}`} key={activeChapter}>
                  {chapters[activeChapter].title && <h2>{chapters[activeChapter].title}</h2>}
                  <p>{activeChapter === 1 ? selectedEdition.body : chapters[activeChapter].body}</p>
                </div>
                <nav className="chapter-nav" aria-label="Continue the product story"><button type="button" onClick={advanceStory} aria-label={nextSectionLabel} title={nextSectionLabel}><ArrowDown size={22} /></button></nav>
              </div>
            </section>
            <div className={`model-stage ${lightOn ? 'is-lit' : ''}`} role="img" aria-label={`Kaman ${selectedEdition.name} table lamp, ${complete ? 'fully formed' : 'forming layer by layer'}, light ${lightOn ? 'on' : 'off'}`}>
              <Suspense fallback={null}><LampScene progress={Math.min(progress, finalCheckpoint)} entrance={entrance} lightOn={lightOn} reducedMotion={reducedMotion} baseInk={selectedEdition.color} onReady={handleModelReady} /></Suspense>
            </div>
          </div>
        </section>

        <section className="details-section" id="details" aria-labelledby="details-title">
          <div className="details-inner">
          <div className="details-heading"><h2 id="details-title"><span>KAMAN</span><br /><strong>{selectedEdition.name.toUpperCase()}</strong></h2><div className="technical-drawing"><img src={`${assetBase}lamp-drawing.svg`} alt="Kaman table lamp, in outline" /></div></div>
          <div className="details-content"><h3>Specifications.</h3><dl><div><dt>Model</dt><dd>25F-KAM-01</dd></div><div><dt>Dimensions</dt><dd>160 (H) × 200 (W) mm</dd></div><div><dt>Material</dt><dd>Polylactic Acid (PLA)</dd></div><div><dt>Production</dt><dd>3D printed</dd></div><div><dt>Light colour</dt><dd>3000K / warm white</dd></div><div><dt>Power supply</dt><dd>220–240V AC, 50Hz</dd></div></dl></div>
          </div>
        </section>
      </main>
      <footer className="site-footer"><Wordmark onHome={restartPresentation} /><nav className="footer-legal" aria-label="Policies"><a href={`${assetBase}shipping-returns/`}>Shipping &amp; returns</a><a href={`${assetBase}warranty-care/`}>Warranty</a><a href={`${assetBase}contact/`}>Contact</a><a href={`${assetBase}privacy/`}>Privacy</a><a href={`${assetBase}terms/`}>Terms</a></nav><span>LAMP / KAMAN {selectedEdition.name.toUpperCase()}</span><a href="#home" onClick={(event) => { event.preventDefault(); restartPresentation() }} aria-label="Back to top" title="Back to top"><ArrowUp size={21} /></a></footer>
    </>
  )
}

export default App
