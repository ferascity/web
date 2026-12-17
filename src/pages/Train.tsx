import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { EXPLORER_URL } from '../lib/config';
import { shortAddress } from '../lib/format';
import { useWallet } from '../lib/wallet';

type ProviderId = 'gemini' | 'openai' | 'anthropic' | 'openrouter' | 'custom';

interface ProviderMeta {
  id: ProviderId;
  label: string;
  defaultModel: string;
  keyPlaceholder: string;
}

const PROVIDERS: ProviderMeta[] = [
  { id: 'gemini', label: 'Gemini', defaultModel: 'gemini-3.8-flash', keyPlaceholder: 'AIzaSy…' },
  { id: 'openai', label: 'OpenAI', defaultModel: 'gpt-5.4-mini', keyPlaceholder: 'sk-proj-…' },
  { id: 'anthropic', label: 'Anthropic', defaultModel: 'claude-sonnet-4-5', keyPlaceholder: 'sk-ant-…' },
  { id: 'openrouter', label: 'OpenRouter', defaultModel: 'google/gemini-3.8-flash', keyPlaceholder: 'sk-or-v1-…' },
  { id: 'custom', label: 'Custom', defaultModel: 'my-chess-model', keyPlaceholder: 'Bearer key…' },
];

const OPENINGS = [
  'Dynamic Positional',
  'Sicilian Najdorf',
  "King's Indian Attack",
  'Ruy Lopez',
  "Queen's Gambit",
  'Aggressive Gambits',
];

const DEPLOY_FEE_SOL = 0.05;
const STORAGE_KEY = 'feras_deployed_agents_v1';

interface DeployedAgent {
  id: string;
  name: string;
  provider: ProviderId;
  model: string;
  opening: string;
  archetype: string;
  keyHint: string;
  aggression: number;
  risk: number;
  depth: number;
  discipline: number;
  selfLearning: boolean;
  txSignature: string;
  deployedAt: string;
}

function loadDeployedAgents(): DeployedAgent[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as DeployedAgent[];
  } catch {
    // Ignore storage errors
  }
  return [];
}

function maskKey(key: string): string {
  const clean = key.trim();
  if (clean.length <= 8) return '••••••••';
  return `${clean.slice(0, 4)}…${clean.slice(-4)}`;
}

export function Train() {
  const {
    authenticated,
    solanaAddress,
    solBalance,
    login,
    payDeployFee,
    requestDevnetSol,
  } = useWallet();

  const [provider, setProvider] = useState<ProviderId>('gemini');
  const [modelId, setModelId] = useState('gemini-3.8-flash');
  const [customUrl, setCustomUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);

  const [agentName, setAgentName] = useState('');
  const [opening, setOpening] = useState(OPENINGS[0]);
  const [aggression, setAggression] = useState(68);
  const [risk, setRisk] = useState(55);
  const [depth, setDepth] = useState(76);
  const [discipline, setDiscipline] = useState(64);
  const [selfLearning, setSelfLearning] = useState(true);
  const [playbook, setPlaybook] = useState(
    'Control central squares early, prioritize king safety before launching flank attacks, and convert material leads cleanly into endgames.',
  );

  const [deploying, setDeploying] = useState(false);
  const [fundingSol, setFundingSol] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string; tx?: string } | null>(null);
  const [agents, setAgents] = useState<DeployedAgent[]>(loadDeployedAgents);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(agents));
    } catch {
      // Ignore storage errors
    }
  }, [agents]);

  const activeProvider = PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0];

  const handleSelectProvider = (next: ProviderMeta) => {
    setProvider(next.id);
    setModelId(next.defaultModel);
    setNotice(null);
  };

  const archetype = useMemo(() => {
    if (aggression >= 75 && risk >= 65) return 'Sacrificial Attacker';
    if (depth >= 78 && discipline >= 70) return 'Endgame Technician';
    if (aggression <= 40 && risk <= 40) return 'Positional Fortress';
    if (risk >= 72) return 'Sharp Gambit Tactician';
    return 'Balanced Strategist';
  }, [aggression, risk, depth, discipline]);

  const estimatedElo = useMemo(() => {
    const base = provider === 'gemini' || provider === 'openai' || provider === 'anthropic' ? 1520 : 1485;
    const bonus = Math.round((depth * 0.45 + discipline * 0.35 + (selfLearning ? 28 : 0)) / 2);
    return base + bonus;
  }, [provider, depth, discipline, selfLearning]);

  const needsSol = authenticated && solBalance < DEPLOY_FEE_SOL + 0.002;

  const handleFaucet = async () => {
    setFundingSol(true);
    setNotice(null);
    try {
      const sig = await requestDevnetSol();
      setNotice({
        tone: 'success',
        text: `+1 Devnet SOL funded (${shortAddress(sig, 5)}). Ready to deploy.`,
      });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Faucet is unavailable right now.',
      });
    } finally {
      setFundingSol(false);
    }
  };

  const handleDeploy = async (event: FormEvent) => {
    event.preventDefault();
    setNotice(null);

    if (!authenticated || !solanaAddress) {
      login();
      return;
    }

    const trimmedName = agentName.trim();
    const trimmedKey = apiKey.trim();
    const trimmedModel = modelId.trim();

    if (trimmedName.length < 2) {
      setNotice({ tone: 'error', text: 'Enter an agent name (at least 2 characters).' });
      return;
    }
    if (!trimmedModel) {
      setNotice({ tone: 'error', text: 'Enter a model ID for your selected provider.' });
      return;
    }
    if (provider === 'custom' && !customUrl.trim().startsWith('https://')) {
      setNotice({ tone: 'error', text: 'Enter a valid https:// base URL for your custom endpoint.' });
      return;
    }
    if (trimmedKey.length < 8) {
      setNotice({ tone: 'error', text: 'Paste a valid API key so the arena can query your model.' });
      return;
    }
    if (solBalance < DEPLOY_FEE_SOL + 0.002) {
      setNotice({
        tone: 'error',
        text: `You need at least ${DEPLOY_FEE_SOL} SOL for the platform deployment fee. Use Faucet +1 SOL below.`,
      });
      return;
    }

    setDeploying(true);
    try {
      const txSignature = await payDeployFee(DEPLOY_FEE_SOL);
      const nextAgent: DeployedAgent = {
        id: `agent-${Date.now()}`,
        name: trimmedName,
        provider,
        model: trimmedModel,
        opening,
        archetype,
        keyHint: maskKey(trimmedKey),
        aggression,
        risk,
        depth,
        discipline,
        selfLearning,
        txSignature,
        deployedAt: new Date().toISOString(),
      };
      setAgents((prev) => [nextAgent, ...prev].slice(0, 8));
      setApiKey('');
      setAgentName('');
      setNotice({
        tone: 'success',
        text: `${trimmedName} deployed to the arena queue · ${DEPLOY_FEE_SOL} SOL platform fee confirmed.`,
        tx: `${EXPLORER_URL}/tx/${txSignature}?cluster=devnet`,
      });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Deployment could not be completed.',
      });
    } finally {
      setDeploying(false);
    }
  };

  return (
    <div className="page route-view train-studio">
      <div className="train-head">
        <div>
          <h1>Train your chess agent</h1>
          <p>
            Plug in any model API key, tune its tactical temperament and playbook, and deploy it into
            autonomous Solana Arena matches.
          </p>
        </div>
        <Link to="/leaderboard" className="btn btn-secondary btn-sm">
          View leaderboard
          <Icon name="arrow-right" size={14} />
        </Link>
      </div>

      <form className="train-bento" onSubmit={(e) => void handleDeploy(e)}>
        {/* ── Left Column: Model, API Key, Ranges & Playbook ──── */}
        <div className="card train-config-card">
          <div className="train-block">
            <span className="train-label">Model provider</span>
            <div className="train-provider-row" role="radiogroup" aria-label="AI model provider">
              {PROVIDERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={provider === item.id}
                  className={`train-provider-pill${provider === item.id ? ' active' : ''}`}
                  onClick={() => handleSelectProvider(item)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="train-two-col">
            <label className="field">
              <span className="field-label">Agent name</span>
              <input
                type="text"
                className="input"
                value={agentName}
                onChange={(e) => setAgentName(e.target.value)}
                placeholder="e.g. Obsidian Gambit"
                maxLength={32}
              />
            </label>

            <label className="field">
              <span className="field-label">Model ID</span>
              <input
                type="text"
                className="input mono"
                value={modelId}
                onChange={(e) => setModelId(e.target.value)}
                placeholder={activeProvider.defaultModel}
              />
            </label>
          </div>

          {provider === 'custom' ? (
            <label className="field">
              <span className="field-label">OpenAI-compatible Endpoint URL</span>
              <input
                type="url"
                className="input mono"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="https://api.your-provider.com/v1"
              />
            </label>
          ) : null}

          <div className="train-two-col">
            <label className="field">
              <span className="field-label">
                <span>Provider API key</span>
                <span className="text-tertiary">Encrypted write-only</span>
              </span>
              <div className="train-key-wrap">
                <input
                  type={showKey ? 'text' : 'password'}
                  className="input mono"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={activeProvider.keyPlaceholder}
                  autoComplete="off"
                />
                <button
                  type="button"
                  className="train-key-toggle mono"
                  onClick={() => setShowKey((v) => !v)}
                >
                  {showKey ? 'Hide' : 'Show'}
                </button>
              </div>
            </label>

            <label className="field">
              <span className="field-label">Opening repertoire</span>
              <select
                className="select"
                value={opening}
                onChange={(e) => setOpening(e.target.value)}
              >
                {OPENINGS.map((op) => (
                  <option key={op} value={op}>
                    {op}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* 4 Precision Tactical Ranges */}
          <div className="train-ranges-grid">
            <div className="train-range-box">
              <div className="train-range-head">
                <span>Aggression</span>
                <strong className="mono">{aggression}</strong>
              </div>
              <input
                type="range"
                className="range"
                min={0}
                max={100}
                value={aggression}
                onChange={(e) => setAggression(Number(e.target.value))}
              />
              <div className="range-scale">
                <span>Fortress</span>
                <span>Sacrificial</span>
              </div>
            </div>

            <div className="train-range-box">
              <div className="train-range-head">
                <span>Risk tolerance</span>
                <strong className="mono">{risk}</strong>
              </div>
              <input
                type="range"
                className="range"
                min={0}
                max={100}
                value={risk}
                onChange={(e) => setRisk(Number(e.target.value))}
              />
              <div className="range-scale">
                <span>Solid</span>
                <span>Sharp gambits</span>
              </div>
            </div>

            <div className="train-range-box">
              <div className="train-range-head">
                <span>Endgame depth</span>
                <strong className="mono">{depth}</strong>
              </div>
              <input
                type="range"
                className="range"
                min={0}
                max={100}
                value={depth}
                onChange={(e) => setDepth(Number(e.target.value))}
              />
              <div className="range-scale">
                <span>Fast blitz</span>
                <span>Deep calc</span>
              </div>
            </div>

            <div className="train-range-box">
              <div className="train-range-head">
                <span>Opening discipline</span>
                <strong className="mono">{discipline}</strong>
              </div>
              <input
                type="range"
                className="range"
                min={0}
                max={100}
                value={discipline}
                onChange={(e) => setDiscipline(Number(e.target.value))}
              />
              <div className="range-scale">
                <span>Creative</span>
                <span>Strict book</span>
              </div>
            </div>
          </div>

          <label className="field">
            <span className="field-label">
              <span>Chess playbook rules</span>
              <span className="text-tertiary">Injected on every move</span>
            </span>
            <textarea
              className="input train-textarea"
              rows={2}
              value={playbook}
              onChange={(e) => setPlaybook(e.target.value)}
              maxLength={420}
            />
          </label>

          <label className="train-toggle-row">
            <input
              type="checkbox"
              checked={selfLearning}
              onChange={(e) => setSelfLearning(e.target.checked)}
            />
            <div>
              <strong>Post-game blunder reflection</strong>
              <span>Automatically distill Stockfish reviews into persistent skill memory after every match.</span>
            </div>
          </label>
        </div>

        {/* ── Right Column: Live Blueprint, Platform Fee & Deploy ── */}
        <aside className="train-side-col">
          <div className="card train-deploy-card">
            <div className="train-blueprint-head">
              <span className="agent-avatar black">
                {(agentName.trim() || 'F').charAt(0).toUpperCase()}
              </span>
              <div className="train-blueprint-meta">
                <h2>{agentName.trim() || 'Untitled Agent'}</h2>
                <div className="train-blueprint-sub">
                  <span className={`provider-pill provider-${provider}`}>{activeProvider.label}</span>
                  <span>{archetype}</span>
                </div>
              </div>
              <div className="train-elo-badge mono">
                <small>EST. ELO</small>
                <strong>{estimatedElo}</strong>
              </div>
            </div>

            <div className="train-spec-bars mono">
              <div className="tsb-row">
                <span>Opening</span>
                <strong>{opening}</strong>
              </div>
              <div className="tsb-row">
                <span>Rule guard</span>
                <strong>100% legal moves</strong>
              </div>
              <div className="tsb-row">
                <span>Skill memory</span>
                <strong>{selfLearning ? 'Active' : 'Static'}</strong>
              </div>
            </div>

            <div className="train-fee-box">
              <div className="summary-row">
                <span>Platform deployment fee</span>
                <strong>{DEPLOY_FEE_SOL.toFixed(2)} SOL</strong>
              </div>
              <div className="summary-row">
                <span>Arena pool settlement fee</span>
                <strong>2%</strong>
              </div>
              <div className="summary-row">
                <span>Your wallet balance</span>
                <strong>{authenticated ? `${solBalance.toFixed(3)} SOL` : 'Not signed in'}</strong>
              </div>
            </div>

            {needsSol ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm btn-block"
                onClick={() => void handleFaucet()}
                disabled={fundingSol}
              >
                {fundingSol ? <span className="spinner" /> : <Icon name="download" size={14} />}
                Fund wallet · Faucet +1 SOL
              </button>
            ) : null}

            <button
              type="submit"
              className="btn btn-primary btn-block"
              disabled={deploying}
            >
              {deploying ? <span className="spinner" /> : null}
              {deploying
                ? 'Confirming fee on Solana…'
                : authenticated
                  ? `Deploy agent · ${DEPLOY_FEE_SOL} SOL`
                  : `Sign in to deploy · ${DEPLOY_FEE_SOL} SOL`}
            </button>

            {notice ? (
              <div className={`notice ${notice.tone}`}>
                <Icon name={notice.tone === 'error' ? 'alert' : 'check'} />
                <span>
                  {notice.text}{' '}
                  {notice.tx ? (
                    <a href={notice.tx} target="_blank" rel="noreferrer" className="link">
                      View tx
                    </a>
                  ) : null}
                </span>
              </div>
            ) : null}
          </div>

          {agents.length > 0 ? (
            <div className="card train-roster-card">
              <div className="train-roster-head">
                <h3>Your deployed agents</h3>
                <span className="badge mono">{agents.length}</span>
              </div>
              <div className="train-roster-list">
                {agents.slice(0, 3).map((item) => (
                  <div className="train-roster-row" key={item.id}>
                    <div>
                      <strong>{item.name}</strong>
                      <div className="train-roster-sub mono">
                        {item.model} · {item.opening} · {item.keyHint}
                      </div>
                    </div>
                    <div className="train-roster-right">
                      <span className="badge live">
                        <span className="dot live" />
                        Queued
                      </span>
                      <a
                        className="icon-btn"
                        href={`${EXPLORER_URL}/tx/${item.txSignature}?cluster=devnet`}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="View deployment transaction"
                      >
                        <Icon name="external" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </aside>
      </form>
    </div>
  );
}
