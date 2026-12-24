import ClosingBand from '../components/ClosingBand'
import PageHeader from '../components/PageHeader'
import { getColorSwatch } from '../data/materials'

const beliefs = [
  {
    title: 'Our Mission',
    text: "To democratize access to advanced manufacturing technology in Nigeria. We believe everyone should have the ability to bring their ideas to life, whether it's a student working on a school project or an engineer developing the next big innovation."
  },
  {
    title: 'Our Vision',
    text: "To become the leading 3D printing and electronics hub in West Africa, known for quality, reliability, and exceptional customer service. We're building a community of makers and innovators who shape the future."
  }
]

const printerSpecs = [
  { label: 'Build volume', value: '256 × 256 × 256 mm' },
  { label: 'Layer resolution', value: '0.08 - 0.28 mm' },
  { label: 'Print speed', value: 'Up to 500 mm/s' },
  { label: 'Nozzle diameter', value: '0.4 mm (default)' },
  { label: 'Filament diameter', value: '1.75 mm' },
  { label: 'Supported materials', value: 'PLA, PETG, TPU, ABS, PA' }
]

const services = [
  {
    title: 'Rapid Prototyping',
    description: 'Turn your designs into physical prototypes quickly for testing and validation.'
  },
  {
    title: 'Custom Parts',
    description: 'Need a specific part? We can print custom components for your projects.'
  },
  {
    title: 'Small Batch Production',
    description: 'Perfect for small production runs of 10 to 100 units without tooling costs.'
  },
  {
    title: 'Express Service',
    description: 'Need it fast? Our express service prioritizes your order for quick delivery.'
  }
]

const timeline = [
  { year: 'Founded', event: 'Voltcraft started as an IC and electronics components retailer' },
  { year: '2024', event: 'Expanded into 3D printing services with Bambu Lab technology' },
  { year: 'Today', event: 'Serving customers across Nigeria with professional 3D printing' }
]

// The three steps are painted in filaments we print with.
const TIMELINE_COLORS = ['Beige', 'Pink', 'Black']

const AboutPage = () => (
  <>
    <PageHeader title="About Voltcraft">
      We&apos;re a Nigerian electronics company that&apos;s passionate about bringing cutting-edge technology to makers, engineers, and innovators. Our
      3D printing service is an extension of our commitment to empowering creators.
    </PageHeader>

    <section className="wrap py-14 lg:py-28 space-y-12 lg:space-y-24">
      {beliefs.map(({ title, text }) => (
        <div key={title} className="grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-x-10 gap-y-4">
          <h2 className="display-2">{title}</h2>
          <p className="text-xl lg:text-[1.75rem] leading-snug max-w-[46ch] lg:pt-1">{text}</p>
        </div>
      ))}
    </section>

    <section className="night overflow-hidden">
      <div className="wrap grid lg:grid-cols-2 items-center gap-x-10">
        <img
          src="/media/objects/printer.webp"
          alt="Drawing of a 3D printer part of the way through a vase"
          width={1500}
          height={1700}
          loading="lazy"
          decoding="async"
          className="max-lg:order-last w-full max-w-[640px] mx-auto h-auto max-lg:mt-6 lg:py-6"
        />
        <div className="pt-14 lg:py-24">
          <h2 className="display-2">Our Equipment</h2>
          <p className="mt-5 text-lg lg:text-xl text-muted max-w-[52ch]">
            We use the Bambu Lab A1 Combo, one of the most advanced consumer-grade 3D printers available. It prints in several colours with the AMS Lite,
            levels its own bed, and balances speed, quality, and reliability.
          </p>
          <dl className="mt-9 lg:mt-12 grid grid-cols-2 gap-x-6 gap-y-7">
            {printerSpecs.map(({ label, value }) => (
              <div key={label}>
                <dt className="text-muted">{label}</dt>
                <dd className="mt-1 font-display text-[1.75rem] lg:text-4xl leading-none font-extrabold text-title">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>

    <section className="wrap py-16 lg:py-28">
      <h2 className="display-2">What We Offer</h2>
      <p className="mt-4 text-lg lg:text-xl text-muted">From quick prototypes to small production runs, we&apos;ve got you covered.</p>
      <div className="mt-9 lg:mt-16 grid sm:grid-cols-2 gap-x-10 gap-y-9 lg:gap-y-16">
        {services.map(({ title, description }) => (
          <div key={title}>
            <h3 className="font-display font-black uppercase leading-[0.9] text-4xl lg:text-6xl">{title}</h3>
            <p className="mt-3 text-lg text-muted max-w-[42ch]">{description}</p>
          </div>
        ))}
      </div>
    </section>

    {/* Three moments, side by side */}
    <section>
      <div className="wrap pb-8 lg:pb-12">
        <h2 className="display-2">Our Journey</h2>
      </div>
      <ol className="grid lg:grid-cols-3">
        {timeline.map(({ year, event }, index) => {
          const { wall, onWall } = getColorSwatch(TIMELINE_COLORS[index])
          return (
            <li key={year} className="px-4 sm:px-6 lg:px-10 pt-6 lg:pt-10 pb-9 lg:pb-20" style={{ backgroundColor: wall, color: onWall }}>
              <h3 className="font-display font-black uppercase leading-[0.86] text-[clamp(4rem,20vw,6rem)] lg:text-[clamp(5rem,8vw,9rem)]">{year}</h3>
              <p className="mt-3 lg:mt-5 text-lg lg:text-xl max-w-[34ch]">{event}</p>
            </li>
          )
        })}
      </ol>
    </section>

    <ClosingBand />
  </>
)

export default AboutPage
