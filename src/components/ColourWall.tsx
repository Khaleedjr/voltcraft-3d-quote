import { getColorSwatch, materials } from '../data/materials'

/** Every filament we print in: the same vase, in one colour at a time. */
const ColourWall = () => (
  <div className="grid lg:grid-cols-[5fr_3fr]">
    {materials.map((material) => (
      <section key={material.id}>
        <h3 className="px-4 sm:px-6 lg:px-10 pt-8 lg:pt-0 pb-3 lg:pb-5 flex items-baseline gap-3 font-display text-5xl lg:text-7xl leading-none font-black uppercase">
          {material.shortName}
          <span className="text-[1.75rem] lg:text-4xl font-extrabold normal-case text-muted">₦{material.pricePerGram}/g</span>
        </h3>
        <ul className="grid grid-cols-2 sm:grid-cols-none sm:grid-flow-col sm:auto-cols-fr">
          {material.colors.map((color) => {
            const { wall, onWall, picture } = getColorSwatch(color)
            return (
              <li
                key={color}
                className="group overflow-hidden first:max-sm:col-span-2 pt-8 sm:pt-12 lg:pt-16 flex flex-col items-center"
                style={{ backgroundColor: wall, color: onWall }}
              >
                <img
                  src={`/media/objects/${picture}.webp`}
                  alt={`Vase printed in ${color.toLowerCase()} ${material.shortName}`}
                  width={640}
                  height={1100}
                  loading="lazy"
                  decoding="async"
                  className="w-auto h-[250px] sm:h-auto sm:w-[88%] sm:max-w-[220px] lg:max-w-none sm:grow sm:rise transition-transform duration-500 ease-out group-hover:-translate-y-2 motion-reduce:transition-none"
                />
                <span className="w-full px-2 pt-3 pb-5 lg:pb-7 text-center whitespace-nowrap font-display text-3xl sm:text-[clamp(1.125rem,2.9vw,1.75rem)] lg:text-[clamp(1.25rem,2.1vw,2.5rem)] leading-none font-extrabold uppercase">{color}</span>
              </li>
            )
          })}
        </ul>
      </section>
    ))}
  </div>
)

export default ColourWall
