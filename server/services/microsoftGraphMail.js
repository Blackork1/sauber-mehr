import { readFileSync } from 'node:fs';
import dotenv from 'dotenv';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const graph = 'https://graph.microsoft.com';

export function isSingleAddress(value) {
  return typeof value === 'string' && value.length <= 254 &&
    /^[^\s@,;<>:"\\]+@[^\s@,;<>:"\\]+\.[^\s@,;<>:"\\]+$/u.test(value);
}

function recipient(address, name) {
  if (!isSingleAddress(address)) throw new Error('Ungültige E-Mail-Adresse für den Kontaktversand.');
  return { emailAddress: { address, name } };
}

export function createGraphMailer(env = process.env, request = fetch) {
  // Lokale Zugangsdaten können außerhalb des Projekts auf einem separaten Laufwerk liegen.
  const config = env.MICROSOFT_MAIL_ENV_FILE
    ? dotenv.parse(readFileSync(env.MICROSOFT_MAIL_ENV_FILE))
    : env;
  const { MICROSOFT_TENANT_ID: tenant, MICROSOFT_CLIENT_ID: client,
    MICROSOFT_CLIENT_SECRET: secret, MICROSOFT_MAIL_FROM: sender, MICROSOFT_MAIL_NAME: name } = config;

  if (!uuid.test(tenant) || !uuid.test(client) || !secret?.trim() || !isSingleAddress(sender)) {
    throw new Error('Microsoft-Konfiguration für den Kontaktversand fehlt oder ist ungültig.');
  }

  let token;
  let refreshAt = 0;
  let pending;

  async function refresh() {
    const response = await request(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'client_credentials', client_id: client, client_secret: secret,
        scope: graph + '/.default'
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error(`Microsoft-Anmeldung fehlgeschlagen (HTTP ${response.status}).`);
    const data = await response.json();
    if (!data.access_token) throw new Error('Microsoft hat kein Zugriffstoken geliefert.');
    token = data.access_token;
    refreshAt = Date.now() + (Number(data.expires_in) - 120) * 1000;
    return token;
  }

  function accessToken() {
    if (token && Date.now() < refreshAt) return token;
    pending ??= refresh().finally(() => { pending = undefined; });
    return pending;
  }

  async function sendMail({ to, subject, html, replyTo, attachments = [] }) {
    const body = JSON.stringify({
      message: {
        from: recipient(sender, name),
        toRecipients: [recipient(to)],
        replyTo: [recipient(replyTo || sender)],
        subject,
        body: { contentType: 'HTML', content: html },
        attachments: attachments.map(file => ({
          '@odata.type': '#microsoft.graph.fileAttachment',
          name: file.filename,
          contentType: file.contentType,
          contentBytes: file.content.toString('base64')
        }))
      },
      saveToSentItems: true
    });
    if (Buffer.byteLength(body) > 4000000) throw new Error('Kontaktmail ist für den direkten Graph-Versand zu groß.');

    // Nur bei explizit abgelehntem Token erneut versuchen, um doppelte Nachrichten zu vermeiden.
    for (let attempt = 0; attempt < 2; attempt++) {
      const current = await accessToken();
      const response = await request(`${graph}/v1.0/users/${encodeURIComponent(sender)}/sendMail`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${current}`, 'Content-Type': 'application/json' },
        body, redirect: 'error', signal: AbortSignal.timeout(30000)
      });
      if (response.status === 202) return;
      await response.body?.cancel();
      if (response.status !== 401 || attempt) {
        throw new Error(`Microsoft hat die Kontaktmail abgelehnt (HTTP ${response.status}).`);
      }
      if (token === current) token = undefined;
    }
  }

  return { sender, sendMail, verify: async () => { await accessToken(); } };
}
