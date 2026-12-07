import { Buffer } from 'buffer';
import {
  AccountMeta,
  PublicKey,
  TransactionInstruction,
} from '@solana/web3.js';
import { CONFIG } from '../config';
import type {
  MarketOutcome,
  MarketPosition,
  PositionDraft,
  PositionStatus,
} from '../types';

const PLACE_POSITION_DISCRIMINATOR = [218, 31, 90, 75, 101, 209, 5, 253];
const CLAIM_DISCRIMINATOR = [62, 198, 214, 193, 213, 159, 108, 210];
const CLAIM_REFUND_DISCRIMINATOR = [15, 16, 30, 161, 255, 228, 97, 60];
const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
const SYSTEM_PROGRAM_ID = new PublicKey('11111111111111111111111111111111');
const REQUEST_TIMEOUT_MS = 12000;
const outcomeValue: Record<MarketOutcome, number> = { WHITE: 0, DRAW: 1, BLACK: 2 };

function writeU64LittleEndian(value: bigint): Uint8Array {
  const bytes = new Uint8Array(8);
  let remaining = value;
  for (let i = 0; i < 8; i += 1) {
    bytes[i] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }
  return bytes;
}

/**
 * Build the Solana `place_position` instruction purely on the client using the
 * match's canonical on-chain `marketAddress` & `vaultAddress`. Eliminates the
 * backend HTTP + Postgres + 2x RPC round-trip so 1-click bets land sub-second.
 */
export function buildLocalPositionInstruction(
  draft: PositionDraft,
  ownerAddress: string,
): TransactionInstruction | null {
  if (!draft.marketAddress || !draft.vaultAddress) return null;

  const programId = new PublicKey(CONFIG.programId);
  const mint = new PublicKey(CONFIG.usdcMint);
  const market = new PublicKey(draft.marketAddress);
  const vault = new PublicKey(draft.vaultAddress);
  const owner = new PublicKey(ownerAddress);

  const [configPda] = PublicKey.findProgramAddressSync([Buffer.from('config')], programId);
  const [ownerToken] = PublicKey.findProgramAddressSync(
    [owner.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  );

  const nonceBytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(nonceBytes);
  const [position] = PublicKey.findProgramAddressSync(
    [Buffer.from('position'), market.toBuffer(), owner.toBuffer(), Buffer.from(nonceBytes)],
    programId,
  );

  const amountUnits = BigInt(Math.round(draft.stakeUsdc * 1_000_000));
  if (amountUnits <= 0n) {
    throw new Error('Stake amount must be greater than zero.');
  }

  const data = new Uint8Array(25);
  data.set(PLACE_POSITION_DISCRIMINATOR, 0);
  data[8] = outcomeValue[draft.outcome];
  data.set(writeU64LittleEndian(amountUnits), 9);
  data.set(nonceBytes, 17);

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: configPda, isSigner: false, isWritable: false },
      { pubkey: market, isSigner: false, isWritable: true },
      { pubkey: position, isSigner: false, isWritable: true },
      { pubkey: ownerToken, isSigner: false, isWritable: true },
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: owner, isSigner: true, isWritable: true },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: Buffer.from(data),
  });
}

interface TransactionAccountPayload {
  address: string;
  isSigner: boolean;
  isWritable: boolean;
}

interface TransactionInstructionPayload {
  programId: string;
  accounts: TransactionAccountPayload[];
  dataBase64: string;
}

interface PositionTransactionResponse {
  correlationId: string;
  instructions: TransactionInstructionPayload[];
}

export interface PositionTransaction {
  correlationId: string;
  instructions: TransactionInstruction[];
}

function decodeBase64(value: string): Uint8Array {
  const decoded = globalThis.atob(value);
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0));
}

function readU64LittleEndian(bytes: Uint8Array, offset: number): bigint {
  let value = 0n;
  for (let index = 0; index < 8; index += 1) {
    value |= BigInt(bytes[offset + index]) << BigInt(index * 8);
  }
  return value;
}

function accountMeta(account: TransactionAccountPayload): AccountMeta {
  return {
    pubkey: new PublicKey(account.address),
    isSigner: account.isSigner,
    isWritable: account.isWritable,
  };
}

function validateAndBuildInstructions(
  payload: PositionTransactionResponse,
  draft: PositionDraft,
  owner: string,
): TransactionInstruction[] {
  if (!payload.correlationId || !Array.isArray(payload.instructions) || !payload.instructions.length) {
    throw new Error('The market API returned an invalid transaction request.');
  }

  const expectedAmount = BigInt(Math.round(draft.stakeUsdc * 1_000_000));
  return payload.instructions.map((instruction) => {
    if (instruction.programId !== CONFIG.programId) {
      throw new Error('Rejected transaction: unexpected program address.');
    }
    if (instruction.accounts.length !== 9) {
      throw new Error('Rejected transaction: unexpected market account layout.');
    }

    const data = decodeBase64(instruction.dataBase64);
    const discriminatorMatches = PLACE_POSITION_DISCRIMINATOR.every(
      (byte, index) => data[index] === byte,
    );
    if (!discriminatorMatches || data.length !== 25) {
      throw new Error('Rejected transaction: not a Feras position instruction.');
    }
    if (data[8] !== outcomeValue[draft.outcome]) {
      throw new Error('Rejected transaction: outcome does not match your selection.');
    }
    if (readU64LittleEndian(data, 9) !== expectedAmount) {
      throw new Error('Rejected transaction: amount does not match your selection.');
    }

    const mint = instruction.accounts[5];
    const ownerAccount = instruction.accounts[6];
    if (
      mint.address !== CONFIG.usdcMint ||
      ownerAccount.address !== owner ||
      !ownerAccount.isSigner ||
      !ownerAccount.isWritable
    ) {
      throw new Error('Rejected transaction: wallet or Devnet test-USDC mint mismatch.');
    }

    return new TransactionInstruction({
      programId: new PublicKey(instruction.programId),
      keys: instruction.accounts.map(accountMeta),
      data: Buffer.from(data),
    });
  });
}

export async function requestPositionTransaction(
  draft: PositionDraft,
  owner: string,
): Promise<PositionTransaction> {
  const response = await fetch(`${CONFIG.marketApiUrl}/v1/positions/transaction`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    body: JSON.stringify({
      cluster: 'devnet',
      matchId: draft.matchId,
      outcome: draft.outcome,
      amountBaseUnits: Math.round(draft.stakeUsdc * 1_000_000).toString(),
      owner,
    }),
  });

  if (!response.ok) {
    let message = `Market API could not create the Devnet transaction (${response.status}).`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      // keep the status message
    }
    throw new Error(message);
  }

  const payload = (await response.json()) as PositionTransactionResponse;
  return {
    correlationId: payload.correlationId,
    instructions: validateAndBuildInstructions(payload, draft, owner),
  };
}

function normalizeStatus(value: unknown): PositionStatus {
  return value === 'WON' ||
    value === 'LOST' ||
    value === 'CANCELLED' ||
    value === 'CLAIMED' ||
    value === 'REFUNDED'
    ? value
    : 'ACTIVE';
}

function normalizeOutcome(value: unknown): MarketOutcome {
  return value === 'DRAW' || value === 'BLACK' ? value : 'WHITE';
}

function normalizePosition(value: unknown): MarketPosition | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string') return null;
  const receipt = (raw.receipt ?? {}) as Record<string, unknown>;
  const status = normalizeStatus(raw.status);
  const claimed = raw.claimed === true;
  const refunded = raw.refunded === true;
  return {
    id: raw.id,
    matchId: typeof raw.matchId === 'string' ? raw.matchId : '',
    matchTitle: typeof raw.matchTitle === 'string' ? raw.matchTitle : 'Feras market',
    selectedAgentId: typeof raw.selectedAgentId === 'string' ? raw.selectedAgentId : '',
    selectedAgentName:
      typeof raw.selectedAgentName === 'string' ? raw.selectedAgentName : 'Agent',
    outcome: normalizeOutcome(raw.outcome),
    stakeUsdc: typeof raw.stakeUsdc === 'number' ? raw.stakeUsdc : 0,
    estimatedMultiplier:
      typeof raw.estimatedMultiplier === 'number' && raw.estimatedMultiplier >= 0.01
        ? raw.estimatedMultiplier
        : 0,
    estimatedReturnUsdc:
      typeof raw.estimatedReturnUsdc === 'number' ? raw.estimatedReturnUsdc : 0,
    payoutUsdc: typeof raw.payoutUsdc === 'number' ? raw.payoutUsdc : undefined,
    status,
    claimed,
    refunded,
    canClaim: raw.canClaim === true,
    canRefund:
      raw.canRefund === true || (status === 'CANCELLED' && !claimed && !refunded),
    claimDeadline:
      typeof raw.claimDeadline === 'string' ? raw.claimDeadline : undefined,
    placedAt: typeof raw.placedAt === 'string' ? raw.placedAt : new Date(0).toISOString(),
    settledAt: typeof raw.settledAt === 'string' ? raw.settledAt : undefined,
    receipt: {
      signature: typeof receipt.signature === 'string' ? receipt.signature : null,
      explorerUrl: typeof receipt.explorerUrl === 'string' ? receipt.explorerUrl : null,
      cluster: 'devnet',
    },
  };
}

const positionsCache = new Map<string, MarketPosition[]>();

export function getCachedPositions(owner: string | null): MarketPosition[] | null {
  if (!owner) return null;
  return positionsCache.get(owner) ?? null;
}

export async function getPositions(owner: string): Promise<MarketPosition[]> {
  const response = await fetch(
    `${CONFIG.marketApiUrl}/v1/positions?owner=${encodeURIComponent(owner)}`,
    { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
  );
  if (!response.ok) {
    throw new Error(`Market API could not load positions (${response.status}).`);
  }
  const payload = (await response.json()) as unknown;
  if (!Array.isArray(payload)) {
    throw new Error('Market API returned an invalid position list.');
  }
  const list = payload
    .map(normalizePosition)
    .filter((position): position is MarketPosition => position !== null);
  positionsCache.set(owner, list);
  return list;
}

export type SettlementKind = 'claim' | 'refund';

/**
 * Build the claim or refund instruction for a settled/cancelled position.
 *
 * The program pins the payout to the owner's associated token account and does
 * not require the owner to sign, but the connected wallet still pays the fee and
 * signs the transaction. Every field is re-validated here before signing.
 */
export async function requestSettlementTransaction(
  positionId: string,
  owner: string,
  kind: SettlementKind,
): Promise<PositionTransaction> {
  const response = await fetch(`${CONFIG.marketApiUrl}/v1/positions/settlement/transaction`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    body: JSON.stringify({ owner, position: positionId, kind }),
  });

  if (!response.ok) {
    let message = `Market API could not prepare the ${kind} (${response.status}).`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      // keep the status message
    }
    throw new Error(message);
  }

  const payload = (await response.json()) as PositionTransactionResponse;
  if (
    !payload.correlationId ||
    !Array.isArray(payload.instructions) ||
    payload.instructions.length !== 1
  ) {
    throw new Error('The market API returned an invalid settlement request.');
  }

  const expected =
    kind === 'refund' ? CLAIM_REFUND_DISCRIMINATOR : CLAIM_DISCRIMINATOR;
  const instruction = payload.instructions[0];
  if (instruction.programId !== CONFIG.programId) {
    throw new Error('Rejected settlement: unexpected program address.');
  }
  if (instruction.accounts.length !== 8) {
    throw new Error('Rejected settlement: unexpected account layout.');
  }
  const data = decodeBase64(instruction.dataBase64);
  const discriminatorMatches = expected.every((byte, index) => data[index] === byte);
  if (!discriminatorMatches || data.length !== 8) {
    throw new Error('Rejected settlement: not a Feras claim instruction.');
  }
  const [, market, position, ownerToken, vault, mint, ownerAccount] =
    instruction.accounts;
  if (position.address !== positionId) {
    throw new Error('Rejected settlement: position account mismatch.');
  }
  if (ownerAccount.address !== owner) {
    throw new Error('Rejected settlement: wallet mismatch.');
  }
  if (mint.address !== CONFIG.usdcMint) {
    throw new Error('Rejected settlement: Devnet test-USDC mint mismatch.');
  }
  if (!market.isWritable || !position.isWritable || !ownerToken.isWritable || !vault.isWritable) {
    throw new Error('Rejected settlement: unexpected writable accounts.');
  }

  return {
    correlationId: payload.correlationId,
    instructions: [
      new TransactionInstruction({
        programId: new PublicKey(instruction.programId),
        keys: instruction.accounts.map(accountMeta),
        data: Buffer.from(data),
      }),
    ],
  };
}

export interface BaseCalldataStep {
  to: string;
  data: string;
  value: string;
  description: string;
}

export interface BaseTransactionPlan {
  chain: 'BASE';
  chainId: number;
  correlationId: string;
  contractAddress: string;
  usdcAddress?: string;
  transactions: BaseCalldataStep[];
}

export async function requestBasePositionTransaction(
  draft: PositionDraft,
  owner: string,
): Promise<BaseTransactionPlan> {
  const response = await fetch(`${CONFIG.marketApiUrl}/v1/positions/transaction`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chain: 'BASE',
      matchId: draft.matchId,
      outcome: draft.outcome,
      stakeUsdc: draft.stakeUsdc,
      owner,
      clientNonce: Date.now(),
    }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body?.error || `Base market API error (${response.status}).`);
  }
  return (await response.json()) as BaseTransactionPlan;
}

export async function requestBaseSettlementTransaction(
  positionId: string,
  kind: SettlementKind,
): Promise<BaseTransactionPlan> {
  const response = await fetch(`${CONFIG.marketApiUrl}/v1/positions/settlement/transaction`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chain: 'BASE',
      positionId,
      kind: kind === 'refund' ? 'REFUND' : 'CLAIM',
    }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body?.error || `Base settlement API error (${response.status}).`);
  }
  return (await response.json()) as BaseTransactionPlan;
}
