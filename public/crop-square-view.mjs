// A solid outline describes the selected month's expected ground occupation.
// It does not confirm planting or change the culture's recorded state.
export function isPlannedGroundMonth(cycle, selectedMonth) {
  if (cycle.actualStart || cycle.cancelled) return false;
  const startMonth = String(cycle.plannedStart || '').slice(0, 7);
  const displayedMonth = String(selectedMonth || '').slice(0, 7);
  const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
  return monthPattern.test(startMonth) && monthPattern.test(displayedMonth) && displayedMonth >= startMonth;
}
