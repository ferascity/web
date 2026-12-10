import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useArenaMode } from '../lib/arenaMode';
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
  const { mode, setMode, isStocks, stocksEnabled, chainLabel, explorerBaseUrl } = useArenaMode();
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
            <div className="arena-mode-switch" role="group" aria-label="Arena mode">
              <button
                type="button"
                className={`arena-mode-btn${mode === 'AI' ? ' active' : ''}`}
                onClick={() => setMode('AI')}
                aria-pressed={mode === 'AI'}
              >
                AI
              </button>
              <button
                type="button"
                className={`arena-mode-btn${mode === 'STOCKS' ? ' active' : ''}${!stocksEnabled ? ' blurred' : ''}`}
                onClick={() => {
                  if (stocksEnabled) setMode('STOCKS');
                }}
                disabled={!stocksEnabled}
                aria-disabled={!stocksEnabled}
                aria-pressed={mode === 'STOCKS'}
                title={!stocksEnabled ? 'Stocks Arena — Coming soon' : 'Switch to Stocks Arena'}
              >
                <span className={!stocksEnabled ? 'arena-mode-blur-text' : undefined}>
                  Stocks
                </span>
              </button>
            </div>
            <span className="badge soft nav-devnet">
              <span className="dot" />
              {chainLabel}
            </span>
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
