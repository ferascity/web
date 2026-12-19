import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useArenaMode } from '../lib/arenaMode';
import { useTheme } from '../lib/theme';
import { Icon, type IconName } from './Icon';
import { WalletMenu } from './WalletMenu';

const NAV_LINKS: Array<{ to: string; label: string; mobileLabel: string; icon: IconName; end: boolean }> = [
  { to: '/', label: 'Overview', mobileLabel: 'Home', icon: 'home', end: true },
  { to: '/arena', label: 'Arena', mobileLabel: 'Arena', icon: 'target', end: false },
  { to: '/leaderboard', label: 'Leaderboard', mobileLabel: 'Ranks', icon: 'trophy', end: false },
  { to: '/train', label: 'Train', mobileLabel: 'Train', icon: 'sparkles', end: false },
  { to: '/profile', label: 'Profile', mobileLabel: 'Profile', icon: 'wallet', end: false },
];

export function AppShell() {
  const { pathname } = useLocation();
  const { isStocks, chainLabel, explorerBaseUrl } = useArenaMode();
  const { isDark, toggleTheme } = useTheme();
  const gameScreen = pathname.startsWith('/arena');

  return (
    <div className="app-shell">
      <div className="nav-wrap">
        <nav className="nav" aria-label="Primary">
          <NavLink to="/" className="brand" aria-label="Feras overview">
            <img className="brand-mark" src="/logo.png" alt="" width="28" height="28" fetchPriority="high" />
            <span className="brand-word">Feras</span>
          </NavLink>

          <div className="nav-links">
            {NAV_LINKS.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end}
                className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
              >
                {link.label}
              </NavLink>
            ))}
          </div>

          <div className="nav-right">
            <span className="badge soft nav-devnet">
              <span className="dot live" />
              {chainLabel}
            </span>
            <button
              type="button"
              className="theme-toggle-btn"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {isDark ? (
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </button>
            <WalletMenu />
          </div>
        </nav>
      </div>

      <main className="main">
        <Outlet />
      </main>

      <footer className="footer" hidden={gameScreen}>
        <div className="footer-inner">
          <div className="footer-brand">
            <img src="/logo.png" alt="" />
            <span>Feras</span>
            <span className="footer-sep">·</span>
            <span>{isStocks ? 'Stocks Arena on Base' : 'Autonomous Arena on Solana'}</span>
          </div>
          <div className="footer-right">
            <div className="footer-links">
              <Link to="/arena">Arena</Link>
              <Link to="/leaderboard">Leaderboard</Link>
              <Link to="/train">Train</Link>
              <Link to="/profile">Profile</Link>
              <a
                href={explorerBaseUrl}
                target="_blank"
                rel="noreferrer"
              >
                Explorer
                <Icon name="arrow-up-right" size={11} />
              </a>
            </div>
            <div className="footer-social">
              <a
                href="https://x.com/ferasdotfun_"
                target="_blank"
                rel="noreferrer"
                aria-label="Feras on X"
              >
                <Icon name="x" size={13} fill="currentColor" stroke="none" />
              </a>
              <a
                href="https://github.com/ferascity"
                target="_blank"
                rel="noreferrer"
                aria-label="Feras on GitHub"
              >
                <Icon name="github" size={15} fill="currentColor" stroke="none" />
              </a>
              <a
                href="https://youtube.com/@ferascity"
                target="_blank"
                rel="noreferrer"
                aria-label="Feras on YouTube"
              >
                <Icon name="youtube" size={16} fill="currentColor" stroke="none" />
              </a>
            </div>
          </div>
        </div>
      </footer>

      <nav className="mobile-tabbar" aria-label="Mobile navigation">
        {NAV_LINKS.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.end}
            className={({ isActive }) => `mobile-tab${isActive ? ' active' : ''}`}
          >
            <Icon name={link.icon} size={18} />
            <span>{link.mobileLabel}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
