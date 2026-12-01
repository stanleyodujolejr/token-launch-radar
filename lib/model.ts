// SIGNAL: the token launch radar's value model.
//
// The snapshot gives every protocol's TVL, seven-day TVL change, category, chains, market cap and the
// day DefiLlama began tracking it. It never gives an implied value, a ranking or a plan. This file turns
// those ten fields into one number per pre-token protocol and a farm plan derived from the same record:
//
//   base      = tvl_usd x base_multiple
//   momentum  = 1 + growth_weight x tanh(clamp(change_7d, growth_floor, growth_cap) / growth_scale)
//   tenure    = tenure_floor + tenure_range x sqrt(min(age_days, tenure_days) / tenure_days)
//   reach     = 1 + min(chains, chain_cap) x chain_weight
//   tilt      = CATEGORY_TILT[category] (category_default_tilt when the snapshot names none)
//   implied   = max(1, round(base x momentum x tenure x reach x tilt))
//
// Every constant is exported, shown in the dashboard and used by exactly one function. No protocol name
// is special-cased anywhere: the same arithmetic scores a $5M protocol and a $2B one. The protocol's
// live-token record (market cap, CoinGecko id, symbol) decides whether it enters the ranked board at
// all; those that already trade stay out of the ranking and are shown with the market's own figures.

/** One protocol as the sealed snapshot carries it: exactly ten fields. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The value model's constants: exported so the dashboard states exactly what the board ran. */
export interface ModelConstants {
  /** The multiple of TVL a pre-token protocol's fully diluted value would start from. */
  base_multiple: number;
  /** The share of a week's growth passed into value, before the tanh curve saturates it. */
  growth_weight: number;
  /** Seven-day growth below this percentage is clipped. */
  growth_floor: number;
  /** Seven-day growth above this percentage is clipped. */
  growth_cap: number;
  /** The tanh scale: a 45% week produces a little over three quarters of the full growth effect. */
  growth_scale: number;
  /** The tenure multiplier of a protocol tracked for zero days. */
  tenure_floor: number;
  /** The extra tenure multiplier earned by `tenure_days` of tracking. */
  tenure_range: number;
  /** Days of tracked history at which the tenure curve stops rising. */
  tenure_days: number;
  /** Days of history assumed when the snapshot has no `listed_at`. */
  unknown_age_days: number;
  /** Extra reach for each chain a protocol runs on, above the first. */
  chain_weight: number;
  /** The most chains the reach bonus counts. */
  chain_cap: number;
  /** The category tilt when the snapshot names no category. */
  category_default_tilt: number;
}

/** SIGNAL v1: one arithmetic instrument, every constant stated in the page. */
export const MODEL: ModelConstants = {
  base_multiple: 0.18,
  growth_weight: 0.5,
  growth_floor: -50,
  growth_cap: 150,
  growth_scale: 45,
  tenure_floor: 0.62,
  tenure_range: 0.38,
  tenure_days: 1460,
  unknown_age_days: 270,
  chain_weight: 0.025,
  chain_cap: 5,
  category_default_tilt: 0.95,
};

export const MODEL_VERSION = 'signal-1';

/**
 * How much of a protocol's value a token could plausibly capture, by the category the snapshot names.
 * Fee-earning businesses (exchanges, lending, perpetuals) sit at the top; wrappers, bridges and staking
 * vehicles, whose economics usually accrue to an asset that already trades, sit at the bottom. The tilt
 * is deliberately narrow (0.78 to 1.08): TVL stays the dominant term.
 */
export const CATEGORY_TILT: Readonly<Record<string, number>> = {
  Dexs: 1.08,
  Lending: 1.08,
  'Uncollateralized Lending': 1.04,
  'Collateral Markets': 1.03,
  CDP: 1.05,
  'CDP Manager': 1.0,
  Derivatives: 1.06,
  Options: 0.99,
  Synthetics: 0.98,
  Yield: 1.0,
  'Yield Aggregator': 0.96,
  'Leveraged Farming': 0.94,
  Farm: 0.94,
  'Basis Trading': 0.94,
  'Risk Curators': 1.02,
  'Onchain Capital Allocator': 0.98,
  RWA: 1.02,
  Indexes: 0.95,
  Launchpad: 1.05,
  'Prediction Market': 1.0,
  Insurance: 0.96,
  Payments: 1.0,
  Chain: 0.9,
  CeDeFi: 0.95,
  Privacy: 0.92,
  'Crypto Card Issuer': 0.95,
  Stablecoin: 0.9,
  'Stablecoin Wrapper': 0.88,
  'Dual-Token Stablecoin': 0.9,
  'Algo-Stables': 0.89,
  'Liquidity Manager': 0.95,
  'Token Locker': 0.88,
  'Governance Incentives': 0.9,
  Bridge: 0.82,
  'Cross Chain Bridge': 0.82,
  'Canonical Bridge': 0.8,
  'Liquid Staking': 0.8,
  'Liquid Restaking': 0.78,
  Restaking: 0.84,
  'Restaked BTC': 0.8,
  'Anchor BTC': 0.82,
  'Staking Pool': 0.82,
  'Decentralized BTC': 0.98,
};

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 200;

/** Categories whose TVL is a product of an asset that already trades, not a business of its own. */
const PRODUCT_CATEGORIES: ReadonlySet<string> = new Set([
  'CEX',
  'Bridge',
  'Cross Chain Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaking',
  'Restaked BTC',
  'Anchor BTC',
  'Staking Pool',
]);

/** A release marker at the end of a name: "Foo V2", "Foo v3", "Foo 2.0". */
const VERSION_MARKER = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A wrapped, staked or staking product named as such. */
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;

/** A protocol that begins with an exchange's name is that exchange's own. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/** A farm step before it is flattened to one string. */
export interface FarmStep {
  action: string;
  cost: string;
  time: string;
}

/** One ranked row: what board.json carries. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'records-no-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_usd: number;
    base_multiple: number;
    growth_pct: number;
    momentum: number;
    tenure: number;
    reach: number;
    category_tilt: number;
  };
  farm_steps: string[];
}

/** A row as the page receives it: board fields plus the farm plan, so page and board agree. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  base_usd: number;
  growth_pct: number;
  momentum: number;
  tenure: number;
  reach: number;
  category_tilt: number;
  farm_steps: string[];
}

/** A protocol whose record carries a live token: shown, never ranked. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  age_days: number | null;
  symbol: string | null;
}

/** Everything data.js carries. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model: ModelConstants;
  category_tilt: Readonly<Record<string, number>>;
  protocol_count: number;
  pre_token_count: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_count: number;
  rows: RadarRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function round(n: number, places: number): number {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

/** Whole days between the snapshot's date and the day the protocol was first tracked; null if unknown. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const end = Date.parse(`${asOf}T00:00:00Z`);
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(end) || !Number.isFinite(start)) return null;
  return Math.max(0, Math.floor((end - start) / DAY_MS));
}

/** The category's tilt, or the default when the snapshot names none it knows. */
export function categoryTilt(category: string | null): number {
  if (category === null) return MODEL.category_default_tilt;
  return CATEGORY_TILT[category] ?? MODEL.category_default_tilt;
}

/** The score of one protocol under `model`, with each factor kept for the detail view. */
export interface Score {
  implied: number;
  baseUsd: number;
  growthPct: number;
  momentum: number;
  tenure: number;
  reach: number;
  tilt: number;
  age: number | null;
}

/** The five factors, multiplied, rounded to whole dollars. No names, no hand-tuned rows. */
export function impliedValue(protocol: SnapshotProtocol, asOf: string, model: ModelConstants = MODEL): Score {
  const age = ageDays(asOf, protocol.listed_at);
  const clipped = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(protocol.change_7d, 0)));
  const baseUsd = protocol.tvl_usd * model.base_multiple;
  const momentum = 1 + model.growth_weight * Math.tanh(clipped / model.growth_scale);
  const aged = Math.min(Math.max(age ?? model.unknown_age_days, 0), model.tenure_days);
  const tenure = model.tenure_floor + model.tenure_range * Math.sqrt(aged / model.tenure_days);
  const reach = 1 + Math.min(Math.max(protocol.chains.length, 0), model.chain_cap) * model.chain_weight;
  const tilt = categoryTilt(protocol.category);
  const implied = Math.max(1, Math.round(baseUsd * momentum * tenure * reach * tilt));
  return { implied, baseUsd, growthPct: clipped, momentum, tenure, reach, tilt, age };
}

/** Whether the snapshot's record for a protocol carries no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a pre-token protocol is a subject worth ranking: not an exchange, not a bridge or staking
 * vehicle of an asset that already trades, not a versioned pool or a wrapped/staked product by name.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSION_MARKER.test(p.name)) return false;
  if (PRODUCT_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

function compareSlug(a: SnapshotProtocol, b: SnapshotProtocol): number {
  return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
}

/**
 * The board's subjects: every watchlist protocol (the floor, never a ceiling) plus the most valuable
 * pre-token protocols below the floor, so the radar looks past the house's list. Live-token protocols
 * are never subjects.
 */
export function selectSubjects(snapshot: Snapshot, earlyRows: number = EARLY_ROWS): SnapshotProtocol[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined && isPreToken(p)) chosen.set(slug, p);
  }
  const belowFloor = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || compareSlug(a, b))
    .slice(0, Math.max(0, earlyRows));
  for (const p of belowFloor) chosen.set(p.slug, p);
  return [...chosen.values()];
}

/** The board: strongest implied value first, ranks 1..n, every row under the same arithmetic. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const scored = selectSubjects(snapshot).map((p) => ({ p, score: impliedValue(p, snapshot.as_of, model) }));
  scored.sort((a, b) => b.score.implied - a.score.implied || compareSlug(a.p, b.p));
  return scored.map(({ p, score }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    mcap_usd: p.mcap_usd,
    listed_at: p.listed_at,
    gecko_id: p.gecko_id,
    symbol: p.symbol,
    token_status: 'records-no-token',
    age_days: score.age,
    implied_value_usd: score.implied,
    model: {
      base_usd: Math.round(score.baseUsd),
      base_multiple: model.base_multiple,
      growth_pct: round(score.growthPct, 2),
      momentum: round(score.momentum, 4),
      tenure: round(score.tenure, 4),
      reach: round(score.reach, 4),
      category_tilt: score.tilt,
    },
    farm_steps: farmPlan(p, score.age).map(stepText),
  }));
}

const CHAINS_OF_GAS: ReadonlySet<string> = new Set([
  'Ethereum',
  'Ethereum PoW',
  'Bitcoin',
  'Arbitrum',
  'Optimism',
  'Base',
  'Polygon',
  'Avalanche',
  'BNB Smart Chain',
  'Binance',
  'Solana',
  'Tron',
  'Sui',
]);

/** A gas figure a reader can budget for one transaction on the protocol's first chain. */
function gasFor(p: SnapshotProtocol): string {
  const chain = p.chains[0] ?? '';
  if (chain === 'Ethereum' || chain === 'Bitcoin') return 'about $6 of gas';
  if (chain === 'Solana' || chain === 'Sui' || chain === 'Tron') return 'under $0.50 of gas';
  if (CHAINS_OF_GAS.has(chain)) return 'about $1 of gas';
  return 'about $2 of gas';
}

/** The position size a farm plan asks for, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 10_000_000_000) return 400;
  if (p.tvl_usd >= 2_000_000_000) return 250;
  if (p.tvl_usd >= 500_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 60;
}

/** How long a position should stay put: younger protocols get longer qualifying windows. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  if (age < 730) return 30;
  return 21;
}

/** The main action, chosen from the category and written with the protocol's chain and size. */
function mainAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('credit')) {
    return `Supply $${capital} of USDC to ${p.name} on ${chain} and borrow no more than a fifth of it back.`;
  }
  if (c.includes('dex') || c.includes('farm') || c.includes('liquidity')) {
    return `Provide $${capital} of a USDC pair to ${p.name}'s deepest pool on ${chain} and leave it in place.`;
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('rwa') || c.includes('index') || c.includes('vault')) {
    return `Deposit $${capital} into ${p.name}'s largest vault on ${chain} and keep the vault shares.`;
  }
  if (c.includes('stable')) {
    return `Mint or deposit $${capital} of a stable asset through ${p.name} on ${chain} and hold the receipt.`;
  }
  if (c.includes('staking') || c.includes('restak')) {
    return `Stake $${capital} of ${chain}'s staking asset through ${p.name} and keep the receipt token.`;
  }
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('option') || c.includes('synthetic') || c.includes('basis')) {
    return `Deposit $${capital} of USDC as margin on ${p.name} and keep one small hedge open.`;
  }
  if (c.includes('insurance')) {
    return `Buy $${capital} of cover from ${p.name} on ${chain} and keep the policy active.`;
  }
  if (c.includes('prediction')) {
    return `Fund $${capital} and place one position on ${p.name}'s most liquid market.`;
  }
  if (c.includes('payment') || c.includes('chain') || c.includes('launchpad') || c.includes('locker') || c.includes('governance')) {
    return `Put $${capital} of ${chain} assets to work through ${p.name} and keep the position open.`;
  }
  return `Deposit $${capital} of USDC into ${p.name} on ${chain} and keep the position open across the snapshot.`;
}

/** The second position the plan asks for: more than one kind of activity from the same wallet. */
function secondAction(p: SnapshotProtocol, capital: number): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('credit')) {
    return `Repay the borrow on ${p.name} after a week so the wallet shows both a supply and a clean repayment.`;
  }
  if (c.includes('dex') || c.includes('farm') || c.includes('liquidity')) {
    return `Hold half of the ${p.name} position in USDC so a drawdown does not force you out of the pool.`;
  }
  if (c.includes('staking') || c.includes('restak')) {
    return `Keep the ${p.name} receipt token in the same wallet rather than selling or re-staking it elsewhere.`;
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('rwa') || c.includes('index') || c.includes('vault')) {
    return `Add a smaller second position in another ${p.name} vault so the address is not a one-off depositor.`;
  }
  return `Make a second, smaller transaction on ${p.name} a few days later, such as a claim, a vote or a swap.`;
}

/**
 * A farm plan: eight steps, each a concrete action with what it costs and how long it takes. It follows
 * the protocol's category, first chain, TVL and tokenless age; it never keys on a protocol's name.
 */
export function farmPlan(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = p.chains[0] ?? 'its main chain';
  const capital = capitalFor(p);
  const gas = gasFor(p);
  const hold = holdDaysFor(age);
  const started = p.listed_at ?? 'its first tracked day';
  return [
    {
      action: `Open a fresh wallet for this farm only, fund it from an address you already control, and keep its seed phrase offline.`,
      cost: 'nothing to open it, plus the first transaction gas',
      time: '10 minutes',
    },
    {
      action: `Send exactly $${capital} of USDC to that wallet and write down the amount; this is the whole position, not a first slice.`,
      cost: `$${capital} of capital and ${gas} to move it`,
      time: '15 minutes for the transfer to confirm',
    },
    {
      action: mainAction(p, capital, chain),
      cost: `$${capital} plus ${gas}`,
      time: '20 minutes to open',
    },
    {
      action: secondAction(p, capital),
      cost: 'no new capital, about $1 of gas',
      time: '10 minutes, a few days later',
    },
    {
      action: `Return once a week for four weeks and make one qualifying move on ${p.name}: a swap, a deposit, a repayment or a vote.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week for 4 weeks',
    },
    {
      action: `Keep the position untouched for ${hold} days from ${started}, so the activity spans several of the protocol's own TVL prints.`,
      cost: `the $${capital} stays in the protocol`,
      time: `${hold} days`,
    },
    {
      action: `Find ${p.name}'s official site and rewards page from its own documentation, bookmark that page, and never claim from a link sent in a message.`,
      cost: 'free to check, and never pay a fee to claim',
      time: '5 minutes now, 10 minutes before exit',
    },
    {
      action: `Log the wallet, the entry date, the amount and every transaction hash, then review the log before you add size or unwind.`,
      cost: 'nothing but the writing',
      time: '5 minutes now and 5 at exit',
    },
  ];
}

/** One farm step as the string board.json carries: action, cost and time, inside 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.action} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596).trimEnd()}...`;
  if (s.length < 20) s = `${s} Keep the position and check the protocol's own page.`;
  return s;
}

/** Every protocol whose record carries a live token, largest market cap first. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => (b.mcap_usd ?? -1) - (a.mcap_usd ?? -1) || b.tvl_usd - a.tvl_usd || compareSlug(a, b))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      age_days: ageDays(snapshot.as_of, p.listed_at),
      symbol: p.symbol,
    }));
}

function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    base_usd: row.model.base_usd,
    growth_pct: row.model.growth_pct,
    momentum: row.model.momentum,
    tenure: row.model.tenure,
    reach: row.model.reach,
    category_tilt: row.model.category_tilt,
    farm_steps: row.farm_steps,
  };
}

/** The board, the live set and the model, as the page receives them. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  return {
    board,
    radar: {
      as_of: snapshot.as_of,
      source: snapshot.source,
      floor_usd: snapshot.floor_usd,
      model_version: MODEL_VERSION,
      model,
      category_tilt: CATEGORY_TILT,
      protocol_count: snapshot.protocols.length,
      pre_token_count: snapshot.protocols.filter(isPreToken).length,
      watchlist_size: snapshot.watchlist.length,
      board_size: board.length,
      early_size: board.filter((r) => !watchlist.has(r.slug)).length,
      live_count: live.length,
      rows: board.map(radarRow),
      live,
    },
  };
}

/** The snapshot out of a file's text, refused unless it has the shape this model reads. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no positive whole floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const seen = new Set<string>();
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || p.slug.length === 0) throw new SnapshotError(`snapshot.json's protocol ${i} has no slug`);
    if (typeof p.name !== 'string' || p.name.trim().length === 0) throw new SnapshotError(`snapshot.json's protocol ${i} has no name`);
    if (seen.has(p.slug)) throw new SnapshotError(`snapshot.json lists ${p.slug} twice`);
    seen.add(p.slug);
    if (typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd) || p.tvl_usd < 0) throw new SnapshotError(`snapshot.json's protocol ${i} has no valid TVL`);
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: Math.trunc(p.tvl_usd),
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? Math.trunc(p.mcap_usd) : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' && p.symbol.length > 0 ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: [...new Set(o.watchlist as string[])],
  };
}

/** Rows the gate would refuse, and why; null when the board passes every shape rule. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot, model: ModelConstants = MODEL): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set<string>();
  for (const r of board) {
    if (slugs.has(r.slug)) return `${r.slug} appears twice`;
    slugs.add(r.slug);
    if (!Number.isSafeInteger(r.rank) || r.rank < 1) return `${r.slug} has rank ${r.rank}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd < 1 || r.implied_value_usd > 100_000_000_000_000) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
    if (r.name.trim().length === 0) return `${r.slug} has no name`;
    if (r.token_status !== 'records-no-token') return `${r.slug} is not marked pre-token`;
    if (!Array.isArray(r.farm_steps) || r.farm_steps.length < 3 || r.farm_steps.length > 12) {
      return `${r.slug} has ${Array.isArray(r.farm_steps) ? r.farm_steps.length : 'no'} farm steps`;
    }
    for (const step of r.farm_steps) {
      const t = step.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    const again = impliedValue(snapshot.protocols.find((p) => p.slug === r.slug)!, snapshot.as_of, model);
    if (again.implied !== r.implied_value_usd) return `${r.slug}: board says $${r.implied_value_usd}, the model says $${again.implied}`;
  }
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}, not ${i + 1}`;
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `rank ${i + 1} outranks rank ${i} on implied value`;
  }
  if (new Set(board.map((r) => r.implied_value_usd)).size < 2) return 'every row shares one implied value';
  return null;
}

/** data.js: the whole dashboard dataset in one script assignment, so the page needs no network. */
export function dataScript(radar: RadarData): string {
  return `window.SIGNAL=${JSON.stringify(radar)};\n`;
}
