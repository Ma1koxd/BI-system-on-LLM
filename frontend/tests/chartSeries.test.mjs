import { deepEqual, equal } from "node:assert/strict";
import { test } from "node:test";
import { seriesSegments } from "../src/chartSeries.ts";
import { reportSchema } from "../src/types.ts";

test("historical lines break at null values and omitted hours", () => {
  const points = [
    { tick: 100, previous: 5 },
    { tick: 101, previous: null },
    { tick: 102, previous: 0 },
    { tick: 103, previous: 8 },
    { tick: 108, previous: 9 }
  ];
  deepEqual(seriesSegments(points, "previous", 1), [
    [{ tick: 100, value: 5 }],
    [{ tick: 102, value: 0 }, { tick: 103, value: 8 }],
    [{ tick: 108, value: 9 }]
  ]);
});

test("period boundaries use the step of a full shift", () => {
  const points = [
    { tick: 0, actual: 10 },
    { tick: 12, actual: 20 },
    { tick: 36, actual: 30 }
  ];
  equal(seriesSegments(points, "actual", 12).length, 2);
});

test("API schema rejects a successful response without report fields", () => {
  equal(reportSchema.safeParse({ schema_version: "1.0", mode: "direct" }).success, false);
});
