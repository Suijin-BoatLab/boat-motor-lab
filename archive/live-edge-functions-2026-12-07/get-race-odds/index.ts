import * as cheerio from "npm:cheerio@1.0.0";
import { createClient } from "npm:@supabase/supabase-js@2";

const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
const adminKey = secretKeys.default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!adminKey) throw new Error("Supabase server secret key is not configured.");
const supabaseAdmin = createClient(Deno.env.get("SUPABASE_URL")!, adminKey);
const refreshingOddsKeys = new Set<string>();
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

const ORDER_3T: [number, number, number][] = [
  [1,2,3],[2,1,3],[3,1,2],[4,1,2],[5,1,2],[6,1,2],
  [1,2,4],[2,1,4],[3,1,4],[4,1,3],[5,1,3],[6,1,3],
  [1,2,5],[2,1,5],[3,1,5],[4,1,5],[5,1,4],[6,1,4],
  [1,2,6],[2,1,6],[3,1,6],[4,1,6],[5,1,6],[6,1,5],
  [1,3,2],[2,3,1],[3,2,1],[4,2,1],[5,2,1],[6,2,1],
  [1,3,4],[2,3,4],[3,2,4],[4,2,3],[5,2,3],[6,2,3],
  [1,3,5],[2,3,5],[3,2,5],[4,2,5],[5,2,4],[6,2,4],
  [1,3,6],[2,3,6],[3,2,6],[4,2,6],[5,2,6],[6,2,5],
  [1,4,2],[2,4,1],[3,4,1],[4,3,1],[5,3,1],[6,3,1],
  [1,4,3],[2,4,3],[3,4,2],[4,3,2],[5,3,2],[6,3,2],
  [1,4,5],[2,4,5],[3,4,5],[4,3,5],[5,3,4],[6,3,4],
  [1,4,6],[2,4,6],[3,4,6],[4,3,6],[5,3,6],[6,3,5],
  [1,5,2],[2,5,1],[3,5,1],[4,5,1],[5,4,1],[6,4,1],
  [1,5,3],[2,5,3],[3,5,2],[4,5,2],[5,4,2],[6,4,2],
  [1,5,4],[2,5,4],[3,5,4],[4,5,3],[5,4,3],[6,4,3],
  [1,5,6],[2,5,6],[3,5,6],[4,5,6],[5,4,6],[6,4,5],
  [1,6,2],[2,6,1],[3,6,1],[4,6,1],[5,6,1],[6,5,1],
  [1,6,3],[2,6,3],[3,6,2],[4,6,2],[5,6,2],[6,5,2],
  [1,6,4],[2,6,4],[3,6,4],[4,6,3],[5,6,3],[6,5,3],
  [1,6,5],[2,6,5],[3,6,5],[4,6,5],[5,6,4],[6,5,4],
];
// BOAT RACE公式3連複表の実際の表示順。
// 公式ページの表は1号艇グループ10件、2号艇グループ6件、3号艇グループ3件、4号艇グループ1件の順。
const ORDER_3F_OFFICIAL: string[] = [
  "1-2-3","1-2-4","1-2-5","1-2-6",
  "1-3-4","2-3-4",
  "1-3-5","2-3-5",
  "1-3-6","2-3-6",
  "1-4-5","2-4-5","3-4-5",
  "1-4-6","2-4-6","3-4-6",
  "1-5-6","2-5-6","3-5-6","4-5-6",
];
const EXPECTED_3F_COMBOS = new Set<string>();
for (let a = 1; a <= 4; a++) {
  for (let b = a + 1; b <= 5; b++) {
    for (let c = b + 1; c <= 6; c++) EXPECTED_3F_COMBOS.add(`${a}-${b}-${c}`);
  }
}

function mapOfficialTrioOdds(values: string[]) {
  const unique = new Set(ORDER_3F_OFFICIAL);
  if (values.length !== 20 || ORDER_3F_OFFICIAL.length !== 20 ||
      unique.size !== 20 || unique.size !== EXPECTED_3F_COMBOS.size ||
      [...EXPECTED_3F_COMBOS].some(combo => !unique.has(combo))) {
    return { ok: false as const, items: [], reason: "公式3連複の20組の対応表が完全ではありません。" };
  }
  const items: Array<{ combo: string; odds: string | null }> = [];
  for (let i = 0; i < 20; i++) {
    const raw = String(values[i] ?? "").trim();
    let odds: string | null;
    if (!raw || ["-", "—", "―", "欠場"].includes(raw)) odds = null;
    else if (/^\d+(?:\.\d+)?$/.test(raw)) odds = raw;
    else return { ok: false as const, items: [], reason: `公式オッズ値の形式が不正です（位置:${i + 1}, 値:${raw}）。` };
    items.push({ combo: ORDER_3F_OFFICIAL[i], odds });
  }
  return { ok: true as const, items };
}

// BOAT RACE公式表は1着艇（1連複は小さい艇番）ごとに縦方向へ並ぶ。
// 画面の上から「1号艇の組み合わせ一式 → 2号艇の組み合わせ一式」の順。
// 公式HTMLの td.oddsPoint は「行ごと」に並ぶ。
// 2連単：各1着艇の2着候補を縦に1段ずつ読み、同じ段を1〜6号艇の列方向へ進む。
// 2連複：2着艇（大きい艇番）ごとに、成立する1着艇を小さい順で読む。
const ORDER_2T_OFFICIAL: string[] = [];
for (let row = 0; row < 5; row++) {
  for (let first = 1; first <= 6; first++) {
    const seconds = [1, 2, 3, 4, 5, 6].filter(second => second !== first);
    ORDER_2T_OFFICIAL.push(`${first}-${seconds[row]}`);
  }
}
const ORDER_2F_OFFICIAL: string[] = [];
for (let second = 2; second <= 6; second++) {
  for (let first = 1; first < second; first++) {
    ORDER_2F_OFFICIAL.push(`${first}-${second}`);
  }
}
const ORDER_K_OFFICIAL: string[] = [
  "1-2","1-3","2-3","1-4","2-4","3-4","1-5","2-5","3-5","4-5",
  "1-6","2-6","3-6","4-6","5-6",
];
function mapOfficialTwoOdds(values: string[], order: string[], expected: number, label: string, range = false) {
  const unique = new Set(order);
  const expectedCombos = new Set<string>();
  if (label === "2連単") {
    for (let first = 1; first <= 6; first++) {
      for (let second = 1; second <= 6; second++) {
        if (first !== second) expectedCombos.add(String(first) + "-" + String(second));
      }
    }
  } else {
    for (let first = 1; first <= 5; first++) {
      for (let second = first + 1; second <= 6; second++) expectedCombos.add(String(first) + "-" + String(second));
    }
  }
  if (values.length !== expected || order.length !== expected || unique.size !== expected ||
      expectedCombos.size !== expected || [...expectedCombos].some(combo => !unique.has(combo))) {
    return { ok: false as const, items: [], reason: `${label}の全組番と取得件数が一致しません。` };
  }
  const items: Array<{ combo: string; odds: string | null }> = [];
  for (let i = 0; i < expected; i++) {
    const raw = String(values[i] ?? "").trim();
    let odds: string | null;
    if (!raw || ["-", "—", "―", "欠場"].includes(raw)) odds = null;
    else if (range ? /^\d+(?:\.\d+)?-\d+(?:\.\d+)?$/.test(raw) : /^\d+(?:\.\d+)?$/.test(raw)) odds = raw;
    else return { ok: false as const, items: [], reason: `${label}の公式オッズ値の形式が不正です（位置:${i + 1}, 値:${raw}）。` };
    items.push({ combo: order[i], odds });
  }
  return { ok: true as const, items };
}

function reply(data: unknown, status = 200, cacheControl = "no-store") {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": cacheControl },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return reply({ error: "GET only" }, 405);

  const url = new URL(req.url);
  const date = url.searchParams.get("date") ?? "";
  const venue = url.searchParams.get("venue") ?? "";
  const race = url.searchParams.get("race") ?? "";
  const type = (url.searchParams.get("type") ?? "3t").toLowerCase();
  const pageByType: Record<string, { path: string; expected: number[]; labels: string[] }> = {
    "3t": { path: "odds3t", expected: [120], labels: ["3連単"] },
    "3f": { path: "odds3f", expected: [20], labels: ["3連複"] },
    "2tf": { path: "odds2tf", expected: [30, 15], labels: ["2連単", "2連複"] },
    "k": { path: "oddsk", expected: [15], labels: ["拡連複"] },
    "tf": { path: "oddstf", expected: [6, 6], labels: ["単勝", "複勝"] },
  };
  const config = pageByType[type];
  if (!/^\d{8}$/.test(date) || !/^\d{2}$/.test(venue) || Number(venue) < 1 || Number(venue) > 24 ||
      !/^\d{1,2}$/.test(race) || Number(race) < 1 || Number(race) > 12 || !config) {
    return reply({ error: "date(YYYYMMDD), venue(01-24), race(1-12), type(3t/3f/2tf/k/tf) を指定してください。" }, 400);
  }

  const officialUrl = `https://www.boatrace.jp/owpc/pc/race/${config.path}?hd=${date}&jcd=${venue}&rno=${race}`;
  const forceRefresh = url.searchParams.get("refresh") === "1";
  const cacheKey = `${date}|${venue}|${race}|${type}`;
  let staleCachePayload: Record<string, unknown> | null = null;
  if (!forceRefresh) {
    try {
      const { data: cached, error: cacheError } = await supabaseAdmin
        .from("race_odds_cache")
        .select("payload, fetched_at")
        .eq("race_date", `${date.slice(0,4)}-${date.slice(4,6)}-${date.slice(6,8)}`)
        .eq("venue_code", Number(venue))
        .eq("race_no", Number(race))
        .eq("odds_type", type)
        .maybeSingle();
      if (cacheError) throw cacheError;
      if (cached?.payload) {
        staleCachePayload = cached.payload as Record<string, unknown>;
        const ageMs = Math.max(0, Date.now() - new Date(cached.fetched_at).getTime());
        // Keep the screen instant: return the last verified odds for up to two minutes.
        // Refresh in the background once the cache is older than 25 seconds.
        if (ageMs <= 120_000) {
          if (ageMs > 25_000 && !refreshingOddsKeys.has(cacheKey)) {
            refreshingOddsKeys.add(cacheKey);
            const refreshUrl = new URL(req.url);
            refreshUrl.searchParams.set("refresh", "1");
            EdgeRuntime.waitUntil(fetch(refreshUrl.toString(), {
              headers: { apikey: adminKey, Accept: "application/json" },
            }).catch(error => console.warn("Background odds refresh failed:", error))
              .finally(() => refreshingOddsKeys.delete(cacheKey)));
          }
          return reply({ ...staleCachePayload, cacheHit: true, cacheAgeSeconds: Math.round(ageMs / 1000) }, 200,
            "public, max-age=10, s-maxage=15, stale-while-revalidate=30");
        }
      }
    } catch (cacheError) {
      console.warn("Odds cache read failed; fetching official page:", cacheError);
    }
  }
  try {
    const response = await fetch(officialUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/139.0.0.0 Safari/537.36",
        "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
        "Referer": "https://www.boatrace.jp/",
        "Accept": "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return reply({ error: `公式オッズページの取得に失敗しました (HTTP ${response.status})`, source: "BOAT RACE公式" }, 502);

    const html = await response.text();
    const $ = cheerio.load(html);
    const pageText = $("body").text().replace(/\s+/g, " ").trim();
    const tables: { label: string; values: string[]; items?: { combo: string; odds: string | null }[] }[] = [];
    $("table").each((_, table) => {
      const values = $(table).find("td.oddsPoint").toArray()
        .map((el) => $(el).text().replace(/\\s+/g, "").trim());
      if (values.length) tables.push({ label: config.labels[tables.length] ?? config.labels[0], values });
    });
    const actualCounts = tables.map(t => t.values.length);
    const valid = actualCounts.length === config.expected.length &&
      config.expected.every((count, i) => actualCounts[i] === count);
    if (!valid) {
      const noData = /データがありません|データが存在しません|レースが開催されていません|該当するデータがありません/.test(pageText);
      return reply({
        error: noData ? "このレースのオッズはまだ公開されていません。" : "公式ページからオッズを正しく読み取れませんでした。",
        expectedCounts: config.expected, actualCounts, source: "BOAT RACE公式",
      }, 502);
    }

    if (type === "2tf") {
      const mappedExacta = mapOfficialTwoOdds(tables[0].values, ORDER_2T_OFFICIAL, 30, "2連単");
      const mappedQuinella = mapOfficialTwoOdds(tables[1].values, ORDER_2F_OFFICIAL, 15, "2連複");
      if (!mappedExacta.ok || !mappedQuinella.ok) {
        const reason = !mappedExacta.ok ? mappedExacta.reason : mappedQuinella.reason;
        console.error("get-race-odds 2tf mapping failed", { date, venue, race, reason });
        return reply({
          error: "公式2連単・2連複オッズの組番対応を検証できませんでした。誤表示防止のため表示を停止しました。",
          detail: reason, expectedCounts: [30, 15], actualCounts, source: "BOAT RACE公式",
        }, 502);
      }
      tables[0].items = mappedExacta.items;
      tables[1].items = mappedQuinella.items;
    }

    if (type === "3f") {
      if (tables.length !== 1 || tables[0].values.length !== 20) {
        return reply({
          error: "3連複の公式オッズを20件取得できませんでした。誤表示防止のため表示を停止しました。",
          expectedCounts: [20], actualCounts, source: "BOAT RACE公式",
        }, 502);
      }
      const mapped = mapOfficialTrioOdds(tables[0].values);
      if (!mapped.ok) {
        console.error("get-race-odds 3f mapping failed", { date, venue, race, reason: mapped.reason, values: tables[0].values });
        return reply({
          error: "公式3連複オッズの組番対応を検証できませんでした。誤表示防止のため表示を停止しました。",
          detail: mapped.reason, expectedCounts: [20], actualCounts, source: "BOAT RACE公式",
        }, 502);
      }
      tables[0].items = mapped.items;
    }

    if (type === "k") {
      const mappedWide = mapOfficialTwoOdds(tables[0].values, ORDER_K_OFFICIAL, 15, "拡連複", true);
      if (!mappedWide.ok) {
        console.error("get-race-odds k mapping failed", { date, venue, race, reason: mappedWide.reason });
        return reply({
          error: "公式拡連複オッズの組番対応を検証できませんでした。誤表示防止のため表示を停止しました。",
          detail: mappedWide.reason, expectedCounts: [15], actualCounts, source: "BOAT RACE公式",
        }, 502);
      }
      tables[0].items = mappedWide.items;
    }

    const officialUpdatedAt =
      (pageText.match(/(?:オッズ更新時間|更新時間)\s*([0-2]?\d:[0-5]\d)/) ?? [])[1] ?? null;

    let trifecta: Record<string, Record<string, Record<string, string | null>>> | undefined;
    if (type === "3t") {
      trifecta = {};
      const order: [number, number, number][] = [
        [1,2,3],[2,1,3],[3,1,2],[4,1,2],[5,1,2],[6,1,2],
        [1,2,4],[2,1,4],[3,1,4],[4,1,3],[5,1,3],[6,1,3],
        [1,2,5],[2,1,5],[3,1,5],[4,1,5],[5,1,4],[6,1,4],
        [1,2,6],[2,1,6],[3,1,6],[4,1,6],[5,1,6],[6,1,5],
        [1,3,2],[2,3,1],[3,2,1],[4,2,1],[5,2,1],[6,2,1],
        [1,3,4],[2,3,4],[3,2,4],[4,2,3],[5,2,3],[6,2,3],
        [1,3,5],[2,3,5],[3,2,5],[4,2,5],[5,2,4],[6,2,4],
        [1,3,6],[2,3,6],[3,2,6],[4,2,6],[5,2,6],[6,2,5],
        [1,4,2],[2,4,1],[3,4,1],[4,3,1],[5,3,1],[6,3,1],
        [1,4,3],[2,4,3],[3,4,2],[4,3,2],[5,3,2],[6,3,2],
        [1,4,5],[2,4,5],[3,4,5],[4,3,5],[5,3,4],[6,3,4],
        [1,4,6],[2,4,6],[3,4,6],[4,3,6],[5,3,6],[6,3,5],
        [1,5,2],[2,5,1],[3,5,1],[4,5,1],[5,4,1],[6,4,1],
        [1,5,3],[2,5,3],[3,5,2],[4,5,2],[5,4,2],[6,4,2],
        [1,5,4],[2,5,4],[3,5,4],[4,5,3],[5,4,3],[6,4,3],
        [1,5,6],[2,5,6],[3,5,6],[4,5,6],[5,4,6],[6,4,5],
        [1,6,2],[2,6,1],[3,6,1],[4,6,1],[5,6,1],[6,5,1],
        [1,6,3],[2,6,3],[3,6,2],[4,6,2],[5,6,2],[6,5,2],
        [1,6,4],[2,6,4],[3,6,4],[4,6,3],[5,6,3],[6,5,3],
        [1,6,5],[2,6,5],[3,6,5],[4,6,5],[5,6,4],[6,5,4],
      ];
      for (let i = 0; i < order.length; i++) {
        const [a,b,c] = order[i], value = tables[0].values[i];
        trifecta[String(a)] ??= {};
        trifecta[String(a)][String(b)] ??= {};
        trifecta[String(a)][String(b)][String(c)] = !value || ["-","—","―"].includes(value) ? null : value;
      }
    }

    const resultPayload = {
      success: true, date, venue, race: Number(race), type,
      fetchedAt: new Date().toISOString(), officialUpdatedAt,
      count: tables.reduce((sum, t) => sum + t.values.length, 0),
      source: "BOAT RACE公式", officialUrl, tables,
      ...(trifecta ? { odds: { trifecta } } : {}),
    };
    try {
      const { error: cacheWriteError } = await supabaseAdmin.from("race_odds_cache").upsert({
        race_date: `${date.slice(0,4)}-${date.slice(4,6)}-${date.slice(6,8)}`,
        venue_code: Number(venue), race_no: Number(race), odds_type: type,
        payload: resultPayload, fetched_at: new Date().toISOString(),
      }, { onConflict: "race_date,venue_code,race_no,odds_type" });
      if (cacheWriteError) console.warn("Odds cache write failed:", cacheWriteError);
    } catch (cacheWriteError) { console.warn("Odds cache write failed:", cacheWriteError); }
    return reply(resultPayload, 200, forceRefresh
      ? "no-store"
      : "public, max-age=10, s-maxage=15, stale-while-revalidate=30");
  } catch (error) {
    console.error("get-race-odds", error);
    if (staleCachePayload) {
      return reply({ ...staleCachePayload, cacheHit: true, stale: true }, 200, "public, max-age=5");
    }
    return reply({ error: error instanceof Error ? error.message : String(error), source: "BOAT RACE公式" }, 502);
  }
});
