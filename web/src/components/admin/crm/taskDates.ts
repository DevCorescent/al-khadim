/** Next UAE business day (weekend Sat–Sun) at 10:00 local browser time. */
export function nextBusinessMorning(from = new Date()) {
  const d = new Date(from);
  d.setDate(d.getDate() + 1);
  while (d.getDay() === 6 || d.getDay() === 0) d.setDate(d.getDate() + 1);
  d.setHours(10, 0, 0, 0);
  return d;
}

/** Today at 17:00 (or in an hour if it's already later). */
export function laterToday(from = new Date()) {
  const d = new Date(from);
  d.setHours(17, 0, 0, 0);
  if (d.getTime() <= from.getTime()) return new Date(from.getTime() + 3_600_000);
  return d;
}

export function nextWeekMorning(from = new Date()) {
  const d = new Date(from);
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); // next Monday
  d.setHours(10, 0, 0, 0);
  return d;
}
