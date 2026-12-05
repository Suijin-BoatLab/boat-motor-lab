/**
 * Shared canonical data backfill runner — DESIGN/CONTROLLED STAGING USE ONLY.
 *
 * SAFETY:
 * - Never point TARGET_* at production.
 * - Dry-run is the default. Writes require APPLY_SHARED_BACKFILL=YES.
 * - Source tables are read-only. No source update/delete is issued.
 * - Target inserts ignore existing natural keys; they never overwrite.
 * - A full factual-field comparison stops the run on any conflict.
 * - Progress is checkpointed locally after each completed date/table.
 *
 * Run only from a trusted isolated runner after staging schema/RLS review.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readFile, writeFile, rename } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";

type Row = Record<string, unknown>;
type TableSpec = {
  source: string;
  target: string;
  key: string[];
  columns: string[];
  dated: boolean;
};

const PAGE_SIZE = 500;
const FROM = process.env.BACKFILL_FROM ?? "2026-01-01";
const TO = process.env.BACKFILL_TO ?? "2026-12-05";
const CHECKPOINT = process.env.BACKFILL_CHECKPOINT ?? "./shared-backfill-checkpoint.json";
const APPLY = process.env.APPLY_SHARED_BACKFILL === "YES";
const sourceOwner = process.env.SOURCE_OWNER_USER_ID;

const specs: TableSpec[] = [
  {
    source: "historical_motor_entries",
    target: "shared_historical_motor_entries",
    key: ["race_date", "venue_code", "race_no", "lane"],
    dated: true,
    columns: [
      "race_date","venue_code","venue_name","race_no","lane","racer_name",
      "racer_registration_no","racer_class","motor_number","boat_number",
      "exhibition_time","lap_time","half_lap_time","straight_time","turn_time",
      "exhibition_st_raw","exhibition_st","exhibition_st_is_f","actual_st_raw",
      "actual_st","actual_st_is_f","finish_rank","actual_course","source_name",
      "source_data","imported_at","created_at"
    ],
  },
  {
    source: "historical_racer_entries",
    target: "shared_historical_racer_entries",
    key: ["race_date", "venue_code", "race_no", "lane"],
    dated: true,
    columns: [
      "race_date","venue_code","venue_name","race_no","lane","racer_name",
      "racer_registration_no","actual_course","finish_rank","actual_st",
      "actual_st_raw","actual_st_is_f","decision_method","source_name",
      "source_data","imported_at","created_at","updated_at","grade_number",
      "race_title","race_subtitle"
    ],
  },
  {
    source: "race_payout_results",
    target: "shared_race_payout_results",
    key: ["race_date", "venue_code", "race_no"],
    dated: true,
    columns: [
      "race_date","venue_code","race_no","result_combination","payout_yen",
      "popularity","result_status","source_name","source_data","fetched_at",
      "created_at","updated_at","decision_method",
      "winning_racer_registration_no","winning_course","decision_parse_status",
      "decision_parsed_at"
    ],
  },
  {
    source: "racer_master",
    target: "shared_racer_master",
    key: ["racer_registration_no"],
    dated: false,
    columns: [
      "racer_registration_no","racer_name","racer_class","branch",
      "first_seen_date","last_seen_date","source_count","profile_data",
      "created_at","updated_at","registration_term","hometown","birth_date",
      "gender","height_cm","weight_kg","blood_type","profile_source",
      "profile_checked_at"
    ],
  },
];

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}
function makeClient(prefix: "SOURCE" | "TARGET"): SupabaseClient {
  return createClient(
    required(`${prefix}_SUPABASE_URL`),
    required(`${prefix}_SUPABASE_SERVICE_ROLE_KEY`),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}
function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  if (!Number.isFinite(d.getTime()) || !Number.isFinite(end.getTime()) || from > to) {
    throw new Error("Invalid BACKFILL_FROM/BACKFILL_TO range");
  }
  while (d <= end) {
    out.push(isoDate(d));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}
function pick(row: Row, columns: string[]): Row {
  return Object.fromEntries(columns.map((c) => [c, row[c] ?? null]));
}
function keyOf(row: Row, keys: string[]): string {
  return JSON.stringify(keys.map((k) => row[k] ?? null));
}
function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as Row).sort().map((k) => [k, normalize((value as Row)[k])]),
    );
  }
  return value;
}
function sameFacts(a: Row, b: Row, columns: string[]): boolean {
  return isDeepStrictEqual(normalize(pick(a, columns)), normalize(pick(b, columns)));
}
type Checkpoint = { completed: string[]; updated_at: string };
async function loadCheckpoint(): Promise<Checkpoint> {
  try {
    return JSON.parse(await readFile(CHECKPOINT, "utf8")) as Checkpoint;
  } catch {
    return { completed: [], updated_at: new Date().toISOString() };
  }
}
async function saveCheckpoint(cp: Checkpoint): Promise<void> {
  cp.updated_at = new Date().toISOString();
  const temp = CHECKPOINT + ".tmp";
  await writeFile(temp, JSON.stringify(cp, null, 2), { mode: 0o600 });
  await rename(temp, CHECKPOINT);
}
async function fetchSourceRows(
  source: SupabaseClient, spec: TableSpec, date?: string,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    let q = source.from(spec.source).select(spec.columns.join(",")).order(
      spec.dated ? "race_date" : "racer_registration_no", { ascending: true },
    );
    if (spec.dated) q = q.eq("race_date", date!);
    if (sourceOwner) q = q.eq("user_id", sourceOwner);
    for (const key of spec.key) q = q.order(key, { ascending: true });
    const { data, error } = await q.range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(`${spec.source} read failed: ${error.message}`);
    const batch = (data ?? []) as Row[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return rows;
}
async function fetchTargetDay(
  target: SupabaseClient, spec: TableSpec, date: string,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await target.from(spec.target)
      .select(spec.columns.join(","))
      .eq("race_date", date)
      .order(spec.key.filter((k) => k !== "race_date")[0], { ascending: true })
      .order(spec.key.filter((k) => k !== "race_date")[1], { ascending: true })
      .order(spec.key.filter((k) => k !== "race_date")[2] ?? spec.key.filter((k) => k !== "race_date")[1], { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(`${spec.target} verify read failed: ${error.message}`);
    const batch = (data ?? []) as Row[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return rows;
}
async function fetchTargetMaster(target: SupabaseClient, spec: TableSpec): Promise<Row[]> {
  const rows: Row[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await target.from(spec.target)
      .select(spec.columns.join(","))
      .order("racer_registration_no", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(`${spec.target} verify read failed: ${error.message}`);
    const batch = (data ?? []) as Row[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return rows;
}
async function processUnit(
  source: SupabaseClient, target: SupabaseClient, spec: TableSpec,
  unit: string, cp: Checkpoint,
): Promise<void> {
  const checkpointKey = `${spec.source}:${unit}`;
  if (cp.completed.includes(checkpointKey)) {
    console.log(`SKIP completed ${checkpointKey}`);
    return;
  }

  const sourceRows = await fetchSourceRows(source, spec, spec.dated ? unit : undefined);
  const byKey = new Map<string, Row>();
  for (const row of sourceRows) {
    const key = keyOf(row, spec.key);
    if (byKey.has(key)) throw new Error(`Duplicate source natural key: ${checkpointKey} ${key}`);
    byKey.set(key, row);
  }

  let insertedAttempt = 0;
  if (APPLY && sourceRows.length) {
    for (let i = 0; i < sourceRows.length; i += PAGE_SIZE) {
      const payload = sourceRows.slice(i, i + PAGE_SIZE).map((r) => pick(r, spec.columns));
      const { error } = await target.from(spec.target).upsert(payload, {
        onConflict: spec.key.join(","),
        ignoreDuplicates: true,
      });
      if (error) throw new Error(`${spec.target} insert failed: ${error.message}`);
      insertedAttempt += payload.length;
    }
  }

  const targetRows = spec.dated
    ? await fetchTargetDay(target, spec, unit)
    : await fetchTargetMaster(target, spec);
  const targetByKey = new Map<string, Row>();
  for (const row of targetRows) {
    const key = keyOf(row, spec.key);
    if (targetByKey.has(key)) throw new Error(`Duplicate target natural key: ${checkpointKey} ${key}`);
    targetByKey.set(key, row);
  }

  const missing: string[] = [];
  const conflicts: string[] = [];
  const extras: string[] = [];
  for (const key of targetByKey.keys()) if (!byKey.has(key)) extras.push(key);
  for (const [key, src] of byKey) {
    const dst = targetByKey.get(key);
    if (!dst) missing.push(key);
    else if (!sameFacts(src, dst, spec.columns)) conflicts.push(key);
  }
  if (missing.length || conflicts.length || extras.length) {
    throw new Error(
      `${checkpointKey} reconciliation failed: source=${sourceRows.length}, targetScope=${targetRows.length}, missing=${missing.length}, conflicts=${conflicts.length}, extras=${extras.length}. Checkpoint NOT advanced.`,
    );
  }

  cp.completed.push(checkpointKey);
  await saveCheckpoint(cp);
  console.log(JSON.stringify({
    status: "verified",
    unit: checkpointKey,
    sourceRows: sourceRows.length,
    targetRowsInScope: targetRows.length,
    insertAttempts: insertedAttempt,
    mode: APPLY ? "APPLY" : "DRY_RUN",
  }));
}

async function main(): Promise<void> {
  const source = makeClient("SOURCE");
  const target = makeClient("TARGET");
  const cp = await loadCheckpoint();

  console.log(JSON.stringify({
    mode: APPLY ? "APPLY" : "DRY_RUN",
    range: { from: FROM, to: TO },
    checkpoint: CHECKPOINT,
    warning: "TARGET must be an isolated staging project, never production.",
  }));

  for (const spec of specs.filter((s) => s.dated)) {
    for (const date of dateRange(FROM, TO)) {
      await processUnit(source, target, spec, date, cp);
    }
  }
  const master = specs.find((s) => !s.dated)!;
  await processUnit(source, target, master, "all", cp);

  console.log("All selected source ranges reconciled successfully.");
  console.log("Run a fresh delta pass after ingestion has caught up before any read-path test.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
