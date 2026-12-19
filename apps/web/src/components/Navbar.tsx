import { useEffect, useState } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { AUTH_CHANGE_EVENT, loadRenterSession } from '../lib/auth-store'

export function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false)
  const [signedIn, setSignedIn] = useState(false)
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const isHome = pathname === '/'

  useEffect(() => {
    const sync = () => setSignedIn(Boolean(loadRenterSession()))
    sync()
    window.addEventListener(AUTH_CHANGE_EVENT, sync)
    return () => window.removeEventListener(AUTH_CHANGE_EVENT, sync)
  }, [pathname])

  return (
    <header className="site-nav">
      <div className="container">
        <div className="nav-inner">
          <Link
            to={signedIn ? '/dashboard' : '/'}
            search={signedIn ? { tab: 'overview' } : undefined}
            className="brand-lockup"
            aria-label={signedIn ? 'ArkBins Dashboard' : 'ArkBins Home'}
          >
            <img
              src="/assets/arkbins-tote-mark.svg"
              alt=""
              width={36}
              height={32}
              aria-hidden="true"
            />
            <span className="brand-word">ARKBINS</span>
          </Link>

          {!signedIn && (
            <nav aria-label="Primary">
              <ul className="nav-links">
                <li>
                  <a href={isHome ? '#the-bins' : '/#the-bins'}>The Bins</a>
                </li>
                <li>
                  <a href={isHome ? '#packages' : '/#packages'}>Packages</a>
                </li>
                <li>
                  <a href={isHome ? '#how-it-works' : '/#how-it-works'}>How It Works</a>
                </li>
                <li>
                  <a href={isHome ? '#faq' : '/#faq'}>FAQ</a>
                </li>
              </ul>
            </nav>
          )}

          <div className="nav-cta-wrap">
            <Link
              to="/dashboard"
              search={{ tab: 'overview' }}
              className={`nav-app-link${pathname === '/dashboard' || pathname.startsWith('/bin/') ? ' active' : ''}`}
            >
              {import.meta.env.PROD ? 'Demo orders' : signedIn ? 'Dashboard' : 'Sign in'}
            </Link>
            <Link
              to="/book"
              className="btn btn-primary nav-book-btn"
              aria-current={pathname === '/book' ? 'page' : undefined}
            >
              Choose a package
            </Link>
            <button
              type="button"
              className="mobile-menu-btn"
              aria-expanded={menuOpen}
              aria-controls="mobile-nav-drawer"
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              {menuOpen ? 'Close' : 'Menu'}
            </button>
          </div>
        </div>

        <nav
          id="mobile-nav-drawer"
          aria-label="Mobile Navigation"
          className={`mobile-nav-drawer${menuOpen ? ' open' : ''}`}
        >
          <ul className="mobile-nav-list">
            {!signedIn && (
              <>
                <li>
                  <a href={isHome ? '#the-bins' : '/#the-bins'} onClick={() => setMenuOpen(false)}>
                    The Bins
                  </a>
                </li>
                <li>
                  <a href={isHome ? '#packages' : '/#packages'} onClick={() => setMenuOpen(false)}>
                    Packages &amp; Sizing
                  </a>
                </li>
                <li>
                  <a
                    href={isHome ? '#how-it-works' : '/#how-it-works'}
                    onClick={() => setMenuOpen(false)}
                  >
                    How It Works
                  </a>
                </li>
                <li>
                  <a href={isHome ? '#faq' : '/#faq'} onClick={() => setMenuOpen(false)}>
                    FAQ
                  </a>
                </li>
              </>
            )}
            <li>
              <Link
                to="/dashboard"
                search={{ tab: 'overview' }}
                onClick={() => setMenuOpen(false)}
              >
                {import.meta.env.PROD ? 'Demo orders' : signedIn ? 'Customer Dashboard' : 'Sign In'}
              </Link>
            </li>
            <li>
              <Link to="/book" onClick={() => setMenuOpen(false)}>
                Choose a package
              </Link>
            </li>
          </ul>
        </nav>
      </div>
    </header>
  )
}
