# LagerPilot 1.0

Sprachgestützte Lagerverwaltung für die Getränkeabteilung. Einrichtung: [ANLEITUNG.md](ANLEITUNG.md)

## Architektur

React, TypeScript, Vite und Tailwind im Browser; Supabase (PostgreSQL) als Server.

| Ordner | Inhalt |
|---|---|
| `src/core` | Geschäftslogik ohne Netz und Oberfläche: Zahlwörter, Diktat, Artikelabgleich, Buchung, Suche, Excel |
| `src/speech` | Mikrofon, zwei austauschbare Spracherkenner, Aufnahmesteuerung |
| `src/data` | Gerätespeicher, Synchronisation, Supabase-Anbindung |
| `src/ui` | Seiten und Bausteine |
| `supabase` | Datenbankschema mit Zugriffsregeln, Serverfunktion für Sprache |
| `tests` | automatische Tests, `npm test` und `bash tests/db.sh` (braucht PostgreSQL) |

## Entscheidungen

- **Keine KI bei Mengen.** Nur Sprache zu Text läuft über einen Erkennungsdienst. Artikel, Mengen und Befehle liest feste Programmlogik. Sie kann nichts erfinden, kostet nichts und ist testbar.
- **Keine Doppelbuchung.** Die Live-Liste wird bei jedem Textstück komplett neu aus dem ganzen Text berechnet. Jede gespeicherte Änderung hat eine eindeutige ID; der Server führt sie höchstens einmal aus (`applied_ops`).
- **Offline.** Jede Änderung liegt zuerst auf dem Gerät (IndexedDB), dann in einer Warteschlange zum Server. Die Anzeige ist Serverstand plus Warteschlange.
- **Konflikte.** Ergänzen und Verschieben sind verträglich. Ersetzen und Korrigieren tragen die erwartete Rolli-Version; passt sie nicht, entscheidet der Benutzer.
- **Ein Schreibweg.** Clients dürfen Tabellen nur lesen. Geschrieben wird ausschließlich über `apply_op`, das Rechte, Versionen und Mengen prüft. Row Level Security trennt die Märkte.
- **Unklares bleibt sichtbar.** Nicht eindeutige Positionen landen mit Originaltext in `open_positions` und zählen nicht zum Bestand.
- **Vergleiche nur unter Gleichem.** Auswertungen nutzen ausschließlich abgeschlossene Zähldurchgänge (`count_runs`) mit gleichem Bereich.
- **Ton.** Der Server-Weg zerlegt den Mikrofonstrom an Sprechpausen in WAV-Stücke. Nicht übertragene Stücke liegen bis zur Umwandlung auf dem Gerät und werden dann gelöscht. Die Serverfunktion speichert nichts.

## Erweitern

- Anderer Sprachdienst: nur `recognize()` in `supabase/functions/transcribe/index.ts` ersetzen.
- Neue Änderungsart: `Op` und `applyOp` in `src/core/ops.ts`, dazu ein Zweig in `apply_op` als neue Migration `002_….sql`. Bestehende Migrationen nicht ändern.
- Mehrweg, Paletten, Lieferscheine: neue Tabellen mit `market_id` und denselben Regeln, neue Seite in `src/ui/App.tsx`.

## Noch nicht enthalten

Excel-/CSV-Import, Barcode-Scanner, Mehrweg- und Palettenverwaltung, Lieferscheine, Bestellunterstützung.
