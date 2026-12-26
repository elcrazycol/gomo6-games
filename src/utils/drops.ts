/** Russian plural form for drops: 1 дропс, 2 дропса, 5 дропсов. */
export function dropsLabel(value: number): string {
  const abs = Math.abs(value);
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (mod10 === 1 && mod100 !== 11) return "дропс";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "дропса";
  return "дропсов";
}

export function formatDrops(value: number): string {
  return `${value} ${dropsLabel(value)}`;
}
