import type { GameId } from "@/data/games";

const DISPLAY = "Oswald Variable, Oswald, sans-serif";

/** Bold color-blocked poster art for each game card. */
export function GameArt({ game }: { game: GameId }) {
  switch (game) {
    case "crash":
      return (
        <svg viewBox="0 0 320 150" className="game-art" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <defs>
            <linearGradient id="cr-bg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#2B4BFF" />
              <stop offset="1" stopColor="#141EA0" />
            </linearGradient>
          </defs>
          <rect width="320" height="150" fill="url(#cr-bg)" />
          <circle cx="242" cy="48" r="58" fill="#FF5A1F" />
          <circle cx="242" cy="48" r="40" fill="#FF8B4D" opacity="0.55" />
          {[[26, 24], [62, 18], [104, 30], [154, 16], [188, 34], [292, 26], [46, 56], [128, 52]].map(
            ([x, y], i) => (
              <circle key={i} cx={x} cy={y} r={i % 3 === 0 ? 2 : 1.3} fill="#F5F1E8" opacity="0.75" />
            ),
          )}
          <path
            d="M18 134 C78 128 130 102 182 74 C210 59 236 49 264 44"
            fill="none"
            stroke="#F5F1E8"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            d="M18 134 C78 128 130 102 182 74 C210 59 236 49 264 44"
            fill="none"
            stroke="#FFD166"
            strokeWidth="1.2"
            strokeDasharray="2 7"
            opacity="0.85"
          />
          <g transform="translate(252 42) rotate(-23) scale(0.62)">
            <path d="M26 45 C12 34 -8 22 -40 45 C-8 68 12 56 26 45 Z" fill="#FFD166" />
            <path d="M80 45 C58 8 12 6 -8 24 L-24 45 L-8 66 C12 84 58 82 80 45 Z" fill="#F5F1E8" />
            <path d="M80 45 C63 19 42 9 22 10 L22 80 C42 81 63 71 80 45 Z" fill="#FF5A1F" />
            <circle cx="34" cy="45" r="13" fill="#10131C" />
            <circle cx="34" cy="45" r="8.5" fill="#7CD7FF" />
            <path d="M-4 25 L-34 -2 C-42 10 -40 28 -30 38 Z" fill="#10131C" />
            <path d="M-4 65 L-34 92 C-42 80 -40 62 -30 52 Z" fill="#10131C" />
          </g>
          <text x="22" y="84" fontFamily={DISPLAY} fontWeight="700" fontSize="58" fill="#F5F1E8" letterSpacing="-1">
            2.47
          </text>
          <text x="24" y="102" fontFamily={DISPLAY} fontWeight="500" fontSize="13" fill="#FFD166" letterSpacing="3">
            CRASH
          </text>
        </svg>
      );
    case "plinko":
      return (
        <svg viewBox="0 0 320 150" className="game-art" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect width="320" height="150" fill="#F5C84C" />
          <circle cx="264" cy="36" r="62" fill="#F9D66F" />
          {Array.from({ length: 5 }, (_, row) =>
            Array.from({ length: row + 1 }, (_, i) => (
              <circle
                key={`${row}-${i}`}
                cx={160 + (i - row / 2) * 28}
                cy={22 + row * 19}
                r="3.2"
                fill="#101010"
              />
            )),
          )}
          <path d="M160 8 L142 66 L160 78 L180 58 Z" fill="#FF5A1F" opacity="0.25" />
          <circle cx="148" cy="58" r="11" fill="#FF5A1F" />
          <circle cx="144" cy="54" r="3.5" fill="#F5F1E8" opacity="0.7" />
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <rect
              key={i}
              x={78 + i * 24}
              y="116"
              width="20"
              height="24"
              fill={i === 0 || i === 6 ? "#101010" : i === 3 ? "#FF5A1F" : "#F5F1E8"}
              stroke="#101010"
              strokeWidth="1.5"
            />
          ))}
          <text x="22" y="38" fontFamily={DISPLAY} fontWeight="700" fontSize="20" fill="#101010" letterSpacing="1">
            PLINKO
          </text>
        </svg>
      );
    case "mines":
      return (
        <svg viewBox="0 0 320 150" className="game-art" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect width="320" height="150" fill="#58B8FF" />
          <path d="M0 150 L150 0 L320 0 L320 150 Z" fill="#7BC8FF" opacity="0.55" />
          {[0, 1, 2, 3].map((row) =>
            [0, 1, 2, 3].map((col) => {
              const special = row === 1 && col === 2;
              const filled = (row === 0 && col === 0) || (row === 2 && col === 3);
              return (
                <g key={`${row}-${col}`}>
                  <rect
                    x={38 + col * 44}
                    y={16 + row * 30}
                    width="38"
                    height="26"
                    fill={special ? "#FF5A1F" : filled ? "#101010" : "#F5F1E8"}
                    stroke="#101010"
                    strokeWidth="2"
                  />
                  {special ? (
                    <path
                      d="M57 22 L60.5 28 L67 29 L62 33.5 L63.5 40 L57 36.5 L50.5 40 L52 33.5 L47 29 L53.5 28 Z"
                      fill="#101010"
                    />
                  ) : (
                    <circle cx={57 + col * 44} cy={29 + row * 30} r="2.5" fill={filled ? "#F5F1E8" : "#101010"} opacity="0.6" />
                  )}
                </g>
              );
            }),
          )}
          <text x="232" y="116" fontFamily={DISPLAY} fontWeight="700" fontSize="46" fill="#101010">
            5×5
          </text>
          <text x="235" y="135" fontFamily={DISPLAY} fontWeight="500" fontSize="12" fill="#101010" letterSpacing="2.5">
            MINES
          </text>
        </svg>
      );
    case "tower":
      return (
        <svg viewBox="0 0 320 150" className="game-art" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect width="320" height="150" fill="#FF8A5B" />
          <circle cx="74" cy="120" r="78" fill="#FFA67F" />
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i}>
              <rect
                x={160 - (110 - i * 12) / 2 + (i % 2 === 0 ? -2 : 2)}
                y={126 - i * 22}
                width={110 - i * 12}
                height="18"
                fill={i === 4 ? "#101010" : i % 2 === 0 ? "#F5F1E8" : "#101010"}
                stroke="#101010"
                strokeWidth="2"
              />
              <rect
                x={188 + (i % 2 === 0 ? 0 : 4)}
                y={130 - i * 22}
                width="16"
                height="10"
                fill="#FF8A5B"
                stroke="#101010"
                strokeWidth="1.5"
              />
            </g>
          ))}
          <text x="24" y="52" fontFamily={DISPLAY} fontWeight="700" fontSize="36" fill="#101010">
            ↑
          </text>
          <text x="24" y="76" fontFamily={DISPLAY} fontWeight="500" fontSize="12" fill="#101010" letterSpacing="2.5">
            TOWER
          </text>
          <text x="236" y="54" fontFamily={DISPLAY} fontWeight="700" fontSize="34" fill="#101010" transform="rotate(8 236 54)">
            ×8
          </text>
        </svg>
      );
    case "limbo":
      return (
        <svg viewBox="0 0 320 150" className="game-art" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect width="320" height="150" fill="#F286B0" />
          <circle cx="276" cy="124" r="68" fill="#F6A3C2" />
          <path d="M16 132 L304 18" stroke="#101010" strokeWidth="2" strokeDasharray="5 6" opacity="0.45" />
          <text x="20" y="102" fontFamily={DISPLAY} fontWeight="700" fontSize="88" fill="#101010" letterSpacing="-4">
            ×50
          </text>
          <circle cx="284" cy="32" r="14" fill="#FFD166" stroke="#101010" strokeWidth="2" />
          <path d="M279 32 H289 M284 27 V37" stroke="#101010" strokeWidth="2" />
          <text x="24" y="132" fontFamily={DISPLAY} fontWeight="500" fontSize="13" fill="#101010" letterSpacing="3">
            LIMBO
          </text>
        </svg>
      );
    case "dice":
      return (
        <svg viewBox="0 0 320 150" className="game-art" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect width="320" height="150" fill="#FFD166" />
          <path d="M0 120 C80 86 170 86 320 126 L320 150 L0 150 Z" fill="#FFBE3B" />
          <g transform="translate(112 72) rotate(-12)">
            <rect x="-36" y="-36" width="72" height="72" fill="#101010" />
            <rect x="-36" y="-36" width="72" height="72" fill="#F5F1E8" stroke="#101010" strokeWidth="3" />
            <circle cx="-17" cy="-17" r="6" fill="#101010" />
            <circle cx="17" cy="-17" r="6" fill="#101010" />
            <circle cx="0" cy="0" r="6" fill="#101010" />
            <circle cx="-17" cy="17" r="6" fill="#101010" />
            <circle cx="17" cy="17" r="6" fill="#101010" />
          </g>
          <g transform="translate(214 82) rotate(10)">
            <rect x="-38" y="-38" width="76" height="76" fill="#101010" />
            <circle cx="-18" cy="-18" r="6.5" fill="#FF5A1F" />
            <circle cx="18" cy="18" r="6.5" fill="#FF5A1F" />
            <circle cx="18" cy="-18" r="6.5" fill="#F5F1E8" />
            <circle cx="-18" cy="18" r="6.5" fill="#F5F1E8" />
          </g>
          <text x="20" y="36" fontFamily={DISPLAY} fontWeight="700" fontSize="24" fill="#101010">
            2d6
          </text>
        </svg>
      );
    case "hilo":
      return (
        <svg viewBox="0 0 320 150" className="game-art" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect width="320" height="150" fill="#7DE0B8" />
          <circle cx="40" cy="18" r="50" fill="#9AE9C8" />
          <g transform="translate(108 76) rotate(-8)">
            <rect x="-32" y="-44" width="64" height="88" fill="#101010" />
            <rect x="-36" y="-48" width="64" height="88" fill="#F5F1E8" stroke="#101010" strokeWidth="2.5" />
            <text x="-27" y="-25" fontFamily={DISPLAY} fontWeight="700" fontSize="22" fill="#101010">7</text>
            <text x="0" y="20" textAnchor="middle" fontFamily={DISPLAY} fontWeight="700" fontSize="40" fill="#101010">♠</text>
          </g>
          <g transform="translate(212 76) rotate(8)">
            <rect x="-32" y="-44" width="64" height="88" fill="#FF5A1F" />
            <rect x="-36" y="-48" width="64" height="88" fill="#101010" stroke="#101010" strokeWidth="2.5" />
            <text x="-27" y="-25" fontFamily={DISPLAY} fontWeight="700" fontSize="22" fill="#F5F1E8">K</text>
            <text x="0" y="20" textAnchor="middle" fontFamily={DISPLAY} fontWeight="700" fontSize="40" fill="#FF5A1F">♥</text>
          </g>
          <path d="M160 128 L148 112 M160 128 L172 112" stroke="#101010" strokeWidth="3" strokeLinecap="round" />
          <text x="268" y="132" fontFamily={DISPLAY} fontWeight="700" fontSize="42" fill="#101010">↕</text>
        </svg>
      );
    case "blackjack":
      return (
        <svg viewBox="0 0 320 150" className="game-art" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect width="320" height="150" fill="#F2B84B" />
          <path d="M0 0 H320 V28 H0 Z" fill="#101010" />
          <text x="16" y="21" fontFamily={DISPLAY} fontWeight="600" fontSize="13" fill="#F5F1E8" letterSpacing="4">
            BLACKJACK
          </text>
          <text x="188" y="126" fontFamily={DISPLAY} fontWeight="700" fontSize="112" fill="#101010" letterSpacing="-5">
            21
          </text>
          <g transform="translate(96 82) rotate(-12)">
            <rect x="-30" y="-42" width="60" height="84" fill="#101010" />
            <rect x="-34" y="-46" width="60" height="84" fill="#F5F1E8" stroke="#101010" strokeWidth="2.5" />
            <text x="-25" y="-22" fontFamily={DISPLAY} fontWeight="700" fontSize="20" fill="#101010">A</text>
            <text x="0" y="22" textAnchor="middle" fontFamily={DISPLAY} fontWeight="700" fontSize="38" fill="#FF5A1F">♥</text>
          </g>
          <g transform="translate(148 88) rotate(9)">
            <rect x="-30" y="-42" width="60" height="84" fill="#101010" />
            <rect x="-34" y="-46" width="60" height="84" fill="#F5F1E8" stroke="#101010" strokeWidth="2.5" />
            <text x="-25" y="-22" fontFamily={DISPLAY} fontWeight="700" fontSize="20" fill="#101010">K</text>
            <text x="0" y="22" textAnchor="middle" fontFamily={DISPLAY} fontWeight="700" fontSize="38" fill="#101010">♣</text>
          </g>
        </svg>
      );
    case "poker":
      return (
        <svg viewBox="0 0 320 150" className="game-art" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect width="320" height="150" fill="#9AA7FF" />
          <circle cx="66" cy="116" r="58" fill="#B4BEFF" />
          {[-34, -17, 0, 17, 34].map((offset, i) => (
            <g key={offset} transform={`translate(${160 + offset} ${76 + Math.abs(offset) * 0.22}) rotate(${offset * 0.32})`}>
              <rect x="-17" y="-25" width="34" height="50" fill="#101010" />
              <rect x="-19" y="-27" width="34" height="50" fill={i === 2 ? "#FF5A1F" : "#F5F1E8"} stroke="#101010" strokeWidth="2" />
              {i === 2 ? (
                <text x="0" y="10" textAnchor="middle" fontFamily={DISPLAY} fontWeight="700" fontSize="26" fill="#101010">♥</text>
              ) : (
                <>
                  <text x="-13" y="-13" fontFamily={DISPLAY} fontWeight="700" fontSize="11" fill="#101010">
                    {["A", "K", "Q", "J"][i > 2 ? i - 1 : i] ?? "10"}
                  </text>
                  <circle cx="0" cy="6" r="5" fill="#101010" opacity="0.85" />
                </>
              )}
            </g>
          ))}
          <text x="20" y="34" fontFamily={DISPLAY} fontWeight="500" fontSize="12" fill="#101010" letterSpacing="3">
            VIDEO POKER
          </text>
        </svg>
      );
    case "baccarat":
      return (
        <svg viewBox="0 0 320 150" className="game-art" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect width="320" height="150" fill="#7AC7A4" />
          <circle cx="286" cy="26" r="44" fill="#9AD8BC" />
          <rect x="42" y="24" width="104" height="104" fill="#101010" />
          <rect x="48" y="30" width="92" height="92" fill="#F5F1E8" stroke="#101010" strokeWidth="2" />
          <text x="94" y="98" textAnchor="middle" fontFamily={DISPLAY} fontWeight="700" fontSize="58" fill="#101010">P</text>
          <rect x="172" y="24" width="104" height="104" fill="#FF5A1F" />
          <rect x="178" y="30" width="92" height="92" fill="#101010" />
          <text x="224" y="98" textAnchor="middle" fontFamily={DISPLAY} fontWeight="700" fontSize="58" fill="#FF5A1F">B</text>
          <text x="16" y="20" fontFamily={DISPLAY} fontWeight="500" fontSize="12" fill="#101010" letterSpacing="2.5">
            PUNTO BANCO
          </text>
        </svg>
      );
  }
}
