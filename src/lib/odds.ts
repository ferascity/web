import type { MarketOutcome, Match, PoolBreakdown } from './types';

export const DEFAULT_FEE_BPS = 200; // 2% protocol fee

export interface OutcomeOddsSnapshot {
  outcome: MarketOutcome;
  sideUsdc: number;
  totalUsdc: number;
  currentMultiplier: number | null;
  poolSharePct: number | null;
  fairPct: number;
  fairMultiplier: number;
  hasPoolLiquidity: boolean;
}

export interface ParimutuelQuote {
  stakeUsdc: number;
  feePct: number;
  currentMultiplier: number | null;
  projectedMultiplier: number;
  estimatedReturnUsdc: number;
  estimatedProfitUsdc: number;
  projectedPoolUsdc: number;
  projectedSharePct: number;
  isOpeningPool: boolean;
  isUnbackedSide: boolean;
}

/**
 * Resolve per-side pool liquidity in USDC, falling back to reconstructing side
 * pools from total volume and parimutuel multipliers if `poolBreakdown` was not
 * yet returned by an older server snapshot.
 */
export function getPoolBreakdown(match: Match): PoolBreakdown {
  if (match.poolBreakdown && Number.isFinite(match.poolBreakdown.totalUsdc)) {
    return match.poolBreakdown;
  }
  const totalUsdc = Number.isFinite(match.poolVolumeUsdc) ? Math.max(0, match.poolVolumeUsdc) : 0;
  const feeBps = DEFAULT_FEE_BPS;
  const net = totalUsdc * (1 - feeBps / 10_000);
  const infer = (mult: number) =>
    totalUsdc > 0 && Number.isFinite(mult) && mult > 0
      ? Number(Math.min(totalUsdc, net / mult).toFixed(2))
      : 0;

  return {
    whiteUsdc: infer(match.marketEstimates.whiteMultiplier),
    drawUsdc: infer(match.marketEstimates.drawMultiplier),
    blackUsdc: infer(match.marketEstimates.blackMultiplier),
    totalUsdc,
    feeBps,
  };
}

/**
 * Chess Elo-based fair win/draw/loss probabilities (White gets a modest +35 Elo
 * first-move advantage). Used as pre-match reference odds before bets fill a
 * parimutuel pool.
 */
export function computeEloFairProbabilities(
  whiteEloRaw: number,
  blackEloRaw: number,
): Record<MarketOutcome, number> {
  const whiteElo = whiteEloRaw > 400 ? whiteEloRaw : 1500;
  const blackElo = blackEloRaw > 400 ? blackEloRaw : 1500;
  const diff = whiteElo + 35 - blackElo;
  const expectedWhite = 1 / (1 + Math.pow(10, -diff / 400));

  // Draw probability peaks around ~16% for evenly matched engines and narrows with Elo gap.
  const drawProb = Math.max(0.06, Math.min(0.18, 0.16 * Math.exp(-Math.abs(diff) / 450)));
  const whiteProb = Math.max(0.05, Math.min(0.9, expectedWhite - drawProb / 2));
  const blackProb = Math.max(0.05, 1 - whiteProb - drawProb);
  const sum = whiteProb + drawProb + blackProb;

  return {
    WHITE: whiteProb / sum,
    DRAW: drawProb / sum,
    BLACK: blackProb / sum,
  };
}

export function sidePoolUsdc(pool: PoolBreakdown, outcome: MarketOutcome): number {
  if (outcome === 'WHITE') return pool.whiteUsdc;
  if (outcome === 'BLACK') return pool.blackUsdc;
  return pool.drawUsdc;
}

export function getOutcomeOdds(match: Match, outcome: MarketOutcome): OutcomeOddsSnapshot {
  const pool = getPoolBreakdown(match);
  const sideUsdc = sidePoolUsdc(pool, outcome);
  const netFactor = 1 - (pool.feeBps || DEFAULT_FEE_BPS) / 10_000;
  const hasPoolLiquidity = pool.totalUsdc > 0;
  const currentMultiplier =
    hasPoolLiquidity && sideUsdc > 0
      ? Number(((pool.totalUsdc * netFactor) / sideUsdc).toFixed(2))
      : null;
  const poolSharePct =
    hasPoolLiquidity ? Number(((sideUsdc / pool.totalUsdc) * 100).toFixed(1)) : null;

  const fairProbs = computeEloFairProbabilities(
    match.whiteAgent.stats.elo,
    match.blackAgent.stats.elo,
  );
  const fairProb = fairProbs[outcome];
  const fairMultiplier = Number((netFactor / fairProb).toFixed(2));

  return {
    outcome,
    sideUsdc,
    totalUsdc: pool.totalUsdc,
    currentMultiplier,
    poolSharePct,
    fairPct: Number((fairProb * 100).toFixed(0)),
    fairMultiplier,
    hasPoolLiquidity,
  };
}

/**
 * Compute exact parimutuel payout and multiplier impact for a prospective stake
 * of `stakeUsdc` on `outcome`, including the user's own stake entering the pool.
 */
export function quoteParimutuelBet(
  match: Match,
  outcome: MarketOutcome,
  stakeUsdc: number,
): ParimutuelQuote {
  const pool = getPoolBreakdown(match);
  const feeBps = pool.feeBps || DEFAULT_FEE_BPS;
  const netFactor = 1 - feeBps / 10_000;
  const sideBefore = sidePoolUsdc(pool, outcome);
  const totalBefore = pool.totalUsdc;
  const safeStake = Number.isFinite(stakeUsdc) && stakeUsdc > 0 ? stakeUsdc : 0;

  const currentMultiplier =
    totalBefore > 0 && sideBefore > 0
      ? Number(((totalBefore * netFactor) / sideBefore).toFixed(2))
      : null;

  const projectedPoolUsdc = totalBefore + safeStake;
  const projectedSideUsdc = sideBefore + safeStake;

  const projectedMultiplier =
    projectedSideUsdc > 0 && projectedPoolUsdc > 0
      ? Number(((projectedPoolUsdc * netFactor) / projectedSideUsdc).toFixed(2))
      : 0;

  const estimatedReturnUsdc =
    safeStake > 0 ? Number((safeStake * projectedMultiplier).toFixed(2)) : 0;
  const estimatedProfitUsdc =
    safeStake > 0 ? Number((estimatedReturnUsdc - safeStake).toFixed(2)) : 0;
  const projectedSharePct =
    projectedPoolUsdc > 0
      ? Number(((projectedSideUsdc / projectedPoolUsdc) * 100).toFixed(1))
      : 0;

  return {
    stakeUsdc: safeStake,
    feePct: Number((feeBps / 100).toFixed(2)),
    currentMultiplier,
    projectedMultiplier,
    estimatedReturnUsdc,
    estimatedProfitUsdc,
    projectedPoolUsdc: Number(projectedPoolUsdc.toFixed(2)),
    projectedSharePct,
    isOpeningPool: totalBefore <= 0,
    isUnbackedSide: totalBefore > 0 && sideBefore <= 0,
  };
}
