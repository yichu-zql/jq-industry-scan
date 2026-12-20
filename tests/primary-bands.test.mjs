import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { gunzipSync } from "node:zlib";
import { isKnown } from "../lib/metrics.js";
import { selectedPeriod } from "../lib/time-range.js";

const m = JSON.parse(fs.readFileSync("data/manifest.json"));
const read = (p) => JSON.parse(gunzipSync(fs.readFileSync("data/" + p)));

test("primary price bands match item aggregates for all latest periods and platform combinations", () => {
  const [scope, group] = Object.entries(m.scopes).find(([, s]) => s.name === "个护仪器");
  const leaders = read(m.leaders[scope]);
  const fast = read(m.primaryBands.paths[scope]);
  const records = [];
  for (const id of group.ids) {
    if (!m.files.brandprice[id]) continue;
    const { rows, labels } = read(m.files.brandprice[id]);
    for (const [ym, p, name, b, g] of rows) {
      if (ym >= selectedPeriod({ end: m.last, mode: "mat" }, m.first).start && ym <= m.last)
        records.push([ym, p, labels[name], b, g]);
    }
  }
  for (const mode of ["month", "ytd", "mat"]) {
    const { start } = selectedPeriod({ end: m.last, mode }, m.first);
    for (let mask = 1; mask < 8; mask++) {
      const key = mask + "|" + mode, totals = new Map();
      const names = new Set(leaders[key].cur.map((r) => r.name).filter(isKnown));
      for (const [ym, p, name, b, g] of records) {
        if (ym < start || !(mask & (1 << p)) || !names.has(name)) continue;
        if (!totals.has(name)) totals.set(name, new Map());
        const amounts = totals.get(name);
        amounts.set(b, (amounts.get(b) || 0) + (g ?? 0));
      }
      const expected = Object.fromEntries([...totals].map(([name, amounts]) => [
        name, [...amounts].sort(([a,x], [b,y]) => y - x || a - b)[0][0],
      ]));
      assert.ok(Object.keys(expected).length > 0);
      assert.deepEqual(fast[key], expected, key);
    }
  }
});
