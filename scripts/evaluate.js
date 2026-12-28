import { readFileSync } from "node:fs";
import { evaluate, predictionsCsv } from "../web/evaluate.js";

// Engines can differ by a few ulps in Math.exp and Math.hypot.
function verify(actual, expected, path = "report") {
  if (actual === expected) return;
  if (
    typeof actual === "number" &&
    typeof expected === "number" &&
    Number.isFinite(actual) &&
    Number.isFinite(expected) &&
    Math.abs(actual - expected) <= 1e-10 * Math.max(1, Math.abs(actual))
  )
    return;
  if (
    actual &&
    expected &&
    typeof actual === "object" &&
    typeof expected === "object" &&
    Array.isArray(actual) === Array.isArray(expected) &&
    Object.keys(actual).length === Object.keys(expected).length
  ) {
    for (const key of Object.keys(actual))
      verify(actual[key], expected[key], path + "." + key);
    return;
  }
  throw Error("Replay mismatch at " + path);
}

try {
  const [
    path = "data/new-england.csv",
    folds = "4",
    buffer = "25",
    format = "json",
  ] = process.argv.slice(2);
  const text = readFileSync(path, "utf8");
  const report = path.endsWith(".json") ? JSON.parse(text) : null;
  const result = report
    ? evaluate(report.csv, report.settings)
    : evaluate(text, { folds: Number(folds), buffer: Number(buffer) });
  if (report) verify(result, report);
  if (!["json", "csv"].includes(format)) throw Error("Choose json or csv");
  process.stdout.write(
    format === "csv" ? predictionsCsv(result) : JSON.stringify(result) + "\n",
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
