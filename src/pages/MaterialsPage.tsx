import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import ClosingBand from '../components/ClosingBand'
import PageHeader from '../components/PageHeader'
import PropertyBar from '../components/PropertyBar'
import { getColorSwatch, materials } from '../data/materials'
import type { Material } from '../types'

const PROPERTIES: { key: keyof Material['properties']; label: string }[] = [
  { key: 'strength', label: 'Strength' },
  { key: 'flexibility', label: 'Flexibility' },
  { key: 'heatResistance', label: 'Heat resistance' },
  { key: 'printability', label: 'Printability' }
]

/** Each material fills one half of the page, and its rows line up with the other's so they can be compared. */
const MaterialHalf = ({ material }: { material: Material }) => (
  <article className="odd:bg-sheet px-4 sm:px-6 lg:px-10 py-12 lg:py-20 grid grid-cols-1 lg:row-span-7 lg:[grid-template-rows:subgrid] gap-y-9 lg:gap-y-12">
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
      <h2>
        <span className="block font-display font-black uppercase leading-[0.82] text-[clamp(7rem,34vw,10rem)] lg:text-[clamp(10rem,17vw,19rem)]">{material.shortName}</span>
        <span className="block mt-3 text-muted">{material.name.split('(')[1]?.replace(')', '')}</span>
      </h2>
      <p className="font-display text-4xl lg:text-6xl leading-none font-extrabold">
        ₦{material.pricePerGram}
        <span className="block mt-1 font-sans text-base font-normal text-muted">per gram</span>
      </p>
    </div>

    <div>
      <h3 className="sr-only">Available colours</h3>
      <ul className="flex">
        {material.colors.map((color) => (
          <li key={color} className="flex-1 max-w-[20%] text-center">
            <img
              src={`/media/objects/${getColorSwatch(color).picture}.webp`}
              alt=""
              width={640}
              height={1100}
              loading="lazy"
              decoding="async"
              className="w-[118%] max-w-none -ml-[9%] h-auto"
            />
            <span className="block mt-2 text-sm lg:text-base leading-tight font-semibold">{color}</span>
          </li>
        ))}
      </ul>
    </div>

    <p className="text-lg lg:text-xl max-w-[56ch]">{material.description}</p>

    <div>
      <h3 className="display-3 mb-5">Properties</h3>
      <dl className="space-y-3">
        {PROPERTIES.map(({ key, label: name }) => (
          <div key={key} className="grid grid-cols-[minmax(0,9rem)_1fr] items-center gap-4">
            <dt className="text-muted">{name}</dt>
            <dd>
              <PropertyBar value={material.properties[key]} />
            </dd>
          </div>
        ))}
      </dl>
    </div>

    <div>
      <h3 className="display-3 mb-4">Recommended print settings</h3>
      <dl className="flex flex-wrap gap-x-10 gap-y-4">
        {[
          ['Nozzle', `${material.nozzleTemp}°C`],
          ['Bed', `${material.bedTemp}°C`],
          ['Speed', `${material.printSpeed} mm/s`]
        ].map(([name, value]) => (
          <div key={name}>
            <dt className="text-muted">{name}</dt>
            <dd className="font-display text-4xl lg:text-5xl leading-none font-extrabold whitespace-nowrap">{value}</dd>
          </div>
        ))}
      </dl>
    </div>

    <div>
      <h3 className="display-3 mb-3">Best used for</h3>
      <p className="text-lg text-muted">{material.suitable.join(', ')}</p>
    </div>

    <Link to="/quote" className="group btn btn-main self-end lg:justify-self-start">
      Print with {material.shortName} <ArrowRight className="w-5 h-5 transition-transform group-hover:translate-x-1" />
    </Link>
  </article>
)

const MaterialsPage = () => (
  <>
    <PageHeader title="Materials Guide" picture="spools">
      Choose the right material for your project. Each material has unique properties suited for different applications.
    </PageHeader>
    <div className="grid grid-cols-1 lg:grid-cols-2">
      {materials.map((material) => (
        <MaterialHalf key={material.id} material={material} />
      ))}
    </div>
    <ClosingBand />
  </>
)

export default MaterialsPage
