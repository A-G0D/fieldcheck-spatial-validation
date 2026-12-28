import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluate, parse, score, predictionsCsv } from "../web/evaluate.js";
import { fit, dist } from "../web/models.js";

const csv = readFileSync("data/new-england.csv", "utf8");
const report = evaluate(csv);
const points = parse(csv);
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, [x, y].join(" != "));

test("reject malformed, unsafe, duplicated and out-of-domain records", () => {
  const lines = csv.trim().split("\n");
  for (const bad of [
    "",
    "bad",
    csv.repeat(3),
    csv.replace("id", "name"),
    csv.replace("72.9", "NaN"),
    csv.replace("72.9", "0x99"),
    csv.replace("72.9", ""),
    csv.replace("72.9", "1000001"),
    csv.replace("44.567", "90"),
    csv.replace("44.567", "0"),
    csv.replace("72049200151", "=SUM()"),
    csv.replace("72049200151", "72049354758"),
    csv.replace(lines[1], lines[2].replace("72049354758", "test")),
  ])
    assert.throws(() => parse(bad));
  for (const opts of [
    { folds: 5 },
    { buffer: -1 },
    { buffer: "0" },
    { buffer: 201 },
    { buffer: 200 },
  ])
    assert.throws(() => evaluate(csv, opts));
});

test("disjoint outer and nested splits, matched controls, enforced distances", () => {
  for (const split of ["blocked", "random"]) {
    const result = report[split];
    const buffer = split === "blocked" ? 25 : 0;
    assert.deepEqual(
      result.rows.map((p) => p.id).sort(),
      points.map((p) => p.id),
    );
    for (const f of result.folds) {
      assert.equal(f.test.length, report.random.folds[f.fold - 1].test.length);
      assert.deepEqual(
        [...f.train, ...f.test, ...f.removed].sort(),
        points.map((p) => p.id),
      );
      assert.deepEqual(
        f.inner.flatMap((g) => g.test).sort(),
        f.train.slice().sort(),
      );
      for (const [s, universe] of [
        [f, points],
        ...f.inner.map((g) => [
          g,
          points.filter((p) => f.train.includes(p.id)),
        ]),
      ]) {
        const held = universe.filter((p) => s.test.includes(p.id));
        const others = universe.filter((p) => !s.test.includes(p.id));
        const close = others.filter((q) =>
          held.some((p) => dist(p, q) < buffer),
        );
        assert.deepEqual(
          s.removed.slice().sort(),
          close.map((p) => p.id),
        );
        if (s === f)
          for (const row of result.rows.filter((r) => r.fold === f.fold))
            near(
              row.distance,
              Math.min(
                ...others
                  .filter((p) => !close.includes(p))
                  .map((p) => dist(p, row)),
              ),
            );
      }
    }
  }
});

test("mutating an entire held-out region leaves estimates, kernels and intervals unchanged", () => {
  const held = report.blocked.folds[0];
  const changed = csv
    .split("\n")
    .map((s) =>
      held.test.includes(s.split(",")[0]) ? s.replace(/,[^,]+$/, ",-500") : s,
    )
    .join("\n");
  const check = evaluate(changed).blocked;
  for (const row of check.rows.filter((p) => p.fold === 1)) {
    const prior = report.blocked.rows.find((q) => q.id === row.id);
    assert.deepEqual({ ...row, value: prior.value }, prior);
  }
  assert.deepEqual(check.folds[0].params, held.params);
  assert.deepEqual(check.folds[0].inner, held.inner);
});

test("constant field, collinear sites and hand-computable baselines", () => {
  const model = fit(
    Array.from({ length: 8 }, (_, i) => ({ x: i + 1, y: 0, value: i + 1 })),
  );
  const y = model.predict({ x: 0, y: 0 }).predictions;
  near(y.mean, 4.5);
  near(y.nearest, 1);
  near(y.idw, 2.7178571428571425 / 1.527422052154195);
  const line =
    "id,lon,lat,value\n" +
    Array.from({ length: 32 }, (_, i) => [i, i / 10, 0, 7].join(",")).join(
      "\n",
    );
  const r = evaluate(line, { buffer: 0, folds: 8 });
  for (const m of Object.values(r.blocked.scores)) near(m.rmse, 0);
  near(r.blocked.scores.gp.native[95].width, 0);
});

test("interval scoring counts endpoint hits and penalizes misses", () => {
  const rows = [1, -2].map((value) => ({
    value,
    predictions: { x: 0 },
    radii: { x: { 50: 1, 80: 1, 90: 1, 95: 1 } },
  }));
  const result = score(rows, "x");
  near(result.intervals[90].coverage, 0.5);
  near(result.intervals[90].score, 12);
  near(result.bias, 0.5);
  near(result.mae, 1.5);
  near(result.rmse, Math.sqrt(2.5));
});

test("NOAA replay, expected metrics and complete CSV export", () => {
  const r = evaluate(report.csv, report.settings);
  assert.deepEqual(r, report);
  near(r.blocked.scores.gp.rmse, 3.09297317103);
  near(r.random.scores.gp.rmse, 2.74588481163);
  assert.equal(r.blocked.scores.gp.intervals[90].hits, 74);
  assert.equal(predictionsCsv(r).trim().split("\n").length, 3601);
});

test("a constant decimal field gives exact zero-width hits for every model", () => {
  const flat = csv.replace(/,[0-9.]+$/gm, ",7.8");
  const result = evaluate(flat);
  for (const split of [result.blocked, result.random])
    for (const s of Object.values(split.scores)) {
      assert.equal(s.rmse, 0);
      for (const interval of Object.values(s.intervals)) {
        assert.equal(interval.width, 0);
        assert.equal(interval.hits, 75);
      }
    }
});
