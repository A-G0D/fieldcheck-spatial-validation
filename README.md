# Fieldcheck

Fieldcheck compares prediction error and interval coverage when a whole area is withheld. It runs entirely on a loopback server and in a browser worker. No API key, package downloads, database or web map service are needed. Only use non-personal environmental observations you have permission to analyze.

## Start

Use Node.js 22 or newer. From the extracted directory run

```sh
npm ci --offline --ignore-scripts
npm test
npm start
```

Open http://127.0.0.1:4173 in a modern browser. The port can be changed with `PORT`. The server serves a fixed list of static GET routes. Analysis uses a JavaScript API shared with the CLI. Input is processed locally. A successful evaluation replaces the latest CSV and settings in this origin's browser storage, when available. **Restore NOAA sample** overwrites the saved import. Export first to retain both runs.

1. Select a row to inspect the largest absolute error. Pick another point on the map or use the station list. Zoom centers on that site. **Folds** shows which sites were held out together.
2. Switch between **Spatial** and **Random**. The bars compare the same model in both designs. The fold audit reports train, excluded, test and 90% hit counts. A failed run leaves previous results on screen.
3. Change the fold count or exclusion radius, then run again. Try 0 km to separate the effects of geographic splitting and explicit buffering. Adjusting these after seeing scores is exploratory.
4. Import an unquoted UTF-8 CSV like [the example](data/new-england.csv). One shared variable, unit and time period per file. Use header `id,lon,lat,value`, 32–150 unique sites and ≤32,000 bytes. IDs begin with an ASCII letter or digit and contain ASCII letters, digits, hyphens or underscores, up to 30 characters. Use decimal numbers, no missing values, absolute measurements ≤1,000,000, longitudes ±180°, latitudes ±75°, spans ≤10° per axis and separation ≥100 m. No dateline crossing. Imported sites use a north-up coordinate plot with a scale bar. Imports start at four folds with zero buffer.
5. Export predictions or a complete run. Prediction CSV includes one row per site, split, model, interval type and level. JSON contains input, options, point results, fold memberships, fitted GP parameters, inner exclusions and scores. Both exports include exact coordinates. Preserve units and source metadata separately for your own imports.

## Reproduce

```sh
node scripts/evaluate.js data/new-england.csv 4 25 > run.json
node scripts/evaluate.js run.json > replay.json
node scripts/evaluate.js data/new-england.csv 4 25 csv > predictions.csv
```

Replay recomputes from the stored CSV and settings. Structural or value differences fail with a path. Numeric tolerance is 1e−10 times max(1, absolute recomputed value) to allow for differences in transcendental functions across engines. Exact byte identity can be checked with `cmp run.json replay.json` on the same engine. Replay checks reproducibility, not provenance of a file supplied by someone else.

The ES module API exports `parse(csv)`, `evaluate(csv, {folds: 4, buffer: 25})` and `predictionsCsv(report)` from `web/evaluate.js`. The evaluation result has `blocked` and `random` objects with rows, scores, folds and training distance summaries. Row errors are predicted minus observed. GP range is in km, noise is a variance ratio and variance is the signal variance.

## What the sample shows

The [documented NOAA subset](data/README.md) has 75 sites on 15 July 2023 UTC. Default four folds, 25 km buffer. All metrics below use degrees Fahrenheit except counts. Interval columns use cross-fitted 90% intervals. The final column uses shuffled folds with no buffer.

| Model | Spatial RMSE | MAE | Bias | Hits | Mean width | Interval score | Random RMSE |
|---|---:|---:|---:|---:|---:|---:|---:|
| Gaussian process | 3.093 | 1.920 | −0.659 | 74 | 9.815 | 13.672 | 2.746 |
| Inverse distance | 3.431 | 2.221 | 0.385 | 67 | 8.587 | 15.413 | 2.907 |
| Local regression | 3.602 | 2.483 | −1.606 | 68 | 12.250 | 18.337 | 2.724 |
| Training mean | 4.218 | 3.149 | −0.042 | 67 | 11.329 | 18.996 | 3.696 |
| Nearest site | 5.438 | 3.004 | −1.388 | 63 | 8.656 | 28.176 | 4.689 |

The median distance to training data rises from 32.0 km to 67.8 km. The model with the smallest RMSE changes from local regression to GP. This difference combines proximity, domain shift and changes in training size. It cannot identify a causal leakage penalty. No independent test remains for a model chosen from this table.

**A single station accounts for 52.8% of the GP sum of squared errors.** At [Mount Washington](https://www.ncei.noaa.gov/data/global-summary-of-the-day/access/2023/72613014755.csv), 1,911.7 m elevation, the GP estimates 74.57°F for an observed 55.10°F. The interval of 69.56–79.58°F misses by a wide margin. The native GP interval method covers 73/75 overall with mean width 10.18°F and score 14.66°F. The cross-fitted method covers 74/75, but only 69/75 with eight folds and the same buffer. One summer day, airport-heavy sampling, omitted terrain, few dependent regions and a single shuffle limit inference. A separate region or period would be needed to assess a selected model's reliability.

## Validation design

* Project coordinates to km using a sphere of radius 6371.0088 km and longitude scaled by cosine of the full sample mean latitude. Only coordinates inform projection and spatial folds. This regional approximation distorts distances, especially at high latitudes.
* Recursively divide the longest splittable projected axis at a balanced gap, keeping tied coordinates together along that axis. Each final region is one outer fold. Drop training sites closer than the chosen radius to any test site. Shuffle ID-sorted rows by Fisher–Yates with a fixed LCG seed of 1729 for the unbuffered control, matching test counts. Each site is tested once per design.
* Fit every model anew inside each split. IDW uses all sites with inverse squared distances. Local regression fits a tricube-weighted plane with bandwidth 1.1 times the distance to neighbor min(20,n). Offsets are scaled by bandwidth. A ridge of 0.01 times total weight on each slope stabilizes extrapolation. Other baselines use the nearest value and training mean.
* The isotropic GP uses a Matérn 3/2 covariance. For each training set, try ranges of 0.125, 0.35, 1 and 3 times the upper median pair distance and noise/signal ratios of 0.01, 0.1, 0.5 and 2. Profile out the constant mean by generalized least squares and the scale by maximum likelihood. Cholesky solves supply the predictor and new-observation variance with unknown-mean correction. Native Gaussian intervals ignore hyperparameter uncertainty.
* Within each outer training set, cross-fit four inner folds of the same design and buffer. Take the ceil((n+1) × nominal fraction) ordered absolute residual as a symmetric half-width for the outer test sites. At least 19 outer and 8 inner training sites are required. Pool held-out rows with equal site weights. Coverage uses inclusive bounds. The interval score is width plus 2/(1−nominal fraction) times distance outside the interval. Lower is better. Inner residuals are dependent and training sizes differ. These are empirical diagnostics without a finite-sample coverage guarantee.
* Map circle radius increases with the square root of absolute error, saturating at the 95th percentile. Colors encode sign. A gray point denotes zero error. Context outlines are approximate.

### Checks

`npm test` uses Node's test runner and includes a held-out-label perturbation check. Optional validation uses installed tools outside the runtime dependency graph. Run `python tests/reference.py run.json` with NumPy for an independent dense linear solve conditional on each fitted GP kernel. Run `npm run browser` with Playwright available to Node and Chromium at `/usr/bin/chromium` or `CHROMIUM`. This starts an ephemeral server, verifies actual downloads, rejects a tampered prediction, and exercises error handling, selection, import, persistence, reset and responsive layouts. Tested with Node 24.22.3, Chromium 156, Playwright 1.62.1 and NumPy 2.3.5.

### Methods and rights

[Shepard, 1968](https://doi.org/10.1145/800186.810616) motivates distance weighting. [Cleveland, 1979](https://doi.org/10.1080/01621459.1979.10481038) motivates local polynomial smoothing. This implementation uses a regularized two-dimensional local fit without robust iterations. See [Rasmussen & Williams, chapters 2, 4 and 5](https://gaussianprocess.org/gpml/chapters/) for GP regression, kernels and fitting, [Roberts et al., 2017](https://doi.org/10.1111/ecog.02881) for structured validation and [Gneiting & Raftery, 2007](https://doi.org/10.1198/016214506000001437) for interval scoring. The algorithms are implemented here from mathematical descriptions. There are no pretrained weights, copied model implementations, third-party client libraries or hosted dependencies. See [data rights and extraction](data/README.md) for the observation and boundary sources.
