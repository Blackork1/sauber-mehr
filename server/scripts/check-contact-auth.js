import 'dotenv/config';
import { createGraphMailer } from '../services/microsoftGraphMail.js';

try {
  if (process.env.MAIL_PROVIDER !== 'microsoft') throw new Error('Microsoft ist für Kontaktanfragen nicht aktiviert.');
  const mailer = createGraphMailer();
  await mailer.verify();
  console.log('Microsoft-Anmeldung erfolgreich. Es wurde keine E-Mail versendet.');
  console.log('Absender', mailer.sender);
  console.log('Interner Empfänger', process.env.CONTACT_ADMIN_TO || mailer.sender);
} catch (error) {
  console.error('Anmeldung fehlgeschlagen', error.code || error.message);
  process.exitCode = 1;
}
