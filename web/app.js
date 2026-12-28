import { names } from "./models.js";
import { levels, predictionsCsv, parse } from "./evaluate.js";
import { colors, renderMap, errorColor } from "./map.js";

const $ = (s) => document.querySelector(s);
const fmt = (x) => x.toFixed(2);
const pct = (x) => (100 * x).toFixed(1) + "%";
const sign = (x) => (x > 0 ? "+" : "");
const icons = {
  play: "M6 4L19 12L6 20Z",
  info: "M12 11v6M12 7v.2M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0",
  book: "M12 6Q7 3 2 5V19Q7 17 12 20Q17 17 22 19V5Q17 3 12 6V20",
  upload: "M12 16V3M7 8L12 3L17 8M3 15V21H21V15",
  download: "M12 3V16M7 11L12 16L17 11M3 15V21H21V15",
  expand: "M9 4H4V9M15 4H20V9M9 20H4V15M15 20H20V15",
};
for (const i of document.querySelectorAll("i[data-icon]"))
  i.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[i.dataset.icon]}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`;

let report, sample, outlines, selected;
let split = "blocked",
  model = "gp",
  layer = "error",
  zoom = 1;
const storeKey = "fieldcheck-v1";
const demo = () => report.csv === sample;
const unit = () => (demo() ? "°F" : "");
const distance = (x) => x.toFixed(1) + " km";
const error = (p) => p.predictions[model] - p.value;
const ordered = () =>
  report[split].rows
    .slice()
    .sort((a, b) => Math.abs(error(b)) - Math.abs(error(a)));
const label = () => (split === "blocked" ? "Spatial" : "Random");
function ranking() {
  const { scores } = report[split];
  return Object.keys(names).sort((a, b) => scores[a].rmse - scores[b].rmse);
}
function select(id) {
  selected = id;
  station();
  map();
}
function map() {
  if (!report) return;
  renderMap({
    rows: report[split].rows,
    model,
    layer,
    selected,
    borders: demo() ? outlines : null,
    zoom,
    select,
    unit: unit(),
  });
  $("#plus").disabled = zoom >= 8;
  $("#minus").disabled = zoom <= 1;
}
new ResizeObserver(map).observe($("#plot"));
$("#plus").onclick = () => {
  zoom *= 2;
  map();
};
$("#minus").onclick = () => {
  zoom /= 2;
  map();
};
$("#reset").onclick = () => {
  zoom = 1;
  map();
};

function station() {
  const rows = ordered(),
    p = rows.find((q) => q.id === selected);
  const y = p.predictions[model],
    e = error(p),
    r = p.radii[model][90],
    hit = Math.abs(e) <= r;
  const name = (q) =>
    demo() && q.id === "72613014755" ? "Mount Washington" : q.id;
  $("#station").innerHTML =
    `<div class="stationHead"><select id="site" aria-label="Station by absolute error">${rows.map((q) => `<option value="${q.id}" ${q === p ? "selected" : ""}>${name(q)} · Fold ${q.fold}</option>`).join("")}</select><button id="worst" class="plain">Largest error</button></div>
  <div class="stats"><div><span>Observed</span><b>${fmt(p.value)}${unit()}</b></div><div><span>Predicted</span><b>${fmt(y)}${unit()}</b></div>
  <div><span>Error</span><b style="color:${errorColor(e)}">${sign(e)}${fmt(e)}</b></div><div><span>90% interval</span><b class="${hit ? "" : "miss"}">${hit ? "Inside" : "Missed"}</b></div></div>
  <div class="sub">${fmt(y - r)} to ${fmt(y + r)}${unit()} · Nearest training site ${distance(p.distance)}</div>
  ${demo() ? "" : `<div class="sub">${p.lat}° latitude · ${p.lon}° longitude</div>`}`;
  $("#site").onchange = (e) => {
    select(e.target.value);
    $("#site").focus();
  };
  $("#worst").onclick = () => select(rows[0].id);
}

function compare() {
  const a = report.blocked,
    b = report.random;
  const x = a.scores[model].rmse,
    y = b.scores[model].rmse,
    delta = x - y;
  const row = (title, value, cls) =>
    `<div class="barRow"><span>${title}</span><div class="track"><div class="fill ${cls}" style="width:${(100 * value) / (Math.max(x, y) || 1)}%"></div></div><b>${fmt(value)}</b></div>`;
  $("#comparison").innerHTML =
    row("Spatial", x, "") +
    row("Random", y, "alt") +
    `<div class="desc"><div class="diff">${sign(delta)}${fmt(delta)}${unit()}</div><div>Spatial minus random RMSE. Median training distance was <b>${distance(a.medianKm)}</b> vs <b>${distance(b.medianKm)}</b>.</div></div>`;
}

function calibration() {
  const s = report[split].scores[model];
  const stats = (m) =>
    `${m.hits}/${report[split].rows.length} inside · width ${fmt(m.width)} · score ${fmt(m.score)}`;
  $("#calibration").innerHTML =
    levels
      .map(
        (l) =>
          `<div class="barRow"><span>${l}%</span><div class="track"><div class="fill" style="width:${s.intervals[l].coverage * 100}%"></div><div class="target" style="left:${l}%"></div></div><b>${pct(s.intervals[l].coverage)}</b></div>`,
      )
      .join("") +
    `<p><b>Cross-fitted 90%</b> · ${stats(s.intervals[90])}</p>` +
    (s.native ? `<p><b>GP native 90%</b> · ${stats(s.native[90])}</p>` : "");
}

function render(resetSite = true) {
  const r = report[split];
  if (resetSite) {
    selected = ordered()[0].id;
    zoom = 1;
  }
  $("#title").textContent = demo()
    ? "New England temperatures"
    : "Imported observations";
  $("#meta").textContent =
    (demo()
      ? "NOAA GSOD  ·  15 Jul 2023  ·  Daily mean (°F)"
      : "Regional CSV  ·  Input units") +
    "  ·  " +
    r.rows.length +
    " sites";
  $("#dashboard").hidden = false;
  for (const [id, value] of [
    ["split", split],
    ["layer", layer],
  ])
    document
      .querySelectorAll("#" + id + " button")
      .forEach((b) => b.setAttribute("aria-pressed", b.value === value));
  const buffer = split === "blocked" ? report.settings.buffer : 0;
  $("#summary").textContent =
    r.folds.length +
    " folds · " +
    buffer +
    " km buffer · " +
    r.rows.length +
    " held-out predictions per model";
  $("#models tbody").innerHTML = ranking()
    .map((k) => {
      const s = r.scores[k];
      return `<tr data-model="${k}" aria-selected="${k === model}"><td><button aria-pressed="${k === model}">${names[k]}</button></td><td><b>${fmt(s.rmse)}</b></td><td>${fmt(s.mae)}</td><td>${pct(s.intervals[90].coverage)}</td><td>${fmt(s.intervals[90].width)}</td></tr>`;
    })
    .join("");
  $("#mapTitle").textContent =
    layer === "error" ? "Prediction errors" : "Held-out folds";
  $("#mapMeta").textContent =
    names[model] +
    " · " +
    label() +
    " split · " +
    (layer === "error" ? "Predicted − observed" : "Color by test fold");
  document
    .querySelectorAll(".modelLabel")
    .forEach((el) => (el.textContent = names[model]));
  $("#foldTag").textContent = label() + " · " + r.folds.length + " folds";
  $("#foldMeta").textContent =
    names[model] + " · Minimum training distance " + distance(r.minKm);
  $("#folds tbody").innerHTML = r.folds
    .map(
      (f) =>
        `<tr><td><span class="key"><i class="dot" style="background:${colors[f.fold - 1]}"></i>${f.fold}</span></td><td>${f.train.length}</td><td>${f.removed.length}</td><td>${f.test.length}</td><td>${fmt(f.scores[model].rmse)}</td><td>${f.scores[model].intervals[90].hits}/${f.test.length}</td></tr>`,
    )
    .join("");
  compare();
  calibration();
  station();
  map();
}

$("#models tbody").onclick = (e) => {
  const row = e.target.closest("tr");
  if (row) {
    model = row.dataset.model;
    render();
    if (e.detail === 0) $("#models [aria-selected=true] button").focus();
  }
};
$("#split").onclick = (e) => {
  if (e.target.value) {
    split = e.target.value;
    render();
  }
};
$("#layer").onclick = (e) => {
  if (e.target.value) {
    layer = e.target.value;
    render(false);
  }
};

const modal = $("#modal");
function show(html) {
  $("#content").innerHTML = html;
  modal.showModal();
}
$("#methods").onclick = () =>
  show(`<h2>How validation works</h2>
<h3>Can the model predict a new area?</h3><p>We split the longest coordinate axis repeatedly into contiguous groups of similar size. Each group is held out once. The buffer excludes nearby training observations. The random control shuffles the same sites into matched test sizes with no buffer. Larger spatial errors can reflect extrapolation and smaller training sets as well as proximity effects.</p>
<h3>What do the models learn?</h3><p>All fits use only training values. Compare a training mean and nearest neighbor with inverse-square distance, a local weighted plane, and a Matérn Gaussian process (GP). The GP fits its range and noise by likelihood. Distances use a regional plane at the sample mean latitude. No elevation or time effects are modeled.</p>
<h3>How reliable are the intervals?</h3><p>Four inner folds within each training set give absolute residuals. Their ranked quantiles set symmetric intervals for the outer test fold. GP native intervals instead use the model’s predictive standard deviation. The assessment counts actual hits. Neither approach guarantees coverage in new regions.</p>
<p>RMSE emphasizes large errors. MAE averages absolute errors. A 90% interval score equals width plus 20 times the distance outside the interval. The map scales circles by error magnitude up to the 95th percentile. Zoom centers on the selected station.</p>
<h3>Sample limits</h3><p>One UTC day at 75 US stations with ≥18 contributing observations. Mount Washington (72613014755) is at 1,911.7 m. High overall coverage can hide a large local error. These folds are for comparison, with no separate test of the selected winner.</p>
<p><a href="https://www.ncei.noaa.gov/access/metadata/landing-page/bin/iso?id=gov.noaa.ncdc%3AC00516" target="_blank" rel="noopener">NOAA NCEI GSOD v1.0</a> · 15 July 2023 · Made with Natural Earth</p>`);
$("#import").onclick = () => {
  show(`<h2>Import observations</h2><p>One regional environmental measurement per site. Use only non-personal data you have rights to use. The latest successful input is stored in this browser until replaced.</p>
  <p>Use 32–150 rows of unquoted CSV, up to 32 KB, with header <code>id,lon,lat,value</code>. IDs start with a letter or digit and allow letters, digits, underscores and hyphens (30 characters max).</p>
  <p>Use decimal degrees within 10° per axis and ±75° latitude. Keep sites ≥100 m apart and absolute values ≤1,000,000. The initial import uses four folds and no buffer.</p>
  <p><a href="new-england.csv" download>Download NOAA example CSV</a></p>
  <form id="upload"><label>Observation file<input required type="file" id="file" accept=".csv,text/csv"></label><p id="warning" role="alert"></p><button class="solid">Import and evaluate</button></form>`);
  $("#upload").onsubmit = async (e) => {
    e.preventDefault();
    const file = $("#file").files[0];
    try {
      if (file.size > 32000) throw Error("Use a CSV up to 32 KB.");
      const text = await file.text();
      parse(text);
      modal.close();
      run(text, { folds: 4, buffer: 0 });
    } catch (err) {
      $("#warning").textContent = err.message;
    }
  };
};
function download(name, body, type) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "fieldcheck-" + name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
$("#export").onclick = () => {
  show(
    `<h2>Export evaluation</h2><p>Both splits, all five models and all interval levels. Files include station coordinates and observations. Values use ${unit() || "the input units"}.</p><button id="csv" class="solid">Predictions CSV</button><button id="json">Replay JSON with input and fold audit</button>`,
  );
  $("#csv").onclick = () =>
    download("predictions.csv", predictionsCsv(report), "text/csv");
  $("#json").onclick = () =>
    download("run.json", JSON.stringify(report) + "\n", "application/json");
};
$("#controls").onsubmit = (e) => {
  e.preventDefault();
  run(report.csv, { folds: +$("#count").value, buffer: +$("#buffer").value });
};
$("#restore").onclick = () => run(sample, { folds: 4, buffer: 25 });

function busy(on) {
  for (const id of ["run", "count", "buffer", "import", "restore", "export"])
    $("#" + id).disabled = on;
}
function run(csv, settings, recover = false) {
  busy(true);
  $("#status").textContent = "Evaluating held-out sites…";
  const worker = new Worker("worker.js", { type: "module" });
  const finish = ({ result, error }) => {
    worker.terminate();
    busy(false);
    if (error) {
      if (recover) return run(sample, { folds: 4, buffer: 25 });
      $("#status").textContent =
        error + (report ? " Previous results retained." : "");
      if (!report) {
        $("#export").disabled = true;
        $("#run").disabled = true;
      }
      return;
    }
    report = result;
    split = "blocked";
    model = ranking()[0];
    layer = "error";
    $("#status").textContent = "";
    $("#count").value = settings.folds;
    $("#buffer").value = settings.buffer;
    try {
      localStorage.setItem(storeKey, JSON.stringify({ csv, settings }));
      $("#storage").textContent =
        "Latest input and settings saved in this browser";
    } catch {
      $("#storage").textContent =
        "Browser storage unavailable · Export to keep this run";
    }
    render();
  };
  worker.onmessage = (e) => finish(e.data);
  worker.onerror = () =>
    finish({ error: "Evaluation worker failed. Reload to retry." });
  worker.postMessage({ csv, settings });
}
busy(true);
try {
  [sample, outlines] = await Promise.all([
    fetch("new-england.csv").then((r) => r.text()),
    fetch("borders.json").then((r) => r.json()),
  ]);
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(storeKey));
  } catch {}
  run(
    saved?.csv ?? sample,
    saved?.settings ?? { folds: 4, buffer: 25 },
    !!saved,
  );
} catch {
  $("#status").textContent =
    "Cannot load local resources. Check the server and reload.";
}
