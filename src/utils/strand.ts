/* The filament that rolls out of the spool at the top of the home page, in millimetres of that picture: 316 x 262, from
   the top left corner. It lies on the floor in one loop and leaves the page on the left.

   The spool rolls over it. When it goes to the vase it lays more of the strand down, and on the way back it winds that
   up again. So only the end at the spool ever changes. The rest is the curve of a real line on the floor of the 3D scene,
   as its camera sees it. */

/** How thick the strand is. */
export const STRAND = 2.4

/** Between the spool and the loop: the strand, seen this far behind the spool's place and this high above the floor. */
const strand = (behind: number, height: number) => [
  94 - 0.61566 * behind - 0.00067 * behind ** 2,
  228.78 + 0.15036 * behind - 0.0001 * behind ** 2 - 0.98163 * height
]
/** Its shadow, which moves away from it as it gets higher. */
const shadow = (behind: number, height: number) => {
  const [x, y] = strand(behind, 0)
  return [x + 0.8125 * height, y - 0.155 * height]
}

/** Where the loop begins, and how the strand comes down from the winding of the spool until it touches the floor. */
const LOOP_AT = 165
const DOWN = { from: 9.6, to: STRAND / 2, along: 54 }

const LOOP =
  'c-17.6 2.5-36.3 6.9-58.1 2.1c-10.5-2.4-21.4-6.6-26.5-11.2c-1.6-1.4-2.6-2.8-2.9-4.1c-.2-.8-.1-1.5 .2-2.2' +
  'c.3-.9 1-1.6 2-2.3c2.5-1.8 7.1-2.9 12.4-3.2'
const LOOP_SHADOW =
  'c-22.2 3.1-50.5 7.1-68.1 3.3c-3.6-.8-6.4-1.8-7.4-3.1c-.3-.3-.4-.6-.4-1c0-.3 .1-.6 .3-1c.7-.8 2.3-1.7 4.7-2.4' +
  'c7.5-2.2 23.1-2.5 30.1-.7c2 .6 3.3 1.2 3.8 1.9c.2 .3 .3 .6 .3 .9c-.1 .3-.2 .6-.5 1c-1.2 1.4-4.8 2.8-9.8 3.9' +
  'c-28.9 6.9-70.5 4.8-105.4 4.5c-43.5-.4-82.7-4.7-117-9.8c-34-5-75.5-8.1-118.5-8.2c-47.6-.2-96.4 .2-140.3 3.8' +
  'c-44.4 3.6-83.3 9.5-129.2 12.3c-46.4 2.8-96.4 2.6-145.2 2.2c-48-.4-95.1-2.8-138.6-6.6c-44.6-4-88.8-8.5-137.2-10.1' +
  'c-50.1-1.6-101.5-1.3-152.2-.8c-49.8 .5-99 2.5-146 5.7c-48.6 3.2-95.9 7.3-146 9.5c-49.3 2.2-100.4 2.5-151 2.5'

/** The rest of the strand, from the top of the loop to the left. */
export const STRAND_AWAY =
  'M-99.7 228.8' +
  'c8.3-.5 18 1.1 23 4.2c2 1.3 3.3 2.7 3.8 4.3c.4 1.2 .3 2.5-.2 3.7c-.9 2.5-3.5 5-7.1 7.2c-9.2 5.7-23.8 8.5-37.5 8.8' +
  'c-46.2 .7-95.2 .4-135.3-4c-39.2-4.4-71.7-11.2-116-13.2c-48.1-2-99.1-1.6-147.1 .6c-48.3 2.2-89.3 8.1-134.1 12.2' +
  'c-44.4 4-94.6 4.8-143.7 4.8c-50.4 0-101.3-1-147.9-4.6c-47.6-3.7-92-9-141.8-11.3c-50.7-2.4-103.7-2.1-155.8-1.8' +
  'c-51.7 .3-103.1 1.9-152.1 5.1c-50.7 3.2-99.6 7.5-151.5 10c-51 2.4-103.9 2.7-156.4 2.7'

/** The strand up to the top of the loop, and the shadow of all of it, when the spool has rolled `at` mm from its place. */
export const strandTo = (at: number): { strand: string; shadow: string } => {
  const length = Math.max(LOOP_AT + at, 5)
  const down = Math.min(DOWN.along, length)
  const steps = Math.ceil(length / 2.5)
  const draw = (seen: typeof strand) =>
    Array.from({ length: steps + 1 }, (_, step) => {
      const along = (length * step) / steps
      const part = Math.min(1, along / down)
      const height = DOWN.from + (DOWN.to - DOWN.from) * part * part * (3 - 2 * part)
      return seen(along - at, height).map((mm) => mm.toFixed(2)).join(' ')
    }).join('L')
  return { strand: `M${draw(strand)}${LOOP}`, shadow: `M${draw(shadow)}${LOOP_SHADOW}` }
}
