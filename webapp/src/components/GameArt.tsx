import type { GameId } from "@/data/games";

/** Mini signature illustrations for catalog cards; each game gets its own mark. */
export function GameArt({ game }: { game: GameId }) {
  switch (game) {
    case "crash":
      return (
        <svg viewBox="0 0 120 72" className="game-art" aria-hidden="true">
          <path d="M8 62 C36 58 62 44 88 14" stroke="currentColor" strokeWidth="2.5" fill="none" />
          <path d="M8 62 C50 62 80 52 100 24" stroke="currentColor" strokeWidth="1" strokeDasharray="2 5" fill="none" opacity=".35" />
          <g transform="translate(88 14) rotate(-36)">
            <path d="M0 -9 L8 0 L0 9 L-5 0 Z" fill="currentColor" />
            <path d="M-6 0 L-15 -4 L-12 0 L-15 4 Z" fill="currentColor" opacity=".55" />
          </g>
          <circle cx="18" cy="54" r="1.4" fill="currentColor" opacity=".5" />
          <circle cx="48" cy="46" r="1.2" fill="currentColor" opacity=".35" />
          <circle cx="72" cy="30" r="1.2" fill="currentColor" opacity=".35" />
        </svg>
      );
    case "plinko":
      return (
        <svg viewBox="0 0 120 72" className="game-art" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((row) =>
            Array.from({ length: row + 1 }).map((_, i) => (
              <circle
                key={`${row}-${i}`}
                cx={60 + (i - row / 2) * 12}
                cy={12 + row * 10}
                r="1.7"
                fill="currentColor"
                opacity=".55"
              />
            )),
          )}
          <circle cx="66" cy="44" r="4" fill="currentColor" />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <rect
              key={i}
              x={30 + i * 11}
              y="59"
              width="9"
              height="7"
              rx="1.5"
              fill="currentColor"
              opacity={i === 3 ? 1 : 0.25}
            />
          ))}
        </svg>
      );
    case "mines":
      return (
        <svg viewBox="0 0 120 72" className="game-art" aria-hidden="true">
          {[0, 1, 2].map((r) =>
            [0, 1, 2].map((c) => (
              <rect
                key={`${r}-${c}`}
                x={20 + c * 29}
                y={4 + r * 23}
                width="24"
                height="19"
                rx="2"
                fill={r === 1 && c === 2 ? "currentColor" : "none"}
                stroke="currentColor"
                strokeWidth="1.2"
                opacity={r === 1 && c === 2 ? 1 : 0.5}
              />
            )),
          )}
          <path d="M74 45 l4 7 -4 7 -4 -7 Z" fill="var(--ink)" />
        </svg>
      );
    case "tower":
      return (
        <svg viewBox="0 0 120 72" className="game-art" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <g key={i} opacity={1 - i * 0.16}>
              <rect x={34 + i * 4} y={58 - i * 16} width={52 - i * 8} height="12" rx="2" fill="currentColor" opacity=".2" />
              <rect x={48 + i * 2} y={60 - i * 16} width={12} height="8" rx="1" fill="currentColor" opacity=".75" />
              <rect x={62} y={60 - i * 16} width={12} height="8" rx="1" fill="currentColor" />
            </g>
          ))}
        </svg>
      );
    case "limbo":
      return (
        <svg viewBox="0 0 120 72" className="game-art" aria-hidden="true">
          <path d="M10 60 L110 60" stroke="currentColor" strokeWidth="1" opacity=".3" />
          <path d="M20 54 C38 54 56 42 70 22" stroke="currentColor" strokeWidth="2.5" fill="none" />
          <circle cx="70" cy="22" r="4" fill="currentColor" />
          <path d="M84 40 h16 M92 32 v16" stroke="currentColor" strokeWidth="1.5" opacity=".45" />
          <path d="M26 20 h18 M26 28 h10" stroke="currentColor" strokeWidth="1.5" opacity=".25" />
        </svg>
      );
    case "dice":
      return (
        <svg viewBox="0 0 120 72" className="game-art" aria-hidden="true">
          <g transform="translate(36 32) rotate(-12)">
            <rect x="-17" y="-17" width="34" height="34" rx="6" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <circle cx="-7" cy="-7" r="2.3" fill="currentColor" />
            <circle cx="7" cy="7" r="2.3" fill="currentColor" />
            <circle cx="7" cy="-7" r="2.3" fill="currentColor" />
          </g>
          <g transform="translate(78 38) rotate(11)">
            <rect x="-17" y="-17" width="34" height="34" rx="6" fill="currentColor" />
            <circle cx="-8" cy="-8" r="2.3" fill="var(--ink)" />
            <circle cx="0" cy="0" r="2.3" fill="var(--ink)" />
            <circle cx="8" cy="8" r="2.3" fill="var(--ink)" />
          </g>
        </svg>
      );
    case "hilo":
      return (
        <svg viewBox="0 0 120 72" className="game-art" aria-hidden="true">
          <g transform="translate(36 36) rotate(-9)">
            <rect x="-15" y="-21" width="30" height="42" rx="3" fill="var(--bone)" />
            <text x="0" y="3" textAnchor="middle" fontSize="16" fontWeight="700" fill="var(--ink)" fontFamily="Unbounded">7</text>
          </g>
          <g transform="translate(84 36) rotate(9)">
            <rect x="-15" y="-21" width="30" height="42" rx="3" fill="currentColor" />
            <path d="M0 -8 L7 4 H-7 Z" fill="var(--ink)" />
          </g>
          <path d="M58 16 l0 38 M52 21 l6-6 6 6" stroke="currentColor" strokeWidth="1.4" fill="none" opacity=".55" />
        </svg>
      );
    case "blackjack":
      return (
        <svg viewBox="0 0 120 72" className="game-art" aria-hidden="true">
          <g transform="translate(44 40) rotate(-14)">
            <rect x="-18" y="-25" width="36" height="50" rx="4" fill="var(--bone)" />
            <text x="-11" y="-11" fontSize="10" fontWeight="800" fill="var(--ink)" fontFamily="Unbounded">A</text>
            <text x="0" y="7" textAnchor="middle" fontSize="15" fill="#c44536">♥</text>
          </g>
          <g transform="translate(76 40) rotate(10)">
            <rect x="-18" y="-25" width="36" height="50" rx="4" fill="var(--bone)" />
            <text x="-11" y="-11" fontSize="10" fontWeight="800" fill="var(--ink)" fontFamily="Unbounded">K</text>
            <text x="0" y="7" textAnchor="middle" fontSize="15" fill="var(--ink)">♠</text>
          </g>
        </svg>
      );
    case "poker":
      return (
        <svg viewBox="0 0 120 72" className="game-art" aria-hidden="true">
          {[-28, -14, 0, 14, 28].map((offset, i) => (
            <g key={offset} transform={`translate(${60 + offset} 36) rotate(${(i - 2) * 6})`}>
              <rect x="-11" y="-18" width="22" height="36" rx="3" fill={i === 2 ? "currentColor" : "var(--bone)"} opacity={i === 2 ? 0.85 : 0.75} />
              {i === 2 ? (
                <path d="M0 -6 C5 0 7 2 0 8 C-7 2 -5 0 0 -6Z" fill="var(--ink)" />
              ) : (
                <rect x="-6" y="-12" width="12" height="7" rx="1" fill="var(--ink)" opacity=".25" />
              )}
            </g>
          ))}
        </svg>
      );
    case "baccarat":
      return (
        <svg viewBox="0 0 120 72" className="game-art" aria-hidden="true">
          <rect x="16" y="10" width="38" height="52" rx="3" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <text x="35" y="42" textAnchor="middle" fontSize="17" fontWeight="800" fill="currentColor" fontFamily="Unbounded">P</text>
          <rect x="66" y="10" width="38" height="52" rx="3" fill="currentColor" opacity=".9" />
          <text x="85" y="42" textAnchor="middle" fontSize="17" fontWeight="800" fill="var(--ink)" fontFamily="Unbounded">B</text>
        </svg>
      );
  }
}
