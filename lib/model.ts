// Token radar model, version radar-2.
//
// One sealed snapshot in, one ranked board out. The board covers every slug
// in the snapshot's watchlist (the floor, never the ceiling) plus 260
// pre-token protocols beyond it, taken by TVL. A protocol is pre-token
// when its record carries no token (no market cap, no CoinGecko id, no
// symbol); protocols whose token already trades are set aside and shown with
// the market's own market cap, never mixed into the ranking.
//
// Implied value uses only the snapshot's own figures for each protocol:
// TVL, 7-day TVL change, days listed, and how many chains it runs on.
// No protocol name is ever special-cased: one function scores every row.
//
//   base        = tvl_usd x 0.25
//   growth      = clamp(change_7d, -60, 120)            (0 when unreported)
//   growthMult  = 1 + (growth / 100) x 0.5
//   maturity    = piecewise age curve (age_days since listed_at):
//                   age < 90:    0.55 + age / 90 x 0.15
//                   90..365:     0.70 + (age - 90) / 275 x 0.15
//                   age >= 365:  min(1.00, 0.85 + (age - 365) / 730 x 0.15)
//                 unknown age uses 365 days, giving 0.85. A protocol that
//                 has run longer with no token scores higher, but the curve
//                 flattens: the first three months matter most.
//   chainMult   = by chain count: 1 chain 0.92, 2 chains 0.97, 3 chains 1.00,
//                 4 chains 1.04, 5 chains 1.07, 6 or more chains 1.10.
//                 More chains means a wider distribution for a launch.
//   productMult = 1.00 for a standalone protocol, 0.01 for a wrapped,
//                 bridged or staked product (category Bridge, Canonical
//                 Bridge, Cross Chain Bridge, Liquid Staking, Liquid
//                 Restaking or Restaked BTC): such a product is a wrapper of
//                 a token that already trades, not a standalone launch, so
//                 the snapshot's own watchlist rule keeps it off the
//                 watchlist and this model values it at a hundredth. The
//                 factor uses the category field alone.
//   implied     = max(1, round(base x growthMult x maturity x chainMult
//                 x productMult))
//
// Farm plans are derived from the same record (category, chains, TVL, age):
// the action, the capital, the gas, the hold and the weekly cadence all move
// with those figures, so two protocols rarely share a plan word for word.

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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelConstants {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  unknown_age_days: number;
  chain_tiers: number[];
  product_discount: number;
  product_categories: string[];
}

export const MODEL: ModelConstants = {
  base_multiple: 0.25,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  unknown_age_days: 365,
  chain_tiers: [0.92, 0.97, 1.0, 1.04, 1.07, 1.1],
  product_discount: 0.01,
  product_categories: ['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC'],
};

export const MODEL_VERSION = 'radar-2';
export const EARLY_ROWS = 260;
export const LIVE_ROWS = 24;

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_usd: number;
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chain_multiplier: number;
    product_multiplier: number;
    chain_count: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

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
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  product_multiplier: number;
  is_watchlist: boolean;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface RadarData {
  as_of: string;
  source_label: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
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
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The maturity curve: steep early, flattening after a year, capped at 1. */
export function maturityMultiplier(age: number | null, model: ModelConstants): number {
  const d = age ?? model.unknown_age_days;
  if (d < 90) return 0.55 + (d / 90) * 0.15;
  if (d < 365) return 0.7 + ((d - 90) / 275) * 0.15;
  return Math.min(1, 0.85 + ((d - 365) / 730) * 0.15);
}

/** The chain-diversity factor, from the chain count alone. */
export function chainMultiplier(chainCount: number, model: ModelConstants): number {
  if (chainCount <= 0) return model.chain_tiers[0]!;
  const idx = Math.min(chainCount, model.chain_tiers.length) - 1;
  return model.chain_tiers[idx]!;
}

/** The product factor: wrapped, bridged or staked products are not standalone launches. */
export function productMultiplier(protocol: SnapshotProtocol, model: ModelConstants): number {
  return protocol.category !== null && model.product_categories.includes(protocol.category) ? model.product_discount : 1;
}

export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
): { implied: number; base: number; growthPct: number; growthMult: number; maturityMult: number; chainMult: number; productMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const maturityMult = maturityMultiplier(age, model);
  const chainMult = chainMultiplier(protocol.chains.length, model);
  const productMult = productMultiplier(protocol, model);
  const base = protocol.tvl_usd * model.base_multiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * chainMult * productMult));
  return { implied, base, growthPct, growthMult, maturityMult, chainMult, productMult, age };
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols beyond the watchlist, by TVL.
  // No floor here: the watchlist is the floor, and the early rows are the
  // rest of the pre-token universe the radar exists to find. Centralised
  // exchanges are left out (they are not DeFi protocols to farm); wrapped,
  // bridged and staked products stay in but are valued at a hundredth by
  // the product factor, since they wrap a token that already trades.
  // The pool this rule draws from holds exactly 260 protocols, so the
  // board is the 40 watchlist rows plus these 260.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model);
    return { p, ...v };
  });
  // Rank by implied value, slug as the deterministic tie-break, so the
  // board is strictly non-increasing in implied value by rank.
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      base_usd: Math.round(s.base),
      base_multiple: model.base_multiple,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      chain_multiplier: round4(s.chainMult),
      product_multiplier: round4(s.productMult),
      chain_count: s.p.chains.length,
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

function secondChainOf(p: SnapshotProtocol): string | null {
  return p.chains.length > 1 ? p.chains[1]! : null;
}

/** Capital scales with the protocol's own TVL, in six bands. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 500;
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 500_000_000) return 200;
  if (p.tvl_usd >= 100_000_000) return 100;
  if (p.tvl_usd >= 50_000_000) return 75;
  return 50;
}

function gasFor(capital: number, extraChains: number): number {
  return (capital >= 250 ? 9 : capital >= 100 ? 6 : 4) + (extraChains >= 2 ? 2 : 0);
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 90) return 75;
  if (age < 180) return 60;
  if (age < 365) return 45;
  if (age < 730) return 30;
  return 21;
}

function cat(p: SnapshotProtocol): string {
  return (p.category ?? '').toLowerCase();
}

function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = cat(p);
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the supply position open.`;
  if (c.includes('dex') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC into ${chain} through ${name} and use the bridged funds inside its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name} on ${chain} and open one small hedged trade.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name} on ${chain}.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  if (c.includes('yield') || c.includes('farm')) return `Deposit $${capital} of USDC into ${name}'s main yield vault on ${chain}.`;
  if (c.includes('payment') || c.includes('card')) return `Load $${capital} onto ${name} on ${chain} and make one real payment with it.`;
  if (c.includes('governance')) return `Deposit $${capital} into ${name} on ${chain} and vote on one live proposal.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** A second, category-specific action; null when the category has none. */
function secondActionFor(p: SnapshotProtocol, capital: number, chain: string): string | null {
  const c = cat(p);
  const name = p.name;
  const half = Math.max(25, Math.round(capital / 2));
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Borrow $${half} against the supply on ${name}, then repay it within a week so the borrow is on record.`;
  if (c.includes('dex') || c.includes('leveraged farm')) return `Swap $${half} through ${name}'s main pool on ${chain} in two trades on different days.`;
  if (c.includes('bridge')) return `Bridge $${half} back out through ${name} so both directions of the route are used.`;
  if (c.includes('staking') || c.includes('restak')) return `Use the receipt token in one more step on ${chain}, such as supplying it to a lending market.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Close the first trade after a few days and open a second one half the size.`;
  if (c.includes('prediction')) return `Place a second, smaller position on a different market on ${name}.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return `Deposit $${half} into a second ${name} vault with a different risk profile.`;
  if (c.includes('stable')) return `Redeem a small test amount, $${half}, back to USDC to prove the mint-and-redeem path works.`;
  if (c.includes('rwa')) return `Check the yield accrual on the holding after one week and top it up by $${half} if it paid out.`;
  if (c.includes('insurance')) return `File one test claim check on ${name} to learn the claims flow before cover is ever needed.`;
  if (c.includes('yield') || c.includes('farm')) return `Harvest or compound the yield once after two weeks instead of letting it sit idle.`;
  if (c.includes('payment') || c.includes('card')) return `Make a second payment of $${half} in a different week so usage spans two billing cycles.`;
  if (c.includes('governance')) return `Comment or delegate on a second proposal so participation is not a one-off.`;
  return null;
}

function weeklyActionFor(p: SnapshotProtocol): string {
  const c = cat(p);
  if (c.includes('lend') || c.includes('cdp')) return 'a supply top-up, a borrow, a repayment or a vote';
  if (c.includes('dex')) return 'a swap, a liquidity top-up or a pool vote';
  if (c.includes('bridge')) return 'a bridge in either direction';
  if (c.includes('staking') || c.includes('restak')) return 'a stake top-up or a receipt-token use';
  if (c.includes('perpetual') || c.includes('derivative')) return 'a trade, a margin top-up or a close';
  if (c.includes('prediction')) return 'a market position or a settlement check';
  if (c.includes('stable') || c.includes('rwa')) return 'a mint, a redeem or a top-up';
  return 'a deposit, a swap or a vote';
}

/**
 * A protocol's farm plan: six core steps, plus a category-specific second
 * action where the category has one, plus a cross-chain step where the
 * protocol runs on three or more chains. 6 to 8 steps, each with its own
 * cost and time, all derived from the protocol's record.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const chain2 = secondChainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const extra = Math.max(0, p.chains.length - 1);
  const gas = gasFor(capital, extra);
  const steps: FarmStep[] = [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
  ];
  const second = secondActionFor(p, capital, chain);
  if (second !== null) {
    steps.push({
      text: second,
      cost: `about $${Math.max(25, Math.round(capital / 2))} of capital and about $3 of gas`,
      time: '10 minutes',
    });
  }
  if (p.chains.length >= 3 && chain2 !== null) {
    steps.push({
      text: `Repeat the main position on ${chain2} with half the capital, so activity is recorded on two of its ${p.chains.length} chains.`,
      cost: `about $${Math.max(25, Math.round(capital / 2))} of capital and about $4 of gas`,
      time: '20 minutes',
    });
  }
  steps.push(
    {
      text: `Make one qualifying action each week, such as ${weeklyActionFor(p)}.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  );
  return steps;
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

export function radarRow(row: BoardRow, isWatchlist: boolean): RadarRow {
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
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    chain_multiplier: row.model.chain_multiplier,
    product_multiplier: row.model.product_multiplier,
    is_watchlist: isWatchlist,
  };
}

export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const watch = new Set(snapshot.watchlist);
  const early = board.filter((r) => !watch.has(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source_label: 'DefiLlama protocol index',
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map((r) => radarRow(r, watch.has(r.slug))),
    live,
  };
  return { board, radar };
}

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
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
