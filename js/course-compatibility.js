/**
 * BOAT MOTOR LAB - Course compatibility aggregation
 *
 * Isolated data module. It is intentionally NOT imported by index.html yet.
 * The upstream CSV/API response must first be inspected and mapped to the
 * normalized row contract below. This keeps existing prediction/results data
 * untouched while the source adapter is validated.
 *
 * Normalized row:
 * {
 *   date: "YYYY-MM-DD",
 *   stadiumCode: "01" ... "24",
 *   racerId: "4787",
 *   course: 1 ... 6,              // actual entry course, not boat/frame number
 *   finish: "1" ... "6" | "S1" | "S2" | "F" | "L1" | "K1" | "S0" | "L0" | "K0"
 * }
 *
 * Denominator follows the upstream DB definition:
 * count 1-6, S1, S2, F, L1, K1; exclude S0, L0, K0.
 */
(function (root) {
  "use strict";

  const INCLUDED_FINISHES = new Set(["1", "2", "3", "4", "5", "6", "S1", "S2", "F", "L1", "K1"]);
  const EXCLUDED_FINISHES = new Set(["S0", "L0", "K0"]);

  function normalizeDate(value) {
    const s = String(value || "").trim().replace(/\//g, "-");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    const d = new Date(s + "T00:00:00Z");
    return Number.isNaN(d.getTime()) ? null : s;
  }

  function validRow(row) {
    if (!row || typeof row !== "object") return false;
    const date = normalizeDate(row.date);
    const stadiumCode = String(row.stadiumCode || "").padStart(2, "0");
    const racerId = String(row.racerId || "").trim();
    const course = Number(row.course);
    const finish = String(row.finish || "").trim().toUpperCase();
    return !!date &&
      /^\d{2}$/.test(stadiumCode) &&
      Number(stadiumCode) >= 1 && Number(stadiumCode) <= 24 &&
      /^\d{4}$/.test(racerId) &&
      Number.isInteger(course) && course >= 1 && course <= 6 &&
      (INCLUDED_FINISHES.has(finish) || EXCLUDED_FINISHES.has(finish));
  }

  function periodStart(asOf, months) {
    const d = new Date(asOf + "T00:00:00Z");
    d.setUTCMonth(d.getUTCMonth() - months);
    return d.toISOString().slice(0, 10);
  }

  function aggregate(rows, options) {
    const asOf = normalizeDate(options && options.asOf);
    const months = Number(options && options.months);
    if (!asOf || ![12, 36].includes(months)) {
      throw new Error("asOf must be YYYY-MM-DD and months must be 12 or 36");
    }
    const from = periodStart(asOf, months);
    const venue = new Map();
    const racerVenue = new Map();
    let rejected = 0;
    let outsidePeriod = 0;
    let excluded = 0;

    for (const raw of rows || []) {
      if (!validRow(raw)) { rejected++; continue; }
      const date = normalizeDate(raw.date);
      if (date < from || date > asOf) { outsidePeriod++; continue; }
      const finish = String(raw.finish).trim().toUpperCase();
      if (EXCLUDED_FINISHES.has(finish)) { excluded++; continue; }

      const stadiumCode = String(raw.stadiumCode).padStart(2, "0");
      const course = Number(raw.course);
      const isWin = finish === "1";
      const venueKey = stadiumCode + ":" + course;
      const racerKey = String(raw.racerId).trim() + ":" + venueKey;

      for (const [map, key] of [[venue, venueKey], [racerVenue, racerKey]]) {
        let stat = map.get(key);
        if (!stat) {
          stat = { starts: 0, wins: 0 };
          map.set(key, stat);
        }
        stat.starts++;
        if (isWin) stat.wins++;
      }
    }

    function serialize(map, keyName) {
      return Array.from(map.entries()).map(([key, s]) => {
        const parts = key.split(":");
        return {
          [keyName]: parts[0],
          stadiumCode: keyName === "racerId" ? parts[1] : parts[0],
          course: Number(keyName === "racerId" ? parts[2] : parts[1]),
          starts: s.starts,
          wins: s.wins,
          winRate: s.starts ? s.wins / s.starts : null,
          periodMonths: months,
          from,
          through: asOf
        };
      });
    }

    return {
      meta: { asOf, from, through: asOf, periodMonths: months, rejectedRows: rejected, outsidePeriodRows: outsidePeriod, excludedRows: excluded },
      stadiumCourse: serialize(venue, "stadiumCode"),
      racerStadiumCourse: serialize(racerVenue, "racerId")
    };
  }

  function comparePeriods(rows, asOf) {
    return {
      months12: aggregate(rows, { asOf, months: 12 }),
      months36: aggregate(rows, { asOf, months: 36 })
    };
  }

  const api = { aggregate, comparePeriods, validRow, normalizeDate };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.BoatCourseCompatibility = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
