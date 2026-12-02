const assert = require("node:assert/strict");
const compat = require("../js/course-compatibility.js");
const csv = require("../js/course-compatibility-csv.js");
const stadium = require("../js/course-compatibility-stadium-json.js");
const loader = require("../js/course-compatibility-loader.js");

(async () => {
  assert.equal(compat.normalizeFinish("01"), "1");
  assert.equal(compat.normalizeFinish("S1"), "S1");
  assert.equal(compat.periodStart("2026-12-01", 12), "2025-12-01");

  const sampleJson = {
    source: "boatrace-db",
    pid: 1,
    venue: "桐生",
    period: { from: "2025-12-01", to: "2026-11-30" },
    courses: [1,2,3,4,5,6].map((course) => ({
      course, starts: 100, win_rate: 10, place2_rate: 20, place3_rate: 30
    })),
    kimarite: [{ kimarite: "逃げ", wins: 50, share: 60 }],
    url: "https://boatrace-db.jp/"
  };
  const parsed = stadium.parsePayload(JSON.stringify(sampleJson));
  assert.equal(parsed.courses.length, 6);
  assert.equal(parsed.period.to, "2026-11-30");
  assert.throws(() => stadium.parsePayload({ courses: [], period: {} }));

  const cacheMap = new Map();
  const cache = { get: async k => cacheMap.get(k), set: async (k,v) => cacheMap.set(k,v) };
  let fetchCount = 0;
  const fetchMock = async () => {
    fetchCount++;
    return { ok: true, text: async () => JSON.stringify(sampleJson) };
  };
  const first = await loader.loadStadium("01", cache, fetchMock);
  const second = await loader.loadStadium("01", cache, fetchMock);
  assert.equal(first.cached, false);
  assert.equal(second.cached, true);
  assert.equal(fetchCount, 1);
  assert.throws(() => loader.stadiumUrl("25"));

  const rows = [
    { date:"2026-06-01", stadiumCode:"01", racerId:"4787", course:1, finish:"01" },
    { date:"2026-06-02", stadiumCode:"01", racerId:"4787", course:1, finish:"02" },
    { date:"2026-06-03", stadiumCode:"01", racerId:"4787", course:2, finish:"S0" }
  ];
  const result = compat.aggregate(rows, { asOf:"2026-12-01", months:12 });
  assert.equal(result.racerCourse.find(x => x.course === 1).starts, 2);
  assert.equal(result.racerCourse.find(x => x.course === 1).wins, 1);
  assert.equal(result.meta.excludedRows, 1);
  console.log("PASS: date/finish normalization, stadium JSON validation, 24h cache reuse, URL validation, and aggregation.");
})().catch(err => { console.error(err); process.exit(1); });
