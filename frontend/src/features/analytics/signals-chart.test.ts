import { describe, expect, it } from "vitest";

import { bucketCentre, chartDomainEnd, minuteSeries } from "./signals-chart";

describe("minuteSeries", () => {
  it("marks a cut-short final minute as partial", () => {
    const series = minuteSeries([{ minute: 0, minute_start_ms: 0, signals: 4, unique: 3, intensity: 0.5, unique_semantics: "distinct" }, { minute: 1, minute_start_ms: 60_000, signals: 1, unique: 1, intensity: 0.1, unique_semantics: "distinct" }], 75_000);
    expect(series).toHaveLength(2);
    expect(series[0]?.partialSeconds).toBeUndefined();
    expect(series[1]?.partialSeconds).toBe(15);
  });

  it("keeps whole minutes whole and still returns one point for a one-second lecture", () => {
    expect(minuteSeries([], 120_000).every((point) => point.partialSeconds === undefined)).toBe(true);
    const single = minuteSeries([], 1_000);
    expect(single).toEqual([{ minute: 0, signals: 0, unique: 0, partialSeconds: 1 }]);
  });
});

describe("one absolute time scale", () => {
  it("ends a 40-second lecture at 40 seconds and keeps its only point inside it", () => {
    const points = minuteSeries([{ minute: 0, minute_start_ms: 0, signals: 2, unique: 2, intensity: 0.3, unique_semantics: "distinct" }], 40_000);
    const end = chartDomainEnd(points, 40_000);
    expect(end).toBeCloseTo(40 / 60);
    expect(bucketCentre(0, end)).toBeCloseTo(20 / 60);
  });

  it("ends a whole-minute lecture on the last bucket and centres full buckets", () => {
    const points = minuteSeries([], 180_000);
    expect(chartDomainEnd(points, 180_000)).toBe(3);
    expect(bucketCentre(1, 3)).toBe(1.5);
  });

  it("centres a cut-short last minute on the part the lecture lasted", () => {
    const points = minuteSeries([], 75_000);
    const end = chartDomainEnd(points, 75_000);
    expect(end).toBeCloseTo(1.25);
    expect(bucketCentre(1, end)).toBeCloseTo(1.125);
  });
});
