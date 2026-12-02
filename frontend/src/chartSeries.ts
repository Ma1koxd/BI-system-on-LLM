import type { Report } from "./types";

type Point = Report["series"][number];
type SeriesKey = "actual" | "plan" | "previous";

export function seriesSegments(points: Point[], key: SeriesKey, step: number) {
  const segments: { tick: number; value: number }[][] = [];
  let segment: { tick: number; value: number }[] = [];
  let priorTick: number | undefined;
  for (const point of points) {
    const value = point[key];
    if (value === null || (priorTick !== undefined && point.tick - priorTick !== step)) {
      if (segment.length) segments.push(segment);
      segment = [];
    }
    if (value !== null) segment.push({ tick: point.tick, value });
    priorTick = point.tick;
  }
  if (segment.length) segments.push(segment);
  return segments;
}
