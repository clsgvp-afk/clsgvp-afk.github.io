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
