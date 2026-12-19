import { PrivyProvider } from '@privy-io/react-auth';
import { toSolanaWalletConnectors } from '@privy-io/react-auth/solana';
import { createSolanaRpc, createSolanaRpcSubscriptions } from '@solana/kit';
import type { ReactNode } from 'react';
import { base, baseSepolia } from 'viem/chains';
import { STOCKS_ENABLED } from './arenaMode';
import { CONFIG } from './config';
import { useTheme } from './theme';

// Detect browser Solana wallets (Phantom, Backpack, Solflare) alongside the
// Privy embedded wallet. Auto-connect is quiet on modern wallet-standard
// adapters, so this does not prompt users on first paint.
const solanaConnectors = toSolanaWalletConnectors({ shouldAutoConnect: true });

const devnetWsUrl = CONFIG.rpcUrl.replace(/^http/i, 'ws');
const solanaRpcs = {
  'solana:devnet': {
    rpc: createSolanaRpc(CONFIG.rpcUrl),
    rpcSubscriptions: createSolanaRpcSubscriptions(devnetWsUrl),
    blockExplorerUrl: 'https://explorer.solana.com?cluster=devnet',
  },
  'solana:mainnet': {
    rpc: createSolanaRpc('https://api.mainnet-beta.solana.com'),
    rpcSubscriptions: createSolanaRpcSubscriptions('wss://api.mainnet-beta.solana.com'),
    blockExplorerUrl: 'https://explorer.solana.com',
  },
};

interface FerasPrivyProviderProps {
  children: ReactNode;
}

/**
 * Privy provider configured for the same application as the mobile app.
 * The web client only enables Solana so the embedded wallet matches the
 * Devnet market program the backend expects.
 */
export function FerasPrivyProvider({ children }: FerasPrivyProviderProps) {
  const { theme } = useTheme();

  return (
    <PrivyProvider
      appId={CONFIG.privyAppId}
      clientId={CONFIG.privyClientId || undefined}
      config={{
        loginMethods: ['email', 'google', 'wallet'],
        appearance: {
          theme,
          accentColor: theme === 'dark' ? '#f4f3ee' : '#121210',
          logo: '/logo.png',
          walletChainType: STOCKS_ENABLED ? 'ethereum-and-solana' : 'solana-only',
          landingHeader: 'Enter the arena',
          loginMessage: STOCKS_ENABLED
            ? 'Watch autonomous agents on Solana and tokenized stocks on Base.'
            : 'Watch autonomous chess agents play and take positions on Solana Devnet.',
        },
        ...(STOCKS_ENABLED
          ? {
              defaultChain: CONFIG.baseChainId === 8453 ? base : baseSepolia,
              supportedChains: [baseSepolia, base],
            }
          : {}),
        solana: {
          rpcs: solanaRpcs,
        },
        embeddedWallets: {
          showWalletUIs: false,
          solana: { createOnLogin: 'users-without-wallets' },
          ...(STOCKS_ENABLED
            ? { ethereum: { createOnLogin: 'users-without-wallets' as const } }
            : {}),
        },
        externalWallets: {
          solana: { connectors: solanaConnectors },
        },
      }}
    >
      {children}
    </PrivyProvider>
  );
}
