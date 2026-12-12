# Kontaktformulare über Microsoft 365

Die Website sendet die interne Anfrage und die Eingangsbestätigung über Microsoft Graph. Die übrigen Mailfunktionen nutzen weiterhin SMTP. Die Exchange-Rolle `Application Mail.Send` ist auf das freigegebene Postfach `kontakt@sauber-mehr.de` begrenzt. Keine zusätzliche mandantenweite Graph-Berechtigung erteilen.

## Live-Server

1. Im Verzeichnis der `docker-compose.yml` eine Datei `.env.contact` mit Dateirechten `600` anlegen. Nur der Dienst `app` erhält die zusätzlichen Umgebungsvariablen. Docker Compose ab Version 2.24 unterstützt die optionale Datei.
2. Die drei Platzhalter mit den Werten aus der geschützten Datei auf der SSD ersetzen. Beim Clientschlüssel den Wert aus Microsoft Entra verwenden. Das Ablaufdatum im Blick behalten. Die Datei enthält ein Geheimnis und gehört weder in Git noch in das Docker-Image.

```dotenv
MAIL_PROVIDER=microsoft
MICROSOFT_TENANT_ID=<Verzeichnis-ID>
MICROSOFT_CLIENT_ID=<Anwendungs-ID>
MICROSOFT_CLIENT_SECRET='<Wert des Clientschlüssels>'
MICROSOFT_MAIL_FROM=kontakt@sauber-mehr.de
MICROSOFT_MAIL_NAME="TM Sauber & Mehr"
CONTACT_ADMIN_TO=kontakt@sauber-mehr.de
```

3. Nach dem Übertragen des neuen Codes im Projektverzeichnis ausführen.

```sh
docker compose config --quiet
docker compose up -d --build --no-deps app
docker compose exec -T app node scripts/check-contact-auth.js
```

Der letzte Befehl prüft die Anmeldung ohne Mailversand. Absender und interner Empfänger sollen beide `kontakt@sauber-mehr.de` sein. Bei aktiviertem Bot-Schutz müssen `RECAPTCHA_SITE_KEY` und `RECAPTCHA_SECRET_KEY` auf dem Server gesetzt sein. Die Zustellung lässt sich anschließend mit einer freigegebenen Formularanfrage prüfen.

## Webhook

Die Datei liegt auf dem VPS unter `/home/webadmin/apps/sauber-mehr/.env.contact`. Der Webhook sieht sie unter `/apps/sauber-mehr/.env.contact`. Sie muss vor dem ersten Deployment vorhanden, lesbar und gefüllt sein. Compose lädt für die App zuerst `.env` und dann `.env.contact`. Bei gleichnamigen Variablen gilt der Wert aus der zweiten Datei.

Der Webhook prüft die Konfiguration, baut die Website und erstellt bei jedem Deployment den App-Container neu. Änderungen an der Datei werden beim nächsten Deployment übernommen. Der Webhook selbst wird dabei nicht neu erstellt. Bei fehlender Kontaktdatei bricht das Skript vor dem Build ab.

## Lokale Entwicklung

In `server/.env` stehen `MAIL_PROVIDER=microsoft`, `CONTACT_ADMIN_TO=kontakt@sauber-mehr.de` und `MICROSOFT_MAIL_ENV_FILE` mit dem absoluten Pfad der geschützten Datei. Darin liest die App die Microsoft-Werte im dotenv-Format. Die SSD muss beim Laden der Daten vorhanden sein. Nach einer Änderung des Schlüssels den Prozess neu starten.

Im Verzeichnis `server` prüft `node scripts/check-contact-auth.js` die Anmeldung. `node --test test/contact-mail.test.js` führt simulierte Versandtests ohne Microsoft-Zugriff durch.

## Verhalten bei Fehlern

Bei einer zu großen Gesamtbildmenge reduziert die Website die Auflösung und Qualität der WebP-Dateien. Bleiben mehr als 2,7 MB übrig, fordert sie vor dem Speichern zur Auswahl weniger Bilder auf. So benötigt die App für große Anhänge keine zusätzlichen Postfachrechte.

Bei einem Fehler im internen Versand sind die Kontaktdaten und Bildmetadaten bereits gespeichert. Bilddateien werden nicht in der Datenbank archiviert. Eine fehlgeschlagene Eingangsbestätigung löst keinen zweiten Versand der internen Mail aus. Es gibt keinen automatischen Wechsel auf SMTP. Für eine bewusste Rückkehr zu SMTP müssen gültige SMTP-Zugangsdaten vorliegen und `MAIL_PROVIDER=smtp` gesetzt werden.
