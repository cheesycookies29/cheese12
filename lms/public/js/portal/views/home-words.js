// Words of the Learn home that depend only on its data (no page around them), so they can be tested on their own.

// The teacher's "Today" block, on the week's attendance: rolls missing from earlier this week (missedRolls, before
// today) and today's rolls still on the sheet (untaken), said together, so the block never says "all in" while the
// sheet asks for a roll.
export function rollWords({ classes = [], rolls = null, missedRolls = [], untaken = [] }) {
  if (!rolls || !classes.length) return '';
  const earlier = missedRolls.length;
  const todayLeft = untaken.length ? `today\u2019s ${untaken.length === 1 ? 'roll is' : 'rolls are'} still to take` : '';
  if (earlier) return `Attendance is missing for ${earlier} meeting${earlier === 1 ? '' : 's'} earlier this week${todayLeft ? `, and ${todayLeft}` : ''}.`;
  if (todayLeft) return `Attendance is in for every meeting before today; ${todayLeft}.`;
  return 'Attendance is in for every meeting this week.';
}
