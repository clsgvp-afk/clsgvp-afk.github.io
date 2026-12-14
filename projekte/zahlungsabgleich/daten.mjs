const columns = {
  rechnungen: ["rechnung", "kunde", "betrag_eur"],
  zahlungen: ["zahlung", "kunde", "betrag_eur", "referenz"],
};
export const reportColumns = ["zahlung", "kunde", "betrag_eur", "referenz", "rechnung", "status", "grund"];
export const maxBytes = 512 * 1024;
const maxRows = 2000;

function* records(text) {
  let source = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (source && !source.endsWith("\n")) source += "\n";
  let line = 1, start = 0, firstLine = 1;
  let fields = [], field = "";
  let quoted = false, closedQuote = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
        closedQuote = true;
      } else {
        field += c;
        if (c === "\n") line++;
      }
    } else if (c === ";") {
      fields.push(field);
      field = "";
      closedQuote = false;
    } else if (c === "\n") {
      if (fields.length || field || closedQuote) fields.push(field);
      yield { fields, line, firstLine, raw: source.slice(start, i) };
      start = i + 1;
      firstLine = line + 1;
      line++;
      fields = [];
      field = "";
      closedQuote = false;
    } else if (c === '"' && !field && !closedQuote) {
      quoted = true;
    } else {
      if (closedQuote || c === '"') throw new Error("Zeile " + line + ": Ungültige Anführungszeichen.");
      field += c;
    }
  }
  if (quoted) throw new Error("Unvollständiges Feld in Anführungszeichen.");
}

function identifier(value) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,39}$/.test(value)) {
    throw new Error("Ungültige Kennung (1–40 Zeichen, z. B. RE-26041).");
  }
  return value.toUpperCase();
}

function cents(value) {
  const parts = /^([0-9]{1,8})(?:[.,]([0-9]{1,2}))?$/.exec(value);
  if (!parts) throw new Error("Ungültiger Eurobetrag, erwartet z. B. 1240,50.");
  const total = Number(parts[1]) * 100 + Number((parts[2] || "").padEnd(2, "0"));
  if (!total) throw new Error("Der Betrag muss positiv sein.");
  return total;
}

export function parseRows(text, kind, sources) {
  const expected = columns[kind];
  const input = records(text);
  const header = input.next().value?.fields;
  if (!header || header.length !== expected.length || header.some((v, i) => v !== expected[i])) {
    throw new Error("Erwartete Kopfzeile: " + expected.join(";"));
  }
  const seen = new Set(), rows = [];
  for (const { fields, line, firstLine, raw } of input) {
    if (!fields.length) continue;
    try {
      if (fields.length !== expected.length) throw new Error(expected.length + " Felder erwartet.");
      if (rows.length >= maxRows) throw new Error("Maximal 2000 Datensätze pro Datei.");
      const [rawId, rawCustomer, rawAmount, reference] = fields.map(v => v.trim());
      const id = identifier(rawId);
      if (seen.has(id)) throw new Error("Doppelte Kennung: " + id + ".");
      seen.add(id);
      const row = [id, identifier(rawCustomer), cents(rawAmount)];
      if (kind === "zahlungen") row.push(reference ? identifier(reference) : null);
      sources?.set(id, { firstLine, line, raw });
      rows.push(row);
    } catch (error) {
      throw new Error("Zeile " + line + ": " + error.message);
    }
  }
  return rows;
}

function insert(db, sql, rows) {
  const statement = db.prepare(sql);
  try {
    for (const row of rows) statement.run(row);
  } finally {
    statement.free();
  }
}

export function reconcile(SQL, schema, invoices, payments) {
  const db = new SQL.Database();
  try {
    db.exec(schema);
    db.run("BEGIN");
    insert(db, "INSERT INTO rechnungen VALUES (?, ?, ?)", invoices);
    insert(db, "INSERT INTO zahlungen VALUES (?, ?, ?, ?)", payments);
    db.run("COMMIT");
    const report = [];
    db.each("SELECT * FROM bericht ORDER BY zahlung", row => report.push(row));
    const assigned = new Set(report.map(row => row.rechnung));
    return { report, unassigned: invoices.filter(([id]) => !assigned.has(id)), invoices };
  } finally {
    db.close();
  }
}

export function reportCsv(report) {
  const quote = value => {
    const text = String(value ?? "");
    return /[;"\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  };
  const lines = report.map(row => reportColumns.map(col => quote(row[col])).join(";"));
  return [reportColumns.join(";"), ...lines, ""].join("\n");
}
