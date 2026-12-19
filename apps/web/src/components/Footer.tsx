import { Link } from '@tanstack/react-router'

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="container foot-inner">
        <div className="foot-brand">
          <Link to="/" className="brand-lockup brand-lockup-dark" aria-label="ArkBins Home">
            <img
              src="/assets/arkbins-tote-mark-dark.svg"
              alt=""
              width={32}
              height={28}
              aria-hidden="true"
            />
            <span className="brand-word">ARKBINS</span>
          </Link>
          <p className="foot-tagline">
            Reusable 27-gallon moving bin rentals delivered statewide across Arkansas.
          </p>
        </div>

        <div className="foot-links">
          <a href="/#the-bins">The Bins</a>
          <a href="/#packages">Packages</a>
          <a href="/#how-it-works">How It Works</a>
          <a href="/#faq">FAQ</a>
          <Link to="/dashboard" search={{ tab: 'overview' }}>Customer Dashboard</Link>
          <Link to="/book">Choose a package</Link>
          <Link to="/terms">Terms</Link>
          <Link to="/privacy">Privacy</Link>
          <Link to="/admin">Admin</Link>
        </div>

        <div className="foot-meta">© 2026 ArkBins · Serving all of Arkansas</div>
      </div>
    </footer>
  )
}
