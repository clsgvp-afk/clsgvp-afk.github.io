import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import initSqlJs from "./vendor/sql-wasm.js";
import { parseRows, reconcile, reportCsv } from "./daten.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const read = file => readFileSync(join(root, file), "utf8");
const schema = read("schema.sql");
const SQL = await initSqlJs({ wasmBinary: readFileSync(join(root, "vendor/sql-wasm.wasm")) });
const input = kind => parseRows(read("beispiele/" + kind + ".csv"), kind);

test("WebAssembly and the Python CLI produce the identical UTF-8 CSV report", () => {
  const result = reconcile(SQL, schema, input("rechnungen"), input("zahlungen"));
  assert.equal(result.unassigned.length, 4);
  const cli = spawnSync(process.env.PYTHON || "python", [
    "-B", "abgleich.py", "beispiele/rechnungen.csv", "beispiele/zahlungen.csv",
  ], { cwd: root, encoding: "utf8" });
  assert.ifError(cli.error);
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(reportCsv(result.report), cli.stdout);
});

test("browser import accepts BOM, spreadsheet quotes, CRLF, blank lines and decimal cents", () => {
  const data = '\uFEFF"zahlung";"kunde";"betrag_eur";"referenz"\r\n\r\n"z-1";k;0,01;\r\n';
  assert.deepEqual(parseRows(data, "zahlungen"), [["Z-1", "K", 1, null]]);
});

test("invalid references, duplicate identifiers and broken CSV cannot replace a report", () => {
  for (const body of ['Z;K;100;R!\n', 'Z;K;1;\nz;K;2;', 'Z;K;"1;']) {
    assert.throws(() => parseRows("zahlung;kunde;betrag_eur;referenz\n" + body, "zahlungen"));
  }
});

test("a header-only batch returns an exportable empty report", () => {
  const result = reconcile(SQL, schema, [], []);
  assert.equal(result.report.length, 0);
  assert.equal(reportCsv(result.report), "zahlung;kunde;betrag_eur;referenz;rechnung;status;grund\n");
});

test("ZE-103 stays unassigned, ZE-104 flags a precise amount mismatch", () => {
  const { report } = reconcile(SQL, schema, input("rechnungen"), input("zahlungen"));
  const lookup = id => report.find(row => row.zahlung === id);
  const a = lookup("ZE-103");
  assert.deepEqual([a.status, a.rechnung, a.betrag_eur], ["Prüfen", null, "720,00"]);
  assert.match(a.grund, /Mehrere freie Rechnungen/);
  const b = lookup("ZE-104");
  assert.deepEqual([b.status, b.rechnung, b.betrag_eur], ["Prüfen", null, "930,00"]);
  assert.match(b.grund, /Betrag weicht/);
  assert.throws(() => parseRows("rechnung;kunde;betrag_eur\nR;K;24,001", "rechnungen"), /Eurobetrag/);
});

test("saved example references the original CSV records with correct line numbers", () => {
  const html = read("index.html");
  const refs = [...html.matchAll(/<li><span>(\w+\.csv) · Zeile (\d+)<\/span><code>([^<]+)<\/code><\/li>/g)];
  assert.equal(refs.length, 3);
  for (const [, file, number, line] of refs) {
    assert.equal(read("beispiele/" + file).split(/\r?\n/)[Number(number) - 1], line);
  }
});

test("evidence retains original line positions, quoting and case after normalization", () => {
  const sources = new Map();
  const csv = 'rechnung;kunde;betrag_eur\r\n\r\n"re-1";kd;720,00\r\n';
  assert.deepEqual(parseRows(csv, "rechnungen", sources), [["RE-1", "KD", 72000]]);
  assert.deepEqual(sources.get("RE-1"), { firstLine: 3, line: 3, raw: '"re-1";kd;720,00' });
});
