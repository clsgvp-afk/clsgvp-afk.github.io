"""Reconcile invoice and payment CSV files using the browser demo's SQLite rules."""

import argparse
import csv
import io
from pathlib import Path
import re
import sqlite3
import sys


ROOT = Path(__file__).resolve().parent
HEADERS = {
    "rechnungen": ("rechnung", "kunde", "betrag_eur"),
    "zahlungen": ("zahlung", "kunde", "betrag_eur", "referenz"),
}
MAX_BYTES = 512 * 1024
MAX_ROWS = 2000
ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._/-]{0,39}")
AMOUNT = re.compile(r"([0-9]{1,8})(?:[.,]([0-9]{1,2}))?")


def identifier(value):
    if not ID.fullmatch(value):
        raise ValueError("Ungültige Kennung (1–40 Zeichen, z. B. RE-26041).")
    return value.upper()


def cents(value):
    parts = AMOUNT.fullmatch(value)
    if not parts:
        raise ValueError("Ungültiger Eurobetrag, erwartet z. B. 1240,50.")
    total = int(parts[1]) * 100 + int((parts[2] or "").ljust(2, "0"))
    if total == 0:
        raise ValueError("Der Betrag muss positiv sein.")
    return total


def read_rows(path, kind):
    with path.open("rb") as source:
        raw = source.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError(f"{path.name}: maximal 512 KiB pro Datei.")
    try:
        decoded = raw.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise ValueError(f"{path.name}: UTF-8 erwartet.") from error
    reader = csv.reader(io.StringIO(decoded, newline=""), delimiter=";", strict=True)
    columns = HEADERS[kind]
    rows = []
    seen = set()
    try:
        if next(reader, None) != list(columns):
            raise ValueError("Erwartete Kopfzeile: " + ";".join(columns))
        for fields in reader:
            if not fields:
                continue
            if len(fields) != len(columns):
                raise ValueError(f"{len(columns)} Felder erwartet.")
            if len(rows) >= MAX_ROWS:
                raise ValueError(f"Maximal {MAX_ROWS} Datensätze pro Datei.")
            fields = [field.strip() for field in fields]
            key = identifier(fields[0])
            if key in seen:
                raise ValueError(f"Doppelte Kennung: {key}.")
            seen.add(key)
            row = [key, identifier(fields[1]), cents(fields[2])]
            if kind == "zahlungen":
                row.append(identifier(fields[3]) if fields[3] else None)
            rows.append(row)
    except (ValueError, csv.Error) as error:
        raise ValueError(f"{path.name}, Zeile {max(1, reader.line_num)}: {error}") from error
    return rows


def write_report(invoices, payments, output):
    db = sqlite3.connect(":memory:")
    try:
        db.executescript((ROOT / "schema.sql").read_text(encoding="utf-8"))
        db.executemany("INSERT INTO rechnungen VALUES (?, ?, ?)", invoices)
        db.executemany("INSERT INTO zahlungen VALUES (?, ?, ?, ?)", payments)
        result = db.execute("SELECT * FROM bericht ORDER BY zahlung")
        writer = csv.writer(output, delimiter=";", lineterminator="\n")
        writer.writerow([column[0] for column in result.description])
        writer.writerows(result)
    finally:
        db.close()


def main():
    parser = argparse.ArgumentParser(description="Rechnungen und Zahlungen abgleichen. Ausgabe: UTF-8-CSV.")
    parser.add_argument("rechnungen", type=Path)
    parser.add_argument("zahlungen", type=Path)
    args = parser.parse_args()
    try:
        invoices = read_rows(args.rechnungen, "rechnungen")
        payments = read_rows(args.zahlungen, "zahlungen")
    except (OSError, ValueError) as error:
        parser.exit(2, f"{error}\n")
    sys.stdout.reconfigure(encoding="utf-8", newline="")
    write_report(invoices, payments, sys.stdout)


if __name__ == "__main__":
    main()
