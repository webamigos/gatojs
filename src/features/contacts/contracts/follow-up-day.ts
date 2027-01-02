const MAX_YEARS_AHEAD = 5;

function lastAllowedDay(today: string): string {
  const day = new Date(`${today}T00:00:00.000Z`);
  day.setUTCFullYear(day.getUTCFullYear() + MAX_YEARS_AHEAD);
  return day.toISOString().slice(0, today.length);
}

export function isAllowedDueOn(dueOn: string, today: string): boolean {
  return dueOn >= today && dueOn <= lastAllowedDay(today);
}
