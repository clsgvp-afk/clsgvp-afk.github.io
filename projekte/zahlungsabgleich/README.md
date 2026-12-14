# Zahlungsabgleich

Ein Portfolio-Projekt von Oleksandr Lezhnov, mit KI-Unterstützung entwickelt. Das Werkzeug gleicht Rechnungen und Zahlungseingänge aus zwei CSV-Dateien ab. Jede Zahlung bekommt einen Status, eine Begründung und bei eindeutiger Zuordnung die Rechnungsnummer.

[Interaktive Demo](https://clsgvp-afk.github.io/projekte/zahlungsabgleich/) · [Die zwei Prüffälle im Beispiel](https://clsgvp-afk.github.io/projekte/zahlungsabgleich/?ansicht=pruefen#ergebnisse)

## Am Beispiel

Die acht fiktiven Rechnungen und sieben Zahlungen in [beispiele/](beispiele/) ergeben vier Treffer, zwei Prüffälle und einen Zahlungseingang ohne Treffer.

| Zahlung | Beobachtung | Ergebnis |
| --- | --- | --- |
| ZE-102 | Die Referenz fehlt. Für KD-207 gibt es genau eine Zahlung und eine freie Rechnung über 480,00 €. | Zugeordnet zu RE-26042 |
| ZE-103 | Zwei freie Rechnungen desselben Kunden weisen jeweils 720,00 € aus. | Prüfen |
| ZE-104 | Die Zahlung nennt RE-26045. Auf 960,00 € Rechnungsbetrag kommen 930,00 € Zahlung. | Prüfen |

## Ausführen

Im Projektverzeichnis mit Python 3.9+ und SQLite 3.30+:

```sh
python abgleich.py beispiele/rechnungen.csv beispiele/zahlungen.csv
python -m unittest -v test_abgleich
```

Die CLI schreibt ihren CSV-Bericht nach stdout. Fehlerhafte Eingaben führen zu einer Meldung auf stderr und Exitcode 2. Eine Datei mit gültiger Kopfzeile und null Datensätzen ist zulässig.

Für die Webansicht aus dem Stammverzeichnis dieses Repositorys `python -m http.server 8000` starten und `http://localhost:8000/projekte/zahlungsabgleich/` öffnen. Der Browser lädt SQLite und das Beispiel von derselben Website. Eigene Dateien werden im Arbeitsspeicher verarbeitet. Der CSV-Export enthält alle Zahlungen, auch bei aktivem Anzeigefilter.

Mit Node.js 22+ und Python im Suchpfad prüft `node --test test_browser.mjs` unter anderem den bytegleichen Bericht der beiden Laufzeiten. Über `PYTHON` lässt sich für diesen Test der Pfad zum Python-Interpreter festlegen.

## Eingabe und Regeln

- Beide Dateien verwenden UTF-8 und Semikolon als Trennzeichen. Die Reihenfolge der Spalten entspricht den Beispieldateien. Kennungen dürfen 1–40 ASCII-Zeichen enthalten und werden in Großbuchstaben vereinheitlicht.
- Zulässig sind positive Eurobeträge mit bis zu acht Vorkommastellen und bis zu zwei Nachkommastellen. Komma und Punkt sind als Dezimalzeichen zulässig. Alle Vergleiche verwenden ganze Cent.
- Eine explizite Referenz reserviert die Rechnung. Eine automatische Zuordnung verlangt eine einzelne Referenz, denselben Kunden und denselben Betrag.
- Ohne Referenz müssen Kunde und Betrag auf beiden Seiten genau ein freies Paar ergeben. Konflikte, Teilzahlungen und unbekannte Referenzen bleiben als eigene Ergebnisse sichtbar. Freitext-Verwendungszwecke und Sammelzahlungen liegen außerhalb des Eingabeformats.

## Aufbau

| Datei | Aufgabe |
| --- | --- |
| [schema.sql](schema.sql) | Tabellen, Indizes und gemeinsame Entscheidungslogik als SQLite-View |
| [abgleich.py](abgleich.py) | CSV-Validierung, lokale In-Memory-Datenbank und Bericht auf stdout |
| [daten.mjs](daten.mjs) | CSV-Import, Anbindung der WebAssembly-Datenbank und Export |
| [app.mjs](app.mjs) | Filter, Fallbegründungen, offene Rechnungen und Dateiauswahl |
| [test_abgleich.py](test_abgleich.py) und [test_browser.mjs](test_browser.mjs) | Mehrdeutigkeiten, Referenzvorrang, Reihenfolge, Eingabegrenzen und Laufzeitvergleich |

Die Browser-Laufzeit ist [sql.js 1.17.0](https://www.npmjs.com/package/sql.js/v/1.17.0). Die unveränderten Distributionsdateien und die zugehörigen Lizenzhinweise liegen in [vendor/](vendor/).

## Einen Prüffall bis zum Export verfolgen

1. [Beispiel ausprobieren](https://clsgvp-afk.github.io/projekte/zahlungsabgleich/?ansicht=pruefen#ergebnisse). ZE-103 hat keine Referenz. In Zeile 4 und 5 der Rechnungen stehen zwei freie Belege für KD-318 über jeweils 720,00 €.
2. Der Abgleich lässt die Zuordnung offen. Unter „CSV-Zeilen anzeigen“ lassen sich auch bei eigenen Dateien die betreffenden Datensätze mit Zeilennummern vergleichen.
3. Den Bericht als CSV exportieren. Der Export enthält alle sieben Beispielzahlungen, auch wenn nur Prüffälle eingeblendet sind. Bei einem ungültigen Import bleibt der letzte gültige Bericht erhalten.

Die Daten im Download sind synthetisch. „Gespeichertes Beispiel“ ist ohne JavaScript oder bei Ladeproblemen sichtbar. Erst „Live im Browser“ bedeutet, dass SQLite den Fall neu berechnet hat. Die Anwendung lädt die Laufzeit, SQL und Beispieldaten von der eigenen Website. Die Dateiimporte werden weder hochgeladen noch dauerhaft gespeichert.

Der Workflow „Zahlungsabgleich“ ist für Python- und Node-Tests bei Änderungen in diesem Ordner konfiguriert. Der Node-Test vergleicht den vollständigen CSV-Bericht der WebAssembly-Laufzeit mit der Python-CLI. Eine Prüfung der Bedienoberfläche ist davon getrennt.
