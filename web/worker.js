import { evaluate } from "./evaluate.js";
self.onmessage = ({ data }) => {
  try {
    self.postMessage({ result: evaluate(data.csv, data.settings) });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
