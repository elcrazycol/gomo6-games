export function Avatar({
  name,
  username,
  url,
  size = 36,
  className = "",
}: {
  name: string;
  username?: string;
  url?: string | null;
  size?: number;
  className?: string;
}) {
  const source = (name || username || "G6").trim();
  const words = source.split(/[\s_@.-]+/).filter(Boolean);
  const initials =
    words.length >= 2
      ? `${[...words[0]][0] ?? ""}${[...words[1]][0] ?? ""}`.toUpperCase()
      : ([...source][0] ?? "G").toUpperCase() + ([...source][1] ?? "").toUpperCase();
  return (
    <span
      className={`avatar ${className}`}
      style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.3)) }}
    >
      {url ? (
        <img src={url} alt={name} loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        <span aria-hidden="true">{initials}</span>
      )}
    </span>
  );
}
