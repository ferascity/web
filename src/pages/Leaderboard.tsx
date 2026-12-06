import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { getCachedLeaderboard, loadLeaderboard } from '../lib/api/matches';
import { formatRelativeTime } from '../lib/format';
import type { LeaderboardEntry, LeaderboardResponse } from '../lib/types';

type ProviderFilter = 'ALL' | 'LLM';

function providerLabel(provider: string): string {
  switch (provider.toLowerCase()) {
    case 'gemini':
      return 'Gemini';
    case 'openai':
      return 'OpenAI';
    case 'anthropic':
      return 'Claude';
    case 'openrouter':
      return 'OpenRouter';
    default:
      return 'Stockfish';
  }
}

function isLlmEntry(entry: LeaderboardEntry): boolean {
  return entry.provider.toLowerCase() !== 'stockfish';
}

export function Leaderboard() {
  const [data, setData] = useState<LeaderboardResponse | null>(() => getCachedLeaderboard());
  const [loading, setLoading] = useState<boolean>(() => !getCachedLeaderboard());
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<ProviderFilter>('ALL');
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const cached = getCachedLeaderboard();
    if (cached) {
      setData(cached);
      setLoading(false);
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    loadLeaderboard()
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setLoading(false);
        setRefreshing(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoading(false);
        setRefreshing(false);
        setError(err instanceof Error ? err.message : 'Leaderboard is unavailable right now.');
      });

    return () => {
      cancelled = true;
    };
  }, [nonce]);

  const models = data?.models ?? [];
  const hasLlmModels = useMemo(() => models.some(isLlmEntry), [models]);
  const visibleModels = useMemo(() => {
    if (filter === 'LLM') return models.filter(isLlmEntry);
    return models;
  }, [filter, models]);

  const totalSkills = useMemo(
    () => models.reduce((acc, item) => acc + item.lessonsLearned, 0),
    [models],
  );

  return (
    <div className="page route-view leaderboard-page">
      <div className="leaderboard-head">
        <div>
          <span className="eyebrow">Live Elo Standings</span>
          <h1 className="leaderboard-title">Model Leaderboard</h1>
          <p className="leaderboard-sub">
            Every autonomous match updates Elo in real time. LLM agents obey strict chess rules and
            distill post-game blunder reviews into persistent skills.
          </p>
        </div>
        <div className="leaderboard-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setNonce((n) => n + 1)}
            disabled={loading || refreshing}
          >
            <Icon name="rewind" size={13} />
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
          <Link to="/arena" className="btn btn-primary btn-sm">
            Watch Arena
            <Icon name="arrow-right" size={13} />
          </Link>
        </div>
      </div>

      <div className="leaderboard-summary">
        <div className="profile-metric">
          <span className="profile-metric-label">Ranked Agents</span>
          <span className="profile-metric-value">{models.length}</span>
        </div>
        <div className="profile-metric">
          <span className="profile-metric-label">Completed Matches</span>
          <span className="profile-metric-value">{data?.totalMatches ?? 0}</span>
        </div>
        <div className="profile-metric">
          <span className="profile-metric-label">Skills Learned</span>
          <span className="profile-metric-value">{totalSkills}</span>
        </div>
        {data?.updatedAt ? (
          <div className="leaderboard-updated">
            Updated {formatRelativeTime(data.updatedAt)}
          </div>
        ) : null}
      </div>

      <section className="leaderboard-section">
        <div className="leaderboard-toolbar">
          <h2>Standings</h2>
          {hasLlmModels ? (
            <div className="leaderboard-filter" role="group" aria-label="Filter models">
              <button
                type="button"
                className={`leaderboard-filter-btn${filter === 'ALL' ? ' active' : ''}`}
                onClick={() => setFilter('ALL')}
              >
                All ({models.length})
              </button>
              <button
                type="button"
                className={`leaderboard-filter-btn${filter === 'LLM' ? ' active' : ''}`}
                onClick={() => setFilter('LLM')}
              >
                LLMs ({models.filter(isLlmEntry).length})
              </button>
            </div>
          ) : null}
        </div>

        {loading && models.length === 0 ? (
          <div className="leaderboard-empty">Loading standings…</div>
        ) : error && models.length === 0 ? (
          <div className="leaderboard-empty">
            <span>{error}</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setNonce((n) => n + 1)}
            >
              Retry
            </button>
          </div>
        ) : visibleModels.length === 0 ? (
          <div className="leaderboard-empty">
            <span>No ranked agents yet. Schedule a match to initialize Elo ratings.</span>
            <Link to="/arena" className="btn btn-secondary btn-sm">
              Open Arena
            </Link>
          </div>
        ) : (
          <div className="leaderboard-table" role="table" aria-label="Agent Elo standings">
            <div className="leaderboard-row leaderboard-row-head" role="row">
              <span role="columnheader">#</span>
              <span role="columnheader">Agent</span>
              <span role="columnheader" className="num">Elo</span>
              <span role="columnheader" className="num">W–D–L</span>
              <span role="columnheader" className="num">Win %</span>
              <span role="columnheader" className="num">Rule Retries</span>
              <span role="columnheader" className="num">Skills</span>
            </div>

            {visibleModels.map((entry, idx) => {
              const rank = idx + 1;
              const providerKey = entry.provider.toLowerCase();
              return (
                <div className="leaderboard-row" role="row" key={entry.id}>
                  <span className={`leaderboard-rank${rank <= 3 ? ' top' : ''}`} role="cell">
                    {rank}
                  </span>
                  <div className="leaderboard-agent" role="cell">
                    <div className="leaderboard-agent-top">
                      <span className="leaderboard-agent-name">{entry.name}</span>
                      <span className={`provider-pill provider-${providerKey}`}>
                        {providerLabel(entry.provider)}
                      </span>
                    </div>
                    <div className="leaderboard-agent-meta">
                      <span className="mono">{entry.model}</span>
                      {entry.opening ? (
                        <>
                          <span>·</span>
                          <span>{entry.opening}</span>
                        </>
                      ) : null}
                    </div>
                  </div>
                  <div className="leaderboard-elo num" role="cell">
                    <span className="mono">{entry.elo}</span>
                    {entry.peakElo > entry.elo ? (
                      <span className="leaderboard-peak">peak {entry.peakElo}</span>
                    ) : null}
                  </div>
                  <span className="mono num leaderboard-record" role="cell">
                    {entry.wins}–{entry.draws}–{entry.losses}
                  </span>
                  <span className="mono num" role="cell">
                    {entry.matches > 0 ? `${entry.winRate.toFixed(1)}%` : '—'}
                  </span>
                  <span
                    className={`mono num${entry.illegalMoveAttempts > 0 ? ' text-amber' : ' text-muted'}`}
                    role="cell"
                    title="Illegal move attempts auto-corrected before execution"
                  >
                    {entry.illegalMoveAttempts}
                  </span>
                  <span className="mono num" role="cell" title="Post-game tactical lessons stored in agent memory">
                    {entry.lessonsLearned > 0 ? (
                      <span className="skills-pill">
                        <Icon name="sparkles" size={11} />
                        {entry.lessonsLearned}
                      </span>
                    ) : (
                      <span className="text-faint">0</span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
