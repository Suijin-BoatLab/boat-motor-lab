import test from "node:test";
import assert from "node:assert/strict";
import { buildExpanded15 } from "./ab15-expansion.js";

const scores = [
  { lane: 1, score: 80 }, { lane: 2, score: 72 },
  { lane: 3, score: 65 }, { lane: 4, score: 58 },
  { lane: 5, score: 42 }, { lane: 6, score: 25 },
];
const baseA = {
  user_id: "test-user", race_date: "2026-12-06", venue_code: 1,
  venue_name: "桐生", race_no: 1, unit_stake_yen: 100,
  source_trial_id: "test-trial",
  bet_combinations: [
    "1-2-3","1-3-2","2-1-3","2-3-1","3-1-2",
    "3-2-1","1-2-4","1-4-2","2-1-4","2-4-1"
  ]
};

test("A15 preserves base 10 and adds five unique combos with a 50+ boat", () => {
  const result = buildExpanded15(baseA, scores, "A");
  assert.ok(result);
  assert.equal(result.full.bet_combinations.length, 15);
  assert.equal(result.extra.bet_combinations.length, 5);
  assert.deepEqual(result.full.bet_combinations.slice(0, 10), baseA.bet_combinations);
  assert.equal(new Set(result.full.bet_combinations).size, 15);
  assert.ok(result.extra.bet_combinations.every(combo =>
    combo.split("-").some(lane => scores.find(x => x.lane === Number(lane)).score >= 50)
  ));
});

test("B4 extension requires at least two 50+ boats per added combo", () => {
  const result = buildExpanded15({ ...baseA, bet_combinations: [
    "1-2-3","1-3-2","2-1-3","2-3-1","3-1-2",
    "3-2-1","4-1-2","4-2-1","1-4-2","2-4-1"
  ] }, scores, "B4");
  assert.ok(result);
  assert.ok(result.extra.bet_combinations.every(combo =>
    combo.split("-").filter(lane => scores.find(x => x.lane === Number(lane)).score >= 50).length >= 2
  ));
});

test("does not expand a six-point base", () => {
  assert.equal(buildExpanded15({ ...baseA, bet_combinations: baseA.bet_combinations.slice(0, 6) }, scores, "A"), null);
});
