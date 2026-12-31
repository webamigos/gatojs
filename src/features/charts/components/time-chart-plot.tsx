"use client";

import { useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  Rectangle,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
  type BarShapeProps,
  type DotItemDotProps,
} from "recharts";
import { axisValueFormatter } from "../axis-value";
import type { ValueFormat } from "../contracts/value-format";
import { isLoneValue, plotRows, rowKey, type PlotRow } from "../plot-rows";
import type { ChartKind, PlottedSeries } from "../plotted-series";
import { ChartTooltip } from "./chart-tooltip";

export interface TimeChartPlotProps {
  kind: ChartKind;
  points: readonly { label: string; title: string }[];
  series: readonly PlottedSeries[];
  format: ValueFormat;
}

const LONE_DOT_RADIUS = 3;
const SEGMENT_GAP = 1;
const CORNER = 3;
const AXIS_TEXT = { fill: "var(--muted-foreground)", fontSize: 12 };
const MARGIN = { top: 8, right: 8, bottom: 0, left: 0 };

function LoneDot({
  cx,
  cy,
  index,
  series,
}: Pick<DotItemDotProps, "cx" | "cy" | "index"> & { series: PlottedSeries }) {
  if (!isLoneValue(series.values, index)) {
    return null;
  }
  return (
    <circle cx={cx} cy={cy} r={LONE_DOT_RADIUS} fill={`var(${series.color})`} />
  );
}

function Segment({
  x,
  y,
  width,
  height,
  payload,
  color,
}: Pick<BarShapeProps, "x" | "y" | "width" | "height"> & {
  payload: PlotRow;
  color: string;
}) {
  const isBelowZero = (payload.values[color] ?? 0) < 0;
  const length = Math.abs(height);
  const drawnLength = Math.max(length - SEGMENT_GAP, Math.min(length, 1));
  const top = Math.min(y, y + height);
  const topCorner = payload.topColor === color ? CORNER : 0;
  const bottomCorner = payload.bottomColor === color ? CORNER : 0;
  return (
    <Rectangle
      x={x}
      y={isBelowZero ? top + length - drawnLength : top}
      width={width}
      height={drawnLength}
      radius={[topCorner, topCorner, bottomCorner, bottomCorner]}
      fill={`var(${color})`}
    />
  );
}

export function TimeChartPlot({
  kind,
  points,
  series,
  format,
}: TimeChartPlotProps) {
  const t = useTranslations("charts");
  const locale = useLocale();
  const rows = useMemo(
    () => plotRows(points.length, series),
    [points.length, series],
  );
  const shared = {
    data: rows,
    responsive: true,
    accessibilityLayer: true,
    margin: MARGIN,
    style: { width: "100%", height: "100%" },
    "aria-label": t("plot-keys"),
  };
  const frame = (
    <>
      <CartesianGrid vertical={false} stroke="var(--border)" />
      <XAxis
        dataKey="index"
        tickFormatter={(index: number) => points[index]?.label ?? ""}
        tick={AXIS_TEXT}
        tickLine={false}
        axisLine={false}
        tickMargin={8}
        minTickGap={24}
        interval="equidistantPreserveEnd"
      />
      <YAxis
        width="auto"
        tickFormatter={axisValueFormatter(format, locale)}
        tick={AXIS_TEXT}
        tickLine={false}
        axisLine={false}
      />
      <ReferenceLine y={0} stroke="var(--muted-foreground)" opacity={0.5} />
      <Tooltip
        filterNull={false}
        cursor={
          kind === "line"
            ? { stroke: "var(--muted-foreground)", strokeOpacity: 0.5 }
            : {
                fill: "var(--muted-foreground)",
                fillOpacity: 0.12,
                stroke: "none",
              }
        }
        content={({ active, activeIndex }) => {
          const index = Number(activeIndex);
          const point = points[index];
          return active && point ? (
            <ChartTooltip
              title={point.title}
              index={index}
              series={series}
              format={format}
            />
          ) : null;
        }}
      />
    </>
  );

  if (kind === "line") {
    return (
      <LineChart {...shared}>
        {frame}
        {series.map((one) => (
          <Line
            key={one.key}
            dataKey={rowKey(one.color)}
            name={one.label}
            stroke={`var(${one.color})`}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            connectNulls={false}
            isAnimationActive={false}
            dot={({ cx, cy, index }: DotItemDotProps) => (
              <LoneDot cx={cx} cy={cy} index={index} series={one} />
            )}
            activeDot={{ r: 4, stroke: "var(--card)", strokeWidth: 2 }}
          />
        ))}
      </LineChart>
    );
  }
  return (
    <BarChart {...shared} stackOffset="sign" barCategoryGap="20%">
      {frame}
      {series.map(({ key, label, color }) => (
        <Bar
          key={key}
          dataKey={rowKey(color)}
          name={label}
          stackId="stack"
          maxBarSize={48}
          fill={`var(${color})`}
          isAnimationActive={false}
          shape={({ x, y, width, height, payload }: BarShapeProps) => (
            <Segment
              x={x}
              y={y}
              width={width}
              height={height}
              payload={payload as PlotRow}
              color={color}
            />
          )}
        />
      ))}
    </BarChart>
  );
}
