import type { HistoryGraphRow } from "./history-graph";

const COLORS = ["var(--primary)", "#387aaf", "#42816d", "#8b66ac", "#b07930"];
const color = (lane: number) => COLORS[lane % COLORS.length];
const x = (lane: number) => 7 + 10 * lane;

/** Draw only relationships that the Git log proved. An off-page or filtered
 *  parent is represented by a short, dashed continuation. */
export function HistoryGraphGlyph({ row }: { row: HistoryGraphRow }) {
  const visible = (lane: number) => lane < 8;
  return (
    <span className="ge-history-graph" aria-hidden>
      <svg
        viewBox="0 0 88 52"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full"
        fill="none"
        strokeWidth="1.5"
      >
        {row.incoming.filter(visible).map((lane) => (
          <path
            key={`in-${lane}`}
            stroke={color(lane)}
            d={`M${x(lane)} 0 V26`}
          />
        ))}
        {row.continuing.filter(visible).map((lane) => (
          <path
            key={`pass-${lane}`}
            stroke={color(lane)}
            d={`M${x(lane)} 26 V52`}
          />
        ))}
        {visible(row.lane) &&
          row.parents
            .filter(visible)
            .map((lane) => (
              <path
                key={`parent-${lane}`}
                stroke={color(lane)}
                d={`M${x(row.lane)} 26 Q${x(lane)} 28 ${x(lane)} 42 V52`}
              />
            ))}
        {visible(row.lane) && row.hasUnknownParent && (
          <path
            stroke={color(row.lane)}
            strokeDasharray="2 2"
            d={`M${x(row.lane)} 29 V40`}
          />
        )}
        {visible(row.lane) && (
          <circle
            fill={color(row.lane)}
            stroke="var(--ge-surface)"
            cx={x(row.lane)}
            cy="26"
            r="3.5"
          />
        )}
      </svg>
    </span>
  );
}
