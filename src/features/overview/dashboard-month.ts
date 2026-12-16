export function dashboardMonth(raw: unknown, now = new Date()) {
  const current = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const fallback = `${current.find(part => part.type === "year")?.value}-${current.find(part => part.type === "month")?.value}`;
  const valid = typeof raw === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw)
    && Number(raw.slice(0, 4)) >= 1900 && Number(raw.slice(0, 4)) <= 9998;
  const value = valid ? raw : fallback;
  const [year, month] = value.split("-").map(Number);
  const next = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;

  return {
    value,
    label: new Intl.DateTimeFormat("es-AR", {
      timeZone: "America/Argentina/Buenos_Aires",
      month: "long",
      year: "numeric",
    }).format(new Date(`${value}-01T12:00:00-03:00`)),
    from: `${value}-01T00:00:00-03:00`,
    to: `${next}-01T00:00:00-03:00`,
  };
}

export function dashboardMonths(
  movements: readonly { occurred_at: string }[],
  includedMonths: readonly string[] = [],
) {
  const values = new Set<string>(includedMonths);

  for (const { occurred_at } of movements) {
    // Use the same UTC−03:00 cutoff as the monthly queries.
    const localDate = new Date(Date.parse(occurred_at) - 3 * 60 * 60 * 1000);
    const year = localDate.getUTCFullYear();
    if (year >= 1900 && year <= 9998) {
      values.add(localDate.toISOString().slice(0, 7));
    }
  }

  return [...values].sort().reverse().map((value) => dashboardMonth(value));
}
