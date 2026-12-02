import { seriesSegments } from "../chartSeries";
import { formatNumber } from "../format";
import type { Report } from "../types";

interface Props {
  report: Report;
  busy: boolean;
  onGrain: (grain: "shift" | "hour") => void;
}

const WIDTH = 900;
const HEIGHT = 300;
const MARGIN = { top: 16, right: 16, bottom: 34, left: 44 };

export function ChartPanel({ report, busy, onGrain }: Props) {
  const hourly = report.filters.grain === "hour";
  const points = report.series;
  const values = points.flatMap(point => [point.actual, point.plan, point.previous])
    .filter((value): value is number => value !== null && Number.isFinite(value));
  const min = values.length ? Math.min(...values, 0) : 0;
  const max = values.length ? Math.max(...values) : 1;
  const span = max - min || 1;
  const innerWidth = WIDTH - MARGIN.left - MARGIN.right;
  const innerHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const firstTick = points[0]?.tick ?? 0;
  const tickSpan = (points.at(-1)?.tick ?? firstTick) - firstTick;
  const xAt = (tick: number) =>
    MARGIN.left + (tickSpan ? (tick - firstTick) / tickSpan * innerWidth : innerWidth / 2);
  const yAt = (value: number) => MARGIN.top + innerHeight - ((value - min) / span) * innerHeight;
  const step = hourly ? 1 : 12;
  const tracks = [
    { key: "previous", label: "Неделей ранее" },
    { key: "plan", label: hourly ? "Плановая зона" : "План" },
    { key: "actual", label: "Факт" }
  ] as const;
  const plotted = tracks.map(track => ({ ...track, segments: seriesSegments(points, track.key, step) }));
  const planSegments = plotted.find(track => track.key === "plan")?.segments ?? [];
  const coordinates = (segment: { tick: number; value: number }[]) =>
    segment.map(({ tick, value }) => `${xAt(tick)},${yAt(value)}`).join(" ");

  const ticks = [0, 0.25, 0.5, 0.75, 1].map(step => min + span * step);
  const labelIndexes = points.length <= 8
    ? points.map((_, index) => index)
    : [0, Math.floor((points.length - 1) / 2), points.length - 1];

  return (
    <section className="panel">
      <header className="panel-head">
        <div>
          <p className="eyebrow">Динамика</p>
          <h2>{report.metric_label}</h2>
        </div>
        <div className="segments" role="group" aria-label="Шаг графика">
          <button type="button" disabled={busy} aria-pressed={!hourly} onClick={() => onGrain("shift")}>
            График по сменам
          </button>
          <button type="button" disabled={busy} aria-pressed={hourly} onClick={() => onGrain("hour")}>
            График по часам
          </button>
        </div>
      </header>

      {points.length > 0 ? (
        <svg className="chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={report.metric_label}>
          {ticks.map((tick, index) => (
            <g key={index}>
              <line
                x1={MARGIN.left}
                x2={WIDTH - MARGIN.right}
                y1={yAt(tick)}
                y2={yAt(tick)}
                className="grid-line"
              />
              <text x={MARGIN.left - 6} y={yAt(tick) + 4} textAnchor="end" className="axis-label">
                {formatNumber(tick)}
              </text>
            </g>
          ))}
          {points.map((point, index) =>
            point.downtime > 0 ? (
              <circle
                key={`down-${index}`}
                cx={xAt(point.tick)}
                cy={HEIGHT - MARGIN.bottom + 12}
                r={3}
                className="marker downtime"
              />
            ) : null
          )}
          {hourly && planSegments.filter(segment => segment.length > 1).map(segment => (
            <polygon key={segment[0].tick} className="plan-zone"
              points={`${xAt(segment[0].tick)},${yAt(0)} ${coordinates(segment)} ${xAt(segment[segment.length - 1].tick)},${yAt(0)}`} />
          ))}
          {plotted.map(({ key, segments }) => segments.map(segment => {
            const first = segment[0];
            return segment.length > 1
              ? <polyline key={`${key}-${first.tick}`} points={coordinates(segment)} className={`series ${key}`} />
              : <circle key={`${key}-${first.tick}`} cx={xAt(first.tick)} cy={yAt(first.value)} r={2.5}
                  className={`series-dot ${key}`} />;
          }))}
          {labelIndexes.map(index => (
            <text key={`label-${index}`} x={xAt(points[index].tick)} y={HEIGHT - 8} textAnchor="middle" className="axis-label">
              {String(points[index].label).replace(" · ", " ")}
            </text>
          ))}
          <text x={MARGIN.left} y={12} className="axis-label">{report.unit}</text>
        </svg>
      ) : (
        <p className="empty">Нет точек для выбранной выборки</p>
      )}

      <div className="legend">
        {plotted.filter(track => track.segments.length > 0).map(track => (
          <span key={track.key} className={`legend-item ${track.key}`}>{track.label}</span>
        ))}
        {points.some(point => point.downtime > 0) && (
          <span className="legend-item downtime">{hourly ? "Час с простоем" : "Смена с простоем"}</span>
        )}
      </div>

      <p className="note">
        {report.filters.compare === "week"
          ? "Сравнение с теми же часами и оборудованием семь суток назад."
          : `${report.metric_label} ${hourly ? "по часам" : "по сменам"}, ${report.unit}.`}
      </p>
    </section>
  );
}