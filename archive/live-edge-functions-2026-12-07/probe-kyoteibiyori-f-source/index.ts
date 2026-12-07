import postgres from "npm:postgres@3.4.5";

const PAGE = "https://www.kyoteibiyori.com/data/";
const ORIGIN = "https://www.kyoteibiyori.com";
const RX = /(f休み|フライング|事故点|事故率|suspension|accident|fuyasumi|flying|ajax|api\/)/i;

Deno.serve(async (req: Request) => {
  const headers = { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" };
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers });
  if (req.method !== "POST") return reply({ error: "POST only" }, 405);

  const token = req.headers.get("x-cron-token") ?? "";
  const dbUrl = Deno.env.get("SUPABASE_DB_URL") ?? "";
  if (!dbUrl) return reply({ error: "DB接続設定なし" }, 500);

  const sql = postgres(dbUrl, { max: 1, idle_timeout: 15, connect_timeout: 10 });
  let runId: number | null = null;
  try {
    const auth = await sql`select exists(
      select 1 from vault.decrypted_secrets
      where name='race_result_sync_cron_token' and decrypted_secret=${token}
    ) as ok`;
    if (!auth[0]?.ok) return reply({ error: "認証失敗" }, 401);

    const inserted = await sql`
      insert into public.kyoteibiyori_f_source_probe_runs(page_url)
      values(${PAGE}) returning id
    `;
    runId = Number(inserted[0].id);

    const pageRes = await fetch(PAGE, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; BOATMOTORLAB/1.0)", "Accept": "text/html" },
      signal: AbortSignal.timeout(25000)
    });
    const html = await pageRes.text();
    if (!pageRes.ok) throw new Error("サイト取得失敗 HTTP " + pageRes.status);

    const scriptPaths = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)]
      .map(m => m[1])
      .map(x => new URL(x, ORIGIN).toString())
      .filter(x => new URL(x).origin === ORIGIN)
      .slice(0, 80);

    const assets: any[] = [];
    const endpointSet = new Set<string>();
    for (const url of scriptPaths) {
      try {
        const res = await fetch(url, {
          headers: { "User-Agent": "Mozilla/5.0 (compatible; BOATMOTORLAB/1.0)" },
          signal: AbortSignal.timeout(15000)
        });
        if (!res.ok) continue;
        const body = await res.text();
        const hits = body.split("\n").filter(line => RX.test(line)).slice(0, 30);
        const functionSnippets: string[] = [];
        for (const marker of ["function GetFlyingYasumiKikan", "flying_list", "accident_rate", "事故点", "事故率"]) {
          let pos = body.indexOf(marker);
          if (pos >= 0) functionSnippets.push("### " + marker + "\\n" + body.slice(Math.max(0,pos-1200), Math.min(body.length,pos+5200)));
        }
        const urlMatches = body.match(/(?:https?:)?\/\/[^"'\\s<>]+|\/(?:api|ajax|data|race|player|racer)[^"'\\s<>]*/gi) ?? [];
        for (const candidate of urlMatches) {
          try {
            const absolute = new URL(candidate.replaceAll("\\/", "/"), ORIGIN).toString();
            if (new URL(absolute).origin === ORIGIN && /f|accident|ajax|api|data|racer|player/i.test(absolute)) endpointSet.add(absolute);
          } catch {}
        }
        if (hits.length || urlMatches.length || functionSnippets.length) assets.push({ url, status: res.status, matched_lines: hits, function_snippets: functionSnippets, url_candidates: [...new Set(urlMatches)].slice(0, 80) });
      } catch (e) {
        assets.push({ url, error: String(e) });
      }
    }

    let flyingResponse: any = { attempted: true };
    try {
      const payload = new URLSearchParams({ data: JSON.stringify({ tab: 9 }) });
      const fr = await fetch(ORIGIN + "/data/request_odds_best.php", {
        method: "POST",
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; BOATMOTORLAB/1.0)",
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          "X-Requested-With": "XMLHttpRequest",
          "Referer": PAGE,
          "Accept": "application/json, text/javascript, */*; q=0.01"
        },
        body: payload.toString(),
        signal: AbortSignal.timeout(25000)
      });
      const raw = await fr.text();
      let parsed: any = null;
      try { parsed = JSON.parse(raw); } catch {}
      flyingResponse = {
        http_status: fr.status,
        content_type: fr.headers.get("content-type"),
        parse_ok: parsed !== null,
        top_level_keys: parsed && typeof parsed === "object" ? Object.keys(parsed) : [],
        flying_count: Array.isArray(parsed?.flying_list) ? parsed.flying_list.length : null,
        race_count: Array.isArray(parsed?.race_list) ? parsed.race_list.length : null,
        sample: Array.isArray(parsed?.flying_list) ? parsed.flying_list.slice(0, 5) : null,
        raw_preview: parsed === null ? raw.slice(0, 1200) : null
      };
    } catch (e) { flyingResponse = { attempted: true, error: String(e) }; }

    const raceUrl = ORIGIN + "/race_shusso.php?hiduke=20261126&place_no=8&race_no=1";
    let racePageProbe: any = {};
    try {
      const rr = await fetch(raceUrl, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(25000) });
      const rh = await rr.text();
      const scripts = [...rh.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map(m => new URL(m[1], ORIGIN).toString()).filter(u => new URL(u).origin === ORIGIN);
      const found: any[] = [];
      for (const u of scripts.filter(x => x.includes("race_shusso.js"))) {
        try {
          const sr = await fetch(u, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(15000) });
          if (!sr.ok) continue;
          const body = await sr.text();
          const lines = body.split("\\n").filter(line => /事故点|事故率|フライング|current_f|accident|player_no|request_odds|ajax|GetRace|m_RaceData/i.test(line)).slice(0, 50);
          if (lines.length) found.push({ url: u, lines });
        } catch (e) { found.push({url:u,error:String(e)}); }
      }
      racePageProbe = { status: rr.status, scripts, assets: found };
      const hidden: Record<string,string> = {};
      for (const m of rh.matchAll(/<input[^>]+type=["']hidden["'][^>]+name=["']([^"']+)["'][^>]+value=["']([^"']*)["']/gi)) hidden[m[1]]=m[2];
      const csrf = rh.match(/(?:var|let|const)\\s+CSRF_TOKEN\\s*=\\s*["']([^"']+)["']/i)?.[1] ?? rh.match(/name=["']csrf-token["']\\s+content=["']([^"']+)["']/i)?.[1] ?? "";
      let detailProbe:any={hidden,csrf_found:!!csrf};
      try {
        const detail={place_no:8,race_no:1,hiduke:"20261126",race_name:hidden.race_name??"",season:hidden.season??"2026",term:hidden.term??"2",kaisai_key:hidden.kaisai_key??"",taikai_count:hidden.taikai_count??"0",group_no:hidden.group_no??"0",type:0,grade:0};
        const dr=await fetch(ORIGIN+"/request_race_shusso_detail_v4.php",{method:"POST",headers:{"User-Agent":"Mozilla/5.0","Content-Type":"application/x-www-form-urlencoded; charset=UTF-8","X-Requested-With":"XMLHttpRequest","Referer":raceUrl,"Accept":"application/json, text/javascript, */*; q=0.01"},body:new URLSearchParams({data:JSON.stringify(detail),token:csrf}).toString(),signal:AbortSignal.timeout(25000)});
        const raw=await dr.text();let parsed:any=null;try{parsed=JSON.parse(raw)}catch{}
        detailProbe={...detailProbe,http_status:dr.status,content_type:dr.headers.get("content-type"),parse_ok:parsed!==null,keys:parsed&&typeof parsed==="object"?Object.keys(parsed):[],race_list_count:Array.isArray(parsed?.race_list)?parsed.race_list.length:null,race_sample:parsed?.race_list?.slice?.(0,2)??null,flying_kikan_count:Array.isArray(parsed?.flying_kikan_list)?parsed.flying_kikan_list.length:null,raw_preview:parsed===null?raw.slice(0,1000):null};
      } catch(e){detailProbe.error=String(e)}
      racePageProbe.detail_probe=detailProbe;
    } catch(e) { racePageProbe = { error: String(e) }; }
    const endpoints = [...endpointSet].slice(0, 200);
    const diagnostic = {
      page_title: html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? null,
      has_f_rest_period_label: html.includes("F休み期間"),
      html_has_accident_labels: /事故点|事故率/.test(html),
      html_has_f_labels: /未消化|今期|前期|F休み/.test(html),
      forms: [...html.matchAll(/<form[^>]*action=["']?([^"' >]*)/gi)].slice(0, 30).map(m => m[1]),
      script_urls: scriptPaths,
      flying_response: flyingResponse, race_page_probe: racePageProbe
    };

    await sql`
      update public.kyoteibiyori_f_source_probe_runs
      set finished_at=now(), status='probed', http_status=${pageRes.status},
          script_count=${scriptPaths.length}, matched_assets=${sql.json(assets)},
          discovered_endpoints=${sql.json(endpoints)}, diagnostic=${sql.json(diagnostic)}
      where id=${runId}
    `;
    return reply({ ok: true, run_id: runId, page_status: pageRes.status, script_count: scriptPaths.length, matched_assets: assets.length, endpoint_candidates: endpoints.length, note: "取得先の調査段階。選手データの登録はまだ行っていません。" });
  } catch (e) {
    if (runId !== null) {
      await sql`update public.kyoteibiyori_f_source_probe_runs set finished_at=now(),status='error',error=${String(e)} where id=${runId}`;
    }
    return reply({ error: String(e), run_id: runId }, 500);
  } finally {
    await sql.end({ timeout: 5 });
  }
});