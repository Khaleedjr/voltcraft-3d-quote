/* The vase and the spool at the top of the home page act like the real things. The vase turns where it stands
   and the spool rolls along the floor, where it lays its filament down or winds it up again. A finger, a mouse or
   scrolling the page moves them, and they come to rest by themselves.

   They are pictures, not a live 3D scene, so this is light enough for any phone. The vase looks the same again
   after every rib, and the spool after every opening. A few pictures of one such step, in a loop, are a full turn. */

import { strandTo } from './strand'

type Sheet = ImageBitmap | HTMLImageElement
type Thing = 'vase' | 'spool'

/** What a finger or the mouse holds, and how it got there. */
interface Hold {
  thing: Thing
  pointer: number
  /** Where it is now, where it started and when, in pixels and milliseconds. */
  x: number
  startX: number
  startTime: number
  /** The last moments, to know how fast it is going when it lets go. */
  trail: { time: number; x: number }[]
  /** How many mm one pixel is. */
  mm: number
  /** Where the spool would be if it could go everywhere. */
  spoolAt: number
}

/** How the pictures of one step are laid out in their file, and how far they turn the object in degrees. */
const VASE = { step: 22.5, count: 16, columns: 4 }
const FACE = { step: 60, count: 32, columns: 8 }

// Millimetres, as the two were modelled.
const VIEW = { width: 316, height: 262 }
const VASE_RADIUS = 54
const SPOOL_RADIUS = 80
/** The spool rolls to the right and a little away from you. For every mm, it moves this much across and up the picture. */
const ACROSS = 0.616
const UP = 0.15
/** How far the spool can roll from its place: until it touches the vase, or until it is pulled back. From there it can
    still give a little, but never as far as the loop in its filament. */
const TOUCHES_VASE = 19
const PULLED_BACK = -115
const GIVES = 28

/** How quickly the vase slows down, and how quickly and calmly the spool rolls back to its place. */
const FRICTION = 2
const PULL = 4.6
const CALM = 0.34
/** The spool never rolls faster than this, in mm a second. */
const FASTEST = 900

const degrees = (radians: number) => (radians * 180) / Math.PI
const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value))

const load = async (src: string): Promise<Sheet> => {
  const image = new Image()
  image.src = src
  await image.decode()
  return 'createImageBitmap' in window ? createImageBitmap(image) : image
}

/** Draws the object as it looks after `now` steps. When it moves fast, the pictures it passed since the last frame
    are blended in, the way an eye sees it. Without that, quick ribs seem to stand still or run backwards. */
const draw = (canvas: HTMLCanvasElement, sheet: Sheet, { count, columns }: typeof VASE, before: number, now: number) => {
  const width = sheet.width / columns
  const height = sheet.height / (count / columns)
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  const context = canvas.getContext('2d')
  if (!context) return
  const put = (picture: number, alpha: number) => {
    const index = ((picture % count) + count) % count
    context.globalAlpha = alpha
    context.drawImage(sheet, (index % columns) * width, Math.floor(index / columns) * height, width, height, 0, 0, width, height)
  }
  const place = now * count
  const passed = (now - before) * count
  const blended = Math.min(Math.ceil(Math.abs(passed)), 8)
  context.clearRect(0, 0, width, height)
  if (blended > 1) {
    for (let i = 0; i < blended; i++) put(Math.round(place - (passed * i) / blended), 1 / (i + 1))
  } else {
    put(Math.floor(place), 1)
    put(Math.floor(place) + 1, place - Math.floor(place))
  }
}

/** Brings the picture inside `root` to life. Returns a function that stops everything. */
export const bringToLife = (root: HTMLElement): (() => void) => {
  const find = <T extends HTMLElement | SVGElement = HTMLElement>(part: string) => root.querySelector<T>(`[data-part="${part}"]`)!
  const stillVase = find<HTMLImageElement>('vase')
  const vaseCanvas = find<HTMLCanvasElement>('vase-turning')
  const faceCanvas = find<HTMLCanvasElement>('spool-turning')
  const rolling = [find('spool'), find('spool-shadow')]
  const strand = { strand: find<SVGPathElement>('strand'), shadow: find<SVGPathElement>('strand-shadow') }
  const handles = { vase: find('vase-handle'), spool: find('spool-handle') }

  const vase = { angle: 0, speed: 0, goal: 0 }
  const spool = { at: 0, speed: 0 }
  /** What the last frame showed. */
  const shown = { vase: 0, spool: 0 }
  let sheets: { vase: Sheet; face: Sheet } | undefined
  let held: Hold | undefined
  let mouseX: number | undefined
  let frame = 0
  let before = 0
  let lastInput = 0
  let visible = false
  let stopped = false

  /** Turns the vase this many degrees further, at once and then slower and slower. */
  const turnVase = (by: number) => {
    vase.goal += by
    vase.speed += by * FRICTION
  }

  /** Rolls the spool this many mm from its place, with its filament. */
  const roll = (at: number) => {
    const x = (at * ACROSS * 100) / VIEW.width
    const y = (-at * UP * 100) / VIEW.height
    rolling.forEach((part) => (part.style.transform = at ? `translate3d(${x}%, ${y}%, 0)` : ''))
    const laid = strandTo(at)
    strand.strand.setAttribute('d', laid.strand)
    strand.shadow.setAttribute('d', laid.shadow)
  }

  const show = () => {
    if (!sheets) return
    const now = { vase: vase.angle / VASE.step, spool: degrees(spool.at / SPOOL_RADIUS) / FACE.step }
    draw(vaseCanvas, sheets.vase, VASE, shown.vase, now.vase)
    draw(faceCanvas, sheets.face, FACE, shown.spool, now.spool)
    Object.assign(shown, now)
    roll(spool.at)
  }

  /** At rest the sharp pictures are shown again. They match the first picture of each sheet. */
  const rest = () => {
    cancelAnimationFrame(frame)
    frame = 0
    Object.assign(vase, { angle: 0, speed: 0, goal: 0 })
    Object.assign(spool, { at: 0, speed: 0 })
    Object.assign(shown, { vase: 0, spool: 0 })
    stillVase.style.visibility = ''
    root.removeAttribute('data-moving')
    roll(0)
  }

  const move = (seconds: number) => {
    if (held?.thing !== 'vase') {
      vase.speed += (FRICTION * FRICTION * (vase.goal - vase.angle) - 2 * FRICTION * vase.speed) * seconds
      vase.angle += vase.speed * seconds
    }
    if (held?.thing !== 'spool') {
      const tooFar = Math.min(0, spool.at - PULLED_BACK)
      const pull = PULL * PULL * (spool.at + 24 * tooFar) + 2 * PULL * (tooFar ? 4 * CALM : CALM) * spool.speed
      spool.speed = clamp(spool.speed - pull * seconds, FASTEST)
      spool.at += spool.speed * seconds
      if (spool.at > TOUCHES_VASE) {
        // It bumps into the vase, which turns it, and rolls back a little.
        spool.at = TOUCHES_VASE
        turnVase(Math.min(spool.speed * 0.5, 360))
        spool.speed *= -0.3
      }
    }
  }

  const tick = (now: number) => {
    const passed = Math.min(now - before, 50)
    before = now
    // When nobody is moving it, the vase stops where a rib faces the front, as in the still picture.
    if (!held && now - lastInput > 120) vase.goal = Math.round(vase.goal / VASE.step) * VASE.step
    for (let ms = 0; ms < passed; ms += 4) move(Math.min(4, passed - ms) / 1000)

    const vaseRests = Math.abs(vase.speed) < 1 && Math.abs(vase.goal - vase.angle) < 0.1
    const spoolRests = Math.abs(spool.speed) < 1 && Math.abs(spool.at) < 0.1
    if (!visible || (!held && vaseRests && spoolRests && now - lastInput > 120)) return rest()
    show()
    frame = requestAnimationFrame(tick)
  }

  const wake = () => {
    lastInput = performance.now()
    if (frame || !sheets || !visible) return
    before = lastInput
    show()
    stillVase.style.visibility = 'hidden'
    root.setAttribute('data-moving', '')
    frame = requestAnimationFrame(tick)
  }

  const grab = (thing: Thing) => (event: PointerEvent) => {
    if (held || !sheets || event.button !== 0) return
    handles[thing].setPointerCapture(event.pointerId)
    const { clientX: x, timeStamp: time } = event
    const mm = VIEW.width / root.getBoundingClientRect().width
    held = { thing, pointer: event.pointerId, x, startX: x, startTime: time, trail: [{ time, x }], mm, spoolAt: spool.at }
    if (thing === 'vase') Object.assign(vase, { speed: 0, goal: vase.angle })
    else spool.speed = 0
    wake()
  }

  /** A mouse that passes over them gives them a light push. */
  const pass = (thing: Thing, event: PointerEvent) => {
    if (event.pointerType !== 'mouse' || event.buttons) return
    const across = ((event.clientX - (mouseX ?? event.clientX)) * VIEW.width) / root.getBoundingClientRect().width
    mouseX = event.clientX
    if (!across) return
    if (thing === 'vase') turnVase(degrees(across / VASE_RADIUS) * 0.6)
    else spool.speed += across * 3
    wake()
  }

  const drag = (thing: Thing) => (event: PointerEvent) => {
    if (!sheets) return
    if (!held) return pass(thing, event)
    if (held.pointer !== event.pointerId) return
    const { clientX: x, timeStamp: time } = event
    const across = (x - held.x) * held.mm
    held.x = x
    held.trail = [...held.trail.filter((moment) => time - moment.time < 90), { time, x }]
    if (held.thing === 'vase') {
      vase.angle += degrees(across / VASE_RADIUS)
      vase.goal = vase.angle
    } else {
      held.spoolAt += across / ACROSS
      const tooFar = Math.min(0, held.spoolAt - PULLED_BACK)
      if (held.spoolAt > TOUCHES_VASE && across > 0) turnVase(across * 0.5)
      spool.at = Math.min(Math.max(held.spoolAt, PULLED_BACK) - GIVES * (1 - Math.exp(tooFar / GIVES / 3)), TOUCHES_VASE)
    }
    wake()
  }

  const letGo = (event: PointerEvent) => {
    mouseX = undefined
    if (held?.pointer !== event.pointerId) return
    const { thing, startX, startTime, trail, mm } = held
    const { clientX: x, timeStamp: time } = event
    held = undefined

    const tapped = event.type === 'pointerup' && Math.abs(x - startX) < 6 && time - startTime < 350
    if (tapped) {
      // A tap pushes the side that was touched away.
      const box = handles[thing].getBoundingClientRect()
      const side = x > box.left + box.width / 2 ? 1 : -1
      if (thing === 'vase') turnVase(side * 180)
      else spool.speed = side * -600
    } else {
      const first = trail[0]
      const stoodStill = time - trail[trail.length - 1].time > 60 || time - first.time < 8
      const speed = stoodStill ? 0 : ((x - first.x) * mm * 1000) / (time - first.time)
      if (thing === 'vase') turnVase(clamp(degrees(speed / VASE_RADIUS), 1400) / FRICTION)
      else spool.speed = clamp(speed / ACROSS, FASTEST)
    }
    wake()
  }

  const leave = () => {
    mouseX = undefined
  }

  // Scrolling the page moves them too. The observer reports it without listening to every scroll event.
  let top: number | undefined
  const watcher = new IntersectionObserver(
    (entries) => {
      const { isIntersecting, boundingClientRect } = entries[entries.length - 1]
      const scrolled = top === undefined ? 0 : top - boundingClientRect.top
      top = boundingClientRect.top
      visible = isIntersecting
      if (!sheets || !scrolled || held) return
      turnVase(clamp(scrolled * 0.25, 40))
      spool.speed -= clamp(scrolled * 2.5, 400)
      wake()
    },
    { threshold: Array.from({ length: 101 }, (_, index) => index / 100) }
  )
  watcher.observe(root.closest('section') ?? root)

  const listeners = new AbortController()
  for (const thing of ['vase', 'spool'] as const) {
    const listen = (name: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel' | 'pointerleave', react: (event: PointerEvent) => void) =>
      handles[thing].addEventListener(name, react, { signal: listeners.signal })
    listen('pointerdown', grab(thing))
    listen('pointermove', drag(thing))
    listen('pointerup', letGo)
    listen('pointercancel', letGo)
    listen('pointerleave', leave)
  }

  // The page itself comes first. These are only fetched when it has finished loading.
  const start = async () => {
    const { width } = root.getBoundingClientRect()
    const size = width * Math.min(window.devicePixelRatio, 2) > 800 ? '' : '-small'
    try {
      const [vaseSheet, face] = await Promise.all([load(`/media/hero/vase-turns${size}.webp`), load(`/media/hero/spool-turns${size}.webp`)])
      if (stopped) return
      sheets = { vase: vaseSheet, face }
      root.setAttribute('data-ready', '')
      // One small move, so it is clear that they can: the spool rolls away, comes back and turns the vase.
      // It waits for the fonts, which can still shift the page, and is left out once someone has moved them.
      await document.fonts.ready
      if (stopped || lastInput) return
      spool.speed = -700
      wake()
    } catch {
      // Without them the picture simply stays still.
    }
  }
  let timer = 0
  const startSoon = () => {
    timer = window.setTimeout(start, 600)
  }
  if (document.readyState === 'complete') startSoon()
  else window.addEventListener('load', startSoon, { signal: listeners.signal })

  return () => {
    stopped = true
    window.clearTimeout(timer)
    listeners.abort()
    watcher.disconnect()
    rest()
  }
}
