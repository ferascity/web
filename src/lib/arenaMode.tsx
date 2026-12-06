import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { BASE_EXPLORER_URL, CONFIG, EXPLORER_URL } from './config';

export type ArenaMode = 'AI' | 'STOCKS';

// Flip to true when Base Stocks Arena is ready to ship alongside Solana AI.
export const STOCKS_ENABLED = false;

const STORAGE_KEY = 'feras.arenaMode';

interface ArenaModeContextValue {
  mode: ArenaMode;
  setMode: (mode: ArenaMode) => void;
  toggleMode: () => void;
  isStocks: boolean;
  stocksEnabled: boolean;
  chain: 'SOLANA' | 'BASE';
  chainLabel: string;
  explorerBaseUrl: string;
}

const ArenaModeContext = createContext<ArenaModeContextValue | null>(null);

function initialMode(): ArenaMode {
  if (!STOCKS_ENABLED) {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, 'AI');
    }
    return 'AI';
  }
  if (typeof window !== 'undefined') {
    const param = new URLSearchParams(window.location.search).get('mode')?.toUpperCase();
    if (param === 'STOCKS' || param === 'AI') return param;
    const saved = window.localStorage.getItem(STORAGE_KEY)?.toUpperCase();
    if (saved === 'STOCKS' || saved === 'AI') return saved;
  }
  return 'AI';
}

export function ArenaModeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ArenaMode>(initialMode);

  const setMode = useCallback((next: ArenaMode) => {
    const resolved: ArenaMode = !STOCKS_ENABLED && next === 'STOCKS' ? 'AI' : next;
    setModeState(resolved);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, resolved);
    }
  }, []);

  const toggleMode = useCallback(() => {
    if (!STOCKS_ENABLED) return;
    setMode(mode === 'AI' ? 'STOCKS' : 'AI');
  }, [mode, setMode]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.arenaMode = mode.toLowerCase();
    }
  }, [mode]);

  const value = useMemo<ArenaModeContextValue>(() => {
    const isStocks = STOCKS_ENABLED && mode === 'STOCKS';
    return {
      mode: isStocks ? 'STOCKS' : 'AI',
      setMode,
      toggleMode,
      isStocks,
      stocksEnabled: STOCKS_ENABLED,
      chain: isStocks ? 'BASE' : 'SOLANA',
      chainLabel: isStocks
        ? CONFIG.baseChainId === 8453
          ? 'Base'
          : 'Base Sepolia'
        : 'Devnet',
      explorerBaseUrl: isStocks ? BASE_EXPLORER_URL : `${EXPLORER_URL}/?cluster=devnet`,
    };
  }, [mode, setMode, toggleMode]);

  return (
    <ArenaModeContext.Provider value={value}>
      {children}
    </ArenaModeContext.Provider>
  );
}

export function useArenaMode(): ArenaModeContextValue {
  const context = useContext(ArenaModeContext);
  if (!context) throw new Error('useArenaMode must be used within ArenaModeProvider');
  return context;
}
