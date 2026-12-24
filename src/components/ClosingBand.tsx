import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'

/** The gold sheet above the footer. */
const ClosingBand = () => (
  <section className="golden">
    <div className="wrap py-16 lg:py-24">
      <h2 className="display-1">Ready to start your project?</h2>
      <div className="mt-6 lg:mt-10 flex flex-col sm:flex-row sm:items-center gap-x-10 gap-y-7">
        <p className="text-lg lg:text-xl max-w-[44ch]">Upload your 3D model and get an instant quote. We&apos;re here to help bring your ideas to life.</p>
        <Link to="/quote" className="group btn btn-main">
          Get Instant Quote <ArrowRight className="w-5 h-5 transition-transform group-hover:translate-x-1" />
        </Link>
      </div>
    </div>
  </section>
)

export default ClosingBand
