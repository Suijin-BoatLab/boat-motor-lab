/**
 * Rate-conscious loader for 艇愛ボートレースDB compatibility inputs.
 *
 * Call only for a venue/racer actually needed by the analysis. The caller
 * supplies a persistent cache (e.g. IndexedDB wrapper). Cached responses are
 * reused for 24h; no bulk 24-venue / all-racer crawl is performed.
 * This module is not wired into index.html or prediction scoring.
 */
(function (root) {
  "use strict";
  const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

  async function loadCached(key, url, cache, fetchImpl) {
    if (!cache || typeof cache.get !== "function" || typeof cache.set !== "function") {
      throw new Error("A persistent cache with get/set is required");
    }
    const cached = await cache.get(key);
    const now = Date.now();
    if (cached && cached.savedAt && now - cached.savedAt < CACHE_TTL_MS && cached.body) {
      return { body: cached.body, cached: true, savedAt: cached.savedAt };
    }
    const fetcher = fetchImpl || (typeof fetch === "function" ? fetch : null);
    if (!fetcher) throw new Error("Fetch API is unavailable");
    const response = await fetcher(url, { method: "GET", credentials: "omit", cache: "no-store" });
    if (!response || !response.ok) throw new Error("Provider request failed: " + (response && response.status));
    const body = await response.text();
    if (!body) throw new Error("Provider returned an empty response");
    const entry = { body, savedAt: now };
    await cache.set(key, entry);
    return { body, cached: false, savedAt: now };
  }

  function stadiumUrl(stadiumCode) {
    const code = String(stadiumCode || "").padStart(2, "0");
    if (!/^0[1-9]$|^1[0-9]$|^2[0-4]$/.test(code)) throw new Error("Invalid stadium code");
    return "https://boatrace-db.jp/api/stadium/" + code + "/course/";
  }

  function racerUrl(racerId) {
    const id = String(racerId || "");
    if (!/^\d{4}$/.test(id)) throw new Error("Invalid racer registration number");
    return "https://boatrace-db.jp/api/racer/" + id + "/results/";
  }

  async function loadStadium(stadiumCode, cache, fetchImpl) {
    const code = String(stadiumCode).padStart(2, "0");
    return loadCached("stadium-course-" + code, stadiumUrl(code), cache, fetchImpl);
  }

  async function loadRacer(racerId, cache, fetchImpl) {
    const id = String(racerId);
    return loadCached("racer-results-" + id, racerUrl(id), cache, fetchImpl);
  }

  const api = { CACHE_TTL_MS, loadStadium, loadRacer, stadiumUrl, racerUrl };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.BoatCourseCompatibilityLoader = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
