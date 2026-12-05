/**
 * Development-only A/B4 expanded shadow variants.
 * Does not mutate base A/B4/B1 records. Requires the companion migration
 * before any expanded rows can be persisted.
 */
export const AB15_VARIANTS = Object.freeze({
  A15: "A15",
  A15_EXTRA: "A15_EXTRA",
  B415: "B415",
  B415_EXTRA: "B415_EXTRA",
});

const validLane = n => Number.isInteger(Number(n)) && Number(n) >= 1 && Number(n) <= 6;
const normCombo = value => String(value || "").replace(/[^1-6]/g, "").slice(0, 3).split("").join("-");
const comboScore = (lanes, scoreByLane) =>
  Number(scoreByLane.get(lanes[0]) || 0) * 1.25 +
  Number(scoreByLane.get(lanes[1]) || 0) +
  Number(scoreByLane.get(lanes[2]) || 0) * 0.75;

/**
 * Returns null unless a full, original 10-point base exists and six valid
 * lane scores are present. The original array is copied, never modified.
 */
export function buildExpanded15(baseRow, scoreSnapshot, kind) {
  if (!baseRow || !["A", "B4"].includes(kind)) return null;
  const base = Array.isArray(baseRow.bet_combinations)
    ? baseRow.bet_combinations.map(normCombo).filter(x => x.length === 3)
    : [];
  if (base.length !== 10 || new Set(base).size !== 10) return null;

  const scoreRows = Array.isArray(scoreSnapshot) ? scoreSnapshot : [];
  const scoreByLane = new Map(
    scoreRows.filter(x => validLane(x.lane) && x.score != null && Number.isFinite(Number(x.score)))
      .map(x => [Number(x.lane), Number(x.score)])
  );
  if (scoreByLane.size !== 6) return null;

  const baseSet = new Set(base);
  const candidates = [];
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) {
    if (b === a) continue;
    for (let c = 1; c <= 6; c++) {
      if (c === a || c === b) continue;
      const lanes = [a, b, c];
      const combo = lanes.join("-");
      if (baseSet.has(combo)) continue;
      const highRatedCount = lanes.filter(lane => scoreByLane.get(lane) >= 50).length;
      // A extension covers combinations containing at least one 50+ boat.
      // B4 retains its original 2-or-more 50+ boat premise.
      if (kind === "A" && highRatedCount < 1) continue;
      if (kind === "B4" && highRatedCount < 2) continue;
      candidates.push({ combo, score: comboScore(lanes, scoreByLane), highRatedCount });
    }
  }
  candidates.sort((x, y) => y.score - x.score || x.combo.localeCompare(y.combo));
  const extra = candidates.slice(0, 5).map(x => x.combo);
  if (extra.length !== 5 || new Set([...base, ...extra]).size !== 15) return null;

  const shared = {
    user_id: baseRow.user_id,
    source_trial_id: baseRow.source_trial_id || null,
    race_date: baseRow.race_date,
    venue_code: baseRow.venue_code,
    venue_name: baseRow.venue_name || null,
    race_no: baseRow.race_no,
    unit_stake_yen: Number(baseRow.unit_stake_yen || 100),
    score_snapshot: scoreRows.map(x => ({ lane: Number(x.lane), name: x.name || null, score: Number(x.score) })),
    engine_version: "shadow_ab15_v1",
  };
  return {
    full: {
      ...shared,
      variant: kind === "A" ? AB15_VARIANTS.A15 : AB15_VARIANTS.B415,
      bet_combinations: [...base, ...extra],
      investment_yen: 15 * shared.unit_stake_yen,
    },
    extra: {
      ...shared,
      variant: kind === "A" ? AB15_VARIANTS.A15_EXTRA : AB15_VARIANTS.B415_EXTRA,
      bet_combinations: extra,
      investment_yen: 5 * shared.unit_stake_yen,
    },
    diagnostics: {
      base_count: base.length,
      extra_count: extra.length,
      overlap_count: extra.filter(x => baseSet.has(x)).length,
      high_score_boats: scoreRows.filter(x => Number(x.score) >= 50).map(x => Number(x.lane)),
    },
  };
}
