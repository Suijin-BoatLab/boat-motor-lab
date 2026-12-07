import * as cheerio from "npm:cheerio@1.0.0";

Deno.serve(async (req: Request) => {
  const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  const u = new URL(req.url);
  const date = u.searchParams.get("date") ?? "20261202";
  const venue = u.searchParams.get("venue") ?? "05";
  const race = u.searchParams.get("race") ?? "1";
  if (!/^\d{8}$/.test(date) || !/^\d{2}$/.test(venue) || !/^\d{1,2}$/.test(race) || Number(venue) < 1 || Number(venue) > 24 || Number(race) < 1 || Number(race) > 12) {
    return new Response(JSON.stringify({ error: "Invalid date/venue/race", received: { date, venue, race } }), { status: 400, headers });
  }
  const target = `https://www.boatrace.jp/owpc/pc/race/raceresult?hd=${date}&jcd=${venue}&rno=${race}`;
  try {
    const response = await fetch(target, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/139.0.0.0 Safari/537.36",
        "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
        "Referer": "https://www.boatrace.jp/",
        "Accept": "text/html,application/xhtml+xml"
      },
      signal: AbortSignal.timeout(15000)
    });
    const html = await response.text();
    const $ = cheerio.load(html);
    const links: Array<{text:string;href:string;outer:string}> = [];
    $("a").each((_, a) => {
      const text = $(a).text().replace(/\s+/g, " ").trim();
      const href = String($(a).attr("href") ?? "");
      if (/odds|締切|オッズ|result/i.test(text + " " + href)) links.push({ text, href, outer: $.html(a).slice(0, 1200) });
    });
    const forms: Array<{action:string;method:string;html:string}> = [];
    $("form").each((_, f) => {
      const action = String($(f).attr("action") ?? "");
      const method = String($(f).attr("method") ?? "GET");
      if (/odds|result/i.test(action) || /odds|締切|オッズ/i.test($(f).text())) forms.push({ action, method, html: $.html(f).slice(0, 3000) });
    });
    const text = $("body").text().replace(/\s+/g, " ").trim();
    return new Response(JSON.stringify({
      success: response.ok, httpStatus: response.status, finalUrl: response.url,
      requestedUrl: target, title: $("title").text(), pageTextStart: text.slice(0, 3000),
      closingOddsMentions: (text.match(/締切時オッズ/g) ?? []).length,
      links, forms, htmlStart: html.slice(0, 1000)
    }), { status: 200, headers });
  } catch (error) {
    return new Response(JSON.stringify({ success:false, requestedUrl:target, error:String(error) }), { status: 502, headers });
  }
});