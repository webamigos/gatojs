import "../charts.css";
import type { ChartValue } from "../contracts/chart-value";
import { TREND_HEIGHT, TREND_WIDTH, trendLines } from "../trend-lines";

export function TrendLine({ trend }: { trend: readonly ChartValue[] }) {
  const lines = trendLines(trend);
  if (lines.length === 0) {
    return null;
  }
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${TREND_WIDTH} ${TREND_HEIGHT}`}
      preserveAspectRatio="none"
      className="mt-2 h-8 w-full overflow-visible px-px text-(--chart-1)"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {lines.map((points) => (
        <polyline
          key={points}
          points={points}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}
