import { useEffect, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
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
  const [hovered, setHovered] = useState<number | null>(null);
  const hoveredPoint = hovered !== null ? points[hovered] : undefined;

  useEffect(() => {
    setHovered(null);
  }, [report]);

  function focusPoint(event: ReactPointerEvent<SVGSVGElement>) {
    if (!points.length) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * WIDTH;
    let nearest = 0;
    let distance = Number.POSITIVE_INFINITY;
    points.forEach((point, index) => {
      const current = Math.abs(xAt(point.tick) - x);
      if (current < distance) {
        distance = current;
        nearest = index;
      }
    });
    setHovered(previous => previous === nearest ? previous : nearest);
  }

  function moveFocus(event: ReactKeyboardEvent<SVGSVGElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const direction = event.key === "ArrowRight" ? 1 : -1;
    setHovered(previous => {
      if (previous === null) return direction > 0 ? 0 : points.length - 1;
      return Math.max(0, Math.min(points.length - 1, previous + direction));
    });
  }

  const tipValues = hoveredPoint
    ? [hoveredPoint.actual, hoveredPoint.plan, hoveredPoint.previous]
        .filter((value): value is number => value !== null && Number.isFinite(value))
    : [];
  const tipY = tipValues.length ? yAt(Math.max(...tipValues)) : MARGIN.top;
  const tipLeft = hoveredPoint ? Math.min(86, Math.max(14, xAt(hoveredPoint.tick) / WIDTH * 100)) : 0;
  const tipTop = Math.min(76, Math.max(20, tipY / HEIGHT * 100));
  const noteUnit = report.unit.endsWith(".") ? report.unit : `${report.unit}.`;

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
        <div className="chart-shell">
          <svg
            className="chart"
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            role="img"
            tabIndex={0}
            aria-label={`${report.metric_label}. Наведите курсор на график или используйте стрелки влево и вправо, чтобы увидеть значения точек.`}
            onPointerMove={focusPoint}
            onPointerDown={focusPoint}
            onPointerLeave={() => setHovered(null)}
            onBlur={() => setHovered(null)}
            onKeyDown={moveFocus}
          >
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
                  r={hovered === index ? 4 : 3}
                  className="marker downtime"
                />
              ) : null
            )}
            {hourly && planSegments.filter(segment => segment.length > 1).map(segment => (
              <polygon key={segment[0].tick} className="plan-zone"
                points={`${xAt(segment[0].tick)},${yAt(0)} ${coordinates(segment)} ${xAt(segment[segment.length - 1].tick)},${yAt(0)}`} />
            ))}
            {hoveredPoint && (
              <line
                x1={xAt(hoveredPoint.tick)}
                x2={xAt(hoveredPoint.tick)}
                y1={MARGIN.top}
                y2={HEIGHT - MARGIN.bottom}
                className="focus-line"
              />
            )}
            {plotted.map(({ key, segments }) => segments.map(segment => {
              const first = segment[0];
              return segment.length > 1
                ? <polyline key={`${key}-${first.tick}`} points={coordinates(segment)} className={`series ${key}`} />
                : <circle key={`${key}-${first.tick}`} cx={xAt(first.tick)} cy={yAt(first.value)} r={2.5}
                    className={`series-dot ${key}`} />;
            }))}
            {points.length <= 24 && points.map((point, index) =>
              point.actual !== null ? (
                <circle key={`point-${index}`} cx={xAt(point.tick)} cy={yAt(point.actual)}
                  r={hovered === index ? 3.5 : 2} className="series-dot actual" />
              ) : null
            )}
            {hoveredPoint && (
              <g aria-hidden="true">
                {(["previous", "plan", "actual"] as const).map(key => {
                  const value = hoveredPoint[key];
                  return value !== null ? (
                    <circle key={key} cx={xAt(hoveredPoint.tick)} cy={yAt(value)} r={4.5}
                      className={`focus-dot ${key}`} />
                  ) : null;
                })}
              </g>
            )}
            {labelIndexes.map(index => (
              <text key={`label-${index}`} x={xAt(points[index].tick)} y={HEIGHT - 8} textAnchor="middle" className="axis-label">
                {String(points[index].label).replace(" · ", " ")}
              </text>
            ))}
            <text x={MARGIN.left} y={12} className="axis-label">{report.unit}</text>
          </svg>
          {hoveredPoint && (
            <div
              className={`chart-tip${tipTop < 45 ? " below" : ""}`}
              style={{ left: `clamp(90px, ${tipLeft}%, calc(100% - 90px))`, top: `${tipTop}%` }}
              role="status"
            >
              <p className="chart-tip-title">{String(hoveredPoint.label).replace(" · ", " ")}</p>
              {hoveredPoint.actual !== null && (
                <p className="chart-tip-row"><span>Факт</span><strong>{formatNumber(hoveredPoint.actual)} {report.unit}</strong></p>
              )}
              {hoveredPoint.plan !== null && (
                <p className="chart-tip-row"><span>План</span><strong>{formatNumber(hoveredPoint.plan)} {report.unit}</strong></p>
              )}
              {hoveredPoint.previous !== null && (
                <p className="chart-tip-row"><span>Неделей ранее</span><strong>{formatNumber(hoveredPoint.previous)} {report.unit}</strong></p>
              )}
              {hoveredPoint.downtime > 0 && (
                <p className="chart-tip-row"><span>Простой</span><strong>{formatNumber(hoveredPoint.downtime)} мин</strong></p>
              )}
            </div>
          )}
        </div>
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
          : `${report.metric_label} ${hourly ? "по часам" : "по сменам"}, ${noteUnit}`}
        {" "}Наведите на график или используйте стрелки влево и вправо, чтобы увидеть значения.
      </p>
    </section>
  );
}