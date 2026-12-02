/**
 * CSV adapter for 艇愛ボートレースDB racer results.
 * This adapter intentionally requires an explicit venue-name -> stadium-code map.
 * It does not guess venue codes and is not connected to prediction scoring.
 */
(function (root) {
  "use strict";

  function parseCsv(text) {
    const source = String(text || "").replace(/^\uFEFF/, "");
    const rows = [];
    let row = [], field = "", quoted = false;
    for (let i = 0; i < source.length; i++) {
      const ch = source[i], next = source[i + 1];
      if (quoted) {
        if (ch === '"' && next === '"') { field += '"'; i++; }
        else if (ch === '"') quoted = false;
        else field += ch;
      } else if (ch === '"' && field === "") quoted = true;
      else if (ch === ",") { row.push(field); field = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && next === "\n") i++;
        row.push(field); field = "";
        if (row.some(v => v !== "")) rows.push(row);
        row = [];
      } else field += ch;
    }
    if (field !== "" || row.length) { row.push(field); if (row.some(v => v !== "")) rows.push(row); }
    if (!rows.length) return [];
    const headers = rows.shift().map(v => v.trim());
    return rows.map(values => Object.fromEntries(headers.map((h, i) => [h, values[i] === undefined ? "" : values[i].trim()])));
  }

  function toNormalizedRows(csvText, racerId, stadiumCodeByName) {
    if (!/^\d{4}$/.test(String(racerId || ""))) throw new Error("racerId must be a four-digit registration number");
    if (!stadiumCodeByName || typeof stadiumCodeByName !== "object") throw new Error("stadiumCodeByName map is required");
    const sourceRows = parseCsv(csvText);
    const normalized = [];
    const counts = { sourceRows: sourceRows.length, acceptedRows: 0, pendingRows: 0, missingCourseRows: 0, unknownVenueRows: 0, invalidRows: 0 };
    for (const row of sourceRows) {
      const venue = row["場"];
      const stadiumCode = stadiumCodeByName[venue];
      if (!stadiumCode) { counts.unknownVenueRows++; continue; }
      const finish = String(row["結果記号"] || "").trim().toUpperCase();
      if (!finish) { counts.pendingRows++; continue; }
      if (!String(row["コース"] || "").trim()) { counts.missingCourseRows++; continue; }
      const normalizedRow = {
        date: row["日付"],
        stadiumCode: String(stadiumCode).padStart(2, "0"),
        racerId: String(racerId),
        course: Number(row["コース"]),
        finish
      };
      if (!root.BoatCourseCompatibility || !root.BoatCourseCompatibility.validRow(normalizedRow)) {
        counts.invalidRows++; continue;
      }
      normalized.push(normalizedRow);
      counts.acceptedRows++;
    }
    return { rows: normalized, counts };
  }

  const api = { parseCsv, toNormalizedRows };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.BoatCourseCompatibilityCsv = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
