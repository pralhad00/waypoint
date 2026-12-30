import { NavLink, Link, useLocation } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';

export interface NavBarProps {
  children?: ReactNode;
}

/* Nav link in the flat editorial language: bare text, no pill, no underline
   (the base-layer <a> hover underline is suppressed with no-underline). The
   active page is marked by a small green dot that pops in on route change. */
function NavItem({ to, label }: { to: string; label: string }) {
  const location = useLocation();
  return (
    <NavLink
      to={to}
      className={({ isActive }) => `
        relative px-2 py-2 text-body font-medium no-underline transition-colors duration-[120ms] ease-out
        focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary-green
        focus-visible:ring-offset-2 focus-visible:ring-offset-surface-canvas rounded-full
        ${isActive ? 'text-text-primary' : 'text-text-secondary hover:text-text-primary'}
      `}
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <span
              key={location.pathname}
              aria-hidden="true"
              className="wp-dot-pop absolute -left-0.5 top-1/2 -translate-y-1/2 w-[5px] h-[5px] rounded-full bg-accent-primary-green"
            />
          )}
          <span aria-current={isActive ? 'page' : undefined}>{label}</span>
        </>
      )}
    </NavLink>
  );
}

/* Scroll-aware entrance: the bar drops into view with a bounce whenever it
   appears — on mount, and whenever the user scrolls back up — and tucks away
   while scrolling down. A spring settle gives it the waterdrop feel; reduced
   motion keeps it visible and still (content is never hidden by motion). */
export function NavBar({ children }: NavBarProps) {
  const reduced = useReducedMotion();
  const [show, setShow] = useState(true);
  const lastScrollY = useRef(window.scrollY);

  useEffect(() => {
    if (reduced) return undefined;
    const onScroll = () => {
      const y = window.scrollY;
      setShow(y <= 0 || y < lastScrollY.current);
      lastScrollY.current = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [reduced]);

  const variants = {
    hidden: {
      y: '-100%',
      opacity: 0,
      transition: { duration: 0.16 },
    },
    visible: {
      y: 0,
      opacity: 1,
      /* Waterdrop: drops from just above the bar, settles with one bounce. */
      transition: { type: 'spring' as const, stiffness: 450, damping: 34 },
    },
  };

  return (
    <motion.nav
      initial={reduced ? false : { y: '-100%', opacity: 0 }}
      animate={
        reduced
          ? { y: 0, opacity: 1, transition: { duration: 0 } }
          : (show ? 'visible' : 'hidden')
      }
      variants={variants}
      className="
        wp-nav-shell sticky top-0 left-0 right-0 z-50 flex justify-center pointer-events-none
      "
      role="navigation"
      aria-label="Main navigation"
    >
      {/* Floating tab silhouette: top-hung, ~88% of the viewport, large
          rounded bottom corners, concave horn flares at the outer ends
          (.wp-nav-horn-*, see index.css). The fill is the frosted surface
          token over backdrop-blur; no borders. */}
      <div
        className="
          relative pointer-events-auto w-[88%] max-w-[960px] rounded-b-[var(--wp-round)] bg-[var(--wp-nav-bg)] shadow-card backdrop-blur-lg
        "
      >
        <div className="flex items-center w-full h-14 gap-4 sm:h-16 sm:gap-6 px-4 sm:px-8 border-none">
          {/* Waypoint logo at the start of the bar */}
          <NavLink
            to="/"
            className="flex items-center no-underline rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary-green focus-visible:ring-offset-2 focus-visible:ring-offset-surface-canvas"
            aria-label="Waypoint Home"
          >
            <img
              src="/logo.png"
              alt="Waypoint"
              width={82}
              height={28}
              className="h-6 sm:h-7 w-auto select-none"
              draggable={false}
            />
          </NavLink>

          {/* Today / Dashboard / Settings centered in the middle of the bar */}
          {/* CHANGED: added "flex" here */}
          <div className="flex flex-1 justify-center">
            <div className="flex items-center gap-4 sm:gap-6">
              <NavItem to="/" label="Today" />
              <NavItem to="/dashboard" label="Dashboard" />
              <NavItem to="/settings" label="Settings" />
            </div>
          </div>

          {/* Add Course — always reachable, sits last at the right edge */}
          <Link
            to="/add-course"
            className="
              flex items-center gap-2 px-3.5 py-1.5 rounded-full no-underline transition-all duration-[120ms] ease-out
              bg-accent-primary-green text-surface-canvas
              hover:bg-accent-neon-mint active:scale-95
              focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary-green
              focus-visible:ring-offset-2 focus-visible:ring-offset-surface-canvas
            "
            aria-label="Add Course"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            <span className="hidden sm:inline text-body font-medium whitespace-nowrap">Add Course</span>
          </Link>

          {/* Optional right-side children (e.g. context actions) */}
          {children && (
            <div className="flex items-center gap-2">
              {children}
            </div>
          )}
        </div>

        {/* Notch horns — decorative geometry (painted arcs, no CSS borders). */}
        <span aria-hidden="true" className="wp-nav-horn wp-nav-horn-l" />
        <span aria-hidden="true" className="wp-nav-horn wp-nav-horn-r" />
      </div>
    </motion.nav>
  );
}