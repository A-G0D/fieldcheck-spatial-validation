import { km } from "./evaluate.js";
import { mean } from "./models.js";

export const colors = [
  "#13766b",
  "#8462a5",
  "#df8741",
  "#4379ae",
  "#ac4762",
  "#676f37",
  "#873e24",
  "#177e98",
];
const cold = "#2878b2",
  warm = "#da622e",
  neutral = "#829793";
export function errorColor(e) {
  return e < 0 ? cold : e > 0 ? warm : neutral;
}

export function renderMap({
  rows,
  model,
  layer,
  selected,
  borders,
  zoom,
  select,
  unit,
}) {
  const svg = document.querySelector("#map");
  const w = svg.clientWidth,
    h = svg.clientHeight;
  if (!w || !h) return;
  const active = rows.find((p) => p.id === selected);
  const bounds = (key) => [
    Math.min(...rows.map((p) => p[key])),
    Math.max(...rows.map((p) => p[key])),
  ];
  const [x0, x1] = bounds("x"),
    [y0, y1] = bounds("y");
  const scale = zoom * Math.min((w - 70) / (x1 - x0), (h - 86) / (y1 - y0));
  const cx = zoom === 1 ? (x0 + x1) / 2 : active.x,
    cy = zoom === 1 ? (y0 + y1) / 2 : active.y;
  const X = (x) => +(w / 2 + (x - cx) * scale).toFixed(2),
    Y = (y) => +(h / 2 - 7 - (y - cy) * scale).toFixed(2);
  const kx = km * Math.cos((mean(rows.map((p) => p.lat)) * Math.PI) / 180);
  const project = ([lon, lat]) => [X(lon * kx), Y(lat * km)].join(",");
  const errors = rows
    .map((p) => Math.abs(p.predictions[model] - p.value))
    .sort((a, b) => a - b);
  const cap = errors[Math.floor(0.95 * errors.length)] || errors.at(-1) || 1;
  svg.setAttribute("viewBox", "0 0 " + w + " " + h);
  const parts = [];
  if (borders) {
    for (const area of Object.values(borders)) {
      const path = area.rings
        .map((ring) => "M" + ring.map(project).join("L") + "Z")
        .join("");
      parts.push(
        `<path d="${path}" fill="${area.local ? "#f8f7ef" : "#e9eee5"}" stroke="#bdccc3" stroke-width="1" fill-rule="evenodd"/>`,
      );
    }
    for (const [lon, lat, label] of [
      [-69.25, 45.65, "MAINE"],
      [-71.6, 43.6, "NH"],
      [-72.75, 44.1, "VT"],
      [-72.1, 42.38, "MA"],
      [-73.02, 41.62, "CT"],
      [-74.45, 43.1, "NEW YORK"],
      [-71.4, 46.6, "QUÉBEC"],
      [-67.6, 42.75, "Atlantic Ocean"],
    ]) {
      parts.push(
        `<text x="${X(lon * kx)}" y="${Y(lat * km)}" text-anchor="middle" font-size="11" letter-spacing="1.3" fill="#718783">${label}</text>`,
      );
    }
  } else {
    parts.push(`<rect width="100%" height="100%" fill="#edf3ef"/>`);
    for (let i = 1; i < 6; i++) {
      const x = (w * i) / 6,
        y = (h * i) / 6;
      parts.push(`<path d="M${x} 0v${h} M0 ${y}h${w}" stroke="#d6e1dc"/>`);
    }
  }
  const distance = 10 ** Math.floor(Math.log10(80 / scale));
  const length =
    distance * ([5, 2, 1].find((n) => n * distance * scale <= 80) || 1);
  parts.push(
    `<path d="M${w - 16} ${h - 23}v5h-${length * scale}v-5" fill="none" stroke="#47605e"/><text x="${w - 16}" y="${h - 26}" fill="#324b49" font-size="10" text-anchor="end">${+length.toPrecision(3)} km</text>`,
  );
  const isError = layer === "error";
  for (const p of [...rows.filter((p) => p !== active), active]) {
    const e = p.predictions[model] - p.value;
    const r = isError ? 4 + 4 * Math.sqrt(Math.min(Math.abs(e) / cap, 1)) : 6;
    const color = isError ? errorColor(e) : colors[p.fold - 1];
    const label =
      p.id +
      " · Fold " +
      p.fold +
      " · " +
      (e > 0 ? "+" : "") +
      e.toFixed(2) +
      unit;
    parts.push(`<g role="button" tabindex="0" aria-label="${label}" data-site="${p.id}" transform="translate(${X(p.x)} ${Y(p.y)})"><title>${label}</title>
    ${p === active ? `<circle r="${r + 3}" stroke="#1c3532" stroke-width="2" fill="white"/>` : ""}
    <circle r="${r}" fill="${color}" stroke="white" stroke-width="1.4"/></g>`);
  }
  svg.innerHTML = parts.join("");
  function pick(event) {
    const id = event.target.closest("[data-site]")?.dataset.site;
    if (id) select(id);
  }
  svg.onclick = pick;
  svg.onkeydown = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(e);
      document.querySelector("#site").focus();
    }
  };
  const key = (color, text) =>
    `<span class="key"><i class="dot" style="background:${color}"></i>${text}</span>`;
  document.querySelector("#legend").innerHTML = isError
    ? key(cold, "Under") + key(warm, "Over") + "<span>Size = |error|</span>"
    : colors
        .slice(0, Math.max(...rows.map((p) => p.fold)))
        .map((c, i) => key(c, i + 1))
        .join("");
}
