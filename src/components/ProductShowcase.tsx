import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { products, type Product } from '../data/products'
import { formatPrice } from '../utils/quoteCalculator'

const [main, ...others] = products

/** There are always two places beside the first product. Until there is a product for one, it says so. */
const openPlaces = Math.max(0, 2 - others.length)

/** Fills the space its shape allows, whatever the size of the picture. */
const Picture = ({ product: { picture, alt }, shape }: { product: Product; shape: string }) => (
  <span className={`relative overflow-hidden ${shape}`}>
    <img
      src={picture}
      alt={alt}
      loading="lazy"
      decoding="async"
      className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04] motion-reduce:transition-none"
    />
  </span>
)

/** The products on the home page. Always on white, like the pictures. */
const ProductShowcase = () => (
  <section id="products" className="day">
    <div className="wrap pt-14 lg:pt-20 pb-16 lg:pb-28">
      <h2 className="display-1">3D printed products</h2>

      <ul className="mt-4 lg:mt-10 grid grid-cols-2 md:grid-cols-3 md:auto-rows-fr gap-x-3 sm:gap-x-6 lg:gap-x-8 gap-y-8">
        <li className="col-span-2 md:row-span-2">
          <Link to={main.path} className="group h-full flex flex-col">
            <Picture product={main} shape="grow aspect-[8/5]" />
            <div className="mt-2 lg:mt-4 lg:grid lg:grid-cols-2 lg:gap-8">
              <div>
                <h3 className="display-2">{main.name}</h3>
                <p className="mt-2 font-display text-4xl lg:text-5xl font-extrabold">From {formatPrice(main.from)}</p>
              </div>
              <div className="mt-4 lg:mt-1 lg:flex lg:flex-col lg:items-start lg:justify-between">
                <p className="text-lg lg:text-xl xl:text-2xl text-muted text-balance max-w-[44ch]">{main.text}</p>
                <span className="btn btn-main mt-6 w-full sm:w-auto">
                  {main.action} <ArrowRight className="w-5 h-5 transition-transform group-hover:translate-x-1" />
                </span>
              </div>
            </div>
          </Link>
        </li>

        {others.map((product) => (
          <li key={product.path}>
            <Link to={product.path} className="group h-full flex flex-col">
              <Picture product={product} shape="aspect-square md:grow md:aspect-[4/3]" />
              <h3 className="mt-3 font-display text-[1.75rem] lg:text-4xl leading-none font-extrabold">{product.name}</h3>
              <p className="mt-1 lg:text-lg text-muted">From {formatPrice(product.from)}</p>
            </Link>
          </li>
        ))}

        {Array.from({ length: openPlaces }, (_, place) => (
          <li key={place} className="min-h-[13.5rem] md:min-h-0 p-4 lg:p-7 flex items-end bg-sheet">
            <p className="font-display text-4xl lg:text-6xl leading-[0.88] font-extrabold uppercase text-faint">Coming soon</p>
          </li>
        ))}
      </ul>
    </div>
  </section>
)

export default ProductShowcase
