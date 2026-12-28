// Distances use a regional tangent-plane approximation, in km.
export const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
export const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
export const sorted = (a) => [...a].sort((x, y) => x - y);
export const names = {
  gp: "Gaussian process",
  local: "Local regression",
  idw: "Inverse distance",
  nearest: "Nearest site",
  mean: "Training mean",
};

function dot(x, y) {
  let t = 0;
  for (let i = 0; i < x.length; i++) t += x[i] * y[i];
  return t;
}

// Overwrites the lower triangle, returning log |K|.
function factor(K) {
  let logDet = 0;
  for (let i = 0; i < K.length; i++) {
    const row = K[i];
    for (let j = 0; j <= i; j++) {
      const other = K[j];
      let s = row[j];
      for (let l = 0; l < j; l++) s -= row[l] * other[l];
      if (i === j) {
        if (!(s > 0))
          throw Error("Could not factor covariance. Check coordinates.");
        row[j] = Math.sqrt(s);
        logDet += Math.log(s);
      } else row[j] = s / other[j];
    }
  }
  return logDet;
}

function whiten(L, values) {
  const v = new Float64Array(values);
  for (let i = 0; i < v.length; i++) {
    for (let j = 0; j < i; j++) v[i] -= L[i][j] * v[j];
    v[i] /= L[i][i];
  }
  return v;
}

function matern(d, range) {
  const a = (Math.sqrt(3) * d) / range;
  return (1 + a) * Math.exp(-a);
}

// Profile likelihood over range and noise/signal variance ratio.
// The mean is estimated by generalized least squares for each candidate.
export function gaussian(train) {
  const n = train.length;
  const distances = train.map((p) =>
    Float64Array.from(train, (q) => dist(p, q)),
  );
  const scale = sorted(distances.flatMap((row, i) => [...row.slice(0, i)]))[
    Math.floor((n * (n - 1)) / 4)
  ];
  const values = train.map((p) => p.value);
  const constant = values.every((y) => y === values[0]);
  let best;
  for (const range of [0.125, 0.35, 1, 3].map((k) => k * scale)) {
    const base = distances.map((row) => row.map((d) => matern(d, range)));
    for (const noise of [0.01, 0.1, 0.5, 2]) {
      const L = base.map((row, i) => {
        const copy = row.slice();
        copy[i] += noise;
        return copy;
      });
      const logDet = factor(L);
      const ones = whiten(L, Array(n).fill(1));
      const y = whiten(L, values);
      const mu = constant ? values[0] : dot(ones, y) / dot(ones, ones);
      const residual = whiten(
        L,
        values.map((v) => v - mu),
      );
      const variance = dot(residual, residual) / n;
      const loss = logDet + n * Math.log(Math.max(1e-30, variance));
      if (!best || loss < best.loss)
        best = {
          loss,
          L,
          ones,
          residual,
          params: { range, noise, mu, variance },
        };
    }
  }
  const { params, L, ones, residual } = best;
  const { mu, range, noise, variance } = params;
  return {
    params,
    predict(p) {
      const k = whiten(
        L,
        train.map((q) => matern(dist(p, q), range)),
      );
      // New observation noise plus correction for estimating a constant mean.
      const v =
        1 + noise - dot(k, k) + (1 - dot(k, ones)) ** 2 / dot(ones, ones);
      return {
        gp: mu + dot(k, residual),
        sd: Math.sqrt(variance * Math.max(0, v)),
      };
    },
  };
}

function localPlane(p, near) {
  const h = near[Math.min(19, near.length - 1)].d * 1.1;
  const samples = [];
  let sw = 0,
    sx = 0,
    sy = 0,
    sz = 0;
  for (const { d, q } of near) {
    if (d >= h) break;
    const w = (1 - (d / h) ** 3) ** 3;
    const x = (q.x - p.x) / h,
      y = (q.y - p.y) / h;
    samples.push([x, y, q.value, w]);
    sw += w;
    sx += w * x;
    sy += w * y;
    sz += w * q.value;
  }
  const mx = sx / sw,
    my = sy / sw,
    mz = sz / sw;
  // Scale-free slope penalty prevents unstable extrapolation on thin transects.
  let xx = 0.01 * sw,
    yy = xx,
    xy = 0,
    xz = 0,
    yz = 0;
  for (const [x, y, z, w] of samples) {
    xx += w * (x - mx) ** 2;
    yy += w * (y - my) ** 2;
    xy += w * (x - mx) * (y - my);
    xz += w * (x - mx) * (z - mz);
    yz += w * (y - my) * (z - mz);
  }
  return (
    mz -
    (mx * (yy * xz - xy * yz) + my * (xx * yz - xy * xz)) / (xx * yy - xy * xy)
  );
}

export function fit(train) {
  const gp = gaussian(train);
  // Preserve exact constant fields. A rounding residual can otherwise turn a
  // zero-width interval into an apparent miss.
  const flat = train.every((q) => q.value === train[0].value);
  const avg = flat ? train[0].value : mean(train.map((q) => q.value));
  return {
    params: gp.params,
    predict(p) {
      const near = train
        .map((q) => ({ q, d: dist(p, q) }))
        .sort((a, b) => a.d - b.d);
      const weights = near.map(({ d }) => (near[0].d / d) ** 2);
      const idw =
        dot(
          weights,
          near.map((a) => a.q.value),
        ) /
        (mean(weights) * weights.length);
      const { gp: estimate, sd } = gp.predict(p);
      return {
        distance: near[0].d,
        sd,
        predictions: {
          gp: estimate,
          local: flat ? avg : localPlane(p, near),
          idw: flat ? avg : idw,
          nearest: near[0].q.value,
          mean: avg,
        },
      };
    },
  };
}
