import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

  try {
    if (req.method !== "POST") return json({ error: "POST only" }, 405);
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token || token === authHeader) return json({ error: "ログインが必要です" }, 401);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "",
      { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } },
    );
    const { data: auth, error: authError } = await supabase.auth.getUser(token);
    if (authError || !auth.user) return json({ error: "認証を確認できません" }, 401);

    const body = await req.json();
    const date = String(body?.date ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: "日付形式が不正です" }, 400);
    const year = date.slice(0, 4);
    const compact = date.replaceAll("-", "");
    const upstream = await fetch(`https://boatraceopenapi.github.io/api/v1/${year}/${compact}.json`, {
      headers: { "Accept": "application/json" },
    });
    if (upstream.status === 404) return json({ date, skipped: true, reason: "データ未公開または開催なし" });
    if (!upstream.ok) return json({ date, error: `データ取得失敗: HTTP ${upstream.status}` }, 502);
    const payload = await upstream.json();
    const stadiums = payload?.programs?.stadiums;
    if (!stadiums || typeof stadiums !== "object") return json({ date, error: "公開データの形式を確認できません" }, 502);

    const venues: Record<string, any> = {};
    let racesSeen = 0;
    let entriesSeen = 0;
    for (const [venueCode, stadium] of Object.entries(stadiums)) {
      const venueOut: Record<string, any> = {};
      const races = (stadium as any)?.races ?? {};
      for (const race of Object.values(races) as any[]) {
        racesSeen++;
        const racers = race?.racers ?? {};
        const previewRacers = race?.preview?.racers ?? {};
        const resultRacers = race?.result?.racers ?? {};
        for (let lane = 1; lane <= 6; lane++) {
          const b = racers[String(lane)] ?? {};
          const p = previewRacers[String(lane)] ?? {};
          const r = resultRacers[String(lane)] ?? {};
          const motor = Number(b.motor_number);
          if (!Number.isInteger(motor) || motor <= 0) continue;
          const key = String(motor);
          const m = venueOut[key] ??= {
            motor_number: motor, entries: 0, first_places: 0,
            exhibition_sum: 0, exhibition_count: 0,
            lap_sum: 0, lap_count: 0, straight_sum: 0, straight_count: 0,
            turn_sum: 0, turn_count: 0, exhibition_st_sum: 0, exhibition_st_count: 0,
            exhibition_f_count: 0,
          };
          m.entries++;
          entriesSeen++;
          if (Number(r.place_number) === 1) m.first_places++;
          const add = (value: unknown, sumKey: string, countKey: string) => {
            const n = Number(value);
            if (value !== null && value !== undefined && value !== "" && Number.isFinite(n) && n > 0) {
              m[sumKey] += n; m[countKey]++;
            }
          };
          add(p.exhibition_time, "exhibition_sum", "exhibition_count");
          add(p.lap_time, "lap_sum", "lap_count");
          add(p.straight_time, "straight_sum", "straight_count");
          add(p.turn_time, "turn_sum", "turn_count");
          const st = Number(p.start_timing);
          if (p.start_timing !== null && p.start_timing !== undefined && p.start_timing !== "" && Number.isFinite(st)) {
            if (st < 0) m.exhibition_f_count++;
            else { m.exhibition_st_sum += st; m.exhibition_st_count++; }
          }
        }
      }
      const motors = Object.values(venueOut).map((m: any) => ({
        ...m,
        avg_exhibition: m.exhibition_count ? m.exhibition_sum / m.exhibition_count : null,
        avg_lap: m.lap_count ? m.lap_sum / m.lap_count : null,
        avg_straight: m.straight_count ? m.straight_sum / m.straight_count : null,
        avg_turn: m.turn_count ? m.turn_sum / m.turn_count : null,
        avg_exhibition_st: m.exhibition_st_count ? m.exhibition_st_sum / m.exhibition_st_count : null,
      }));
      venues[String(venueCode)] = motors;
    }

    const { error: saveError } = await supabase.from("historical_motor_daily").upsert({
      user_id: auth.user.id, race_date: date, source: "boatraceopenapi-v1",
      motor_data: { venues, races_seen: racesSeen, entries_seen: entriesSeen },
      imported_at: new Date().toISOString(),
    }, { onConflict: "user_id,race_date" });
    if (saveError) return json({ date, error: "保存失敗: " + saveError.message }, 500);
    return json({ date, venues: Object.keys(venues).length, races_seen: racesSeen, entries_seen: entriesSeen, saved: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "処理エラー" }, 500);
  }
});