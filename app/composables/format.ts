export function formatMoney(cents: number, locale = "en-US"): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

export function formatSignedMoney(cents: number, locale = "en-US"): string {
  if (cents === 0) return formatMoney(0, locale);
  const sign = cents > 0 ? "+" : "-";
  return `${sign}${formatMoney(Math.abs(cents), locale)}`;
}

export function parseMoneyInput(value: string): number | null {
  // Commas must be real thousands grouping: "3,50" is not $350.
  const trimmed = value.trim().replace(/^\$/, "");
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{0,2})?$/.test(trimmed)) return null;
  const normalized = trimmed.replace(/,/g, "");
  const dollars = Number(normalized);
  return Number.isFinite(dollars) ? Math.round(dollars * 100) : null;
}

export function parseRateInput(value: string): number | null {
  const normalized = value.trim().replace(/%$/, "");
  if (!/^\d+(\.\d{1,3})?$/.test(normalized)) return null;
  const percent = Number(normalized);
  return Number.isFinite(percent) ? Math.round(percent * 100) : null;
}
