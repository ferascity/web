import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AgentRow } from '../components/AgentRow';
import { ChessBoard } from '../components/ChessBoard';
import { Icon } from '../components/Icon';
import { StatusBadge } from '../components/MatchCard';
import {
  formatEval,
  formatMultiplier,
  formatNumber,
  formatUsdc,
} from '../lib/format';
import { getBetaStatus, type BetaStatus } from '../lib/api/beta';
import {
  fetchErArenaSnapshot,
  formatErExplorerUrl,
  type ErArenaSnapshot,
  type ErPredictionReceipt,
} from '../lib/magicblock';
import {
  invalidateMarketCache,
  loadMatch,
  loadMatchReplay,
  subscribeMatchEvents,
} from '../lib/api/matches';
import {
  getCachedPositions,
  getPositions,
  type SettlementKind,
} from '../lib/api/positions';
import { useArenaMode } from '../lib/arenaMode';
import { useMatches } from '../lib/hooks/useMatches';
import {
  getOutcomeOdds,
  getPoolBreakdown,
  quoteParimutuelBet,
} from '../lib/odds';
import { useWallet } from '../lib/wallet';
import type {
  MarketOutcome,
  MarketPosition,
  Match,
  MoveStep,
  PositionDraft,
  TransactionReceipt,
} from '../lib/types';

const QUICK_AMOUNTS = [1, 5, 10, 25];

function outcomeLabel(outcome: MarketOutcome): string {
  if (outcome === 'WHITE') return 'White';
  if (outcome === 'BLACK') return 'Black';
  return 'Draw';
}

function outcomeShortName(match: Match, outcome: MarketOutcome): string {
  if (outcome === 'WHITE') return match.whiteAgent.name.split(' ').slice(0, 2).join(' ');
  if (outcome === 'BLACK') return match.blackAgent.name.split(' ').slice(0, 2).join(' ');
  return 'Draw';
}

function formatMoveLabel(step: MoveStep | null): string {
  if (!step) return '';
  const moveNum = Math.ceil(step.ply / 2);
  return step.color === 'w' ? `${moveNum}. ${step.san}` : `${moveNum}… ${step.san}`;
}

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins >= 60) {
    const hours = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hours}h ${remMins}m`;
  }
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${secs}s`;
}

function mergeMoves(existing: MoveStep[], incoming: MoveStep[]): MoveStep[] {
  if (incoming.length === 0) return existing;
  const byPly = new Map<number, MoveStep>();
  for (const step of existing) byPly.set(step.ply, step);
  for (const step of incoming) byPly.set(step.ply, step);
  return [...byPly.values()].sort((a, b) => a.ply - b.ply);
}

export function Arena() {
  const { isStocks, chainLabel } = useArenaMode();
  const { matches, loading, error: apiError, reload } = useMatches(undefined, 24);
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    authenticated,
    address,
    solanaAddress,
    usdcBalance,
    solBalance,
    baseUsdcBalance,
    balanceStatus,
    isEmbeddedWallet,
    instantBet,
    setInstantBet,
    login,
    placePosition,
    placeInPlayPrediction,
    settlePosition,
    topUpTestCredit,
  } = useWallet();

  const requestedId = searchParams.get('match');
  const [deepLinkedMatch, setDeepLinkedMatch] = useState<Match | null>(null);
  const [liveSnapshot, setLiveSnapshot] = useState<Match | null>(null);

  useEffect(() => {
    if (!requestedId || loading) {
      setDeepLinkedMatch(null);
      return;
    }
    if (matches.some((item) => item.id === requestedId)) {
      setDeepLinkedMatch(null);
      return;
    }
    let cancelled = false;
    loadMatch(requestedId)
      .then((result) => {
        if (!cancelled) setDeepLinkedMatch(result);
      })
      .catch(() => {
        if (!cancelled) setDeepLinkedMatch(null);
      });
    return () => {
      cancelled = true;
    };
  }, [requestedId, loading, matches]);

  const baseMatch =
    matches.find((item) => item.id === requestedId) ??
    deepLinkedMatch ??
    matches[0] ??
    null;

  const match: Match | null =
    baseMatch && liveSnapshot && liveSnapshot.id === baseMatch.id
      ? {
          ...baseMatch,
          ...liveSnapshot,
          currentPly: Math.max(baseMatch.currentPly, liveSnapshot.currentPly),
        }
      : baseMatch;

  const [replayMoves, setReplayMoves] = useState<MoveStep[]>([]);
  const [replayStatus, setReplayStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>(
    'idle',
  );
  const moves = replayMoves;

  const [ply, setPly] = useState(0);
  const [playing, setPlaying] = useState(false);
  const followLiveRef = useRef(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [outcome, setOutcome] = useState<MarketOutcome>('WHITE');
  const [erSnapshot, setErSnapshot] = useState<ErArenaSnapshot | null>(null);
  const [erOutcome, setErOutcome] = useState<MarketOutcome>('WHITE');
  const [erPending, setErPending] = useState(false);
  const [erError, setErError] = useState<string | null>(null);
  const [erReceipt, setErReceipt] = useState<ErPredictionReceipt | null>(null);
  const [amount, setAmount] = useState('5');
  const [pending, setPending] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'topup' | 'position'>('idle');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<TransactionReceipt | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [betaStatus, setBetaStatus] = useState<BetaStatus | null>(null);
  const [betaLoading, setBetaLoading] = useState(false);
  const [ownerPositions, setOwnerPositions] = useState<MarketPosition[]>(
    () => getCachedPositions(address) ?? [],
  );
  const [positionsNonce, setPositionsNonce] = useState(0);
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const [settleFeedback, setSettleFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!authenticated || !solanaAddress || isStocks) {
      setBetaStatus(null);
      setBetaLoading(false);
      return;
    }
    let cancelled = false;
    setBetaLoading(true);
    getBetaStatus(solanaAddress)
      .then((next) => {
        if (!cancelled) setBetaStatus(next);
      })
      .catch(() => {
        if (!cancelled) setBetaStatus(null);
      })
      .finally(() => {
        if (!cancelled) setBetaLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authenticated, solanaAddress, isStocks]);

  useEffect(() => {
    if (!mobileSheetOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileSheetOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mobileSheetOpen]);

  const matchId = baseMatch?.id ?? null;
  const matchStatus = match?.status ?? null;
  const moveCount = moves.length;

  useEffect(() => {
    if (!authenticated || !address) {
      setOwnerPositions([]);
      return;
    }
    let cancelled = false;
    getPositions(address)
      .then((list) => {
        if (!cancelled) setOwnerPositions(list);
      })
      .catch(() => {
        // Keep last cached positions on transient RPC hiccups.
      });
    return () => {
      cancelled = true;
    };
  }, [authenticated, address, matchId, positionsNonce]);

  // Poll fresh on-chain pool volume & parimutuel odds every 6s while a market is open or live.
  useEffect(() => {
    if (!matchId || match?.status === 'COMPLETED' || match?.marketStatus === 'CANCELLED') return;
    let cancelled = false;
    const marketAddr = match?.marketAddress;
    const poll = window.setInterval(() => {
      invalidateMarketCache(marketAddr);
      loadMatch(matchId)
        .then((fresh) => {
          if (!cancelled && fresh) setLiveSnapshot(fresh);
        })
        .catch(() => {});
    }, 6_000);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
    };
  }, [matchId, match?.status, match?.marketStatus, match?.marketAddress]);

  // Poll MagicBlock Ephemeral Rollup live move stream & dynamic in-play prediction state.
  useEffect(() => {
    if (!matchId || isStocks) {
      setErSnapshot(null);
      return;
    }
    let cancelled = false;
    const pollEr = () => {
      fetchErArenaSnapshot(matchId)
        .then((snap) => {
          if (!cancelled && snap) setErSnapshot(snap);
        })
        .catch(() => {});
    };
    pollEr();
    const intervalMs = match?.status === 'LIVE' ? 2500 : 12000;
    const timer = window.setInterval(pollEr, intervalMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [matchId, match?.status, isStocks]);

  // Reset board & bet form state only when switching to a different match.
  useEffect(() => {
    setLiveSnapshot(null);
    setReplayMoves([]);
    setPly(0);
    setPlaying(false);
    followLiveRef.current = true;
    setOutcome('WHITE');
    setSubmitError(null);
    setReceipt(null);

    if (!matchId) {
      setReplayStatus('idle');
      return;
    }

    let cancelled = false;
    setReplayStatus('loading');

    loadMatchReplay(matchId)
      .then((replay) => {
        if (cancelled) return;
        setReplayMoves(replay.moves);
        setPly(replay.moves.length);
        setReplayStatus('ready');
      })
      .catch(() => {
        if (cancelled) return;
        setReplayStatus('error');
      });

    return () => {
      cancelled = true;
    };
  }, [matchId]);

  // Keep the board at the latest move as live moves arrive unless the user
  // scrubbed backward to inspect an earlier position.
  useEffect(() => {
    if (followLiveRef.current && !playing) {
      setPly(moveCount);
    }
  }, [moveCount, playing]);

  // Subscribe to real-time SSE move/completion events + periodic match sync
  // while the selected match is UPCOMING or LIVE.
  useEffect(() => {
    if (!matchId || matchStatus === 'COMPLETED') return;

    let cancelled = false;
    const unsubscribe = subscribeMatchEvents(matchId, {
      after: 0,
      onMove: ({ step }) => {
        if (cancelled) return;
        setReplayMoves((prev) => mergeMoves(prev, [step]));
        setReplayStatus('ready');
        setLiveSnapshot((prev) => {
          const base = prev && prev.id === matchId ? prev : baseMatch;
          if (!base) return prev;
          return {
            ...base,
            status: 'LIVE',
            currentPly: Math.max(base.currentPly, step.ply),
            moveCount: Math.max(base.moveCount ?? 0, step.ply),
            currentFen: step.fen,
            evalScore:
              step.evalCentipawns != null
                ? step.evalCentipawns / 100
                : base.evalScore,
            hasReplay: true,
          };
        });
      },
      onCompleted: ({ result }) => {
        if (cancelled) return;
        setLiveSnapshot((prev) => {
          const base = prev && prev.id === matchId ? prev : baseMatch;
          if (!base) return prev;
          return {
            ...base,
            status: 'COMPLETED',
            result: result ?? base.result,
          };
        });
        reload();
      },
    });

    const syncActiveMatch = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      loadMatch(matchId)
        .then((fresh) => {
          if (cancelled || !fresh) return;
          setLiveSnapshot(fresh);
          if (fresh.replay.moves.length > 0) {
            setReplayMoves((prev) => mergeMoves(prev, fresh.replay.moves));
            setReplayStatus('ready');
          }
        })
        .catch(() => {
          // Keep existing state on transient network hiccups.
        });
    };

    const pollTimer = window.setInterval(syncActiveMatch, 4_000);

    return () => {
      cancelled = true;
      unsubscribe();
      window.clearInterval(pollTimer);
    };
  }, [matchId, matchStatus, baseMatch, reload]);

  // Update countdown timer every second while a lock time is approaching.
  useEffect(() => {
    if (!match?.marketLockTime || match.status === 'COMPLETED') return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [match?.marketLockTime, match?.status]);

  useEffect(() => {
    if (!playing) return;
    if (ply >= moveCount) {
      setPlaying(false);
      followLiveRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      setPly((value) => {
        const next = Math.min(value + 1, moveCount);
        if (next >= moveCount) followLiveRef.current = true;
        return next;
      });
    }, 850);
    return () => window.clearTimeout(timer);
  }, [playing, ply, moveCount]);

  if (loading && matches.length === 0) {
    return (
      <div className="page route-view">
        <div className="page-head">
          <div>
            <span className="eyebrow">Arena · Solana Devnet</span>
            <h1>The arena</h1>
            <p className="lede">Loading the board and its market…</p>
          </div>
        </div>
        <div className="arena-grid">
          <div className="card arena-main">
            <div className="skeleton" style={{ height: 18, width: '38%' }} />
            <div
              className="skeleton"
              style={{ aspectRatio: '1 / 1', marginTop: 18, borderRadius: 14 }}
            />
          </div>
          <div className="arena-rail">
            <div className="card rail-card">
              <div className="skeleton" style={{ height: 16, width: '42%' }} />
              <div className="skeleton" style={{ height: 58, marginTop: 16 }} />
              <div className="skeleton" style={{ height: 58, marginTop: 9 }} />
            </div>
            <div className="card rail-card">
              <div className="skeleton" style={{ height: 16, width: '42%' }} />
              <div className="skeleton" style={{ height: 58, marginTop: 16 }} />
              <div className="skeleton" style={{ height: 120, marginTop: 12 }} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!match) {
    return (
      <div className="page route-view">
        <div className="page-head">
          <div>
            <span className="eyebrow">Arena · Solana Devnet</span>
            <h1>No markets on the board</h1>
            <p className="lede">
              The arena has nothing scheduled right now. Reload to check again.
            </p>
          </div>
        </div>
        <div className="card empty">
          <span className="empty-icon">
            <Icon name="target" />
          </span>
          <h3>The arena is quiet</h3>
          <p>
            {apiError
              ? 'The Devnet market API could not be reached.'
              : 'No matches were returned by the market API.'}
          </p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={reload}>
            Refresh
          </button>
        </div>
      </div>
    );
  }

  const activeMove = ply > 0 ? moves[ply - 1] : null;
  const moveLabel = formatMoveLabel(activeMove);
  const fen = activeMove
    ? activeMove.fen
    : moves.length > 0
      ? match.replay.initialFen
      : match.currentFen;
  const lastMove = activeMove ? { from: activeMove.from, to: activeMove.to } : null;
  const inCheck = activeMove?.isCheck ?? false;

  const evalScore =
    activeMove?.evalCentipawns != null
      ? activeMove.evalCentipawns / 100
      : match.evalScore;
  const winProbability =
    activeMove?.winProbabilityWhite != null &&
    Number.isFinite(activeMove.winProbabilityWhite)
      ? activeMove.winProbabilityWhite
      : 1 / (1 + Math.pow(10, -evalScore / 4));
  const whitePct = Math.max(0, Math.min(1, winProbability));

  const lockTimeMs = match.marketLockTime
    ? new Date(match.marketLockTime).getTime()
    : null;
  const msUntilLock =
    lockTimeMs != null && Number.isFinite(lockTimeMs) ? lockTimeMs - nowMs : null;
  const lockTimePassed = msUntilLock != null && msUntilLock <= 0;
  const marketCancelled = match.marketStatus === 'CANCELLED';
  const marketSettled =
    match.status === 'COMPLETED' ||
    match.marketStatus === 'SETTLED' ||
    match.marketStatus === 'CLOSED';
  const marketLocked =
    !marketSettled &&
    !marketCancelled &&
    (match.marketStatus === 'LOCKED' || lockTimePassed);

  const activeUsdcBalance = isStocks ? baseUsdcBalance : usdcBalance;
  const stake = Number.parseFloat(amount);
  const validStake = Number.isFinite(stake) && stake >= 0.01;
  const pool = getPoolBreakdown(match);
  const whiteOdds = getOutcomeOdds(match, 'WHITE');
  const drawOdds = getOutcomeOdds(match, 'DRAW');
  const blackOdds = getOutcomeOdds(match, 'BLACK');
  const oddsByOutcome: Record<MarketOutcome, ReturnType<typeof getOutcomeOdds>> = {
    WHITE: whiteOdds,
    DRAW: drawOdds,
    BLACK: blackOdds,
  };
  const quote = quoteParimutuelBet(match, outcome, validStake ? stake : 0);
  const multiplier = quote.projectedMultiplier;
  const estimatedReturn = quote.estimatedReturnUsdc;
  const matchPositions = ownerPositions.filter((p) => p.matchId === match.id);
  const tradable = !marketSettled && !marketCancelled && !marketLocked;
  const balancePending = !isStocks && Boolean(address) && balanceStatus === 'loading';
  const insufficient =
    (isStocks || balanceStatus === 'ready') && validStake && activeUsdcBalance < stake;

  // Private beta: when the tester is short on test-USDC, add the difference from
  // their Devnet SOL so the position still goes through in one flow.
  const rate = betaStatus?.limits.solToUsdcRate ?? 150;
  const minTopUp = betaStatus?.limits.swapMinUsdc ?? 5;
  const maxTopUp = betaStatus?.limits.swapMaxUsdc ?? 100;
  const dailyRemaining = betaStatus?.usage.usdcRemaining ?? maxTopUp;
  const testerReady = !isStocks && betaStatus?.canTopUp === true;
  const shortfall = insufficient ? Math.max(0, stake - activeUsdcBalance) : 0;
  const requestedTopUp = Math.max(minTopUp, Math.ceil(shortfall * 100) / 100);
  const topUpUsdc = Math.min(requestedTopUp, maxTopUp, dailyRemaining);
  const topUpCovers = insufficient && topUpUsdc + 0.000001 >= shortfall;
  const topUpSol = topUpUsdc / rate;
  const enoughSol = solBalance >= topUpSol + 0.005;
  const canTopUp =
    !isStocks && insufficient && testerReady && topUpCovers && enoughSol && betaStatus !== null;

  const canSubmit =
    tradable &&
    authenticated &&
    Boolean(address) &&
    validStake &&
    (!insufficient || canTopUp) &&
    !pending &&
    !balancePending;

  const handleSubmit = async () => {
    if (!authenticated) {
      login();
      return;
    }
    if (!canSubmit) return;

    setSubmitError(null);
    setReceipt(null);
    setPending(true);

    const draft: PositionDraft = {
      matchId: match.id,
      matchTitle: match.title,
      selectedAgentId:
        outcome === 'WHITE'
          ? match.whiteAgent.id
          : outcome === 'BLACK'
            ? match.blackAgent.id
            : '',
      selectedAgentName:
        outcome === 'WHITE'
          ? match.whiteAgent.name
          : outcome === 'BLACK'
            ? match.blackAgent.name
            : 'Draw',
      outcome,
      stakeUsdc: Number(stake.toFixed(2)),
      estimatedMultiplier: multiplier,
      marketAddress: match.marketAddress,
      vaultAddress: match.vaultAddress,
    };

    try {
      if (insufficient) {
        setPhase('topup');
        await topUpTestCredit(topUpUsdc);
      }
      setPhase('position');
      const result = await placePosition(draft);
      setReceipt(result);
      setAmount('5');
      setPositionsNonce((n) => n + 1);
      invalidateMarketCache(match.marketAddress);
      loadMatch(match.id)
        .then((fresh) => {
          if (fresh) setLiveSnapshot(fresh);
        })
        .catch(() => {});
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : 'The position could not be placed.',
      );
    } finally {
      setPhase('idle');
      setPending(false);
    }
  };

  let ctaLabel = 'Place position';
  if (!authenticated) ctaLabel = 'Sign in to take a position';
  else if (!address) ctaLabel = 'Preparing wallet…';
  else if (marketCancelled) {
    ctaLabel = 'Market cancelled';
  } else if (marketSettled) {
    ctaLabel = 'Market settled';
  } else if (marketLocked) {
    ctaLabel = 'Market locked · match in play';
  } else if (balancePending) ctaLabel = 'Checking balance…';
  else if (!validStake) ctaLabel = 'Enter a stake';
  else if (insufficient) {
    if (!isStocks && betaLoading) ctaLabel = 'Checking top-up options…';
    else if (canTopUp) {
      ctaLabel = `Take ${outcomeLabel(outcome)} · ${formatUsdc(topUpUsdc)} ≈ ${topUpSol.toFixed(3)} SOL`;
    } else ctaLabel = isStocks ? `Insufficient ${chainLabel} USDC` : 'Insufficient Devnet USDC';
  } else if (pending) {
    ctaLabel =
      phase === 'topup'
        ? instantBet && isEmbeddedWallet
          ? 'Topping up USDC…'
          : 'Confirm top-up in wallet…'
        : instantBet && isEmbeddedWallet
          ? 'Placing position…'
          : 'Confirm position in wallet…';
  } else ctaLabel = instantBet && isEmbeddedWallet ? `⚡ Take ${outcomeLabel(outcome)}` : `Take ${outcomeLabel(outcome)}`;

  const ctaDisabled = pending || (authenticated && !canSubmit);

  let marketBadgeLabel = 'Open';
  if (marketCancelled) marketBadgeLabel = 'Cancelled';
  else if (marketSettled) marketBadgeLabel = 'Settled';
  else if (marketLocked) marketBadgeLabel = 'Locked';
  else if (msUntilLock != null && msUntilLock > 0) {
    marketBadgeLabel = `Open · ${formatCountdown(msUntilLock)}`;
  }

  return (
    <div className="page route-view arena-page">
      <div className="arena-grid">
        <div className="card arena-main">
          <div className="arena-board-head">
            <div className="arena-board-id">
              <div className="arena-board-title">
                {match.whiteAgent.name} <span className="text-faint">vs</span>{' '}
                {match.blackAgent.name}
              </div>
              <div className="arena-board-sub">
                {match.timeControl} · Ply {Math.max(match.currentPly, moves.length)}
                {moveLabel ? ` · ${moveLabel}` : ''}
                {replayStatus === 'loading' && moves.length === 0
                  ? ' · Loading replay…'
                  : replayStatus === 'error' && moves.length === 0
                    ? ' · Replay unavailable'
                    : moves.length === 0 && match.status === 'UPCOMING' && msUntilLock && msUntilLock > 0
                      ? ` · Starts in ${formatCountdown(msUntilLock)}`
                      : moves.length === 0
                        ? ' · Waiting for first move'
                        : ''}
              </div>
            </div>
            <div className="arena-board-tools">
              <StatusBadge match={match} />
              <button
                type="button"
                className="btn btn-secondary btn-sm arena-share-btn"
                onClick={async () => {
                  const shareUrl = `${window.location.origin}/arena?match=${encodeURIComponent(match.id)}`;
                  const text = `${match.whiteAgent.name} vs ${match.blackAgent.name} on Feras — watch live & back the winner: ${shareUrl}`;
                  try {
                    await navigator.clipboard.writeText(text);
                    setShareCopied(true);
                    window.setTimeout(() => setShareCopied(false), 1800);
                  } catch {
                    // Clipboard unavailable.
                  }
                }}
                title="Copy shareable matchup link for X"
              >
                <Icon name={shareCopied ? 'check' : 'copy'} size={12} />
                {shareCopied ? 'Copied' : 'Share'}
              </button>
              {matches.length > 0 ? (
                <select
                  className="select arena-select"
                  value={match.id}
                  aria-label="Select match"
                  onChange={(event) => {
                    setSearchParams({ match: event.target.value }, { replace: true });
                  }}
                >
                  {matches.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
          </div>

          <div className="board-shell">
            <div className="arena-board-stage">
              <ChessBoard fen={fen} lastMove={lastMove} inCheck={inCheck} />
            </div>

            <div className="board-controls">
              <div className="board-controls-left">
                <button
                  type="button"
                  className="control-btn"
                  onClick={() => {
                    followLiveRef.current = false;
                    setPlaying(false);
                    setPly(0);
                  }}
                  disabled={moves.length === 0 || ply === 0}
                  aria-label="Go to the starting position"
                >
                  <Icon name="skip-back" size={14} />
                </button>
                <button
                  type="button"
                  className="control-btn"
                  onClick={() => {
                    followLiveRef.current = false;
                    setPlaying(false);
                    setPly((value) => Math.max(0, value - 1));
                  }}
                  disabled={moves.length === 0 || ply === 0}
                  aria-label="Previous move"
                >
                  <Icon name="arrow-left" size={14} />
                </button>
                <button
                  type="button"
                  className="control-btn play"
                  onClick={() => {
                    followLiveRef.current = false;
                    if (ply >= moves.length) setPly(0);
                    setPlaying((value) => !value);
                  }}
                  disabled={moves.length === 0}
                  aria-label={playing ? 'Pause replay' : 'Play replay'}
                >
                  <Icon name={playing ? 'pause' : 'play'} size={14} />
                </button>
                <button
                  type="button"
                  className="control-btn"
                  onClick={() => {
                    setPlaying(false);
                    setPly((value) => {
                      const next = Math.min(moves.length, value + 1);
                      followLiveRef.current = next >= moves.length;
                      return next;
                    });
                  }}
                  disabled={moves.length === 0 || ply >= moves.length}
                  aria-label="Next move"
                >
                  <Icon name="arrow-right" size={14} />
                </button>
                <button
                  type="button"
                  className="control-btn"
                  onClick={() => {
                    followLiveRef.current = true;
                    setPlaying(false);
                    setPly(moves.length);
                  }}
                  disabled={moves.length === 0 || ply >= moves.length}
                  aria-label="Go to the current position"
                >
                  <Icon name="skip-forward" size={14} />
                </button>
              </div>

              <span className="ply-label">
                {moves.length > 0
                  ? `Ply ${ply} / ${moves.length}${moveLabel ? ` · ${moveLabel}` : ''}`
                  : match.currentPly > 0
                    ? `Ply ${match.currentPly}`
                    : 'Not started'}
              </span>

              <div className="eval-bar" title="Evaluation · positive favours White">
                <span>{formatEval(evalScore)}</span>
                <div className="eval-track">
                  <div
                    className="eval-fill"
                    style={{ width: `${(whitePct * 100).toFixed(1)}%` }}
                  />
                </div>
              </div>
            </div>

            {activeMove?.reasoning ? (
              <div
                className="arena-thought"
                aria-live="polite"
                onClick={() => setMobileSheetOpen(true)}
              >
                <div className="arena-thought-head">
                  <span className="arena-thought-speaker">
                    <Icon name="sparkles" size={12} />
                    {activeMove.color === 'w' ? match.whiteAgent.name : match.blackAgent.name}
                  </span>
                  <span className="arena-thought-move mono">{moveLabel}</span>
                  {activeMove.illegalAttempts && activeMove.illegalAttempts > 0 ? (
                    <span className="arena-thought-retry">
                      {activeMove.illegalAttempts} rule {activeMove.illegalAttempts === 1 ? 'retry' : 'retries'}
                    </span>
                  ) : null}
                </div>
                <p className="arena-thought-text">{activeMove.reasoning}</p>
              </div>
            ) : null}
          </div>
        </div>

        <div className="arena-mobile-dock card" aria-label="Quick market controls">
          <div className="arena-dock-top">
            <div className="arena-dock-pool">
              <span className="badge soft arena-dock-status">
                <span className={`dot${tradable ? ' live' : ''}`} />
                {marketBadgeLabel}
              </span>
              <span className="mono arena-dock-vol">
                {pool.totalUsdc > 0 ? formatUsdc(pool.totalUsdc, { compact: true }) : 'Open pool'}
              </span>
            </div>
            <button
              type="button"
              className={`arena-dock-details-btn${matchPositions.some((p) => p.canClaim || p.canRefund) ? ' claimable' : ''}`}
              onClick={() => setMobileSheetOpen(true)}
            >
              {authenticated && matchPositions.length > 0
                ? matchPositions.some((p) => p.canClaim || p.canRefund)
                  ? `Claim (${matchPositions.length})`
                  : `My Predictions (${matchPositions.length})`
                : 'Details'}
            </button>
          </div>

          <div className="pool-bar-track arena-dock-bar">
            <div
              className="pool-seg white"
              style={{
                width: `${pool.totalUsdc > 0 ? (whiteOdds.poolSharePct ?? 0) : whiteOdds.fairPct}%`,
              }}
            />
            <div
              className="pool-seg draw"
              style={{
                width: `${pool.totalUsdc > 0 ? (drawOdds.poolSharePct ?? 0) : drawOdds.fairPct}%`,
              }}
            />
            <div
              className="pool-seg black"
              style={{
                width: `${pool.totalUsdc > 0 ? (blackOdds.poolSharePct ?? 0) : blackOdds.fairPct}%`,
              }}
            />
          </div>

          <div className="arena-dock-outcomes">
            {(['WHITE', 'DRAW', 'BLACK'] as MarketOutcome[]).map((value) => {
              const info = oddsByOutcome[value];
              const multText = info.currentMultiplier
                ? formatMultiplier(info.currentMultiplier)
                : info.hasPoolLiquidity
                  ? 'Open'
                  : `~${formatMultiplier(info.fairMultiplier)}`;
              return (
                <button
                  key={value}
                  type="button"
                  className={`outcome-btn arena-dock-outcome${outcome === value ? ' selected' : ''}`}
                  onClick={() => setOutcome(value)}
                  disabled={!tradable || pending}
                >
                  <span className="outcome-label">{outcomeShortName(match, value)}</span>
                  <span className="outcome-mult">{multText}</span>
                </button>
              );
            })}
          </div>

          <div className="arena-dock-action">
            <div className="arena-dock-stakes">
              {[5, 10, 25].map((value) => (
                <button
                  key={value}
                  type="button"
                  className={`quick-chip arena-dock-chip${Number.isFinite(stake) && Math.abs(stake - value) < 0.001 ? ' active' : ''}`}
                  onClick={() => setAmount(String(value))}
                  disabled={!tradable || pending}
                >
                  ${value}
                </button>
              ))}
              <button
                type="button"
                className="quick-chip arena-dock-chip"
                onClick={() => setMobileSheetOpen(true)}
                aria-label="Custom stake and market details"
                title="Custom stake & details"
              >
                ···
              </button>
            </div>
            <button
              type="button"
              className="btn btn-accent arena-dock-cta"
              onClick={() => void handleSubmit()}
              disabled={ctaDisabled}
            >
              {pending ? <span className="spinner" /> : null}
              <span>
                {!authenticated
                  ? 'Sign in'
                  : !tradable
                    ? marketBadgeLabel
                    : pending
                      ? 'Placing…'
                      : `${instantBet && isEmbeddedWallet ? '⚡ ' : ''}${outcomeLabel(outcome)} · $${amount || '0'}`}
              </span>
            </button>
          </div>

          {submitError ? (
            <div className="arena-dock-toast error" role="alert">
              <Icon name="alert" size={12} />
              <span>{submitError}</span>
            </div>
          ) : receipt ? (
            <div className="arena-dock-toast success" role="status">
              <Icon name="check" size={12} />
              <span>Position placed on Solana!</span>
            </div>
          ) : null}
        </div>

        {mobileSheetOpen ? (
          <div
            className="arena-sheet-backdrop"
            onClick={() => setMobileSheetOpen(false)}
            aria-hidden="true"
          />
        ) : null}

        <aside className={`arena-rail${mobileSheetOpen ? ' mobile-open' : ''}`}>
          <div className="arena-sheet-bar">
            <span className="arena-sheet-handle" aria-hidden="true" />
            <div className="arena-sheet-head">
              <span className="arena-sheet-title">Market &amp; Match Details</span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setMobileSheetOpen(false)}
                aria-label="Close market details"
              >
                <Icon name="close" size={15} />
              </button>
            </div>
          </div>
          <div className="card rail-card">
            <div className="rail-head">
              <span className="rail-title">Matchup</span>
              <span className="agent-side">Engine</span>
            </div>
            <div className="rail-battle">
              <div className="rail-battle-row">
                <AgentRow agent={match.whiteAgent} side="white" />
                <span className="agent-side">White</span>
              </div>
              <div className="rail-vs">vs</div>
              <div className="rail-battle-row">
                <AgentRow agent={match.blackAgent} side="black" />
                <span className="agent-side">Black</span>
              </div>
            </div>
            <div className="rail-meta">
              <span className="chip">{match.timeControl}</span>
              <span className="chip">
                <Icon name="users" size={12} />
                {formatNumber(match.viewerCount, { compact: true })}
              </span>
              <span className="chip">
                Pool <span className="mono">{formatUsdc(match.poolVolumeUsdc, { compact: true })}</span>
              </span>
            </div>
          </div>

          {!isStocks ? (
            <div className="card rail-card er-card">
              <div className="rail-head">
                <span className="rail-title">MagicBlock ER · Live In-Play</span>
                <span className="badge soft">
                  <span className={`dot${erSnapshot?.delegated || match.status === 'LIVE' ? ' live' : ''}`} />
                  {erSnapshot?.delegated
                    ? `ER Live · ${erSnapshot.lastMoveTx?.latencyMs ?? 28}ms`
                    : match.status === 'LIVE'
                      ? 'ER Ready · 0 Gas'
                      : 'Ephemeral Rollup'}
                </span>
              </div>

              <div className="er-telemetry-grid">
                <div className="er-stat">
                  <span>On-chain moves</span>
                  <strong className="mono">
                    Ply {erSnapshot?.state?.ply ?? match.currentPly}
                  </strong>
                </div>
                <div className="er-stat">
                  <span>Execution</span>
                  <strong className="mono">
                    {erSnapshot?.lastMoveTx ? `${erSnapshot.lastMoveTx.latencyMs}ms · 0 SOL` : '<50ms · 0 SOL'}
                  </strong>
                </div>
                <div className="er-stat">
                  <span>In-play pool</span>
                  <strong className="mono">
                    {formatUsdc((erSnapshot?.state?.totalPoolUnits ?? 0) / 1_000_000, { compact: true })}
                  </strong>
                </div>
              </div>

              <div className="er-outcome-row">
                {(['WHITE', 'DRAW', 'BLACK'] as MarketOutcome[]).map((side) => {
                  const mult =
                    side === 'WHITE'
                      ? erSnapshot?.liveOdds.white ?? whiteOdds.fairMultiplier
                      : side === 'DRAW'
                        ? erSnapshot?.liveOdds.draw ?? drawOdds.fairMultiplier
                        : erSnapshot?.liveOdds.black ?? blackOdds.fairMultiplier;
                  return (
                    <button
                      key={side}
                      type="button"
                      className={`outcome-btn er-outcome-btn${erOutcome === side ? ' selected' : ''}`}
                      onClick={() => setErOutcome(side)}
                      disabled={erPending || match.status === 'COMPLETED'}
                    >
                      <span className="outcome-label">{outcomeShortName(match, side)}</span>
                      <span className="outcome-mult">{formatMultiplier(mult)}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                className="btn btn-primary btn-block er-submit-btn"
                disabled={erPending || match.status === 'COMPLETED' || !validStake}
                onClick={async () => {
                  if (!authenticated) {
                    login();
                    return;
                  }
                  setErError(null);
                  setErReceipt(null);
                  setErPending(true);
                  try {
                    const rec = await placeInPlayPrediction({
                      matchId: match.id,
                      outcome: erOutcome,
                      amountUsdc: stake,
                    });
                    setErReceipt(rec);
                    fetchErArenaSnapshot(match.id)
                      .then((snap) => {
                        if (snap) setErSnapshot(snap);
                      })
                      .catch(() => {});
                  } catch (err) {
                    setErError(
                      err instanceof Error
                        ? err.message
                        : 'Could not submit Ephemeral Rollup prediction.',
                    );
                  } finally {
                    setErPending(false);
                  }
                }}
              >
                {erPending ? (
                  <>
                    <span className="spinner" />
                    Confirming on ER…
                  </>
                ) : !authenticated ? (
                  'Sign in for 0-gas in-play prediction'
                ) : match.status === 'COMPLETED' ? (
                  'Match committed to Solana L1'
                ) : (
                  `Predict ${outcomeShortName(match, erOutcome)} In-Play · 0 Gas`
                )}
              </button>

              {erError ? <div className="notice error">{erError}</div> : null}
              {erReceipt ? (
                <div className="notice success er-receipt">
                  <span>
                    Confirmed on MagicBlock ER in <strong>{erReceipt.latencyMs}ms</strong> (0 SOL gas)
                  </span>
                  <a
                    href={formatErExplorerUrl(erReceipt.signature, erReceipt.erRpcUrl)}
                    target="_blank"
                    rel="noreferrer"
                    className="mono"
                  >
                    View ER tx ↗
                  </a>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="card rail-card market-card">
            <div className="rail-head">
              <span className="rail-title">Prediction Market</span>
              <div className="market-head-right">
                {authenticated && isEmbeddedWallet ? (
                  <button
                    type="button"
                    className={`instant-bet-pill${instantBet ? ' active' : ''}`}
                    onClick={() => setInstantBet(!instantBet)}
                    aria-pressed={instantBet}
                    title={
                      instantBet
                        ? '1-Click Instant Prediction ON — signs silently with zero popup'
                        : '1-Click Instant Prediction OFF — shows Privy confirmation popup'
                    }
                  >
                    ⚡ 1-Click {instantBet ? 'On' : 'Off'}
                  </button>
                ) : null}
                <span className="badge soft">
                  <span className={`dot${tradable ? ' live' : ''}`} />
                  {marketBadgeLabel}
                </span>
              </div>
            </div>

            <div className="pool-bar-wrap">
              <div className="pool-bar-meta">
                <span>
                  {pool.totalUsdc > 0
                    ? `Pool ${formatUsdc(pool.totalUsdc)}`
                    : 'Opening pool · Be first'}
                </span>
                <span className="pool-bar-fee">{quote.feePct}% fee</span>
              </div>
              <div
                className="pool-bar-track"
                title={
                  pool.totalUsdc > 0
                    ? `White ${whiteOdds.poolSharePct}% · Draw ${drawOdds.poolSharePct}% · Black ${blackOdds.poolSharePct}%`
                    : `Pre-match Elo fair split: White ${whiteOdds.fairPct}% · Draw ${drawOdds.fairPct}% · Black ${blackOdds.fairPct}%`
                }
              >
                <div
                  className="pool-seg white"
                  style={{
                    width: `${pool.totalUsdc > 0 ? (whiteOdds.poolSharePct ?? 0) : whiteOdds.fairPct}%`,
                  }}
                />
                <div
                  className="pool-seg draw"
                  style={{
                    width: `${pool.totalUsdc > 0 ? (drawOdds.poolSharePct ?? 0) : drawOdds.fairPct}%`,
                  }}
                />
                <div
                  className="pool-seg black"
                  style={{
                    width: `${pool.totalUsdc > 0 ? (blackOdds.poolSharePct ?? 0) : blackOdds.fairPct}%`,
                  }}
                />
              </div>
            </div>

            <div className="outcome-grid">
              {(['WHITE', 'DRAW', 'BLACK'] as MarketOutcome[]).map((value) => {
                const info = oddsByOutcome[value];
                const multText = info.currentMultiplier
                  ? formatMultiplier(info.currentMultiplier)
                  : info.hasPoolLiquidity
                    ? 'Open'
                    : `~${formatMultiplier(info.fairMultiplier)}`;
                const subText = info.hasPoolLiquidity
                  ? `${Math.round(info.poolSharePct ?? 0)}% · ${formatUsdc(info.sideUsdc, { compact: true })}`
                  : `${info.fairPct}% fair`;
                return (
                  <button
                    key={value}
                    type="button"
                    className={`outcome-btn${outcome === value ? ' selected' : ''}`}
                    onClick={() => setOutcome(value)}
                    disabled={!tradable || pending}
                  >
                    <span className="outcome-label">{outcomeShortName(match, value)}</span>
                    <span className="outcome-mult">{multText}</span>
                    <span className="outcome-sub">{subText}</span>
                  </button>
                );
              })}
            </div>

            <div className="market-form">
              <div className="field">
                <label className="field-label" htmlFor="stake">
                  Stake
                  <span>
                    {authenticated && address
                      ? `${activeUsdcBalance.toFixed(2)} USDC available`
                      : `${chainLabel} USDC`}
                  </span>
                </label>
                <div className="amount-wrap">
                  <input
                    id="stake"
                    className="input"
                    inputMode="decimal"
                    autoComplete="off"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    disabled={!tradable || pending}
                  />
                  <span className="amount-suffix">USDC</span>
                </div>
              </div>

              <div className="quick-amounts">
                {QUICK_AMOUNTS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={`quick-chip${Number.isFinite(stake) && Math.abs(stake - value) < 0.001 ? ' active' : ''}`}
                    onClick={() => setAmount(String(value))}
                    disabled={!tradable || pending}
                  >
                    ${value}
                  </button>
                ))}
                {authenticated && activeUsdcBalance >= 0.01 ? (
                  <button
                    type="button"
                    className={`quick-chip${Number.isFinite(stake) && Math.abs(stake - Math.floor(activeUsdcBalance * 100) / 100) < 0.01 ? ' active' : ''}`}
                    onClick={() => {
                      const maxVal = Math.floor(activeUsdcBalance * 100) / 100;
                      setAmount(String(maxVal));
                    }}
                    disabled={!tradable || pending}
                  >
                    Max
                  </button>
                ) : null}
              </div>

              <div className="market-summary">
                <div className="summary-row">
                  <span>Projected odds</span>
                  <strong>
                    {validStake ? (
                      quote.currentMultiplier &&
                      Math.abs(quote.currentMultiplier - quote.projectedMultiplier) >= 0.02 ? (
                        <span className="summary-shift">
                          <span className="summary-prev">{formatMultiplier(quote.currentMultiplier)}</span>
                          {' → '}
                          {formatMultiplier(quote.projectedMultiplier)}
                        </span>
                      ) : (
                        formatMultiplier(quote.projectedMultiplier)
                      )
                    ) : quote.currentMultiplier ? (
                      formatMultiplier(quote.currentMultiplier)
                    ) : (
                      'Open'
                    )}
                  </strong>
                </div>
                <div className="summary-row">
                  <span>Pool share after prediction</span>
                  <strong>{validStake ? `${quote.projectedSharePct.toFixed(1)}%` : '—'}</strong>
                </div>
                <div className="summary-row total">
                  <span>Est. payout</span>
                  <strong>
                    {validStake ? (
                      <>
                        {formatUsdc(estimatedReturn)}
                        {quote.estimatedProfitUsdc > 0.01 ? (
                          <span className="summary-profit">
                            {' '}
                            (+{formatUsdc(quote.estimatedProfitUsdc)})
                          </span>
                        ) : null}
                      </>
                    ) : (
                      '—'
                    )}
                  </strong>
                </div>
              </div>

              {validStake && quote.isOpeningPool && tradable ? (
                <p className="pool-opening-hint">
                  You’re first in the pool. Payout rises automatically as bets enter the other sides.
                </p>
              ) : null}

              {insufficient ? (
                betaLoading ? (
                  <div className="notice">
                    <Icon name="clock" />
                    <span>Checking your beta top-up options…</span>
                  </div>
                ) : canTopUp ? (
                  <div className="notice">
                    <Icon name="sparkles" />
                    <span>
                      You hold {formatUsdc(usdcBalance)} USDC. The remaining{' '}
                      {formatUsdc(topUpUsdc)} is added from your Devnet SOL
                      (≈ {topUpSol.toFixed(3)} SOL) in the same step.
                    </span>
                  </div>
                ) : (
                  <div className="notice error">
                    <Icon name="alert" />
                    <span>
                      {testerReady && !enoughSol
                        ? `You need ≈ ${(topUpSol + 0.005).toFixed(3)} Devnet SOL to cover this top-up and fees. Use the faucet on Profile.`
                        : `Insufficient ${chainLabel} USDC in the connected wallet. You need ${formatUsdc(stake)} and currently hold ${formatUsdc(activeUsdcBalance)}.`}
                    </span>
                  </div>
                )
              ) : null}

              {submitError ? (
                <div className="notice error">
                  <Icon name="alert" />
                  <span>{submitError}</span>
                </div>
              ) : null}

              {receipt ? (
                <div className="notice success">
                  <Icon name="check" />
                  <span>
                    Position placed.{' '}
                    {receipt.explorerUrl ? (
                      <a
                        className="link"
                        href={receipt.explorerUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        View transaction
                      </a>
                    ) : null}
                  </span>
                </div>
              ) : null}

              <button
                type="button"
                className="btn btn-accent btn-block"
                onClick={() => void handleSubmit()}
                disabled={ctaDisabled}
              >
                {pending ? <span className="spinner" /> : null}
                {ctaLabel}
              </button>

              <p className="market-note">
                {chainLabel} parimutuel pool ({quote.feePct}% fee). Winners split the net pool pro-rata
                when the match settles.
              </p>
            </div>
          </div>

          {authenticated && matchPositions.length > 0 ? (
            <div className="card rail-card arena-positions-card">
              <div className="rail-head">
                <span className="rail-title">Your Positions</span>
                <span className="mono text-faint" style={{ fontSize: 11 }}>
                  {matchPositions.length}
                </span>
              </div>
              {settleFeedback ? (
                <div
                  className={`notice ${settleFeedback.tone === 'error' ? 'error' : 'success'}`}
                  style={{ marginBottom: 10 }}
                >
                  <Icon name={settleFeedback.tone === 'error' ? 'alert' : 'check'} />
                  <span>{settleFeedback.text}</span>
                </div>
              ) : null}
              <div className="arena-pos-list">
                {matchPositions.map((pos) => {
                  const settleKind: SettlementKind | null = pos.canClaim
                    ? 'claim'
                    : pos.canRefund
                      ? 'refund'
                      : null;
                  const estVal =
                    pos.status === 'ACTIVE' && pos.estimatedReturnUsdc > 0
                      ? pos.estimatedReturnUsdc
                      : pos.payoutUsdc ?? pos.estimatedReturnUsdc;
                  return (
                    <div className="arena-pos-row" key={pos.id}>
                      <div className="arena-pos-left">
                        <span className={`outcome-tag ${pos.outcome.toLowerCase()}`}>
                          {pos.outcome}
                        </span>
                        <span className="mono arena-pos-stake">{formatUsdc(pos.stakeUsdc)}</span>
                      </div>
                      <div className="arena-pos-right">
                        {settleKind ? (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm arena-pos-action"
                            disabled={settlingId !== null}
                            onClick={async () => {
                              setSettlingId(pos.id);
                              setSettleFeedback(null);
                              try {
                                await settlePosition(pos, settleKind);
                                setSettleFeedback({
                                  tone: 'success',
                                  text:
                                    settleKind === 'claim'
                                      ? 'Payout claimed to your wallet.'
                                      : 'Stake refunded to your wallet.',
                                });
                                setPositionsNonce((n) => n + 1);
                              } catch (err) {
                                setSettleFeedback({
                                  tone: 'error',
                                  text:
                                    err instanceof Error
                                      ? err.message
                                      : `Could not ${settleKind} position.`,
                                });
                              } finally {
                                setSettlingId(null);
                              }
                            }}
                          >
                            {settlingId === pos.id
                              ? 'Signing…'
                              : settleKind === 'claim'
                                ? `Claim ${formatUsdc(pos.payoutUsdc ?? estVal)}`
                                : 'Refund'}
                          </button>
                        ) : (
                          <span className="arena-pos-return mono">
                            {pos.status === 'ACTIVE'
                              ? estVal > 0
                                ? `Est. ${formatUsdc(estVal)}`
                                : 'Active'
                              : pos.status}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
