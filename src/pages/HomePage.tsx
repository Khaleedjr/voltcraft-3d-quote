import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import ClosingBand from '../components/ClosingBand'
import ColourWall from '../components/ColourWall'
import HeroObjects from '../components/HeroObjects'
import ProductShowcase from '../components/ProductShowcase'

const features = [
  {
    picture: 'mesh',
    alt: 'A 3D model of a vase, drawn as a mesh',
    title: 'Easy Upload',
    description: 'Simply upload your 3D models and instantly get a quote.'
  },
  {
    picture: 'spools',
    alt: 'Two spools of filament',
    title: 'Advanced Materials',
    description: 'Wide variety of materials suitable for prototyping or production.'
  },
  {
    picture: 'printing',
    alt: 'A print head part of the way up a vase',
    title: 'Fast Turnaround',
    description: 'Rapid production times to keep your projects on schedule.'
  },
  {
    picture: 'measured',
    alt: 'A printed gear being measured with a caliper',
    title: 'Quality Guaranteed',
    description: 'Rigorous inspection standards for every printed part.'
  }
]

export default function HomePage() {
  return (
    <>
      <section className="pop overflow-hidden">
        {/* --w is the page width, so the type and the picture stop growing where the header does */}
        <div className="wrap [--w:min(100vw,1920px)] lg:min-h-[min(calc(100svh_-_79px),calc(var(--w)*0.62))] flex flex-col">
          {/* Two lines on a phone and one on anything wider, sized to fill the width */}
          <h1 className="enter pt-2 lg:pt-4 font-display font-black uppercase text-title leading-[0.86] tracking-[-0.01em] whitespace-nowrap text-[length:calc((100vw_-_2rem)*0.2655)] sm:text-[length:calc((var(--w)_-_3rem)*0.1425)] lg:text-[length:calc((var(--w)_-_5rem)*0.1425)]">
            Custom <br className="sm:hidden" />
            3D Prints
          </h1>
          <div className="lg:grid lg:grow">
            <div className="relative z-10 lg:[grid-area:1/1] self-start pt-4 sm:pt-6 xl:pt-8 max-w-[24rem] xl:max-w-[29rem]">
              <p className="text-lg lg:text-xl xl:text-2xl text-ink text-balance">
                Order one of our products or upload your own 3D file. You see the price before you pay.
              </p>
              <div className="mt-5 lg:mt-7 flex flex-wrap gap-2">
                <Link to="/quote" className="btn btn-main max-[359px]:w-full max-sm:px-5 max-sm:text-xl">
                  Get Instant Quote
                </Link>
                <Link to="/#products" className="btn btn-soft max-[359px]:w-full max-sm:px-5 max-sm:text-xl">
                  See Products
                </Link>
              </div>
            </div>
            {/* On the far right, where the vase ends below the last letter of the title. Its filament runs to the left edge of the screen. */}
            <HeroObjects className="enter-late [--pic:min(70vw,20rem)] sm:[--pic:66vw] lg:[--pic:min(calc(var(--w)*0.56),calc((100svh_-_110px_-_var(--w)*0.123)*1.2))] w-[var(--pic)] ml-auto mr-[calc(var(--pic)*-0.088)] mt-3 mb-2 sm:-mt-16 sm:mb-4 lg:[grid-area:1/1] lg:self-end lg:mt-0 lg:mb-6" />
          </div>
        </div>
      </section>

      <ProductShowcase />

      <section className="flip overflow-hidden">
        <div className="wrap grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-center">
          <div className="pt-16 lg:py-28">
            <h2 className="display-2">Have your own 3D file?</h2>
            <p className="mt-5 text-lg lg:text-xl text-muted max-w-[44ch]">
              Upload an STL, OBJ or 3MF, including projects with several plates. Turn it around in 3D, choose the material and colour, and see the price.
            </p>
            <Link to="/quote" className="group btn btn-main mt-8">
              Upload a file <ArrowRight className="w-5 h-5 transition-transform group-hover:translate-x-1" />
            </Link>
          </div>
          <img
            src="/media/objects/plate.webp"
            alt="A build plate holding a gear, a box, a bracket, a plant pot and two chess pieces"
            width={1800}
            height={1240}
            loading="lazy"
            decoding="async"
            className="w-[116%] max-w-none -ml-[8%] lg:w-[112%] lg:ml-0 h-auto"
          />
        </div>
      </section>

      <section className="pt-16 lg:pt-28">
        <div className="wrap lg:pb-12">
          <h2 className="display-2">Colours we print in</h2>
          <Link to="/materials" className="group link mt-3 text-lg">
            Compare materials <ArrowRight className="w-5 h-5 transition-transform group-hover:translate-x-1" />
          </Link>
        </div>
        <ColourWall />
      </section>

      <section className="py-16 lg:py-28">
        <div className="wrap">
          <h2 className="display-2">Our Process</h2>
        </div>
        <ol className="wrap mt-4 lg:mt-6 grid grid-cols-2 lg:grid-cols-4 gap-x-4 lg:gap-x-8 gap-y-8">
          {features.map(({ picture, alt, title, description }) => (
            <li key={title}>
              <img
                src={`/media/objects/${picture}.webp`}
                alt={alt}
                width={1000}
                height={1000}
                loading="lazy"
                decoding="async"
                className="w-full h-auto lg:w-[116%] lg:max-w-none lg:-ml-[8%]"
              />
              <h3 className="font-display text-[1.75rem] lg:text-[2.5rem] leading-[0.92] font-black uppercase">{title}</h3>
              <p className="mt-2 text-muted lg:text-lg max-w-[34ch]">{description}</p>
            </li>
          ))}
        </ol>
      </section>

      <ClosingBand />
    </>
  )
}
