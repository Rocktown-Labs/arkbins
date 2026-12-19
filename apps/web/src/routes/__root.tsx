import {DemoOrders} from "../components/DemoOrders"
import { useEffect, useState } from 'react'
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRoute,
  useRouterState,
} from '@tanstack/react-router'
import appCss from '../styles/app.css?url'
import { Navbar } from '../components/Navbar'
import { Footer } from '../components/Footer'
import { AUTH_CHANGE_EVENT, loadRenterSession } from '../lib/auth-store'

const GOOGLE_FONTS_URL =
  'https://fonts.googleapis.com/css2?family=Archivo+Black&family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=JetBrains+Mono:wght@500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap'

export const Route = createRootRoute({
  head: () => ({
    meta: [{name:'robots',content:'noindex,nofollow'},
      { charSet: 'utf-8' },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content',
      },
      { title: 'ArkBins — Reusable Moving Bin Rentals Across Arkansas' },
      {
        name: 'description',
        content:
          'Reusable 27-gallon moving bin rentals across Arkansas from $129.99 for two weeks. Delivery, pickup, rolling dollies, built-in QR bin tracking, and 1 free red-lid donation bin included.',
      },
      { name: 'theme-color', media: '(prefers-color-scheme: light)', content: '#FAF8F4' },
      { name: 'theme-color', media: '(prefers-color-scheme: dark)', content: '#103F36' },
      { name: 'apple-mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
    ],
    links: [
      { rel: 'icon', type: 'image/svg+xml', href: '/assets/arkbins-favicon.svg' },
      { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
      {
        rel: 'preconnect',
        href: 'https://fonts.gstatic.com',
        crossOrigin: 'anonymous',
      },
      { rel: 'stylesheet', href: GOOGLE_FONTS_URL },
      { rel: 'stylesheet', href: appCss },
    ],
  }),
  component: RootDocument,
})

function MobileBottomNav() {
  const pathname = useRouterState({ select: (s) => s.location.pathname })

  return (
    <nav style={import.meta.env.PROD ? {gridTemplateColumns:"repeat(3,1fr)"} : undefined} className="mobile-tab-bar" aria-label="Mobile app navigation">
      <Link to="/" className={`mobile-tab${pathname === '/' ? ' active' : ''}`}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 10.5L12 3l9 7.5" />
          <path d="M5.5 9.5V20h13V9.5" />
        </svg>
        <span>Home</span>
      </Link>
      <Link to="/book" className={`mobile-tab${pathname === '/book' ? ' active' : ''}`}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="17" rx="2.5" />
          <path d="M8 2v4M16 2v4M3 10h18" />
        </svg>
        <span>Book</span>
      </Link>
      <Link
        to="/dashboard"
        search={{ tab: 'overview' }}
        className={`mobile-tab${pathname === '/dashboard' || pathname.startsWith('/bin/') ? ' active' : ''}`}
      >
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 7h16l-1.3 11.2A2 2 0 0 1 16.7 20H7.3a2 2 0 0 1-2-1.8L4 7Z" />
          <path d="M3 7l1.2-3h15.6L21 7" />
          <path d="M9.5 11.5h5" />
        </svg>
        <span>{import.meta.env.PROD ? 'Orders' : 'Dashboard'}</span>
      </Link>
      {import.meta.env.DEV && <Link to="/dashboard" search={{ tab: 'scan' }} className="mobile-tab">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 8V6a2 2 0 0 1 2-2h2M20 8V6a2 2 0 0 0-2-2h-2M4 16v2a2 2 0 0 0 2 2h2M20 16v2a2 2 0 0 1-2 2h-2" />
          <path d="M7 12h10" />
        </svg>
        <span>Scan QR</span>
      </Link>}
    </nav>
  )
}

function RootDocument() {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const [signedIn, setSignedIn] = useState(false)

  useEffect(() => {
    const sync = () => setSignedIn(Boolean(loadRenterSession()))
    sync()
    window.addEventListener(AUTH_CHANGE_EVENT, sync)
    return () => window.removeEventListener(AUTH_CHANGE_EVENT, sync)
  }, [pathname])

  const demo = !import.meta.env.DEV
  const interactive = demo && !['/', '/terms','/privacy'].includes(pathname)
  const isAdmin = pathname.startsWith('/admin')
  const isBookingFlow = pathname.startsWith('/book')
  const isCustomerAppShell =
    signedIn &&
    (pathname.startsWith('/dashboard') ||
      pathname.startsWith('/my-move') ||
      pathname.startsWith('/book') ||
      pathname.startsWith('/bin/'))
  const hidePublicChrome = isAdmin || isCustomerAppShell
  const hideMobileTabBar = hidePublicChrome || isBookingFlow

  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body className={hideMobileTabBar ? 'is-admin-body' : undefined}>
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        {!hidePublicChrome && !isBookingFlow && <Navbar />}
        <main id="main-content">
          {demo && !interactive && <div style={{textAlign:'center',padding:8,background:'#ffddae',color:'#16332c'}}>Demo only · Reservations and payments are closed.</div>}
          {interactive ? <DemoOrders key={pathname}/> : <Outlet />}
        </main>
        {!hideMobileTabBar && <Footer />}
        {!hideMobileTabBar && <MobileBottomNav />}
        <Scripts />
      </body>
    </html>
  )
}
