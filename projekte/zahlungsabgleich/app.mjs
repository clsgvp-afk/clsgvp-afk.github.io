import { maxBytes, parseRows, reconcile, reportCsv } from "./daten.mjs";

const byId = id => document.getElementById(id);
const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const pageSize = 20;
const initialFilter = new URLSearchParams(location.search).get("ansicht") === "pruefen" ? "Prüfen" : "Alle";
let filter = initialFilter;
let limit = pageSize;
let current;
let busy = false;
let runtime;

function element(tag, text, className) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (className) el.className = className;
  return el;
}

async function resource(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error("Datei konnte nicht geladen werden: " + path);
  return response.text();
}

function getRuntime() {
  if (!runtime) {
    runtime = Promise.all([
      window.initSqlJs({ locateFile: file => new URL("./vendor/" + file, import.meta.url).href }),
      resource("./schema.sql"),
    ]).catch(error => {
      runtime = undefined;
      throw error;
    });
  }
  return runtime;
}

async function inputRows(kind, useFiles, sources, file) {
  try {
    if (useFiles && !file) throw new Error("Bitte eine CSV-Datei wählen.");
    if (file && file.size > maxBytes) throw new Error("Maximal 512 KiB pro Datei.");
    let text;
    if (file) {
      const bytes = await file.arrayBuffer();
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        throw new Error("UTF-8 erwartet.");
      }
    } else {
      text = await resource("./beispiele/" + kind + ".csv");
    }
    sources[kind] = new Map();
    return parseRows(text, kind, sources[kind]);
  } catch (error) {
    throw new Error((file?.name || kind + ".csv") + ": " + error.message);
  }
}

function sourceLine(kind, id) {
  const { firstLine, line, raw } = current.sources[kind].get(id);
  const position = firstLine === line ? "Zeile " + line : "Zeilen " + firstLine + "–" + line;
  const item = element("li");
  item.append(element("span", current.names[kind] + " · " + position), element("code", raw));
  return item;
}

function invoiceDetails(entry) {
  const details = element("details", null, "evidence");
  details.append(element("summary", "CSV-Zeilen anzeigen"));
  details.addEventListener("toggle", () => {
    if (!details.isConnected || !details.open || details.childElementCount > 1) return;
    const records = element("ul", null, "records");
    records.append(sourceLine("zahlungen", entry.zahlung));
    details.append(records);
    const paid = Number(entry.betrag_eur.replace(",", ""));
    const related = current.invoices.filter(([id, customer, amount]) =>
      entry.referenz ? id === entry.referenz : customer === entry.kunde && amount === paid);
    if (!related.length) {
      details.append(element("p", "Die Referenz ist im Rechnungsimport nicht enthalten."));
      return;
    }
    for (const [id] of related) {
      const row = sourceLine("rechnungen", id);
      if (!entry.referenz && current.reserved.has(id)) row.append(element("span", "Bereits referenziert"));
      records.append(row);
    }
    if (entry.referenz && paid !== related[0][2]) {
      details.append(element("p", "Differenz (Zahlung − Rechnung) " + euro.format((paid - related[0][2]) / 100)));
    }
  });
  return details;
}

function paymentRow(entry) {
  const row = element("tr");
  const id = element("td");
  id.append(element("span", entry.zahlung, "cell-id"), element("span", entry.kunde, "subline"));
  const amount = euro.format(Number(entry.betrag_eur.replace(",", ".")));
  const invoice = element("td");
  invoice.append(element("span", entry.rechnung || "—", "cell-id"));
  if (!entry.rechnung && entry.referenz) invoice.append(element("span", "Ref. " + entry.referenz, "subline"));
  const result = element("td");
  const stateClass = { "Zugeordnet": "match", "Prüfen": "check", "Ohne Treffer": "missing" }[entry.status];
  result.append(element("span", entry.status, "state " + stateClass), element("span", entry.grund, "subline"));
  if (entry.status === "Prüfen") result.append(invoiceDetails(entry));
  row.append(id, element("td", amount, "amount"), invoice, result);
  return row;
}

function renderPayments() {
  const rows = current.report.filter(row => filter === "Alle" || row.status === filter);
  const shown = rows.slice(0, limit);
  byId("payments").replaceChildren(...shown.map(paymentRow));
  for (const button of document.querySelectorAll("[data-status]")) {
    button.setAttribute("aria-pressed", String(button.dataset.status === filter));
  }
  byId("visible-count").textContent = (shown.length < rows.length ? shown.length + " von " : "")
    + rows.length + (rows.length === 1 ? " Zahlung" : " Zahlungen");
  byId("more").hidden = shown.length === rows.length;
  byId("empty").hidden = rows.length > 0;
}

function renderInvoices() {
  const container = byId("open-invoices");
  if (!current.unassigned.length) {
    container.replaceChildren(element("p", "Alle Rechnungen sind zugeordnet."));
    return;
  }
  const list = element("ul", null, "open-list");
  for (const [invoice, customer, cents] of current.unassigned) {
    const item = element("li");
    item.append(element("span", invoice, "cell-id"), element("span", customer), element("span", euro.format(cents / 100), "amount"));
    list.append(item);
  }
  container.replaceChildren(list);
}

// Never mix uploaded records into the saved example.
function showExample(useFiles) {
  const panel = byId("example");
  panel.hidden = true;
  byId("quick-export").hidden = true;
  if (useFiles) return;
  const entry = current.report.find(row => row.zahlung === "ZE-103");
  if (!entry || entry.status !== "Prüfen" || entry.referenz || entry.rechnung) return;
  const cents = Number(entry.betrag_eur.replace(",", ""));
  const candidates = current.unassigned.filter(([, customer, amount]) =>
    customer === entry.kunde && amount === cents);
  if (candidates.length !== 2) return;
  const rows = [sourceLine("zahlungen", entry.zahlung),
    ...candidates.map(([id]) => sourceLine("rechnungen", id))];
  byId("kind").textContent = "Live im Browser · Synthetische Daten";
  byId("verdict").textContent = entry.status;
  byId("example-title").textContent = entry.zahlung + " · " + euro.format(cents / 100);
  byId("reason").textContent = "Die Referenz fehlt. Für " + entry.kunde + " sind zwei Rechnungen über je "
    + euro.format(cents / 100) + " offen. Keine davon lässt sich eindeutig zuordnen.";
  byId("source-lines").replaceChildren(...rows);
  byId("quick-export").textContent = "Alle " + current.report.length + " Zahlungen als CSV exportieren";
  byId("quick-export").hidden = panel.hidden = false;
}

async function loadData(useFiles) {
  if (busy) return;
  busy = true;
  const firstLoad = !current;
  const message = byId("import-message");
  byId("restore").disabled = byId("submit-import").disabled = true;
  message.textContent = "";
  try {
    const files = byId("import-form").elements;
    const picked = { rechnungen: files.rechnungen.files[0], zahlungen: files.zahlungen.files[0] };
    const sources = {};
    const [[SQL, schema], invoices, payments] = await Promise.all([
      getRuntime(), inputRows("rechnungen", useFiles, sources, useFiles ? picked.rechnungen : null),
      inputRows("zahlungen", useFiles, sources, useFiles ? picked.zahlungen : null),
    ]);
    const names = {};
    for (const kind of Object.keys(sources)) {
      names[kind] = useFiles ? picked[kind].name : kind + ".csv";
    }
    const reserved = new Set(payments.map(row => row[3]).filter(Boolean));
    current = { ...reconcile(SQL, schema, invoices, payments), names, sources, reserved };
    showExample(useFiles);
    filter = useFiles ? "Alle" : initialFilter;
    limit = pageSize;
    byId("dataset").textContent = useFiles ? "Eigene CSV-Dateien" : "Synthetische Beispieldaten";
    byId("notice").textContent = current.invoices.length + (current.invoices.length === 1 ? " Rechnung · " : " Rechnungen · ")
      + current.report.length + (current.report.length === 1 ? " Zahlungseingang" : " Zahlungseingänge");
    for (const [id, status] of [["matched", "Zugeordnet"], ["review", "Prüfen"], ["missing", "Ohne Treffer"]]) {
      byId(id).textContent = current.report.filter(row => row.status === status).length;
    }
    byId("open-count").textContent = "(" + current.unassigned.length + ")";
    renderPayments();
    byId("open-invoices").replaceChildren();
    if (document.querySelector(".outstanding").open) renderInvoices();
    byId("results").hidden = false;
    byId("export").disabled = false;
    if (firstLoad && ["#ergebnisse", "#technik", "#import"].includes(location.hash)) {
      byId(location.hash.slice(1)).scrollIntoView({ behavior: "instant" });
    }
    if (useFiles) {
      const link = element("a", "Ergebnis ansehen");
      link.href = "#results-title";
      message.replaceChildren("Abgleich abgeschlossen. ", link, " und bei Prüffällen die CSV-Zeilen öffnen.");
    }
    else {
      byId("import-form").reset();
      if (byId("import").open) message.textContent = "Beispieldaten geladen.";
    }
  } catch (error) {
    if (!current) byId("notice").textContent = "Der interaktive Abgleich ist nicht verfügbar. Oben steht das gespeicherte Beispiel.";
    message.textContent = error.message + (current ? " Der bisherige Bericht bleibt unverändert." : "");
    if (!current) byId("import").open = true;
  } finally {
    busy = false;
    byId("restore").disabled = byId("submit-import").disabled = false;
  }
}

for (const button of document.querySelectorAll("[data-status]")) {
  button.addEventListener("click", () => {
    filter = button.dataset.status;
    limit = pageSize;
    renderPayments();
  });
}
byId("more").addEventListener("click", () => { limit += pageSize; renderPayments(); });
document.querySelector(".outstanding").addEventListener("toggle", event => {
  if (event.currentTarget.open && current) renderInvoices();
});
byId("import-form").addEventListener("submit", event => { event.preventDefault(); loadData(true); });
byId("restore").addEventListener("click", () => loadData(false));
byId("own").addEventListener("click", () => {
  byId("import").open = true;
  byId("import").querySelector("summary").focus();
});
if (location.hash === "#import") byId("import").open = true;
byId("quick-export").addEventListener("click", () => byId("export").click());
byId("export").addEventListener("click", () => {
  const href = URL.createObjectURL(new Blob([reportCsv(current.report)], { type: "text/csv;charset=utf-8" }));
  const a = element("a");
  a.href = href;
  a.download = "zahlungsabgleich.csv";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
});
loadData(false);
