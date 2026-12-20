import { usePrivy, useWallets as useEvmWallets } from '@privy-io/react-auth';
import {
  useCreateWallet,
  useSignMessage,
  useSignTransaction,
  useWallets,
} from '@privy-io/react-auth/solana';
import {
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from '@solana/web3.js';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPublicClient, formatEther, http, parseAbi } from 'viem';
import { base, baseSepolia } from 'viem/chains';
import { AuthModal } from '../components/AuthModal';
import {
  decodeErInstruction,
  getMagicBlockErConnection,
  requestInPlayPredictionTx,
  type ErPredictionReceipt,
} from './magicblock';
import { STOCKS_ENABLED, useArenaMode } from './arenaMode';
import {
  buildLocalPositionInstruction,
  requestBasePositionTransaction,
  requestBaseSettlementTransaction,
  requestPositionTransaction,
  requestSettlementTransaction,
  type SettlementKind,
} from './api/positions';
import {
  buildSwapMessage,
  prepareBetaSwap,
  requestAutoStarterGrant,
  submitBetaSwap,
  toUsdcBaseUnits,
  type BetaSwapResult,
} from './api/beta';
import { BASE_EXPLORER_URL, CONFIG, EXPLORER_URL } from './config';
import { shortAddress } from './format';
import type { MarketPosition, PositionDraft, TransactionReceipt } from './types';

type BalanceStatus = 'idle' | 'loading' | 'ready' | 'error';

interface WalletContextValue {
  ready: boolean;
  authDelayed: boolean;
  authenticated: boolean;
  walletLoading: boolean;
  address: string | null;
  solanaAddress: string | null;
  evmAddress: string | null;
  walletName: string | null;
  userLabel: string | null;
  isEmbeddedWallet: boolean;
  instantBet: boolean;
  setInstantBet: (enabled: boolean) => void;
  solBalance: number;
  usdcBalance: number;
  baseEthBalance: number;
  baseUsdcBalance: number;
  balanceStatus: BalanceStatus;
  balanceRefreshing: boolean;
  balanceError: string | null;
  refreshBalances: () => void;
  login: () => void;
  logout: () => Promise<void>;
  createWallet: () => Promise<void>;
  placePosition: (draft: PositionDraft) => Promise<TransactionReceipt>;
  settlePosition: (
    position: MarketPosition,
    kind: SettlementKind,
  ) => Promise<TransactionReceipt>;
  requestDevnetSol: () => Promise<string>;
  signMessage: (message: string) => Promise<string>;
  topUpTestCredit: (usdc: number) => Promise<BetaSwapResult>;
  payDeployFee: (amountSol: number) => Promise<string>;
  placeInPlayPrediction: (params: {
    matchId: string;
    outcome: 'WHITE' | 'DRAW' | 'BLACK';
    amountUsdc: number;
  }) => Promise<ErPredictionReceipt>;
}

const WalletContext = createContext<WalletContextValue | null>(null);
const balanceCache = new Map<string, { sol: number; usdc: number }>();
const autoGrantedWallets = new Set<string>();

function describeError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error.trim()) return error;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return fallback;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return window.btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = window.atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

interface WalletProviderProps {
  children: ReactNode;
}

const ERC20_BALANCE_ABI = parseAbi([
  'function balanceOf(address owner) view returns (uint256)',
]);

export function WalletProvider({ children }: WalletProviderProps) {
  const { isStocks } = useArenaMode();
  const { ready: privyReady, authenticated, user, logout } = usePrivy();
  const { wallets, ready: walletsReady } = useWallets();
  const { wallets: evmWallets } = useEvmWallets();
  const { signTransaction } = useSignTransaction();
  const { signMessage: privySignMessage } = useSignMessage();
  const { createWallet: createSolanaWallet } = useCreateWallet();
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const login = useCallback(() => {
    setAuthModalOpen(true);
  }, []);

  const connection = useMemo(
    () => new Connection(CONFIG.rpcUrl, { commitment: 'confirmed' }),
    [],
  );

  // Prefer the Privy embedded wallet so the web experience matches the mobile
  // app. External Solana wallets remain available as a fallback.
  const solanaWallet =
    wallets.find((wallet) => /privy/i.test(wallet.standardWallet.name)) ??
    wallets[0] ??
    null;

  // Read linked Solana wallet address from the Privy user profile immediately
  // so balances & positions start loading on the first authenticated frame
  // without waiting for the embedded wallet iframe to finish hydrating.
  const linkedSolanaAddress = useMemo(() => {
    const accounts = user?.linkedAccounts ?? [];
    for (const account of accounts) {
      if (
        account.type === 'wallet' &&
        'chainType' in account &&
        account.chainType === 'solana' &&
        'address' in account &&
        typeof account.address === 'string'
      ) {
        return account.address;
      }
    }
    return null;
  }, [user]);

  const solanaAddress = solanaWallet?.address ?? linkedSolanaAddress ?? null;

  const evmWallet =
    evmWallets.find((w) => w.walletClientType === 'privy') ?? evmWallets[0] ?? null;

  const linkedEvmAddress = useMemo(() => {
    const accounts = user?.linkedAccounts ?? [];
    for (const account of accounts) {
      if (
        account.type === 'wallet' &&
        'chainType' in account &&
        account.chainType === 'ethereum' &&
        'address' in account &&
        typeof account.address === 'string'
      ) {
        return account.address;
      }
    }
    return null;
  }, [user]);

  const evmAddress = evmWallet?.address ?? linkedEvmAddress ?? null;
  const address = isStocks ? evmAddress : solanaAddress;
  const walletName = isStocks
    ? evmWallet?.walletClientType ?? (evmAddress ? 'Privy Base' : null)
    : solanaWallet?.standardWallet?.name ?? (linkedSolanaAddress ? 'Privy' : null);

  const isEmbeddedWallet = !isStocks && Boolean(
    solanaWallet
      ? /privy/i.test(solanaWallet.standardWallet.name)
      : linkedSolanaAddress,
  );

  const [instantBet, setInstantBetState] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('feras:instant-bet');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  const setInstantBet = useCallback((enabled: boolean) => {
    setInstantBetState(enabled);
    try {
      window.localStorage.setItem('feras:instant-bet', enabled ? '1' : '0');
    } catch {
      // Ignore storage errors in private browsing.
    }
  }, []);

  // Pre-warm Solana blockhash in the background so 1-click betting has 0ms
  // blockhash latency. Refreshed every 20s (blockhashes stay valid ~60-90s).
  const blockhashCacheRef = useRef<{
    blockhash: string;
    lastValidBlockHeight: number;
    fetchedAt: number;
  } | null>(null);

  const refreshBlockhash = useCallback(async () => {
    try {
      const latest = await connection.getLatestBlockhash('confirmed');
      blockhashCacheRef.current = {
        blockhash: latest.blockhash,
        lastValidBlockHeight: latest.lastValidBlockHeight,
        fetchedAt: Date.now(),
      };
      return blockhashCacheRef.current;
    } catch {
      return null;
    }
  }, [connection]);

  const getFastBlockhash = useCallback(async () => {
    const cached = blockhashCacheRef.current;
    if (cached && Date.now() - cached.fetchedAt < 25_000) {
      return cached;
    }
    const fresh = await connection.getLatestBlockhash('confirmed');
    blockhashCacheRef.current = {
      blockhash: fresh.blockhash,
      lastValidBlockHeight: fresh.lastValidBlockHeight,
      fetchedAt: Date.now(),
    };
    return blockhashCacheRef.current;
  }, [connection]);

  useEffect(() => {
    if (!authenticated || isStocks) return;
    void refreshBlockhash();
    const timer = window.setInterval(() => {
      void refreshBlockhash();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [authenticated, isStocks, refreshBlockhash]);

  const basePublicClient = useMemo(
    () =>
      createPublicClient({
        chain: CONFIG.baseChainId === 8453 ? base : baseSepolia,
        transport: http(CONFIG.baseRpcUrl),
      }),
    [],
  );

  const [baseEthBalance, setBaseEthBalance] = useState(0);
  const [baseUsdcBalance, setBaseUsdcBalance] = useState(0);

  const [walletGrace, setWalletGrace] = useState(false);
  useEffect(() => {
    if (!authenticated || address) {
      setWalletGrace(false);
      return;
    }
    setWalletGrace(true);
    const timer = window.setTimeout(() => setWalletGrace(false), 2_200);
    return () => window.clearTimeout(timer);
  }, [authenticated, address]);

  const walletLoading =
    authenticated && !address && (!walletsReady || walletGrace);

  // Privy initializes through an iframe. If the current origin is not in the
  // app's allowed origins, initialization can wait forever; after a generous
  // timeout, fall back to a usable signed-out UI with an explanatory notice.
  const [authDelayed, setAuthDelayed] = useState(false);
  useEffect(() => {
    if (privyReady) {
      setAuthDelayed(false);
      return;
    }
    const timer = window.setTimeout(() => setAuthDelayed(true), 15_000);
    return () => window.clearTimeout(timer);
  }, [privyReady]);
  const fallbackReady = authDelayed && !privyReady;

  const [solBalance, setSolBalance] = useState(0);
  const [usdcBalance, setUsdcBalance] = useState(0);
  const [balanceStatus, setBalanceStatus] = useState<BalanceStatus>('idle');
  const [balanceRefreshing, setBalanceRefreshing] = useState(false);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [balanceNonce, setBalanceNonce] = useState(0);

  useEffect(() => {
    if (!STOCKS_ENABLED || !evmAddress) {
      setBaseEthBalance(0);
      setBaseUsdcBalance(0);
      return;
    }
    let cancelled = false;
    const loadBase = async () => {
      try {
        const [wei, rawUsdc] = await Promise.all([
          basePublicClient.getBalance({ address: evmAddress as `0x${string}` }),
          basePublicClient.readContract({
            address: CONFIG.baseUsdcAddress as `0x${string}`,
            abi: ERC20_BALANCE_ABI,
            functionName: 'balanceOf',
            args: [evmAddress as `0x${string}`],
          }),
        ]);
        if (cancelled) return;
        setBaseEthBalance(Number(formatEther(wei)));
        setBaseUsdcBalance(Number((Number(rawUsdc) / 1_000_000).toFixed(2)));
      } catch {
        // Base RPC errors should not break Solana UI
      }
    };
    void loadBase();
    return () => {
      cancelled = true;
    };
  }, [evmAddress, basePublicClient, balanceNonce]);

  useEffect(() => {
    if (!solanaAddress) {
      setSolBalance(0);
      setUsdcBalance(0);
      setBalanceStatus('idle');
      setBalanceRefreshing(false);
      setBalanceError(null);
      return;
    }

    let cancelled = false;
    const owner = new PublicKey(solanaAddress);
    const cached = balanceCache.get(solanaAddress);
    if (cached) {
      setSolBalance(cached.sol);
      setUsdcBalance(cached.usdc);
      setBalanceStatus('ready');
      setBalanceRefreshing(true);
    } else {
      setBalanceStatus('loading');
    }
    setBalanceError(null);

    const load = async () => {
      try {
        const [lamports, tokenAccounts] = await Promise.all([
          connection.getBalance(owner),
          connection.getParsedTokenAccountsByOwner(owner, {
            mint: new PublicKey(CONFIG.usdcMint),
          }),
        ]);

        if (cancelled) return;

        let usdc = 0;
        for (const item of tokenAccounts.value) {
          const amount = item.account.data.parsed?.info?.tokenAmount?.uiAmount;
          if (typeof amount === 'number') usdc += amount;
        }

        const nextSol = lamports / LAMPORTS_PER_SOL;
        const nextUsdc = Number(usdc.toFixed(2));
        balanceCache.set(solanaAddress, { sol: nextSol, usdc: nextUsdc });
        setSolBalance(nextSol);
        setUsdcBalance(nextUsdc);
        setBalanceStatus('ready');
        setBalanceRefreshing(false);
      } catch (error) {
        if (cancelled) return;
        setBalanceRefreshing(false);
        if (!balanceCache.has(solanaAddress)) {
          setBalanceStatus('error');
        }
        setBalanceError(
          describeError(error, 'Balances are unavailable right now.'),
        );
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [address, balanceNonce, connection]);

  const refreshBalances = useCallback(() => {
    setBalanceNonce((value) => value + 1);
  }, []);

  // Automatically fund new Solana wallets with 25 Test-USDC + 0.25 SOL on sign-in
  // without requiring an invite code or manual claim signature.
  useEffect(() => {
    if (!authenticated || !solanaAddress) return;
    if (autoGrantedWallets.has(solanaAddress)) return;
    autoGrantedWallets.add(solanaAddress);

    let cancelled = false;
    void requestAutoStarterGrant(solanaAddress)
      .then((result) => {
        if (!cancelled && result.status === 'CLAIMED') {
          setBalanceNonce((value) => value + 1);
        }
      })
      .catch(() => {
        // Allow retry if the float or network was temporarily unavailable.
        autoGrantedWallets.delete(solanaAddress);
      });

    return () => {
      cancelled = true;
    };
  }, [authenticated, solanaAddress]);

  const createWallet = useCallback(async () => {
    await createSolanaWallet();
    setBalanceNonce((value) => value + 1);
  }, [createSolanaWallet]);

  const sendBaseTransactions = useCallback(
    async (plan: { chainId: number; transactions: { to: string; data: string; value: string }[] }): Promise<TransactionReceipt> => {
      if (!evmAddress || !evmWallet) {
        throw new Error('Connect a Base wallet to continue.');
      }
      await evmWallet.switchChain(plan.chainId);
      const provider = await evmWallet.getEthereumProvider();
      let lastHash = '';
      for (const step of plan.transactions) {
        lastHash = (await provider.request({
          method: 'eth_sendTransaction',
          params: [{ from: evmAddress, to: step.to, data: step.data, value: step.value || '0x0' }],
        })) as string;
        await basePublicClient.waitForTransactionReceipt({ hash: lastHash as `0x${string}` });
      }
      setBalanceNonce((value) => value + 1);
      return {
        signature: lastHash || null,
        explorerUrl: lastHash ? `${BASE_EXPLORER_URL}/tx/${lastHash}` : null,
        cluster: plan.chainId === 8453 ? 'base' : 'base-sepolia',
      };
    },
    [evmAddress, evmWallet, basePublicClient],
  );

  const placePosition = useCallback(
    async (draft: PositionDraft): Promise<TransactionReceipt> => {
      if (isStocks) {
        if (!evmAddress) throw new Error('Connect a Base wallet to take a position.');
        try {
          const plan = await requestBasePositionTransaction(draft, evmAddress);
          return await sendBaseTransactions(plan);
        } catch (error) {
          const message = describeError(error, 'The Base position could not be placed.');
          if (/reject|cancel|denied/i.test(message)) throw new Error('Signature request cancelled.');
          throw new Error(message);
        }
      }
      if (!solanaAddress || !solanaWallet) {
        throw new Error('Connect a Solana wallet to take a position.');
      }

      try {
        // Build the 9-account place_position instruction directly on the client
        // whenever marketAddress + vaultAddress are present, saving ~1-2s by
        // skipping the backend HTTP + Postgres + 2x RPC round-trip.
        const localIx = buildLocalPositionInstruction(draft, solanaAddress);
        const [instructions, latest] = await Promise.all([
          localIx
            ? Promise.resolve([localIx])
            : requestPositionTransaction(draft, solanaAddress).then((res) => res.instructions),
          getFastBlockhash(),
        ]);

        const transaction = new Transaction();
        transaction.add(...instructions);
        transaction.feePayer = new PublicKey(solanaAddress);
        transaction.recentBlockhash = latest.blockhash;

        const serialized = transaction.serialize({
          requireAllSignatures: false,
          verifySignatures: false,
        });

        const { signedTransaction } = await signTransaction({
          transaction: new Uint8Array(serialized),
          wallet: solanaWallet,
          chain: 'solana:devnet',
          options: {
            uiOptions: { showWalletUIs: !instantBet },
          },
        });

        const signature = await connection.sendRawTransaction(signedTransaction, {
          skipPreflight: instantBet,
          preflightCommitment: instantBet ? 'processed' : 'confirmed',
          maxRetries: 3,
        });

        // Confirm at 'processed' in 1-click mode (~350-600ms on Helius) for
        // instant feedback, then sync exact 'confirmed' balance in background.
        const confirmation = await connection.confirmTransaction(
          {
            signature,
            blockhash: latest.blockhash,
            lastValidBlockHeight: latest.lastValidBlockHeight,
          },
          instantBet ? 'processed' : 'confirmed',
        );

        if (confirmation.value.err) {
          throw new Error(
            'The position transaction failed on-chain. No funds were taken.',
          );
        }

        // Optimistically update local USDC balance and refresh blockhash + exact
        // confirmed balance in the background.
        setUsdcBalance((prev) => Math.max(0, Number((prev - draft.stakeUsdc).toFixed(2))));
        void refreshBlockhash();
        if (instantBet) {
          void connection
            .confirmTransaction(
              {
                signature,
                blockhash: latest.blockhash,
                lastValidBlockHeight: latest.lastValidBlockHeight,
              },
              'confirmed',
            )
            .catch(() => {})
            .finally(() => {
              setBalanceNonce((value) => value + 1);
            });
        } else {
          setBalanceNonce((value) => value + 1);
        }

        return {
          signature,
          explorerUrl: `${EXPLORER_URL}/tx/${signature}?cluster=devnet`,
          cluster: 'devnet',
        };
      } catch (error) {
        const message = describeError(error, 'The position could not be placed.');
        if (/reject|cancel|denied/i.test(message)) {
          throw new Error('Signature request cancelled.');
        }
        throw new Error(message);
      }
    },
    [
      isStocks,
      evmAddress,
      sendBaseTransactions,
      solanaAddress,
      solanaWallet,
      connection,
      signTransaction,
      instantBet,
      getFastBlockhash,
      refreshBlockhash,
    ],
  );

  const settlePosition = useCallback(
    async (
      position: MarketPosition,
      kind: SettlementKind,
    ): Promise<TransactionReceipt> => {
      if (isStocks) {
        try {
          const plan = await requestBaseSettlementTransaction(position.id, kind);
          return await sendBaseTransactions(plan);
        } catch (error) {
          const message = describeError(error, `The Base ${kind} could not be completed.`);
          if (/reject|cancel|denied/i.test(message)) throw new Error('Signature request cancelled.');
          throw new Error(message);
        }
      }
      if (!solanaAddress || !solanaWallet) {
        throw new Error('Connect a Solana wallet to settle a position.');
      }

      try {
        const { instructions } = await requestSettlementTransaction(
          position.id,
          solanaAddress,
          kind,
        );

        const transaction = new Transaction();
        transaction.add(...instructions);
        transaction.feePayer = new PublicKey(solanaAddress);

        const latest = await connection.getLatestBlockhash('confirmed');
        transaction.recentBlockhash = latest.blockhash;

        const serialized = transaction.serialize({
          requireAllSignatures: false,
          verifySignatures: false,
        });

        const { signedTransaction } = await signTransaction({
          transaction: new Uint8Array(serialized),
          wallet: solanaWallet,
          chain: 'solana:devnet',
          options: {
            uiOptions: { showWalletUIs: !instantBet },
          },
        });

        const signature = await connection.sendRawTransaction(signedTransaction, {
          skipPreflight: false,
          preflightCommitment: 'confirmed',
          maxRetries: 3,
        });

        const confirmation = await connection.confirmTransaction(
          {
            signature,
            blockhash: latest.blockhash,
            lastValidBlockHeight: latest.lastValidBlockHeight,
          },
          'confirmed',
        );

        if (confirmation.value.err) {
          throw new Error(
            `The ${kind} transaction failed on-chain. Nothing was moved.`,
          );
        }

        setBalanceNonce((value) => value + 1);

        return {
          signature,
          explorerUrl: `${EXPLORER_URL}/tx/${signature}?cluster=devnet`,
          cluster: 'devnet',
        };
      } catch (error) {
        const message = describeError(error, `The ${kind} could not be completed.`);
        if (/reject|cancel|denied/i.test(message)) {
          throw new Error('Signature request cancelled.');
        }
        throw new Error(message);
      }
    },
    [isStocks, sendBaseTransactions, solanaAddress, solanaWallet, connection, signTransaction, instantBet],
  );

  const requestDevnetSol = useCallback(async (): Promise<string> => {
    if (!address) throw new Error('No Solana wallet is connected.');
    try {
      const signature = await connection.requestAirdrop(
        new PublicKey(address),
        LAMPORTS_PER_SOL,
      );
      const latest = await connection.getLatestBlockhash('confirmed');
      await connection.confirmTransaction(
        {
          signature,
          blockhash: latest.blockhash,
          lastValidBlockHeight: latest.lastValidBlockHeight,
        },
        'confirmed',
      );
      setBalanceNonce((value) => value + 1);
      return signature;
    } catch (error) {
      const message = describeError(
        error,
        'The Devnet faucet is rate-limited right now. Try again later.',
      );
      throw new Error(message);
    }
  }, [address, connection]);

  const signMessage = useCallback(
    async (message: string): Promise<string> => {
      if (!address || !solanaWallet) {
        throw new Error('Connect a Solana wallet before signing.');
      }
      const { signature } = await privySignMessage({
        message: new TextEncoder().encode(message),
        wallet: solanaWallet,
        options: {
          uiOptions: { showWalletUIs: !instantBet },
        },
      });
      return toBase64(signature);
    },
    [address, solanaWallet, privySignMessage, instantBet],
  );

  /**
   * Add test credit by paying with Devnet SOL. The backend prepares a
   * transaction the float has already signed; the wallet adds its signature and
   * the server verifies and submits it. One approval, atomic settlement.
   */
  const topUpTestCredit = useCallback(
    async (usdc: number): Promise<BetaSwapResult> => {
      if (!address || !solanaWallet) {
        throw new Error('Connect a Solana wallet to add test credit.');
      }
      const rounded = Math.round(usdc * 100) / 100;
      if (!(rounded > 0)) throw new Error('Choose how much test credit to add.');

      try {
        const issuedAt = Date.now();
        const message = buildSwapMessage({
          wallet: address,
          usdcBaseUnits: toUsdcBaseUnits(rounded),
          issuedAt,
        });
        const signature = await signMessage(message);

        const quote = await prepareBetaSwap({
          wallet: address,
          usdc: rounded,
          issuedAt,
          signature,
        });

        // Build the same transaction the server prepared, sign it with the
        // tester's wallet, and let the server verify and co-sign it.
        const latest = await connection.getLatestBlockhash('confirmed');
        const transaction = new Transaction();
        transaction.feePayer = new PublicKey(address);
        transaction.recentBlockhash = latest.blockhash;
        for (const instruction of quote.instructions) {
          transaction.add(
            new TransactionInstruction({
              programId: new PublicKey(instruction.programId),
              keys: instruction.keys.map((key) => ({
                pubkey: new PublicKey(key.pubkey),
                isSigner: key.isSigner,
                isWritable: key.isWritable,
              })),
              // The runtime accepts a Uint8Array; the published type only allows
              // Buffer, which is a Uint8Array subclass.
              data: fromBase64(instruction.data) as unknown as Buffer,
            }),
          );
        }

        const serialized = transaction.serialize({
          requireAllSignatures: false,
          verifySignatures: false,
        });

        const { signedTransaction } = await signTransaction({
          transaction: new Uint8Array(serialized),
          wallet: solanaWallet,
          chain: 'solana:devnet',
          options: {
            uiOptions: { showWalletUIs: !instantBet },
          },
        });

        const result = await submitBetaSwap({
          swapId: quote.swapId,
          wallet: address,
          transaction: toBase64(new Uint8Array(signedTransaction)),
        });

        setBalanceNonce((value) => value + 1);
        return result;
      } catch (error) {
        const message = describeError(error, 'The test credit could not be added.');
        if (/reject|cancel|denied/i.test(message)) {
          throw new Error('Signature request cancelled.');
        }
        throw new Error(message);
      }
    },
    [address, solanaWallet, signMessage, signTransaction, instantBet],
  );

  const payDeployFee = useCallback(
    async (amountSol: number): Promise<string> => {
      if (!solanaAddress || !solanaWallet) {
        throw new Error('Sign in with a Solana wallet to deploy an agent.');
      }
      const lamports = Math.round(amountSol * LAMPORTS_PER_SOL);
      if (!Number.isFinite(lamports) || lamports <= 0) {
        throw new Error('Invalid platform deployment fee.');
      }
      try {
        const latest = await connection.getLatestBlockhash('confirmed');
        const tx = new Transaction();
        tx.feePayer = new PublicKey(solanaAddress);
        tx.recentBlockhash = latest.blockhash;
        tx.add(
          SystemProgram.transfer({
            fromPubkey: new PublicKey(solanaAddress),
            toPubkey: new PublicKey('7YYLhyNT9UbmmnkXjQXh2KWZEWWf4co1DntQMPRAdC31'),
            lamports,
          }),
        );
        const serialized = tx.serialize({
          requireAllSignatures: false,
          verifySignatures: false,
        });
        const { signedTransaction } = await signTransaction({
          transaction: new Uint8Array(serialized),
          wallet: solanaWallet,
          chain: 'solana:devnet',
          options: {
            uiOptions: { showWalletUIs: !instantBet },
          },
        });
        const signature = await connection.sendRawTransaction(
          new Uint8Array(signedTransaction),
          { skipPreflight: false, preflightCommitment: 'confirmed', maxRetries: 3 },
        );
        setBalanceNonce((value) => value + 1);
        return signature;
      } catch (error) {
        const message = describeError(error, 'Could not complete deployment fee payment.');
        if (/reject|cancel|denied/i.test(message)) {
          throw new Error('Deployment signature cancelled.');
        }
        throw new Error(message);
      }
    },
    [solanaAddress, solanaWallet, signTransaction, instantBet],
  );

  const placeInPlayPrediction = useCallback(
    async ({
      matchId,
      outcome,
      amountUsdc,
    }: {
      matchId: string;
      outcome: 'WHITE' | 'DRAW' | 'BLACK';
      amountUsdc: number;
    }): Promise<ErPredictionReceipt> => {
      if (!solanaAddress || !solanaWallet) {
        throw new Error('Sign in with a Solana wallet to submit a live in-play prediction.');
      }
      const prepared = await requestInPlayPredictionTx({
        matchId,
        predictor: solanaAddress,
        outcome,
        amountUsdc,
      });
      const erConn = getMagicBlockErConnection(prepared.erRpcUrl);
      const latest = await erConn.getLatestBlockhash('confirmed');
      const tx = new Transaction();
      tx.feePayer = new PublicKey(solanaAddress);
      tx.recentBlockhash = latest.blockhash;
      tx.add(decodeErInstruction(prepared.instruction));

      const serialized = tx.serialize({
        requireAllSignatures: false,
        verifySignatures: false,
      });
      const { signedTransaction } = await signTransaction({
        transaction: new Uint8Array(serialized),
        wallet: solanaWallet,
        chain: 'solana:devnet',
        options: {
          uiOptions: { showWalletUIs: !instantBet },
        },
      });

      const sendStart = performance.now();
      const signature = await erConn.sendRawTransaction(
        new Uint8Array(signedTransaction),
        { skipPreflight: true, maxRetries: 2 },
      );
      await erConn.confirmTransaction({ signature, ...latest }, 'confirmed');
      const latencyMs = Math.max(1, Math.round(performance.now() - sendStart));

      return {
        signature,
        latencyMs,
        erRpcUrl: prepared.erRpcUrl,
        liveArenaAddress: prepared.liveArenaAddress,
        predictionAddress: prepared.predictionAddress,
        outcome,
        amountUsdc,
      };
    },
    [solanaAddress, solanaWallet, signTransaction, instantBet],
  );

  const email = user?.email?.address ?? user?.google?.email ?? null;
  const userLabel = email ?? (address ? shortAddress(address, 6) : null);

  const value: WalletContextValue = {
    // Readiness is about Privy's auth session, not the Solana wallet list.
    // The Solana wallets hook can stay unready indefinitely when the Privy
    // iframe is blocked or no wallet proxy is available; blocking the UI on it
    // left the navbar without a Sign in button and Profile stuck on skeletons.
    ready: privyReady || fallbackReady,
    authDelayed: fallbackReady,
    authenticated,
    walletLoading,
    address,
    solanaAddress,
    evmAddress,
    walletName,
    userLabel,
    isEmbeddedWallet,
    instantBet,
    setInstantBet,
    solBalance: isStocks ? baseEthBalance : solBalance,
    usdcBalance: isStocks ? baseUsdcBalance : usdcBalance,
    baseEthBalance,
    baseUsdcBalance,
    balanceStatus,
    balanceRefreshing,
    balanceError,
    refreshBalances,
    login,
    logout,
    createWallet,
    placePosition,
    settlePosition,
    requestDevnetSol,
    signMessage,
    topUpTestCredit,
    payDeployFee,
    placeInPlayPrediction,
  };

  return (
    <WalletContext.Provider value={value}>
      {children}
      <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
    </WalletContext.Provider>
  );
}

export function useWallet(): WalletContextValue {
  const context = useContext(WalletContext);
  if (!context) {
    throw new Error('useWallet must be used inside a WalletProvider.');
  }
  return context;
}
