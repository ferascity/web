const env = import.meta.env;

const trimSlash = (value: string | undefined) => (value ?? '').trim().replace(/\/+$/, '');

export const CONFIG = {
  privyAppId:
    env.VITE_PRIVY_APP_ID?.trim() || 'cmvtpoxdq00ls0hl3kv9amzj5',
  // Web uses the same Privy app as mobile. The mobile app client is scoped to
  // native app identifiers and disallows browser origins, so it is optional here:
  // set VITE_PRIVY_CLIENT_ID only after adding the web origin to that client's
  // allowed origins in the Privy dashboard.
  privyClientId: env.VITE_PRIVY_CLIENT_ID?.trim() || '',
  marketApiUrl:
    trimSlash(env.VITE_FERAS_MARKET_API_URL) ||
    (env.PROD ? 'https://dqrwnhn2nif0u.cloudfront.net' : 'http://127.0.0.1:8787'),
  rpcUrl:
    env.VITE_SOLANA_RPC_URL?.trim() ||
    'https://devnet.helius-rpc.com/?api-key=8c41d1bd-6921-44bf-b9d2-abde3ea51f59',
  programId:
    env.VITE_FERAS_MARKET_PROGRAM_ID?.trim() ||
    '3UJi7D53Cbj5TLGbbxFCzqW9vE7Ji5N5KKEdbQMWFaFA',
  usdcMint:
    env.VITE_DEVNET_USDC_MINT?.trim() ||
    'CwhBMtAs7tAHSabWrW2Dg2hgQ7Ktt7pW86UR35Be9VrU',
  appStoreUrl: env.VITE_APP_STORE_URL?.trim() || '',
  playStoreUrl: env.VITE_PLAY_STORE_URL?.trim() || '',
  cluster: 'devnet' as const,
  baseChainId: Number(env.VITE_BASE_CHAIN_ID || 84532),
  baseRpcUrl:
    env.VITE_BASE_RPC_URL?.trim() ||
    (Number(env.VITE_BASE_CHAIN_ID || 84532) === 8453
      ? 'https://mainnet.base.org'
      : 'https://sepolia.base.org'),
  baseMarketAddress: env.VITE_FERAS_BASE_MARKET_ADDRESS?.trim() || '',
  baseUsdcAddress:
    env.VITE_BASE_USDC_ADDRESS?.trim() ||
    (Number(env.VITE_BASE_CHAIN_ID || 84532) === 8453
      ? '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
      : '0x036CbD53842c5426634e7929541eC2318f3dCF7e'),
};

export const EXPLORER_URL = 'https://explorer.solana.com';
export const BASE_EXPLORER_URL =
  CONFIG.baseChainId === 8453 ? 'https://basescan.org' : 'https://sepolia.basescan.org';
