// Rubrics (LMS-PL-16): criteria × performance levels, each level with points and a description.
// Shared by the server (scoring, validation) and the browser (the builder and the marking grid).
//
// A rubric: { title, description, criteria: [{ id, title, description, levels: [{ id, title, points, description }] }] }
// Marks:    { levels: { criterionId: levelId }, comments: { criterionId: text } }
export const RUBRIC_LIMITS = { criteria: 20, levels: 8, points: 1000 };
const round2 = (n) => Math.round(n * 100) / 100;

// The most a rubric can give: the best level of every criterion.
export const rubricTotal = (rubric) => round2((rubric?.criteria || []).reduce((s, c) => s + Math.max(0, ...(c.levels || []).map((l) => Number(l.points) || 0)), 0));

// The points of the chosen levels. complete: a level is chosen for every criterion.
export function rubricScore(rubric, levels = {}) {
  let raw = 0;
  let chosen = 0;
  for (const c of rubric?.criteria || []) {
    const level = c.levels.find((l) => l.id === levels?.[c.id]);
    if (!level) continue;
    chosen += 1;
    raw += Number(level.points) || 0;
  }
  return { raw: round2(raw), total: rubricTotal(rubric), complete: chosen === (rubric?.criteria || []).length && chosen > 0 };
}

// Rubric points turned into the activity's points (a 20-point rubric on a 50-point task: 16 → 40).
export const scaleScore = (raw, total, points) => (total > 0 ? round2((raw / total) * points) : 0);

// The score a set of marks gives on an activity worth `points`. scale: stretch the rubric to the activity's points.
export function rubricPoints(rubric, levels, points, scale) {
  const { raw, total, complete } = rubricScore(rubric, levels);
  return { raw, total, complete, score: scale ? scaleScore(raw, total, points) : raw };
}
