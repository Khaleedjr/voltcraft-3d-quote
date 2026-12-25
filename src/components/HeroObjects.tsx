import { useEffect, useRef } from 'react'
import { prefersReducedMotion } from '../utils/device'
import { bringToLife } from '../utils/heroObjects'
import { STRAND, STRAND_AWAY, strandTo } from '../utils/strand'

/** Where a part sits in the whole picture, which is 2200 x 1824. */
const place = (left: number, top: number, width: number, height: number) => ({
  left: `${left / 22}%`,
  top: `${top / 18.24}%`,
  width: `${width / 22}%`,
  height: `${height / 18.24}%`
})
const VASE = place(1208, 80, 816, 1520)
const SPOOL = place(136, 464, 1032, 1192)
const OPENINGS = place(496, 584, 616, 992)

const TURNING = 'absolute opacity-0 transition-opacity duration-200 group-data-[moving]:opacity-100 group-data-[moving]:duration-0'
const HANDLE = 'absolute rounded-[40%] touch-pan-y touch-pinch-zoom group-data-[ready]:cursor-grab group-data-[ready]:active:cursor-grabbing'

const AT_REST = strandTo(0)
/** A soft shadow, made of wide faint lines under narrower darker ones. */
const SHADOW = Array.from({ length: 8 }, (_, i) => ({ strokeWidth: STRAND * (3 - i * 0.34), strokeOpacity: 0.022 + i * 0.007 }))

/** The filament that rolls out of the spool. It lies on the floor and leaves the page on the left. */
const Strand = () => (
  <svg viewBox="0 0 316 262" fill="none" strokeLinejoin="round" className="absolute inset-0 w-full h-full overflow-visible pointer-events-none">
    <defs>
      <path id="strand-shadow" data-part="strand-shadow" d={AT_REST.shadow} />
      <path id="strand-away" d={STRAND_AWAY} />
      <path id="strand-near" data-part="strand" d={AT_REST.strand} />
    </defs>
    {SHADOW.map((line) => (
      <use key={line.strokeWidth} href="#strand-shadow" stroke="#000" {...line} />
    ))}
    {/* The near part lies on the other one where the loop closes. Both are a dark cord with the light on its upper side. */}
    {['#strand-away', '#strand-near'].map((part) => (
      <g key={part} strokeWidth={STRAND}>
        <use href={part} stroke="#000" strokeWidth={STRAND * 1.35} strokeOpacity={0.16} />
        <use href={part} className="stroke-[#1b1a18] dark:stroke-[#0d0c0b]" />
        <use href={part} y={STRAND * -0.17} strokeWidth={STRAND * 0.5} className="stroke-[#55524c8c] dark:stroke-[#7a766eb3]" />
        <use href={part} y={STRAND * -0.24} strokeWidth={STRAND * 0.2} className="stroke-[#98938a99] dark:stroke-[#b5b0a68c]" />
      </g>
    ))}
  </svg>
)

/** The vase and the spool at the top of the home page. Each is its own picture, so each can be moved. */
const HeroObjects = ({ className }: { className: string }) => {
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (root.current && !prefersReducedMotion()) return bringToLife(root.current)
  }, [])

  return (
    <div
      ref={root}
      role="img"
      aria-label="A gold 3D printed vase beside a spool of black filament that is rolling out"
      className={`group relative aspect-[2200/1824] select-none ${className}`}
    >
      <img src="/media/hero/vase-shadow.webp" alt="" className="absolute inset-0 w-full h-full" />
      <img data-part="spool-shadow" src="/media/hero/spool-shadow.webp" alt="" className="absolute inset-0 w-full h-full" />
      <Strand />

      <img
        data-part="vase"
        src="/media/hero/vase.webp"
        srcSet="/media/hero/vase-small.webp 408w, /media/hero/vase.webp 816w"
        sizes="(min-width: 1920px) 400px, (min-width: 1024px) 21vw, (min-width: 640px) 25vw, 26vw"
        alt=""
        className="absolute"
        style={VASE}
      />
      <canvas data-part="vase-turning" className={TURNING} style={VASE} />
      <div data-part="vase-handle" className={HANDLE} style={VASE} />

      <div data-part="spool" className="absolute inset-0 pointer-events-none">
        <img
          src="/media/hero/spool.webp"
          srcSet="/media/hero/spool-small.webp 516w, /media/hero/spool.webp 1032w"
          sizes="(min-width: 1920px) 505px, (min-width: 1024px) 27vw, (min-width: 640px) 31vw, 33vw"
          alt=""
          className="absolute"
          style={SPOOL}
        />
        <canvas data-part="spool-turning" className={TURNING} style={OPENINGS} />
        <div data-part="spool-handle" className={`${HANDLE} pointer-events-auto`} style={SPOOL} />
      </div>
    </div>
  )
}

export default HeroObjects
