/**
 * BOAT MOTOR LAB - Course compatibility aggregation
 * Isolated module; do not connect to prediction scoring until source validation passes.
 * Input rows must already be normalized from a verified provider response:
 * { date:"YYYY-MM-DD", stadiumCode:"01".."24", racerId:"4787",
 *   course:1..6 (actual entry course), finish:"1".."6"|"S1"|"S2"|"F"|"L1"|"K1"|"S0"|"L0"|"K0" }
 */
(function (root) {
  "use strict";
  const INCLUDED_FINISHES = new Set(["1","2","3","4","5","6","S1","S2","F","L1","K1"]);
  const EXCLUDED_FINISHES = new Set(["S0","L0","K0"]);

  function normalizeDate(value) {
    const s = String(value || "").trim().replace(/\//g, "-");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    const d = new Date(s + "T00:00:00Z");
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0,10) === s ? s : null;
  }

  function normalizeFinish(value) {
    const finish = String(value || "").trim().toUpperCase();
    return /^0[1-6]$/.test(finish) ? finish.slice(1) : finish;
  }

  function validRow(row) {
    if (!row || typeof row !== "object") return false;
    const date = normalizeDate(row.date);
    const stadiumCode = String(row.stadiumCode || "").padStart(2, "0");
    const racerId = String(row.racerId || "").trim();
    const course = Number(row.course);
    const finish = normalizeFinish(row.finish);
    return !!date &&
      /^\d{2}$/.test(stadiumCode) && Number(stadiumCode) >= 1 && Number(stadiumCode) <= 24 &&
      /^\d{4}$/.test(racerId) && Number.isInteger(course) && course >= 1 && course <= 6 &&
      (INCLUDED_FINISHES.has(finish) || EXCLUDED_FINISHES.has(finish));
  }

  // Calendar-month subtraction with end-of-month clamping (avoids JS date overflow).
  function periodStart(asOf, months) {
    const d = new Date(asOf + "T00:00:00Z");
    const targetMonth = d.getUTCMonth() - months;
    const first = new Date(Date.UTC(d.getUTCFullYear(), targetMonth, 1));
    const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    first.setUTCDate(Math.min(d.getUTCDate(), lastDay));
    return first.toISOString().slice(0, 10);
  }

  function aggregate(rows, options) {
    const asOf = normalizeDate(options && options.asOf);
    const months = Number(options && options.months);
    if (!asOf || ![12, 36].includes(months)) throw new Error("asOf must be YYYY-MM-DD and months must be 12 or 36");
    const from = periodStart(asOf, months);
    const venue = new Map();
    const racerVenue = new Map();
    const racerCourse = new Map();
    let rejected = 0, outsidePeriod = 0, excluded = 0;

    for (const raw of rows || []) {
      if (!validRow(raw)) { rejected++; continue; }
      const date = normalizeDate(raw.date);
      if (date < from || date > asOf) { outsidePeriod++; continue; }
      const finish = normalizeFinish(raw.finish);
      if (EXCLUDED_FINISHES.has(finish)) { excluded++; continue; }
      const stadiumCode = String(raw.stadiumCode).padStart(2, "0");
      const racerId = String(raw.racerId).trim();
      const course = Number(raw.course);
      const isWin = finish === "1";
      const keys = [
        [venue, stadiumCode + ":" + course],
        [racerVenue, racerId + ":" + stadiumCode + ":" + course],
        [racerCourse, racerId + ":" + course]
      ];
      for (const [map, key] of keys) {
        let stat = map.get(key);
        if (!stat) { stat = { starts: 0, wins: 0 }; map.set(key, stat); }
        stat.starts++;
        if (isWin) stat.wins++;
      }
    }

    function serialize(map, shape) {
      return Array.from(map.entries()).map(([key, s]) => {
        const p = key.split(":");
        const row = { starts:s.starts, wins:s.wins, winRate:s.starts ? s.wins / s.starts : null,
          periodMonths:months, from, through:asOf };
        if (shape === "venue") { row.stadiumCode=p[0]; row.course=Number(p[1]); }
        if (shape === "racerVenue") { row.racerId=p[0]; row.stadiumCode=p[1]; row.course=Number(p[2]); }
        if (shape === "racerCourse") { row.racerId=p[0]; row.course=Number(p[1]); }
        return row;
      });
    }

    return {
      meta:{ asOf, from, through:asOf, periodMonths:months, rejectedRows:rejected, outsidePeriodRows:outsidePeriod, excludedRows:excluded },
      stadiumCourse:serialize(venue,"venue"),
      racerStadiumCourse:serialize(racerVenue,"racerVenue"),
      racerCourse:serialize(racerCourse,"racerCourse")
    };
  }

  function comparePeriods(rows, asOf) {
    return { months12:aggregate(rows,{asOf,months:12}), months36:aggregate(rows,{asOf,months:36}) };
  }
  const api = { aggregate, comparePeriods, validRow, normalizeDate, normalizeFinish, periodStart };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.BoatCourseCompatibility = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
