export function formatInt(value: number): string {
  const rounded = Math.round(value);
  const sign = rounded < 0 ? "−" : "";
  const abs = Math.abs(rounded);
  return sign + String(abs).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

export function formatDrops(value: number): string {
  return `${formatInt(value)}`;
}

export function formatSigned(value: number): string {
  const rounded = Math.round(value);
  if (rounded === 0) return "0";
  return `${rounded > 0 ? "+" : "−"}${formatInt(Math.abs(rounded))}`;
}

export function formatSignedDrops(value: number): string {
  const rounded = Math.round(value);
  if (rounded === 0) return "0 дропсов";
  const sign = rounded > 0 ? "+" : "−";
  const abs = Math.abs(rounded);
  return `${sign}${formatInt(abs)} ${plural(abs, ["дропс", "дропса", "дропсов"])}`;
}

export function formatMult(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (safe >= 100) return `×${safe.toFixed(0)}`;
  return `×${safe.toFixed(2)}`;
}

export function formatPercent(value: number | null, digits = 1): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(digits)}%`;
}

export function plural(count: number, forms: [string, string, string]): string {
  const abs = Math.abs(Math.round(count));
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}

export function timeAgo(timestamp: number): string {
  const diff = Math.max(0, Date.now() - timestamp);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "только что";
  if (minutes < 60) return `${minutes} ${plural(minutes, ["минуту", "минуты", "минут"])} назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${plural(hours, ["час", "часа", "часов"])} назад`;
  const days = Math.floor(hours / 24);
  return `${days} ${plural(days, ["день", "дня", "дней"])} назад`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
