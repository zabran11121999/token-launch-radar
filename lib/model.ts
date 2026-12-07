export const MODEL_VERSION = "radar-2" as const;
export const EARLY_ROWS = 1000;
export const LIVE_ROWS = 24;

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  /** ISO date/time, Unix seconds, or Unix milliseconds. */
  listed_at: string | number | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  watchlist: string[];
  protocols: SnapshotProtocol[];
}

export interface ModelConstants {
  readonly growth_damp: number;
  readonly growth_scale: number;
  readonly growth_cap: number;
  readonly growth_floor: number;
  readonly maturity_floor: number;
  readonly maturity_range: number;
  readonly maturity_scale: number;
  readonly unknown_age_days: number;
  readonly chain_step: number;
  readonly chain_max_steps: number;
  readonly multiple_floor: number;
  readonly multiple_cap: number;
  readonly shrink: number;
  /** A category needs at least this many token-bearing samples before its own
   * median is trusted; fewer samples fall back to the global median. */
  readonly min_category_samples: number;
}

export const MODEL: Readonly<ModelConstants> = Object.freeze({
  growth_damp: 0.45,
  growth_scale: 25,
  growth_cap: 120,
  growth_floor: -60,
  maturity_floor: 0.7,
  maturity_range: 0.45,
  maturity_scale: 540,
  unknown_age_days: 365,
  chain_step: 0.04,
  chain_max_steps: 5,
  multiple_floor: 0.05,
  multiple_cap: 0.8,
  shrink: 4,
  min_category_samples: 3,
});

export interface CategoryRefs {
  byCategory: Record<string, { multiple: number; n: number }>;
  global: number;
}

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

export interface ModelBreakdown {
  category_multiple: number;
  category_n: number;
  global_multiple: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  age_days: number | null;
}

export interface BoardRow extends SnapshotProtocol {
  rank: number;
  age_days: number | null;
  implied_value_usd: number;
  model: ModelBreakdown;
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
  listed_at: string | number | null;
  age_days: number | null;
  implied_value_usd: number;
  category_multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  farm_steps: string[];
}

export interface LiveRow extends SnapshotProtocol {
  rank: number;
}

export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

export interface RadarData extends BoardSummary {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: typeof MODEL_VERSION;
  rows: RadarRow[];
  live: LiveRow[];
  category_refs: CategoryRefs;
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SnapshotError";
  }
}

const DAY_MS = 86_400_000;
const FALLBACK_MULTIPLE = 0.205;
const VERSION_MARKER = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

function clamp(value: number, lower: number, upper: number): number {
  return Math.min(upper, Math.max(lower, value));
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function compareSlug(
  a: { slug: string },
  b: { slug: string },
): number {
  return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return FALLBACK_MULTIPLE;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : sorted[middle - 1] / 2 + sorted[middle] / 2;
}

function calendarDateMs(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const milliseconds = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(milliseconds)) return null;
  return new Date(milliseconds).toISOString().slice(0, 10) === value
    ? milliseconds
    : null;
}

function listedAtMs(value: string | number | null): number | null {
  if (value === null) return null;

  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return null;
    const milliseconds = value < 100_000_000_000 ? value * 1000 : value;
    return Number.isFinite(new Date(milliseconds).getTime())
      ? milliseconds
      : null;
  }

  if (typeof value !== "string") return null;
  const date = calendarDateMs(value);
  if (date !== null) return date;

  // Require an explicit timezone, avoiding machine-local date interpretation.
  const timestamp =
    /^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-](\d{2}):(\d{2}))$/;
  const match = timestamp.exec(value);
  if (!match || calendarDateMs(value.slice(0, 10)) === null) return null;
  if (
    Number(match[1]) > 23 ||
    Number(match[2]) > 59 ||
    Number(match[3]) > 59 ||
    (match[5] !== undefined && Number(match[5]) > 23) ||
    (match[6] !== undefined && Number(match[6]) > 59)
  ) {
    return null;
  }

  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds) ? milliseconds : null;
}

export function ageDays(
  asOf: string,
  listedAt: SnapshotProtocol["listed_at"],
): number | null {
  const end = calendarDateMs(asOf);
  const start = listedAtMs(listedAt);
  if (end === null || start === null) return null;
  return Math.max(0, Math.floor((end - start) / DAY_MS));
}

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

export function isRankable(p: SnapshotProtocol): boolean {
  return (
    isPreToken(p) &&
    p.category !== "CEX" &&
    !VERSION_MARKER.test(p.name)
  );
}

function isTokenBearing(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null && p.mcap_usd > 0;
}

export function categoryRefs(snapshot: Snapshot): CategoryRefs {
  const samples = new Map<string, number[]>();
  const all: number[] = [];

  for (const p of snapshot.protocols) {
    if (p.category !== null && !samples.has(p.category)) {
      samples.set(p.category, []);
    }
    if (!isTokenBearing(p) || p.tvl_usd <= 0) continue;

    const ratio = (p.mcap_usd as number) / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;

    // Winsorise: a single protocol whose market cap is many times its TVL
    // (a thin TVL, a token that trades far beyond the tracked value) must
    // not set a whole category's multiple. Cap each ratio at 2x first.
    const winsorised = Math.min(ratio, 2);
    all.push(winsorised);
    if (p.category !== null) samples.get(p.category)!.push(winsorised);
  }

  const global = median(all);
  const byCategory: CategoryRefs["byCategory"] = Object.create(null);

  for (const category of [...samples.keys()].sort()) {
    const values = samples.get(category)!;
    const n = values.length;
    // A category with fewer than min_category_samples token-bearing
    // protocols has no trustworthy median of its own (one outlier, e.g. a
    // 400x or 3x ratio, would set it): it uses the global median instead.
    // Otherwise shrink the category median toward the global median.
    const denominator = n + MODEL.shrink;
    const multiple = n < MODEL.min_category_samples
      ? global
      : (n / denominator) * median(values) +
        (MODEL.shrink / denominator) * global;

    byCategory[category] = {
      multiple: clamp(multiple, MODEL.multiple_floor, MODEL.multiple_cap),
      n,
    };
  }

  return { byCategory, global };
}

function score(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  refs?: CategoryRefs,
): { value: number; breakdown: ModelBreakdown } {
  const global = refs?.global ?? FALLBACK_MULTIPLE;
  const reference = protocol.category !== null &&
    refs !== undefined &&
    Object.prototype.hasOwnProperty.call(refs.byCategory, protocol.category)
    ? refs.byCategory[protocol.category]
    : undefined;

  const categoryMultiple = clamp(
    reference?.multiple ?? global,
    model.multiple_floor,
    model.multiple_cap,
  );
  const growth = clamp(
    protocol.change_7d ?? 0,
    model.growth_floor,
    model.growth_cap,
  );
  const growthMultiplier = 1 +
    model.growth_damp *
      Math.sign(growth) *
      Math.log1p(Math.abs(growth) / model.growth_scale) /
      Math.log1p(model.growth_cap / model.growth_scale);

  const age = ageDays(asOf, protocol.listed_at);
  const effectiveAge = age ?? model.unknown_age_days;
  const maturityMultiplier = model.maturity_floor +
    model.maturity_range * (1 - Math.exp(-effectiveAge / model.maturity_scale));
  const chainMultiplier = 1 + model.chain_step * Math.min(
    Math.max(protocol.chains.length - 1, 0),
    model.chain_max_steps,
  );

  const value = Math.max(1, Math.round(
    protocol.tvl_usd *
      categoryMultiple *
      growthMultiplier *
      maturityMultiplier *
      chainMultiplier,
  ));

  if (!Number.isSafeInteger(value)) {
    throw new SnapshotError(`Unsafe implied value for ${protocol.slug}`);
  }

  return {
    value,
    breakdown: {
      // Multipliers are stored at full precision (not rounded): the
      // dashboard recomputes implied value from them, and rounding here
      // would make its recomputation differ from board.json by a few
      // dollars in ten million. Display code rounds to 2dp.
      category_multiple: categoryMultiple,
      category_n: reference?.n ?? 0,
      global_multiple: round4(global),
      growth_pct: round4(growth),
      growth_multiplier: growthMultiplier,
      maturity_multiplier: maturityMultiplier,
      chain_multiplier: chainMultiplier,
      age_days: age,
    },
  };
}

export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants = MODEL,
  refs?: CategoryRefs,
): number {
  return score(protocol, asOf, model, refs).value;
}

function capitalFor(tvl: number): number {
  return tvl >= 5_000_000_000 ? 250
    : tvl >= 1_000_000_000 ? 150
    : tvl >= 100_000_000 ? 100
    : 50;
}

function holdDaysFor(age: number | null): number {
  return age === null ? 45 : age < 180 ? 60 : age < 365 ? 45 : 30;
}

function gasFor(chain: string): { low: number; high: number } {
  switch (chain.trim().toLowerCase()) {
    case "ethereum":
      return { low: 3, high: 12 };
    case "solana":
      return { low: 0.02, high: 0.02 };
    case "base":
    case "arbitrum":
    case "optimism":
    case "polygon":
      return { low: 0.5, high: 2 };
    case "bnb chain":
      return { low: 0.3, high: 0.3 };
    default:
      return { low: 1, high: 5 };
  }
}

function dollars(value: number): string {
  return `$${Number.isInteger(value) ? value.toFixed(0) : value.toFixed(2)}`;
}

function gasText(chain: string): string {
  const gas = gasFor(chain);
  return gas.low === gas.high
    ? `about ${dollars(gas.high)} gas`
    : `${dollars(gas.low)} to ${dollars(gas.high)} gas`;
}

interface CategoryAction {
  initial: string;
  weekly: string;
  exit: string;
}

function actionFor(category: string | null): CategoryAction {
  const c = (category ?? "").toLowerCase();

  if (c.includes("lending") || c.includes("cdp")) {
    return {
      initial: "Supply",
      weekly: "supply $5 more to the existing lending position",
      exit: "withdraw supplied assets and repay any outstanding debt",
    };
  }
  if (c.includes("dex") || c.includes("yield")) {
    return {
      initial: "Provide liquidity worth",
      weekly: "add $5 to the existing liquidity position",
      exit: "remove liquidity and withdraw the underlying assets",
    };
  }
  if (c.includes("bridge")) {
    return {
      initial: "Bridge",
      weekly: "bridge $5 on a supported route and record both transaction IDs",
      exit: "complete pending transfers and bridge funds back",
    };
  }
  if (c.includes("staking") || c.includes("restaking")) {
    return {
      initial: "Stake",
      weekly: "stake an additional $5 and check the withdrawal queue",
      exit: "request unstaking, wait for the queue, and redeem assets",
    };
  }
  if (c.includes("perpetual") || c.includes("derivative")) {
    return {
      initial: "Deposit margin worth",
      weekly: "add $5 of collateral and check margin requirements",
      exit: "close open positions, settle liabilities, and withdraw margin",
    };
  }
  if (c.includes("prediction")) {
    return {
      initial: "Fund a position worth",
      weekly: "fund one $5 prediction position within the planned loss budget",
      exit: "close or settle positions and withdraw available balances",
    };
  }
  if (c.includes("risk curator") || c.includes("allocator")) {
    return {
      initial: "Deposit into a vault an amount of",
      weekly: "add $5 to the selected vault and review its allocation",
      exit: "request vault redemption and withdraw after any waiting period",
    };
  }
  if (c.includes("rwa")) {
    return {
      initial: "Mint a yield asset worth",
      weekly: "add $5 to the yield asset if eligible and above its minimum",
      exit: "redeem the yield asset using its published redemption process",
    };
  }
  if (c.includes("stable")) {
    return {
      initial: "Mint or deposit a stable asset worth",
      weekly: "mint or deposit $5 of the supported stable asset",
      exit: "redeem deposited assets and repay any minted stable liabilities",
    };
  }
  if (c.includes("insurance")) {
    return {
      initial: "Buy cover with a maximum premium budget of",
      weekly: "review active cover and make a $5 top-up only if supported",
      exit: "cancel renewals and withdraw any refundable unused balance",
    };
  }

  return {
    initial: "Deposit USDC worth",
    weekly: "add $5 USDC to the existing supported position",
    exit: "withdraw deposited USDC and close the remaining position",
  };
}

export function stepText(step: FarmStep): string {
  return `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
}

export function farmSteps(
  p: SnapshotProtocol,
  age: number | null,
): FarmStep[] {
  const capital = capitalFor(p.tvl_usd);
  const extra = capital / 2;
  const holdDays = holdDaysFor(age);
  const first = p.chains[0] ?? "the supported chain";
  const second = p.chains[1];
  const gas = gasText(first);
  const reserve = dollars(gasFor(first).high * 3);
  const action = actionFor(p.category);

  return [
    {
      text:
        "Create a fresh wallet, write its seed offline, and verify the backup " +
        "without entering it into a website.",
      cost: "$0 setup",
      time: "10 minutes",
    },
    {
      text:
        `${action.initial} ${dollars(capital)} on ${first} through ${p.name}. ` +
        "Check supported assets, minimums, and withdrawal terms before signing.",
      cost: `${dollars(capital)} capital or premium budget plus ${gas}`,
      time: "15 minutes",
    },
    {
      text:
        `Once every 7 days on ${first}, ${action.weekly}. ` +
        "Check the published qualification rules; activity does not guarantee rewards.",
      cost: `$5 weekly activity budget plus ${gas} per week`,
      time: "5 minutes every 7 days",
    },
    second !== undefined
      ? {
          text:
            `Use ${p.name} on ${second} for a second supported position. ` +
            `Allocate ${dollars(extra)} and verify the destination before moving funds.`,
          cost: `${dollars(extra)} additional budget plus ${gasText(second)}`,
          time: "15 minutes",
        }
      : {
          text:
            `Add a second supported position on ${first} through ${p.name} ` +
            `with ${dollars(extra)} to add depth; verify its independent withdrawal terms.`,
          cost: `${dollars(extra)} additional budget plus ${gas}`,
          time: "15 minutes",
        },
    {
      text:
        `Hold the eligible position for at least ${holdDays} days across snapshots. ` +
        "Save dated balance evidence and check position health every 7 days.",
      cost: "$0 scheduled transactions; existing capital remains exposed",
      time: `${holdDays} days holding plus 5 minutes every 7 days`,
    },
    {
      text:
        "Claim only through the protocol's own published points or rewards link. " +
        "Never pay to claim, share a seed, or sign an unexplained approval.",
      cost: "$0 paid to claim",
      time: "5 minutes to verify the published link",
    },
    {
      text:
        `Keep a farm log of dates, chains, amounts, fees, and transaction IDs. ` +
        `To exit, ${action.exit}. Keep ${reserve} of native gas on ${first}` +
        (second !== undefined
          ? ` and ${dollars(gasFor(second).high * 3)} on ${second}`
          : "") +
        " until withdrawals finish.",
      cost:
        `${gas} per exit transaction; ${reserve} first-chain gas reserve`,
      time: "10 minutes to log and submit exits; check settlement every 24 hours",
    },
  ];
}

function assembleBoard(
  snapshot: Snapshot,
  model: ModelConstants,
  refs: CategoryRefs,
): BoardRow[] {
  const watchlist = new Set(snapshot.watchlist);
  const available = new Set(snapshot.protocols.map((p) => p.slug));

  for (const slug of watchlist) {
    if (!available.has(slug)) {
      throw new SnapshotError(`Watchlist protocol is missing: ${slug}`);
    }
  }

  const early = snapshot.protocols.filter(
    (p) => !watchlist.has(p.slug) &&
      isRankable(p) &&
      p.tvl_usd < snapshot.floor_usd,
  );

  // Fail visibly rather than silently omit eligible protocols.
  if (early.length > EARLY_ROWS) {
    throw new SnapshotError(`Early board exceeds safety cap ${EARLY_ROWS}`);
  }

  const selected = snapshot.protocols.filter((p) => watchlist.has(p.slug));
  selected.push(...early);

  const rows = selected.map((p): BoardRow => {
    const scored = score(p, snapshot.as_of, model, refs);
    return {
      ...p,
      chains: [...p.chains],
      rank: 0,
      age_days: scored.breakdown.age_days,
      implied_value_usd: scored.value,
      model: scored.breakdown,
      farm_steps: farmSteps(p, scored.breakdown.age_days).map(stepText),
    };
  });

  rows.sort((a, b) =>
    b.implied_value_usd - a.implied_value_usd || compareSlug(a, b)
  );
  rows.forEach((row, index) => {
    row.rank = index + 1;
  });
  return rows;
}

export function buildBoard(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): BoardRow[] {
  return assembleBoard(snapshot, model, categoryRefs(snapshot));
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => isTokenBearing(p) && p.category !== "CEX")
    .sort((a, b) =>
      (b.mcap_usd as number) - (a.mcap_usd as number) || compareSlug(a, b)
    )
    .slice(0, LIVE_ROWS)
    .map((p, index) => ({
      ...p,
      chains: [...p.chains],
      rank: index + 1,
    }));
}

export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: [...row.chains],
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    category_multiple: row.model.category_multiple,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    chain_multiplier: row.model.chain_multiplier,
    farm_steps: [...row.farm_steps],
  };
}

export function buildRadar(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): RadarData {
  const refs = categoryRefs(snapshot);
  const board = assembleBoard(snapshot, model, refs);
  const live = liveRows(snapshot);
  const watchlist = new Set(snapshot.watchlist);

  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: { ...model },
    model_version: MODEL_VERSION,
    watchlist_size: watchlist.size,
    board_size: board.length,
    early_size: board.filter((row) => !watchlist.has(row.slug)).length,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
    category_refs: refs,
  };
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new SnapshotError(`${path} must be an object`);
  }
  return value as Record<string, unknown>;
}

function requiredString(value: unknown, path: string): string {
  if (typeof value !== "string" || value.length === 0 || value.trim() !== value) {
    throw new SnapshotError(`${path} must be a nonempty trimmed string`);
  }
  return value;
}

function nullableString(value: unknown, path: string): string | null {
  return value === null ? null : requiredString(value, path);
}

function finiteNumber(value: unknown, path: string, nonnegative = false): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    (nonnegative && value < 0)
  ) {
    throw new SnapshotError(`${path} must be a finite${nonnegative ? " nonnegative" : ""} number`);
  }
  return value;
}

function nullableNumber(
  value: unknown,
  path: string,
  nonnegative = false,
): number | null {
  return value === null ? null : finiteNumber(value, path, nonnegative);
}

function stringArray(value: unknown, path: string): string[] {
  if (!Array.isArray(value)) {
    throw new SnapshotError(`${path} must be a string array`);
  }
  const result = value.map((item, index) =>
    requiredString(item, `${path}[${index}]`)
  );
  if (new Set(result).size !== result.length) {
    throw new SnapshotError(`${path} must not contain duplicates`);
  }
  return result;
}

export function parseSnapshot(text: string): Snapshot {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    throw new SnapshotError("Snapshot is not valid JSON");
  }

  const root = record(input, "snapshot");
  const asOf = requiredString(root.as_of, "as_of");
  if (calendarDateMs(asOf) === null) {
    throw new SnapshotError("as_of must be a valid YYYY-MM-DD date");
  }

  const floor = finiteNumber(root.floor_usd, "floor_usd", true);
  if (!Number.isSafeInteger(floor) || floor <= 0) {
    throw new SnapshotError("floor_usd must be a positive safe integer");
  }

  const source = requiredString(root.source, "source");
  const watchlist = stringArray(root.watchlist, "watchlist");
  if (!Array.isArray(root.protocols)) {
    throw new SnapshotError("protocols must be an array");
  }

  const slugs = new Set<string>();
  const protocols = root.protocols.map((value, index): SnapshotProtocol => {
    const path = `protocols[${index}]`;
    const p = record(value, path);
    const slug = requiredString(p.slug, `${path}.slug`);
    if (slugs.has(slug)) throw new SnapshotError(`Duplicate protocol slug: ${slug}`);
    slugs.add(slug);

    const listed = p.listed_at;
    if (
      listed !== null &&
      (typeof listed !== "string" && typeof listed !== "number" ||
        listedAtMs(listed) === null)
    ) {
      throw new SnapshotError(`${path}.listed_at must be a valid date, timestamp, or null`);
    }

    return {
      slug,
      name: requiredString(p.name, `${path}.name`),
      category: nullableString(p.category, `${path}.category`),
      chains: stringArray(p.chains, `${path}.chains`),
      tvl_usd: finiteNumber(p.tvl_usd, `${path}.tvl_usd`, true),
      change_7d: nullableNumber(p.change_7d, `${path}.change_7d`),
      mcap_usd: nullableNumber(p.mcap_usd, `${path}.mcap_usd`),
      listed_at: listed as SnapshotProtocol["listed_at"],
      gecko_id: nullableString(p.gecko_id, `${path}.gecko_id`),
      symbol: nullableString(p.symbol, `${path}.symbol`),
    };
  });

  for (const slug of watchlist) {
    if (!slugs.has(slug)) {
      throw new SnapshotError(`Watchlist protocol is missing: ${slug}`);
    }
  }

  return { as_of: asOf, source, floor_usd: floor, watchlist, protocols };
}

export function boardIssue(
  board: readonly BoardRow[],
  snapshot: Snapshot,
): string | null {
  const seen = new Set<string>();
  let previous = Infinity;
  let firstValue: number | undefined;
  let differentValues = false;

  for (let index = 0; index < board.length; index++) {
    const row = board[index];
    if (seen.has(row.slug)) return `Duplicate board slug: ${row.slug}`;
    seen.add(row.slug);

    if (row.rank !== index + 1) return `Invalid rank for ${row.slug}`;
    if (
      !Number.isSafeInteger(row.implied_value_usd) ||
      row.implied_value_usd <= 0
    ) {
      return `Invalid implied value for ${row.slug}`;
    }
    if (row.implied_value_usd > previous) {
      return `Implied values are out of order at ${row.slug}`;
    }
    if (
      index > 0 &&
      row.implied_value_usd === previous &&
      compareSlug(board[index - 1], row) > 0
    ) {
      return `Slug tie-break is out of order at ${row.slug}`;
    }

    previous = row.implied_value_usd;
    if (firstValue === undefined) firstValue = row.implied_value_usd;
    else if (row.implied_value_usd !== firstValue) differentValues = true;

    if (
      !Array.isArray(row.farm_steps) ||
      row.farm_steps.length < 3 ||
      row.farm_steps.length > 12
    ) {
      return `Invalid farm step count for ${row.slug}`;
    }
    for (const step of row.farm_steps) {
      if (
        typeof step !== "string" ||
        step !== step.trim() ||
        step.length < 20 ||
        step.length > 600
      ) {
        return `Invalid farm step text for ${row.slug}`;
      }
    }
  }

  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `Watchlist protocol missing from board: ${slug}`;
  }
  if (board.length > 1 && !differentValues) {
    return "All implied values are equal";
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return "window.RADAR=" + JSON.stringify(radar) + ";\n";
}
