# LagerPilot einrichten

Du brauchst einen Computer mit Browser und etwa eine Stunde. Programme musst du nicht installieren. Mach die Schritte der Reihe nach.

**Zuerst ausprobieren:** Die Demo läuft ohne diese Einrichtung. Erst wenn du mit echten Daten und Philipp gemeinsam arbeiten willst, brauchst du die Schritte unten.

**Vorher klären:** Die App speichert betriebliche Bestände, Vornamen und E-Mail-Adressen bei externen Diensten. Hol dir dafür vor dem Echtbetrieb das Okay deiner Marktleitung und der für Datenschutz zuständigen Stelle.

## 1. Datenbank anlegen (Supabase)

1. Auf https://supabase.com ein Konto anlegen und **New project** wählen.
2. Als Region **Central EU (Frankfurt)** wählen. Das Datenbankpasswort sicher aufheben.
3. Links **SQL Editor** öffnen, **New query** wählen.
4. Den ganzen Inhalt der Datei `supabase/migrations/001_lagerpilot.sql` hineinkopieren und auf **Run** klicken. Es muss „Success“ erscheinen.

## 2. Zugänge für dich und Philipp

1. Unter **Authentication > Sign In / Providers** die Option **Allow new users to sign up** ausschalten. Sonst könnte sich jeder registrieren.
2. Unter **Authentication > Users** auf **Add user > Create new user** gehen. Deine E-Mail und ein langes Passwort eintragen, **Auto Confirm User** anhaken.
3. Dasselbe für Philipp.

## 3. App veröffentlichen (GitHub Pages)

1. Auf https://github.com ein Konto anlegen und ein neues Repository `lagerpilot` erstellen. Beim kostenlosen Konto muss es **Public** sein. Der Programmcode ist dann öffentlich sichtbar, deine Daten und Passwörter nicht.
2. **Uploading an existing file** anklicken. Den *Inhalt* des entpackten Ordners hineinziehen und mit **Commit changes** bestätigen.
3. Prüfen, ob der Ordner `.github` dabei ist. Auf dem Mac ist er versteckt (Einblenden mit Cmd + Shift + Punkt).
4. In Supabase unter **Project Settings > API Keys** zwei Werte holen: die Projekt-URL und den **publishable** (oder **anon**) Schlüssel. Den Schlüssel **secret** oder **service_role** niemals irgendwo eintragen.
5. In GitHub unter **Settings > Secrets and variables > Actions > Variables** zwei Variablen anlegen:
   - `VITE_SUPABASE_URL` mit der Projekt-URL
   - `VITE_SUPABASE_ANON_KEY` mit dem publishable- oder anon-Schlüssel
6. Unter **Settings > Pages** bei **Source** die Option **GitHub Actions** wählen.
7. Unter **Actions** den Ablauf **Veröffentlichen** öffnen und **Run workflow** drücken. Nach wenigen Minuten steht dort die Adresse deiner App.
8. In Supabase unter **Authentication > URL Configuration** diese Adresse als **Site URL** eintragen. Das braucht „Passwort vergessen“.

## 4. Verlässliche Spracherkennung (empfohlen)

Ohne diesen Schritt nutzt die App die Erkennung des Browsers. Die reicht zum Testen, bricht aber auf Handys öfter ab.

1. Auf https://deepgram.com ein Konto anlegen und einen API-Schlüssel erzeugen.
2. In Supabase unter **Edge Functions** auf **Deploy a new function > Via Editor** gehen. Name: `transcribe`.
3. Den Beispielcode löschen, den Inhalt von `supabase/functions/transcribe/index.ts` einfügen und **Deploy** drücken.
4. In den Einstellungen der Funktion **Verify JWT** ausschalten. Die Funktion prüft Anmeldung und Schreibrecht selbst.
5. Unter **Edge Functions > Secrets** den Eintrag `DEEPGRAM_API_KEY` mit deinem Schlüssel anlegen. Der Schlüssel bleibt auf dem Server und ist in der App nicht sichtbar.

## 5. Erster Start

1. Die Adresse am Handy öffnen und anmelden.
2. Markt anlegen und deinen Vornamen eintragen. Du bist damit Administrator.
3. **Mehr > Einstellungen > Team**: Philipp mit seiner E-Mail als Stellvertretung freigeben. Danach meldet er sich an.
4. App auf den Startbildschirm legen. iPhone: in Safari **Teilen > Zum Home-Bildschirm**. Android: in Chrome Menü **App installieren**.

## 6. Praxistest im Saftsortiment

1. Mikrofon antippen, **Artikelstamm aufnehmen**. Pro Marke ein Satz: „Neuer Sortimentsblock Albi Säfte. Alle folgenden Artikel sind ein Liter im Tetrapak mit sechs Stück pro Karton. Orange … Multivitamin … Kirsche.“ Zwischen den Sorten kurz Luft holen.
2. Vorschau prüfen und speichern. Mit dem Verbinden-Zeichen machst du aus zwei erkannten Artikeln einen.
3. Am Rolli: Mikrofon antippen, „Rolli eins“, dann alles diktieren, „Rolli abgeschlossen“.
4. Rückfragen per Sprache oder Tippen beantworten, speichern.
5. **Bestandskontrolle** starten, am Regal „Albi Orange sechzehn“ sagen und mit dem MDE-Gerät vergleichen.

Wenn ein Name öfter falsch verstanden wird: **Einstellungen > Hörfehler** eintragen oder beim Artikel eine weitere Bezeichnung ergänzen.

## Sprachbefehle

| Du sagst | Es passiert |
|---|---|
| „Rolli eins starten“ | wählt den Rolli |
| „Sieben Albi Orange“ oder „Albi Orange sieben“ | sieben Stück dazu |
| „Albi Orange noch drei dazu“ | drei mehr |
| „Korrektur Albi Orange zwölf“ | genau zwölf |
| „nein, acht“ | letzte Menge ist acht |
| „Zwei Kartons Albi Multi“ | rechnet mit der hinterlegten Verpackungseinheit |
| „Zwei Kartons und drei Stück …“ | rechnet beides zusammen |
| „Letzten Artikel löschen“ | nimmt die letzte Position zurück |
| „Pause“ und „Weiter“ | ignoriert alles dazwischen |
| „Zusammenfassung“ | liest vor |
| „Rolli abgeschlossen“ | wertet aus |
| „Speichern“ | speichert |

## Dienste und Kosten im Monat

| Dienst | Wofür | Kosten |
|---|---|---|
| GitHub Pages | liefert die App aus | 0 € bei öffentlichem Repository |
| Supabase Free | Datenbank, Anmeldung | 0 $; Projekt pausiert nach einer Woche ohne Nutzung |
| Supabase Pro (optional) | keine Pause, automatische Sicherungen | ab 25 $ |
| Deepgram | Spracherkennung, Verarbeitung in der EU | rund 0,006 bis 0,009 $ je Minute; Startguthaben 200 $ |

Rechenbeispiel Deepgram: 20 Rollis, je 3 Minuten, zweimal pro Woche sind rund 520 Minuten im Monat, also etwa 3 bis 5 $. Es wird nur Sprache verschickt, keine Stille. Stand der Preise: Dezember 2026.

Vercel geht technisch auch, der kostenlose Tarif ist dort aber nur für private, nicht gewerbliche Nutzung erlaubt.

## Sicherung

Im kostenlosen Supabase-Tarif gibt es keine automatische Sicherung. Tippe deshalb einmal pro Woche auf **Einstellungen > Komplette Sicherung**.

## Wenn etwas klemmt

- **Mikrofon reagiert nicht:** Freigabe im Browser prüfen. Du kannst jederzeit ins Textfeld tippen oder das Mikrofon deiner Tastatur nutzen.
- **„Offline, 3 gesichert“:** Drei Änderungen liegen sicher auf dem Handy und gehen automatisch raus, sobald wieder Netz da ist. Bis dahin die Browserdaten nicht löschen und dich nicht abmelden.
- **App lässt sich nach Pause nicht laden:** Im Supabase-Dashboard das Projekt mit **Restore** aufwecken.
- **Veröffentlichung in GitHub schlägt fehl:** Den roten Schritt öffnen und mir den Text der Fehlermeldung schicken.
