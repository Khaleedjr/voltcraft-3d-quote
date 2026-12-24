import { useEffect } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

/** New pages open at the top, and links with a # go to that part of the page. */
const ScrollManager = () => {
  const { pathname, hash, key } = useLocation()
  const navigation = useNavigationType()

  useEffect(() => {
    if (!hash && navigation !== 'POP') window.scrollTo(0, 0)
  }, [pathname]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!hash) return
    // The page may still be loading, so keep looking for a moment.
    let tries = 0
    const timer = setInterval(() => {
      const target = document.getElementById(hash.slice(1))
      target?.scrollIntoView()
      if (target || ++tries > 60) clearInterval(timer)
    }, 50)
    return () => clearInterval(timer)
  }, [hash, key])

  return null
}

export default ScrollManager
