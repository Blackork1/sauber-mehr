import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import nodemailer from 'nodemailer';
import { createGraphMailer } from '../services/microsoftGraphMail.js';

const inbox = 'kontakt@example.test';
const visitor = 'gast@example.test';
const config = {
  MAIL_PROVIDER: 'microsoft',
  MICROSOFT_MAIL_ENV_FILE: '',
  MICROSOFT_TENANT_ID: '11111111-1111-1111-1111-111111111111',
  MICROSOFT_CLIENT_ID: '22222222-2222-2222-2222-222222222222',
  MICROSOFT_CLIENT_SECRET: 'fake-secret',
  MICROSOFT_MAIL_FROM: inbox,
  MICROSOFT_MAIL_NAME: 'Test',
  CONTACT_ADMIN_TO: inbox,
  RECAPTCHA_ENABLED: 'false'
};
Object.assign(process.env, config);
const events = [];
const smtp = [];
let rejectAt = 0;
const oauth = () => Response.json({ access_token: 'fake-token', expires_in: 3600 });
globalThis.fetch = async (url, options) => {
  if (url.endsWith('/token')) {
    assert.equal(options.body.get('client_secret'), config.MICROSOFT_CLIENT_SECRET);
    return oauth();
  }
  assert.equal(url, 'https://graph.microsoft.com/v1.0/users/kontakt%40example.test/sendMail');
  assert.equal(options.headers.Authorization, 'Bearer fake-token');
  const { message, saveToSentItems } = JSON.parse(options.body);
  assert.equal(saveToSentItems, true);
  assert.equal(message.from.emailAddress.address, inbox);
  events.push(message);
  return new Response(null, { status: events.length === rejectAt ? 403 : 202 });
};
nodemailer.createTransport = () => ({ sendMail: async msg => smtp.push(msg) });
const { postContact } = await import('../controllers/contactController.js');

async function submit(body, attachments = []) {
  events.length = 0;
  let status;
  const req = {
    body: { name: 'Test <Firma>', service: 'Büro', ...body },
    files: { attachments },
    app: { get: () => ({ query: async () => events.push('insert') }) },
    get: () => null
  };
  const res = {
    redirect() { status = 302; },
    status(code) { status = code; return this; },
    send() {}
  };
  await postContact(req, res, err => { throw err; });
  return status;
}

test('Standardformular versendet beide Nachrichten mit komprimiertem Anhang und passendem Reply-To', async () => {
  const buffer = await sharp({ create: { width: 10, height: 10, channels: 3, background: 'blue' } }).png().toBuffer();
  const file = { filename: 'foto.png', originalname: 'foto.png', mimetype: 'image/png', buffer };
  assert.equal(await submit({email: visitor}, [file]), 302);
  assert.equal(events.length, 3);
  assert.equal(events[0], 'insert');
  for (const [msg, to, reply] of [[events[1], inbox, visitor], [events[2], visitor, inbox]]) {
    assert.equal(msg.toRecipients[0].emailAddress.address, to);
    assert.equal(msg.replyTo[0].emailAddress.address, reply);
    assert.match(msg.body.content, /&lt;Firma&gt;/);
    const file = msg.attachments[0];
    assert.equal(file.contentType, 'image/webp');
    assert.equal((await sharp(Buffer.from(file.contentBytes, 'base64')).metadata()).format, 'webp');
  }
});

test('Kontaktseite verschickt nur bei Mail eine Bestätigung', async () => {
  for (const method of ['Mail', 'Telefonisch', 'WhatsApp']) {
    assert.equal(await submit({ contact_method: method, contact_value: method === 'Mail' ? visitor : '123' }), 302);
    assert.equal(events.length, method === 'Mail' ? 3 : 2);
    assert.equal(events[1].toRecipients[0].emailAddress.address, inbox);
  }
});

test('Ungültige oder mehrere Empfänger werden vor Speicherung abgelehnt', async () => {
  for (const email of ['fehler', visitor + ',' + inbox, visitor + '\r\nBcc: ' + inbox]) {
    assert.equal(await submit({ email }), 400);
    assert.equal(events.length, 0);
  }
});

test('Kein SMTP-Ersatz bei Graph-Fehler, kein erneutes Absenden bei fehlender Bestätigung', async () => {
  rejectAt = 2;
  assert.equal(await submit({ email: visitor }), 502);
  assert.equal(events.length, 2);
  rejectAt = 3;
  assert.equal(await submit({ email: visitor }), 302);
  assert.equal(events.length, 3);
  rejectAt = 0;
  assert.equal(smtp.length, 0);
});

test('Token wird geteilt und nach HTTP 401 einmal erneuert', async () => {
  let tokens = 0;
  let sends = 0;
  const graph = createGraphMailer(config, async url => {
    if (url.endsWith('/token')) { tokens++; return oauth(); }
    return new Response(null, { status: ++sends === 1 ? 401 : 202 });
  });
  await Promise.all([graph.verify(), graph.verify()]);
  assert.equal(tokens, 1);
  await graph.sendMail({ to: visitor, subject: 'Test', html: 'Mail' });
  assert.equal(tokens, 2);
  assert.equal(sends, 2);
});

test('Geheimnisse aus einer fehlgeschlagenen Anmeldung bleiben aus der Fehlermeldung heraus', async () => {
  const graph = createGraphMailer(config, async () => new Response('fake-secret', {status: 400}));
  await assert.rejects(graph.verify(), {message: 'Microsoft-Anmeldung fehlgeschlagen (HTTP 400).'});
});

test('SMTP bleibt bei expliziter Auswahl nutzbar', async () => {
  process.env.MAIL_PROVIDER = 'smtp';
  assert.equal(await submit({ email: visitor }), 302);
  assert.equal(smtp.length, 2);
  assert.equal(smtp[0].replyTo, visitor);
  assert.equal(events.length, 1);
});
