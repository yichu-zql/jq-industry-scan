// Build the exact primary price bands used by the unfiltered competition view.
// The brand ranking comes from the brand table. Only its price annotations come
// from the item-derived cubes. Every price band (including missing ASP) counts.
import fs from "node:fs";
import path from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { isKnown } from "../lib/metrics.js";
import { selectedPeriod } from "../lib/time-range.js";

const data = fileURLToPath(new URL("../data/", import.meta.url));
const read = (file) => JSON.parse(gunzipSync(fs.readFileSync(path.join(data, file))));
const file = path.join(data, "manifest.json");
const m = JSON.parse(fs.readFileSync(file));
const cubes = m.competitionCubes;
assert.equal(cubes.sourceVersion, m.version);
const masks = [1, 2, 3, 4, 5, 6, 7];
const modes = ["month", "ytd", "mat"];
const dest = "files/primary-bands";
fs.mkdirSync(path.join(data, dest), { recursive: true });
const paths = {};

function plan(scope) {
  const leaders = read(m.leaders[scope]);
  const results = {}, byBrand = new Map();
  for (const mode of modes) {
    const { start } = selectedPeriod({ mode, end: m.last }, m.first);
    for (const mask of masks) {
      const key = mask + "|" + mode;
      const summary = leaders[key];
      assert.equal(summary.monthly.at(-1).month, m.last);
      const bands = results[key] = Object.create(null);
      for (const { name } of summary.cur.filter((r) => isKnown(r.name))) {
        if (!byBrand.has(name)) byBrand.set(name, []);
        byBrand.get(name).push({ start, mask, amounts: new Map(), bands });
      }
    }
  }
  return { results, byBrand };
}

function add(target, name, month, platform, band, gmv) {
  const queries = target.byBrand.get(name);
  if (!queries) return;
  for (const { mask, start, amounts } of queries) {
    if (month >= start && (mask & (1 << platform)))
      amounts.set(band, (amounts.get(band) || 0) + (gmv ?? 0));
  }
}

function save(scope, target) {
  for (const [name, queries] of target.byBrand) {
    for (const { amounts, bands } of queries) {
      // Same tie break as summarizeCompetition. Absent brands stay absent.
      if (amounts.size) bands[name] = [...amounts].sort(
        ([a, x], [b, y]) => y - x || a - b,
      )[0][0];
    }
  }
  const buf = gzipSync(JSON.stringify(target.results));
  const hash = createHash("sha256").update(buf).digest("hex").slice(0, 16);
  const rel = dest + "/" + hash + ".json.gz";
  fs.writeFileSync(path.join(data, rel), buf);
  paths[scope] = rel;
  console.log(scope, buf.length, "bytes");
}

const all = plan("scope_all");
const first = selectedPeriod({ mode: "mat", end: m.last }, m.first).start;
const covered = new Set();
for (const [scope, files] of Object.entries(cubes.scopes)) {
  const group = plan(scope);
  for (const id of m.scopes[scope].ids) {
    assert.ok(!covered.has(id));
    covered.add(id);
  }
  for (const rel of Object.values(files)) {
    const { rows, labels } = read(rel);
    for (const [month, platform, id, band, gmv] of rows) {
      if (month < first || month > m.last) continue;
      add(group, labels[id], month, platform, band, gmv);
      add(all, labels[id], month, platform, band, gmv);
    }
  }
  save(scope, group);
}
assert.deepEqual(covered, new Set(m.scopes.scope_all.ids));
save("scope_all", all);
m.primaryBands = { sourceVersion: m.version, last: m.last, paths };
fs.writeFileSync(file + ".pending", JSON.stringify(m));
fs.renameSync(file + ".pending", file);
