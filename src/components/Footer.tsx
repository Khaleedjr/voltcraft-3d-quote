import { Link } from 'react-router-dom'
import { CONTACT_EMAIL } from '../utils/contact'

const COLUMNS = [
  {
    title: 'Services',
    links: [
      { to: '/quote', label: 'Instant Quote' },
      { to: '/products/name-signs', label: 'Custom Name Signs' },
      { to: '/materials', label: 'Material Guide' }
    ]
  },
  {
    title: 'Company',
    links: [
      { to: '/about', label: 'About Us' },
      { to: '/contact', label: 'Contact' },
      { to: '/contact#faq', label: 'FAQ' }
    ]
  }
]

const link = 'block py-2.5 lg:py-1.5 text-muted hover:text-ink transition-colors'

export default function Footer() {
  return (
    <footer className="night">
      <div className="wrap pt-14 lg:pt-20 pb-8">
        <div className="grid grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1.3fr] gap-x-6 gap-y-10 lg:gap-12">
          <div className="col-span-2 lg:col-span-1">
            <span className="logo h-24 lg:h-32" role="img" aria-label="Voltcraft" />
            <p className="mt-6 text-muted max-w-[36ch]">
              3D printing on demand. Precision manufacturing for engineers, designers, and creators.
            </p>
          </div>

          {COLUMNS.map(({ title, links }) => (
            <nav key={title} aria-label={title}>
              <h2 className="display-3 mb-3">{title}</h2>
              <ul>
                {links.map(({ to, label }) => (
                  <li key={label}>
                    <Link to={to} className={link}>
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}

          <div className="col-span-2 lg:col-span-1">
            <h2 className="display-3 mb-3">Contact</h2>
            <a href={`mailto:${CONTACT_EMAIL}`} className={link}>
              {CONTACT_EMAIL}
            </a>
            <a href="tel:+2349036225266" className={link}>
              +234 903 622 5266
            </a>
            <p className="py-2.5 lg:py-1.5 text-muted">Voltcraft Electronics, Nigeria</p>
          </div>
        </div>

        <p className="mt-12 lg:mt-20 text-sm text-faint">© {new Date().getFullYear()} Voltcraft 3D. All rights reserved.</p>
      </div>
    </footer>
  )
}
