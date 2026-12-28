import { fit, dist, mean, names, sorted } from "./models.js";

export const levels = [50, 80, 90, 95];
const z = { 50: 0.67448975, 80: 1.28155157, 90: 1.64485363, 95: 1.95996398 };
const byModel = (fn) =>
  Object.fromEntries(Object.keys(names).map((k) => [k, fn(k)]));
const byLevel = (fn) => Object.fromEntries(levels.map((k) => [k, fn(k)]));
const extent = (a) => Math.max(...a) - Math.min(...a);
export const km = (6371.0088 * Math.PI) / 180;

export function parse(csv) {
  if (typeof csv !== "string" || csv.length > 32000)
    throw Error("Use a CSV up to 32 KB.");
  const lines = csv.trim().split(/\r?\n/);
  if (lines.shift() !== "id,lon,lat,value")
    throw Error("Expected header id,lon,lat,value");
  if (lines.length < 32 || lines.length > 150)
    throw Error("Use 32 to 150 distinct sites.");
  const ids = new Set();
  const points = lines
    .map((line, i) => {
      const fields = line.split(",").map((s) => s.trim());
      const id = fields.shift();
      const err = (what) => {
        throw Error("Line " + (i + 2) + " · " + what);
      };
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,29}$/.test(id) || ids.has(id))
        err("Invalid or repeated site ID.");
      ids.add(id);
      if (
        fields.length !== 3 ||
        fields.some((s) => !/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(s))
      )
        err("Expected three decimal numbers.");
      const [lon, lat, value] = fields.map(Number);
      if (Math.abs(lon) > 180 || Math.abs(lat) > 75 || Math.abs(value) > 1e6)
        err("Coordinate or value outside limits.");
      return { id, lon, lat, value };
    })
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  if (["lon", "lat"].some((key) => extent(points.map((p) => p[key])) > 10))
    throw Error("Use a regional sample within 10° on each axis.");
  const cos = Math.cos((mean(points.map((p) => p.lat)) * Math.PI) / 180);
  for (const p of points) {
    p.x = p.lon * km * cos;
    p.y = p.lat * km;
  }
  if (points.some((p, i) => points.slice(0, i).some((q) => dist(p, q) < 0.1)))
    throw Error(
      "Sites must be at least 100 m apart. Aggregate repeated locations first.",
    );
  return points;
}

// Recursively cut the longest splittable axis at its most balanced distinct gap.
export function blocks(points, count) {
  if (count === 1) return [points];
  const axes = ["x", "y"].sort(
    (a, b) => extent(points.map((p) => p[b])) - extent(points.map((p) => p[a])),
  );
  for (const key of axes) {
    const order = [...points].sort((a, b) => a[key] - b[key]);
    let cut;
    for (let i = count / 2; i <= order.length - count / 2; i++) {
      if (order[i - 1][key] === order[i][key]) continue;
      if (
        !cut ||
        Math.abs(i - order.length / 2) < Math.abs(cut - order.length / 2)
      )
        cut = i;
    }
    if (cut)
      return [
        ...blocks(order.slice(0, cut), count / 2),
        ...blocks(order.slice(cut), count / 2),
      ];
  }
  throw Error("Cannot split these coordinates. Use fewer folds.");
}

function shuffled(points, sizes) {
  const pool = points.slice();
  let state = 1729;
  for (let i = pool.length - 1; i > 0; i--) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    const j = Math.floor((state / 2 ** 32) * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return sizes.map((n) => pool.splice(0, n));
}

function partition(points, test, buffer, min) {
  const train = [],
    removed = [];
  for (const q of points) {
    if (test.includes(q)) continue;
    (test.some((p) => dist(p, q) < buffer) ? removed : train).push(q);
  }
  if (train.length < min)
    throw Error(
      "Too few training sites after splitting. Reduce the buffer or add sites.",
    );
  return { train, removed };
}

function calibrate(train, buffer, spatial) {
  const groups = blocks(train, 4);
  const errors = byModel(() => []);
  const audit = [];
  for (const test of spatial
    ? groups
    : shuffled(
        train,
        groups.map((a) => a.length),
      )) {
    const inner = partition(train, test, buffer, 8);
    const model = fit(inner.train);
    for (const p of test) {
      const { predictions } = model.predict(p);
      for (const k in predictions)
        errors[k].push(Math.abs(p.value - predictions[k]));
    }
    audit.push({
      test: test.map((q) => q.id),
      removed: inner.removed.map((q) => q.id),
      params: model.params,
    });
  }
  const radii = byModel((k) => {
    const abs = sorted(errors[k]);
    return byLevel((l) => abs[Math.ceil(((abs.length + 1) * l) / 100) - 1]);
  });
  return { radii, audit };
}

export function score(rows, model) {
  const errors = rows.map((p) => p.predictions[model] - p.value);
  function interval(radius, level) {
    const misses = errors.map((e, i) =>
      Math.max(0, Math.abs(e) - radius(rows[i])),
    );
    const width = 2 * mean(rows.map(radius));
    const hits = misses.filter((m) => m === 0).length;
    return {
      hits,
      coverage: hits / rows.length,
      width,
      score: width + (2 * mean(misses)) / (1 - level / 100),
    };
  }
  return {
    rmse: Math.sqrt(mean(errors.map((e) => e * e))),
    mae: mean(errors.map(Math.abs)),
    bias: mean(errors),
    intervals: byLevel((l) => interval((p) => p.radii[model][l], l)),
    ...(model === "gp"
      ? { native: byLevel((l) => interval((p) => z[l] * p.sd, l)) }
      : {}),
  };
}

function evaluateSplit(points, groups, buffer, spatial) {
  const rows = [],
    folds = [];
  for (const [i, test] of groups.entries()) {
    const { train, removed } = partition(points, test, buffer, 19);
    const { radii, audit } = calibrate(train, buffer, spatial);
    const model = fit(train);
    const part = test.map((p) => ({
      ...p,
      fold: i + 1,
      ...model.predict(p),
      radii,
    }));
    rows.push(...part);
    folds.push({
      fold: i + 1,
      train: train.map((p) => p.id),
      test: test.map((p) => p.id),
      removed: removed.map((p) => p.id),
      params: model.params,
      inner: audit,
      scores: byModel((k) => score(part, k)),
    });
  }
  const gaps = sorted(rows.map((p) => p.distance));
  return {
    rows,
    folds,
    minKm: gaps[0],
    medianKm:
      (gaps[Math.floor(gaps.length / 2)] +
        gaps[Math.floor((gaps.length - 1) / 2)]) /
      2,
    scores: byModel((k) => score(rows, k)),
  };
}

export function evaluate(csv, { folds = 4, buffer = 25 } = {}) {
  if (
    ![4, 8].includes(folds) ||
    !Number.isFinite(buffer) ||
    buffer < 0 ||
    buffer > 200
  )
    throw Error("Choose 4 or 8 folds and a 0–200 km buffer.");
  const points = parse(csv);
  const split = blocks(points, folds);
  return {
    version: 1,
    settings: { folds, buffer, seed: 1729 },
    csv,
    blocked: evaluateSplit(points, split, buffer, true),
    random: evaluateSplit(
      points,
      shuffled(
        points,
        split.map((g) => g.length),
      ),
      0,
      false,
    ),
  };
}

export function predictionsCsv(report) {
  const lines = [
    "split,fold,id,lon,lat,observed,nearest_train_km,model,predicted,error,level,interval,lower,upper,covered",
  ];
  for (const split of ["blocked", "random"]) {
    for (const p of report[split].rows) {
      for (const [k, y] of Object.entries(p.predictions)) {
        for (const l of levels) {
          const add = (type, r) =>
            lines.push(
              [
                split,
                p.fold,
                p.id,
                p.lon,
                p.lat,
                p.value,
                p.distance,
                k,
                y,
                y - p.value,
                l,
                type,
                y - r,
                y + r,
                Math.abs(y - p.value) <= r,
              ].join(","),
            );
          add("crossfit", p.radii[k][l]);
          if (k === "gp") add("native", p.sd * z[l]);
        }
      }
    }
  }
  return lines.join("\n") + "\n";
}
