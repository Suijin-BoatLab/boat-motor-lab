/**
 * Adapter for 艇愛ボートレースDB /api/stadium/NN/course/ response.
 * This consumes the provider's pre-aggregated venue/course figures as a
 * separate reference dataset. It does not mix them with racer CSV rows.
 * The provider response period is preserved exactly; never relabel it as
 * a requested 12/36-month window unless its period dates prove that.
 */
(function (root) {
  "use strict";

  function parsePayload(input) {
    let data = input;
    if (typeof input === "string") {
      try { data = JSON.parse(input.replace(/^\uFEFF/, "")); }
      catch (_) { throw new Error("Invalid stadium course JSON"); }
    }
    if (!data || typeof data !== "object") throw new Error("Stadium course JSON must be an object");
    if (!Array.isArray(data.courses) || !data.period || typeof data.period !== "object") {
      throw new Error("Missing period or courses array");
    }
    const from = String(data.period.from || "");
    const to = String(data.period.to || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
      throw new Error("Invalid provider period");
    }
    const courses = data.courses.map(item => {
      const course = Number(item.course);
      const starts = Number(item.starts);
      const winRate = Number(item.win_rate);
      const place2Rate = Number(item.place2_rate);
      const place3Rate = Number(item.place3_rate);
      if (!Number.isInteger(course) || course < 1 || course > 6 ||
          !Number.isFinite(starts) || starts < 0 ||
          ![winRate, place2Rate, place3Rate].every(v => Number.isFinite(v) && v >= 0 && v <= 100)) {
        throw new Error("Invalid course statistic");
      }
      return { course, starts, winRate, place2Rate, place3Rate };
    }).sort((a,b) => a.course - b.course);
    if (courses.length !== 6 || new Set(courses.map(x => x.course)).size !== 6) {
      throw new Error("Expected exactly one statistic for each course 1-6");
    }
    const kimarite = Array.isArray(data.kimarite) ? data.kimarite.map(item => ({
      kimarite: String(item.kimarite || ""),
      wins: Number(item.wins),
      share: Number(item.share)
    })) : [];
    return {
      source: String(data.source || ""),
      providerVenueId: data.pid == null ? null : Number(data.pid),
      venueName: String(data.venue || ""),
      period: { from, to },
      courses,
      kimarite,
      sourceUrl: String(data.url || ""),
      credit: data.credit || null,
      rawMetaOnly: true
    };
  }

  const api = { parsePayload };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.BoatCourseCompatibilityStadiumJson = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
