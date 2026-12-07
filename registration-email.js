const nodemailer = require('nodemailer');

function createRegistrationEmailSender(env = process.env) {
  let transporter;

  return async function sendRegistrationVerificationEmail({ to, code }) {
    const host = String(env.SMTP_HOST || '').trim();
    const port = Number(env.SMTP_PORT || 587);
    const user = String(env.SMTP_USER || '').trim();
    const pass = String(env.SMTP_PASS || '');
    const from = String(env.SMTP_FROM || user).trim();

    if (!host || !user || !pass || !from) {
      const error = new Error('SMTP_HOST, SMTP_USER, SMTP_PASS, and SMTP_FROM must be configured.');
      error.code = 'SMTP_NOT_CONFIGURED';
      throw error;
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('SMTP_PORT must be a valid port number.');
    }

    if (!transporter) {
      transporter = nodemailer.createTransport({
        host,
        port,
        secure: String(env.SMTP_SECURE || '').toLowerCase() === 'true',
        auth: { user, pass }
      });
    }

    await transporter.sendMail({
      from,
      to,
      subject: 'Your CampuSlot registration code',
      text: `Your CampuSlot verification code is ${code}. It expires in 10 minutes. If you did not request this, you can ignore this email.`
    });
  };
}

module.exports = { createRegistrationEmailSender };
