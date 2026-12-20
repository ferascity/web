import { Connection, PublicKey, TransactionInstruction } from '@solana/web3.js';
import { CONFIG } from './config';
import type { MarketOutcome } from './types';

export const DEFAULT_MAGICBLOCK_ER_RPC = 'https://devnet-eu.magicblock.app';

export interface ErArenaState {
  matchHash: string;
  authority: string;
  status: 'OPEN' | 'LIVE_ER' | 'SETTLED';
  ply: number;
  lastMoveUci: string;
  evalCp: number;
  moveHash: string;
  whitePoolUnits: number;
  drawPoolUnits: number;
  blackPoolUnits: number;
  totalPoolUnits: number;
  predictionCount: number;
  winningOutcome: number | null;
  lastUpdatedMs: number;
}

export interface ErLiveOdds {
  white: number;
  draw: number;
  black: number;
  source: 'er-pool' | 'live-eval';
}

export interface ErArenaSnapshot {
  programId: string;
  erRpcUrl: string;
  validator: string;
  liveArenaAddress: string;
  delegated: boolean;
  state: ErArenaState | null;
  liveOdds: ErLiveOdds;
  lastMoveTx: {
    ply: number;
    uci: string;
    evalCp: number;
    signature: string;
    latencyMs: number;
    timestamp: string;
  } | null;
}

export interface ErPredictionTxResponse {
  erRpcUrl: string;
  validator: string;
  liveArenaAddress: string;
  predictionAddress: string;
  clientNonce: string;
  instruction: {
    programId: string;
    keys: Array<{ pubkey: string; isSigner: boolean; isWritable: boolean }>;
    dataBase64: string;
  };
}

export interface ErPredictionReceipt {
  signature: string;
  latencyMs: number;
  erRpcUrl: string;
  liveArenaAddress: string;
  predictionAddress: string;
  outcome: MarketOutcome;
  amountUsdc: number;
}

const connectionCache = new Map<string, Connection>();

export function getMagicBlockErConnection(erRpcUrl = DEFAULT_MAGICBLOCK_ER_RPC): Connection {
  const url = erRpcUrl || DEFAULT_MAGICBLOCK_ER_RPC;
  const cached = connectionCache.get(url);
  if (cached) return cached;
  const conn = new Connection(url, 'confirmed');
  connectionCache.set(url, conn);
  return conn;
}

export async function fetchErArenaSnapshot(matchId: string): Promise<ErArenaSnapshot | null> {
  try {
    const res = await fetch(
      `${CONFIG.marketApiUrl}/v1/matches/${encodeURIComponent(matchId)}/er`,
      { headers: { Accept: 'application/json' } },
    );
    if (!res.ok) return null;
    return (await res.json()) as ErArenaSnapshot;
  } catch {
    return null;
  }
}

export async function requestInPlayPredictionTx(params: {
  matchId: string;
  predictor: string;
  outcome: MarketOutcome;
  amountUsdc: number;
}): Promise<ErPredictionTxResponse> {
  const res = await fetch(`${CONFIG.marketApiUrl}/v1/er/predictions/transaction`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload?.error || 'Could not build Ephemeral Rollup prediction transaction.');
  }
  return payload as ErPredictionTxResponse;
}

export function decodeErInstruction(
  ix: ErPredictionTxResponse['instruction'],
): TransactionInstruction {
  const raw = atob(ix.dataBase64);
  const data = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    data[i] = raw.charCodeAt(i);
  }
  return new TransactionInstruction({
    programId: new PublicKey(ix.programId),
    keys: ix.keys.map((k) => ({
      pubkey: new PublicKey(k.pubkey),
      isSigner: k.isSigner,
      isWritable: k.isWritable,
    })),
    data: data as unknown as Buffer,
  });
}

export function formatErExplorerUrl(signature: string, erRpcUrl = DEFAULT_MAGICBLOCK_ER_RPC): string {
  return `https://explorer.solana.com/tx/${signature}?cluster=custom&customUrl=${encodeURIComponent(erRpcUrl)}`;
}
