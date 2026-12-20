import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { authClient } from "./rentals";

const BrandMark = ({ overHero }: { overHero: boolean }) =>
  overHero ? (
    <img
      src="/assets/arkbins-tote-mark-outlined.svg"
      alt=""
      width={45}
      height={32}
      aria-hidden="true"
    />
  ) : (
    <img
      src="/assets/arkbins-tote-mark.svg"
      alt=""
      width={36}
      height={32}
      aria-hidden="true"
    />
  );

// The home navbar sits on the hero photo until the page scrolls.
const useOverHero = (isHome: boolean, menuOpen: boolean) => {
  const [atTop, setAtTop] = useState(true);

  useEffect(() => {
    if (!isHome) {
      return;
    }
    const update = () => setAtTop(window.scrollY < 8);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [isHome]);

  return isHome && atTop && !menuOpen;
};

export const Navbar = () => {
  const [menuOpen, setMenuOpen] = useState(false);
  const signedIn = Boolean(authClient.useSession().data);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isHome = pathname === "/";
  const overHero = useOverHero(isHome, menuOpen);

  return (
    <header className="site-nav" data-over-hero={overHero}>
      <div className="container">
        <div className="nav-inner">
          <Link
            to={signedIn ? "/dashboard" : "/"}
            search={signedIn ? { tab: "overview" } : undefined}
            className="brand-lockup"
            aria-label="ArkBins"
          >
            <BrandMark overHero={overHero} />
            <span className="brand-word">ARKBINS</span>
          </Link>

          {!signedIn && (
            <nav aria-label="Primary">
              <ul className="nav-links">
                <li>
                  <a href={isHome ? "#the-bins" : "/#the-bins"}>The Bins</a>
                </li>
                <li>
                  <a href={isHome ? "#packages" : "/#packages"}>Packages</a>
                </li>
                <li>
                  <a href={isHome ? "#how-it-works" : "/#how-it-works"}>
                    How It Works
                  </a>
                </li>
                <li>
                  <a href={isHome ? "#faq" : "/#faq"}>FAQ</a>
                </li>
              </ul>
            </nav>
          )}

          <div className="nav-cta-wrap">
            <Link
              to="/dashboard"
              search={{ tab: "overview" }}
              className={`nav-app-link${pathname === "/dashboard" || pathname.startsWith("/bin/") ? " active" : ""}`}
            >
              {signedIn ? "Dashboard" : "Sign in"}
            </Link>
            <Link
              to="/book"
              className="btn btn-primary nav-book-btn"
              aria-current={pathname === "/book" ? "page" : undefined}
            >
              <span className="nav-book-full">Book Bins in 2 Min →</span>
              <span className="nav-book-short">Book Bins</span>
            </Link>
            <button
              type="button"
              className="mobile-menu-btn"
              aria-expanded={menuOpen}
              aria-controls="mobile-nav-drawer"
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              {menuOpen ? "Close" : "Menu"}
            </button>
          </div>
        </div>

        <nav
          id="mobile-nav-drawer"
          aria-label="Mobile Navigation"
          className={`mobile-nav-drawer${menuOpen ? " open" : ""}`}
        >
          <ul className="mobile-nav-list">
            {!signedIn && (
              <>
                <li>
                  <a
                    href={isHome ? "#the-bins" : "/#the-bins"}
                    onClick={() => setMenuOpen(false)}
                  >
                    The Bins
                  </a>
                </li>
                <li>
                  <a
                    href={isHome ? "#packages" : "/#packages"}
                    onClick={() => setMenuOpen(false)}
                  >
                    Packages &amp; Sizing
                  </a>
                </li>
                <li>
                  <a
                    href={isHome ? "#how-it-works" : "/#how-it-works"}
                    onClick={() => setMenuOpen(false)}
                  >
                    How It Works
                  </a>
                </li>
                <li>
                  <a
                    href={isHome ? "#faq" : "/#faq"}
                    onClick={() => setMenuOpen(false)}
                  >
                    FAQ
                  </a>
                </li>
              </>
            )}
            <li>
              <Link
                to="/dashboard"
                search={{ tab: "overview" }}
                onClick={() => setMenuOpen(false)}
              >
                {signedIn ? "Customer Dashboard" : "Sign In"}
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
  );
};
