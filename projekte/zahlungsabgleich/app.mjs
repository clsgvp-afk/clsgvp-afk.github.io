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

async function inputRows(kind, useFiles) {
  const file = useFiles ? byId("import-form").elements[kind].files[0] : null;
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
    return parseRows(text, kind);
  } catch (error) {
    throw new Error((file?.name || kind + ".csv") + ": " + error.message);
  }
}

function invoiceDetails(entry) {
  const details = element("details", null, "evidence");
  details.append(element("summary", "Rechnungen einsehen"));
  details.addEventListener("toggle", () => {
    if (!details.open || details.childElementCount > 1) return;
    const paid = Number(entry.betrag_eur.replace(",", ""));
    const related = current.invoices.filter(([id, customer, amount]) =>
      entry.referenz ? id === entry.referenz : customer === entry.kunde && amount === paid);
    if (!related.length) {
      details.append(element("p", "Die Referenz ist im Rechnungsimport nicht enthalten."));
      return;
    }
    const list = element("ul");
    for (const [id, customer, amount] of related) {
      list.append(element("li", id + " · " + customer + " · " + euro.format(amount / 100)));
    }
    details.append(list);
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

async function loadData(useFiles) {
  if (busy) return;
  busy = true;
  const firstLoad = !current;
  const message = byId("import-message");
  byId("restore").disabled = byId("submit-import").disabled = true;
  message.textContent = "";
  try {
    const [[SQL, schema], invoices, payments] = await Promise.all([
      getRuntime(), inputRows("rechnungen", useFiles), inputRows("zahlungen", useFiles),
    ]);
    current = reconcile(SQL, schema, invoices, payments);
    filter = useFiles ? "Alle" : initialFilter;
    limit = pageSize;
    byId("dataset").textContent = useFiles ? "Eigene CSV-Dateien" : "Demodaten";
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
    if (firstLoad && location.hash === "#ergebnisse") byId("ergebnisse").scrollIntoView({ behavior: "instant" });
    if (useFiles) {
      const link = element("a", "Ergebnis ansehen");
      link.href = "#results-title";
      message.replaceChildren("Abgleich abgeschlossen. ", link);
    }
    else {
      byId("import-form").reset();
      if (byId("import").open) message.textContent = "Beispieldaten geladen.";
    }
  } catch (error) {
    if (!current) byId("notice").textContent = "Abgleich konnte nicht geladen werden. Unter „Eigene CSV-Dateien ausprobieren“ kannst du es erneut versuchen.";
    message.textContent = error.message;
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
