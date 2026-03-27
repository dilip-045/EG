const nodemailer = require('nodemailer');

function getTransport() {
  const {
    EMAIL_HOST,
    EMAIL_PORT,
    EMAIL_USER,
    EMAIL_PASS,
    EMAIL_FROM,
    EMAIL_SECURE,
  } = process.env;

  if (!EMAIL_HOST || !EMAIL_PORT || !EMAIL_USER || !EMAIL_PASS) {
    return null;
  }

  return nodemailer.createTransport({
    host: EMAIL_HOST,
    port: Number(EMAIL_PORT),
    secure: EMAIL_SECURE === 'true',
    auth: { user: EMAIL_USER, pass: EMAIL_PASS },
  });
}

async function sendAlertEmail({ to, subject, html }) {
  const transport = getTransport();
  if (!transport) {
    return { sent: false, reason: 'Email transport not configured' };
  }

  const from = process.env.EMAIL_FROM || process.env.EMAIL_USER;
  const info = await transport.sendMail({ from, to, subject, html });
  return { sent: true, providerMessageId: info?.messageId || null };
}

function buildAlertEmailHtml({ regionName, type, level, message, beforeAfterRange }) {
  const color = level === 'Red' ? '#ef4444' : level === 'Yellow' ? '#f59e0b' : '#22c55e';
  return `
    <div style="font-family: Arial, sans-serif; line-height: 1.4;">
      <h2 style="margin: 0 0 10px 0;">${type.replaceAll('_', ' ')}</h2>
      <p style="margin: 0 0 10px 0;">Region: <b>${regionName}</b></p>
      <p style="margin: 0 0 10px 0;">
        Status: <b style="color:${color};">${level}</b>
      </p>
      <p style="margin: 0 0 10px 0;">${message}</p>
      <p style="margin: 0;">Analysis window: <b>${beforeAfterRange}</b></p>
    </div>
  `;
}

module.exports = { sendAlertEmail, buildAlertEmailHtml };

