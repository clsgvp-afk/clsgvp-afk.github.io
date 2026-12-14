import collections
import csv
import io
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

from abgleich import HEADERS, ROOT, cents, read_rows, write_report


def report(invoices, payments):
    stream = io.StringIO()
    write_report(invoices, payments, stream)
    return list(csv.DictReader(io.StringIO(stream.getvalue()), delimiter=";"))


class MatchingTests(unittest.TestCase):
    def test_download_contains_both_current_example_files(self):
        with ZipFile(ROOT / "beispiele/beispieldaten.zip") as archive:
            self.assertCountEqual(archive.namelist(), ["rechnungen.csv", "zahlungen.csv"])
            for name in archive.namelist():
                stored = archive.read(name).decode("utf-8").splitlines()
                self.assertEqual(stored, (ROOT / "beispiele" / name).read_text(encoding="utf-8").splitlines())

    def test_examples_account_for_every_payment_and_match_each_invoice_once(self):
        invoices = read_rows(ROOT / "beispiele/rechnungen.csv", "rechnungen")
        payments = read_rows(ROOT / "beispiele/zahlungen.csv", "zahlungen")
        rows = report(invoices, payments)
        self.assertEqual(len(rows), len(payments))
        self.assertEqual(collections.Counter(row["status"] for row in rows),
                         {"Zugeordnet": 4, "Prüfen": 2, "Ohne Treffer": 1})
        assigned = [row["rechnung"] for row in rows if row["rechnung"]]
        self.assertEqual(len(set(assigned)), len(assigned))
        self.assertEqual(rows, report(list(reversed(invoices)), list(reversed(payments))))

    def test_reference_has_priority_then_remaining_pair_matches(self):
        rows = report([("R1", "A", 99), ("R2", "A", 99)],
                      [("P1", "A", 99, None), ("P2", "A", 99, "R1")])
        self.assertEqual([r["rechnung"] for r in rows], ["R2", "R1"])

    def test_single_invoice_cannot_be_claimed_twice_without_reference(self):
        rows = report([("R", "A", 100)], [("P1", "A", 100, None), ("P2", "A", 100, None)])
        self.assertTrue(all(r["status"] == "Prüfen" and not r["rechnung"] for r in rows))

    def test_duplicate_references_block_all_claims_even_with_different_amounts(self):
        rows = report([("R", "A", 100)],
                      [("P1", "A", 100, "R"), ("P2", "A", 40, "R"), ("P3", "A", 100, None)])
        self.assertEqual([r["status"] for r in rows], ["Prüfen"] * 3)
        self.assertTrue(all(not r["rechnung"] for r in rows))

    def test_wrong_or_unknown_reference_never_falls_back(self):
        invoices = [("R1", "A", 100), ("R2", "B", 100), ("R3", "A", 200)]
        for ref in ["R2", "R3", "UNKNOWN"]:
            with self.subTest(ref=ref):
                row, = report(invoices, [("P", "A", 100, ref)])
                self.assertEqual((row["status"], row["rechnung"]), ("Prüfen", ""))

    def test_empty_payments_still_produce_csv_header(self):
        stream = io.StringIO()
        write_report([], [], stream)
        self.assertEqual(stream.getvalue(), "zahlung;kunde;betrag_eur;referenz;rechnung;status;grund\n")


class InputTests(unittest.TestCase):
    def parse(self, content, kind="rechnungen"):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "daten.csv"
            path.write_bytes(content)
            return read_rows(path, kind)

    def test_excel_style_quotes_bom_crlf_and_normalized_identifiers(self):
        self.assertEqual(self.parse('\ufeffrechnung;kunde;betrag_eur\r\n"r-01";"kd.4";"123,4"\r\n'.encode()),
                         [["R-01", "KD.4", 12340]])

    def test_invalid_amounts_are_rejected_without_rounding(self):
        for value in ["0", "-1,00", "1,123", "1.234,50", "1e3", "NaN", "", "100000000"]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                cents(value)
        self.assertEqual(cents("0.01"), 1)
        self.assertEqual(cents("99999999.99"), 9_999_999_999)

    def test_malformed_and_duplicate_rows_have_file_context(self):
        for body in ["R;A;1\nr;B;2", "R;A", ";A;1", "R;A;abc", 'R;A;"1']:
            with self.subTest(body=body), self.assertRaisesRegex(ValueError, "daten.csv"):
                self.parse((";".join(HEADERS["rechnungen"]) + "\n" + body).encode())

    def test_file_limits_encoding_and_header(self):
        for payload in [b"x" * (512 * 1024 + 1), b"\xff\xfe", b"other;header",
                        ("rechnung;kunde;betrag_eur\n" + "".join(f"R{i};A;1\n" for i in range(2001))).encode()]:
            with self.assertRaises(ValueError):
                self.parse(payload)


if __name__ == "__main__":
    unittest.main()
