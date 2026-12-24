import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Menu, X, Sun, Moon } from 'lucide-react'
import { useTheme } from '../contexts/ThemeContext'

const NAV_LINKS = [
  { path: '/#products', label: 'Products' },
  { path: '/materials', label: 'Materials' },
  { path: '/about', label: 'About' },
  { path: '/contact', label: 'Contact' }
]

const iconButton = 'w-12 h-12 flex items-center justify-center rounded-full text-ink hover:bg-ink/10 transition-colors'

/** Takes the colour of the sheet below it. A page that starts on white has .white-top on its first section. */
const Header = () => {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const { theme, toggleTheme } = useTheme()
  const { pathname, key } = useLocation()

  useEffect(() => setIsMenuOpen(false), [key])

  // The menu covers the screen, so the page behind it should not scroll.
  useEffect(() => {
    if (!isMenuOpen) return
    const close = (event: KeyboardEvent) => event.key === 'Escape' && setIsMenuOpen(false)
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', close)
    return () => {
      document.body.style.overflow = ''
      window.removeEventListener('keydown', close)
    }
  }, [isMenuOpen])

  const isActive = (path: string) => (path === '/#products' ? pathname.startsWith('/products') : pathname === path)

  return (
    <header className="site-head pop relative z-50 -mb-px">
      <div className="wrap relative z-10 h-[68px] lg:h-20 flex lg:grid lg:grid-cols-[1fr_auto_1fr] items-center justify-between gap-6">
        <nav className="hidden lg:flex items-center gap-8 xl:gap-10" aria-label="Main">
          {NAV_LINKS.map(({ path, label }) => (
            <Link
              key={path}
              to={path}
              aria-current={isActive(path) ? 'page' : undefined}
              className={`py-2 font-display text-[1.375rem] leading-none font-extrabold uppercase underline-offset-[7px] decoration-[3px] hover:underline ${isActive(path) ? 'underline' : ''}`}
            >
              {label}
            </Link>
          ))}
        </nav>

        <Link to="/" aria-label="Voltcraft home" className="shrink-0">
          <span className="logo h-12 lg:h-[60px]" />
        </Link>

        <div className="flex items-center justify-end gap-1 lg:gap-3 -mr-3 lg:mr-0">
          <button type="button" onClick={toggleTheme} aria-label="Toggle theme" className={iconButton}>
            {theme === 'light' ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
          </button>
          <Link to="/quote" className="hidden lg:inline-flex btn btn-main !min-h-[48px] !px-6">
            Get Instant Quote
          </Link>
          <button
            type="button"
            onClick={() => setIsMenuOpen(!isMenuOpen)}
            aria-label={isMenuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={isMenuOpen}
            className={`lg:hidden ${iconButton}`}
          >
            {isMenuOpen ? <X className="w-7 h-7" /> : <Menu className="w-7 h-7" />}
          </button>
        </div>
      </div>

      {isMenuOpen && (
        <div className="lg:hidden fixed inset-0 bg-ground px-4 sm:px-6 pt-[84px] pb-[max(1.25rem,env(safe-area-inset-bottom))] flex flex-col justify-between gap-6 overflow-y-auto">
          <nav className="flex flex-col enter" aria-label="Main">
            {[{ path: '/', label: 'Home' }, ...NAV_LINKS].map(({ path, label }) => (
              <Link
                key={path}
                to={path}
                aria-current={isActive(path) ? 'page' : undefined}
                className={`py-1 font-display font-black uppercase leading-[0.95] text-[clamp(3.25rem,min(18vw,11svh),6rem)] ${isActive(path) ? 'text-title' : 'text-ink'}`}
              >
                {label}
              </Link>
            ))}
          </nav>
          <Link to="/quote" className="btn btn-main w-full min-h-[60px]">
            Get Instant Quote
          </Link>
        </div>
      )}
    </header>
  )
}

export default Header
