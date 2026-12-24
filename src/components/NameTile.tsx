import { designImage, type SuggestedName } from '../data/names'
import { formatPrice } from '../utils/quoteCalculator'
import { signQuote } from '../utils/signPrice'

/** A name sign on plain white, with its name and price. Put it inside a link or a button. */
const NameTile = ({ name, active = false }: { name: SuggestedName; active?: boolean }) => (
  <span className="block text-center">
    <img
      src={designImage(name.slug)}
      alt={`${name.english} name sign, ${name.pair.body.toLowerCase()} with ${name.pair.letters.toLowerCase()} lettering`}
      width={1200}
      height={900}
      loading="lazy"
      decoding="async"
      className="block w-full h-auto transition-transform duration-500 ease-out group-hover:scale-[1.05] motion-reduce:transition-none"
    />
    <span className="block font-display text-[1.75rem] lg:text-4xl leading-none font-extrabold text-ink underline-offset-[6px] decoration-[3px] decoration-gold group-hover:underline">
      {name.english}
    </span>
    <span className="mt-1.5 flex items-center justify-center h-7">
      {active ? (
        <span className="px-3 h-full flex items-center rounded-full bg-gold text-sm font-semibold text-live-ink">Showing now</span>
      ) : (
        <span className="text-muted tabular-nums">{formatPrice(signQuote(name, 1).totalCost)}</span>
      )}
    </span>
  </span>
)

export default NameTile
