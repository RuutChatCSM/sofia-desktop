/** @jsxImportSource react */
import type { Chart } from "./chart";

const WIDTH = 480;

/** A chart as its document has it: same kind, same numbers, same colours. */
export function ChartView({ chart, ratio }: { chart: Chart; ratio: number }) {
  const height = WIDTH / Math.min(4, Math.max(0.6, ratio || 1.6));
  const label = `${chart.title ?? "Chart"}: ${chart.series.map((series) => `${series.name} ${chart.categories.map((category, index) => `${category} ${series.values[index] ?? "–"}`).join(", ")}`).join("; ")}`;
  const top = chart.title ? 34 : 12;
  const legend = chart.kind === "pie" ? chart.categories.map((name, index) => ({ name, color: chart.series[0]?.pointColors?.[index] ?? "#888" })) : chart.series.length > 1 ? chart.series : [];
  const bottom = height - (legend.length ? 46 : 26);
  return (
    <svg viewBox={`0 0 ${WIDTH} ${height}`} role="img" aria-label={label} className="size-full" fontSize="11" fill="#444">
      {chart.title ? <text x={WIDTH / 2} y="20" textAnchor="middle" fontSize="14" fontWeight="600">{chart.title}</text> : null}
      {chart.kind === "pie" ? <Pie chart={chart} cx={WIDTH / 2} cy={(top + bottom + 16) / 2} radius={Math.max(10, (bottom + 16 - top) / 2)} /> : <Axes chart={chart} top={top} bottom={bottom} />}
      {legend.map((entry, index) => {
        const step = Math.min(120, (WIDTH - 40) / legend.length);
        const x = WIDTH / 2 - step * legend.length / 2 + index * step;
        return <g key={index}><rect x={x} y={height - 16} width="9" height="9" rx="1.5" fill={entry.color} /><text x={x + 13} y={height - 8}>{entry.name}</text></g>;
      })}
    </svg>
  );
}

function Pie({ chart, cx, cy, radius }: { chart: Chart; cx: number; cy: number; radius: number }) {
  const values = (chart.series[0]?.values ?? []).map((value) => Math.max(0, value ?? 0));
  const total = values.reduce((sum, value) => sum + value, 0) || 1;
  let start = -Math.PI / 2;
  return <>{values.map((value, index) => {
    const end = start + Math.min(value / total, 0.99999) * Math.PI * 2;
    const point = (angle: number) => `${cx + radius * Math.cos(angle)} ${cy + radius * Math.sin(angle)}`;
    const path = `M ${cx} ${cy} L ${point(start)} A ${radius} ${radius} 0 ${end - start > Math.PI ? 1 : 0} 1 ${point(end)} Z`;
    start = end;
    return <path key={index} d={path} fill={chart.series[0]?.pointColors?.[index]} stroke="#fff" />;
  })}</>;
}

function Axes({ chart, top, bottom }: { chart: Chart; top: number; bottom: number }) {
  const sideways = chart.kind === "bar";
  const left = sideways ? 90 : 48;
  const right = WIDTH - 12;
  const totals = chart.categories.flatMap((_, index) => {
    const values = chart.series.map((series) => series.values[index] ?? 0);
    return chart.stacked ? [values.reduce((sum, value) => sum + Math.max(0, value), 0), values.reduce((sum, value) => sum + Math.min(0, value), 0)] : values;
  });
  const step = niceStep((Math.max(0, ...totals) - Math.min(0, ...totals)) / 4);
  const low = Math.floor(Math.min(0, ...totals) / step) * step;
  const high = Math.max(low + step, Math.ceil(Math.max(0, ...totals) / step) * step);
  const place = (value: number) => sideways ? left + (value - low) / (high - low) * (right - left) : bottom - (value - low) / (high - low) * (bottom - top);
  const ticks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, index) => low + index * step);
  const slot = (sideways ? bottom - top : right - left) / chart.categories.length;
  const thickness = slot * 0.65 / (chart.stacked ? 1 : chart.series.length);
  return (
    <>
      {ticks.map((tick) => <g key={tick}>
        {sideways ? <line x1={place(tick)} x2={place(tick)} y1={top} y2={bottom} stroke="#ddd" /> : <line x1={left} x2={right} y1={place(tick)} y2={place(tick)} stroke="#ddd" />}
        {sideways ? <text x={place(tick)} y={bottom + 14} textAnchor="middle">{format(tick)}</text> : <text x={left - 6} y={place(tick) + 4} textAnchor="end">{format(tick)}</text>}
      </g>)}
      {chart.categories.map((category, index) => sideways
        ? <text key={index} x={left - 6} y={top + slot * (index + 0.5) + 4} textAnchor="end">{category.slice(0, 14)}</text>
        : <text key={index} x={left + slot * (index + 0.5)} y={bottom + 14} textAnchor="middle">{category.slice(0, Math.max(3, Math.floor(slot / 6)))}</text>)}
      {chart.kind === "line" ? chart.series.map((series, index) => (
        <polyline key={index} fill="none" stroke={series.color} strokeWidth="2.5" strokeLinejoin="round"
          points={series.values.flatMap((value, point) => value === null ? [] : [`${left + slot * (point + 0.5)},${place(value)}`]).join(" ")} />
      )) : chart.categories.map((_, index) => {
        let above = 0; let below = 0;
        return chart.series.map((series, position) => {
          const value = series.values[index] ?? 0;
          const from = chart.stacked ? (value >= 0 ? above : below) : 0;
          if (value >= 0) above += value; else below += value;
          const [a, b] = [place(from), place(from + value)];
          const across = (sideways ? top : left) + slot * index + slot * 0.175 + (chart.stacked ? 0 : thickness * position);
          const fill = series.pointColors?.[index] || series.color;
          return sideways
            ? <rect key={`${index}:${position}`} x={Math.min(a, b)} y={across} width={Math.abs(a - b)} height={thickness} fill={fill} />
            : <rect key={`${index}:${position}`} x={across} y={Math.min(a, b)} width={thickness} height={Math.abs(a - b)} fill={fill} />;
        });
      })}
    </>
  );
}

function niceStep(rough: number): number {
  if (!(rough > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(rough));
  const scaled = rough / power;
  return (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10) * power;
}

const format = (value: number) => new Intl.NumberFormat(undefined, { notation: Math.abs(value) >= 10_000 ? "compact" : "standard", maximumFractionDigits: 2 }).format(value);
