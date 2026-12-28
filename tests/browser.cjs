const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { spawn, execFileSync } = require("node:child_process");
const { once } = require("node:events");
const path = require("node:path");
const os = require("node:os");

(async () => {
  const server = spawn(process.execPath, ["server.js"], {
    env: { ...process.env, PORT: "0" },
  });
  let browser;
  try {
    const address = (await once(server.stdout, "data"))[0]
      .toString()
      .trim()
      .split(" ")
      .at(-1);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fieldcheck-"));
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    });
    const p = await browser.newPage({ viewport: { width: 1360, height: 960 } });
    p.setDefaultTimeout(7000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("response", (r) => {
      if (r.status() >= 400) errors.push(r.url());
    });
    p.on("request", (r) => {
      if (!r.url().startsWith(address + "/")) errors.push(r.url());
    });
    const wait = () => p.waitForSelector("#run:enabled");
    const input = (text) =>
      p.setInputFiles("#file", {
        name: "test.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(text),
      });
    const csv = fs.readFileSync("data/new-england.csv", "utf8");
    await p.goto(address);
    await p.waitForSelector("#map g");
    assert.equal(await p.locator("#map g").count(), 75);
    assert.match(await p.innerText("#station"), /19.47/);
    assert.match(await p.innerText("#calibration"), /74\/75/);
    assert.match(await p.innerText("#models"), /3.09/);
    await p.click("#methods");
    await p.keyboard.press("Escape");
    await p.click("#export");
    for (const id of ["json", "csv"]) {
      const [download] = await Promise.all([
        p.waitForEvent("download"),
        p.click("#" + id),
      ]);
      const file = path.join(dir, "run." + id);
      await download.saveAs(file);
      const data = fs.readFileSync(file, "utf8");
      if (id === "json") {
        const replay = execFileSync(
          process.execPath,
          ["scripts/evaluate.js", file],
          { encoding: "utf8", maxBuffer: 2000000 },
        );
        assert.equal(JSON.parse(replay).csv, csv);
        const altered = JSON.parse(data);
        altered.blocked.rows[0].predictions.gp += 1;
        const bad = path.join(dir, "altered.json");
        fs.writeFileSync(bad, JSON.stringify(altered));
        assert.throws(
          () =>
            execFileSync(process.execPath, ["scripts/evaluate.js", bad], {
              stdio: "pipe",
            }),
          /Replay mismatch/,
        );
      } else {
        assert.equal(data.trim().split("\n").length, 3601);
        const { predictionsCsv } = await import("../web/evaluate.js");
        assert.equal(
          data,
          predictionsCsv(
            JSON.parse(fs.readFileSync(path.join(dir, "run.json"))),
          ),
        );
      }
    }
    await p.keyboard.press("Escape");
    console.log(
      "Both download formats verified and browser JSON replayed in Node",
    );
    await p.click('[data-model="local"] button');
    await p.click("[value=random]");
    assert.match(await p.innerText("#mapMeta"), /Local regression · Random/);
    await p.click("[value=fold]");
    assert.match(await p.innerText("#legend"), /4/);
    await p.click('[data-site="72712014607"]');
    assert.equal(await p.inputValue("#site"), "72712014607");
    await p.click("#plus");
    await p.click("#reset");
    await p.fill("#buffer", "200");
    await p.click("#run");
    await wait();
    assert.match(await p.innerText("#status"), /Previous results retained/);
    assert.equal(await p.locator("#map g").count(), 75);
    await p.fill("#buffer", "0");
    await p.selectOption("#count", "8");
    await p.click("#run");
    await wait();
    assert.equal(await p.locator("#folds tbody tr").count(), 8);
    await p.click("#import");
    await input(csv.replace("72.9", "NaN"));
    await p.click("#upload button");
    await p.waitForSelector("#warning:not(:empty)");
    assert.match(await p.innerText("#warning"), /Line 2/);
    await input(csv.trim().split("\n").slice(0, 46).join("\n"));
    await p.click("#upload button");
    await wait();
    await p.waitForSelector('#title:text("Imported")');
    await p.reload();
    await wait();
    assert.equal(await p.locator("#map g").count(), 45);
    assert.match(await p.innerText("#summary"), /0 km buffer/);
    await p.click("#restore");
    await wait();
    assert.equal(await p.locator("#map g").count(), 75);
    console.log(
      "Map, split, model, buffer, failed runs, malformed import, valid import, reload and restore passed",
    );
    for (const width of [1360, 920, 768, 390, 320]) {
      await p.setViewportSize({ width, height: 850 });
      await p.waitForTimeout(120);
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        "Horizontal overflow at " + width,
      );
      if (process.env.SCREENSHOTS)
        await p.screenshot({
          path: path.join(
            process.env.SCREENSHOTS,
            "fieldcheck-" + width + ".png",
          ),
          fullPage: true,
        });
    }
    assert.deepEqual(errors, []);
    console.log(
      "Five viewport sizes passed without browser errors or remote requests",
    );
  } finally {
    await browser?.close();
    server.kill();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
