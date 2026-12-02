const nodemailer = require('nodemailer');
const config = require('../config/env');

let transport = null;
function getTransport() {
  if (!config.smtp.host) return null;
  if (!transport) transport = nodemailer.createTransport({ host: config.smtp.host, port: config.smtp.port, secure: config.smtp.port === 465, auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined });
  return transport;
}

// Returns { sent: boolean }. Without SMTP configured the message is printed to the server console (development only).
async function sendMail({ to, subject, text }) {
  const t = getTransport();
  if (!t) {
    if (!config.isProd) console.log(`\n[mail:dev] To: ${to}\n[mail:dev] Subject: ${subject}\n[mail:dev] ${text}\n`);
    return { sent: false };
  }
  await t.sendMail({ from: config.smtp.from, to, subject, text });
  return { sent: true };
}
module.exports = { sendMail };
