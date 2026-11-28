CREATE TABLE rechnungen (
    rechnung TEXT PRIMARY KEY NOT NULL,
    kunde TEXT NOT NULL,
    cent INTEGER NOT NULL CHECK (cent > 0)
);
CREATE TABLE zahlungen (
    zahlung TEXT PRIMARY KEY NOT NULL,
    kunde TEXT NOT NULL,
    cent INTEGER NOT NULL CHECK (cent > 0),
    referenz TEXT
);
CREATE INDEX rechnungen_kunde_betrag ON rechnungen (kunde, cent);
CREATE INDEX zahlungen_referenz ON zahlungen (referenz);
CREATE INDEX zahlungen_kunde_betrag ON zahlungen (kunde, cent);

CREATE VIEW bericht AS
WITH referenzen AS (
    SELECT referenz, COUNT(*) AS anzahl FROM zahlungen
    WHERE referenz IS NOT NULL GROUP BY referenz
), rechnungsgruppen AS (
    SELECT r.kunde, r.cent, COUNT(*) AS gesamt,
           COUNT(*) FILTER (WHERE v.referenz IS NULL) AS frei,
           MIN(r.rechnung) FILTER (WHERE v.referenz IS NULL) AS kandidat
    FROM rechnungen r LEFT JOIN referenzen v ON v.referenz = r.rechnung
    GROUP BY r.kunde, r.cent
), zahlungsgruppen AS (
    SELECT kunde, cent, COUNT(*) AS anzahl FROM zahlungen
    WHERE referenz IS NULL GROUP BY kunde, cent
), entscheidungen AS (
    SELECT z.*, g.kandidat,
           CASE
               WHEN z.referenz IS NOT NULL THEN
                   CASE
                       WHEN r.rechnung IS NULL THEN 'unbekannt'
                       WHEN v.anzahl > 1 THEN 'mehrfach'
                       WHEN z.kunde <> r.kunde THEN 'kunde'
                       WHEN z.cent <> r.cent THEN 'betrag'
                       ELSE 'referenz'
                   END
               WHEN g.gesamt IS NULL THEN 'fehlt'
               WHEN g.frei = 0 THEN 'reserviert'
               WHEN g.frei > 1 THEN 'mehrere_rechnungen'
               WHEN p.anzahl > 1 THEN 'mehrere_zahlungen'
               ELSE 'eindeutig'
           END AS regel
    FROM zahlungen z
    LEFT JOIN rechnungen r ON r.rechnung = z.referenz
    LEFT JOIN referenzen v ON v.referenz = z.referenz
    LEFT JOIN rechnungsgruppen g ON g.kunde = z.kunde AND g.cent = z.cent
    LEFT JOIN zahlungsgruppen p ON p.kunde = z.kunde AND p.cent = z.cent
), regeln(regel, status, grund) AS (
    VALUES
        ('referenz', 'Zugeordnet', 'Referenz, Kunde und Betrag stimmen überein.'),
        ('eindeutig', 'Zugeordnet', 'Genau eine freie Rechnung und eine Zahlung für diesen Kunden und Betrag.'),
        ('unbekannt', 'Prüfen', 'Die angegebene Rechnungsnummer ist unbekannt.'),
        ('mehrfach', 'Prüfen', 'Mehrere Zahlungen nennen dieselbe Rechnung.'),
        ('kunde', 'Prüfen', 'Die Kundennummer weicht von der referenzierten Rechnung ab.'),
        ('betrag', 'Prüfen', 'Der Betrag weicht von der referenzierten Rechnung ab.'),
        ('reserviert', 'Prüfen', 'Jede passende Rechnung ist bereits in einer Zahlung als Referenz angegeben.'),
        ('mehrere_rechnungen', 'Prüfen', 'Mehrere freie Rechnungen haben denselben Kunden und Betrag.'),
        ('mehrere_zahlungen', 'Prüfen', 'Mehrere Zahlungen ohne Referenz passen zur selben Rechnung.'),
        ('fehlt', 'Ohne Treffer', 'Keine Rechnung mit diesem Kunden und Betrag gefunden.')
)
SELECT e.zahlung, e.kunde, printf('%d,%02d', e.cent / 100, e.cent % 100) AS betrag_eur,
       e.referenz,
       CASE e.regel WHEN 'referenz' THEN e.referenz WHEN 'eindeutig' THEN e.kandidat END AS rechnung,
       r.status, r.grund
FROM entscheidungen e JOIN regeln r ON r.regel = e.regel;
