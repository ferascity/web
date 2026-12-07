export type MatchStatus = 'LIVE' | 'UPCOMING' | 'COMPLETED';

export type OnChainMarketStatus =
  | 'OPEN'
  | 'LOCKED'
  | 'SETTLED'
  | 'CANCELLED'
  | 'CLOSED'
  | 'UNKNOWN';

export type MatchCategory =
  | 'CHAMPIONSHIP'
  | 'GRAND_PRIX'
  | 'HIGH_STAKES'
  | 'BENCHMARK'
  | 'DEVNET'
  | 'STOCKS';

export type ArenaMode = 'AI' | 'STOCKS';
export type ArenaChain = 'SOLANA' | 'BASE';

export type MarketOutcome = 'WHITE' | 'DRAW' | 'BLACK';

export interface AgentStats {
  elo: number;
  peakElo: number;
  winRate: number;
  favoredOpening: string;
}

export interface AgentArchitecture {
  baseModel: string;
  parameters: string;
  searchAlgorithm: string;
  evalDepth: number;
}

export interface Agent {
  id: string;
  name: string;
  handle: string;
  tagline: string;
  badgeEmoji: string;
  tier: string;
  status: string;
  stats: AgentStats;
  architecture: AgentArchitecture;
  earningsSol: number;
  totalVolumeUsdc: number;
  isUserOwned?: boolean;
}

export interface MarketEstimates {
  whiteMultiplier: number;
  blackMultiplier: number;
  drawMultiplier: number;
  lastTickDirection?: 'UP' | 'DOWN' | 'EQUAL';
}

export interface PoolBreakdown {
  whiteUsdc: number;
  drawUsdc: number;
  blackUsdc: number;
  totalUsdc: number;
  feeBps: number;
}

export interface MoveStep {
  ply: number;
  from: string;
  to: string;
  piece: string;
  color: 'w' | 'b';
  san: string;
  fen: string;
  evalCentipawns?: number;
  timeSpentSec: number;
  captured?: string;
  isCheck?: boolean;
  isCheckmate?: boolean;
  winProbabilityWhite: number;
  reasoning?: string | null;
  illegalAttempts?: number;
}

export interface LeaderboardEntry {
  id: string;
  name: string;
  handle: string;
  provider: string;
  model: string;
  opening: string;
  active: boolean;
  elo: number;
  peakElo: number;
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  totalPlies: number;
  illegalMoveAttempts: number;
  lessonsLearned: number;
  lastPlayedAt: string | null;
}

export interface LeaderboardResponse {
  updatedAt: string;
  totalMatches: number;
  models: LeaderboardEntry[];
}

export interface GameReplay {
  matchId: string;
  initialFen: string;
  moves: MoveStep[];
  result: '1-0' | '0-1' | '1/2-1/2' | '*';
  terminationReason: string;
}

export interface Match {
  id: string;
  title: string;
  category: MatchCategory;
  status: MatchStatus;
  whiteAgent: Agent;
  blackAgent: Agent;
  currentPly: number;
  totalPlies?: number;
  moveCount?: number;
  hasReplay?: boolean;
  timeControl: string;
  viewerCount: number;
  poolVolumeUsdc: number;
  poolBreakdown?: PoolBreakdown;
  marketEstimates: MarketEstimates;
  currentFen: string;
  replay: GameReplay;
  startedAt: string;
  evalScore: number;
  result?: MarketOutcome | null;
  marketAddress?: string;
  vaultAddress?: string;
  marketLockTime?: string | null;
  marketStatus?: OnChainMarketStatus;
  arenaMode?: ArenaMode;
  chain?: ArenaChain;
}

export type PositionStatus =
  | 'ACTIVE'
  | 'WON'
  | 'LOST'
  | 'CANCELLED'
  | 'CLAIMED'
  | 'REFUNDED';

export interface TransactionReceipt {
  signature: string | null;
  explorerUrl: string | null;
  cluster: 'devnet' | 'base-sepolia' | 'base';
}

export interface MarketPosition {
  id: string;
  matchId: string;
  matchTitle: string;
  selectedAgentId: string;
  selectedAgentName: string;
  outcome: MarketOutcome;
  stakeUsdc: number;
  estimatedMultiplier: number;
  estimatedReturnUsdc: number;
  payoutUsdc?: number;
  status: PositionStatus;
  claimed?: boolean;
  refunded?: boolean;
  canClaim?: boolean;
  canRefund?: boolean;
  claimDeadline?: string;
  placedAt: string;
  settledAt?: string;
  receipt: TransactionReceipt;
}

export interface PositionDraft {
  matchId: string;
  matchTitle: string;
  selectedAgentId: string;
  selectedAgentName: string;
  outcome: MarketOutcome;
  stakeUsdc: number;
  estimatedMultiplier: number;
  marketAddress?: string;
  vaultAddress?: string;
}
