import { useEffect, useRef } from 'react'
import { prefersReducedMotion } from '../utils/device'
import { bringToLife } from '../utils/heroObjects'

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
      aria-label="A gold 3D printed vase beside a spool of black filament"
      className={`group relative aspect-[2200/1824] select-none ${className}`}
    >
      <img src="/media/hero/vase-shadow.webp" alt="" className="absolute inset-0 w-full h-full" />
      <img data-part="spool-shadow" src="/media/hero/spool-shadow.webp" alt="" className="absolute inset-0 w-full h-full" />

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
