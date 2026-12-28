import { readFileSync } from "node:fs";
import { evaluate, predictionsCsv } from "../web/evaluate.js";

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
  if (report && JSON.stringify(result) !== JSON.stringify(report))
    throw Error("Replay mismatch");
  if (!["json", "csv"].includes(format)) throw Error("Choose json or csv");
  process.stdout.write(
    format === "csv" ? predictionsCsv(result) : JSON.stringify(result) + "\n",
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
