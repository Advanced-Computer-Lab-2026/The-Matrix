const nodemailer = require('nodemailer');

let transporter;

function validateConfiguration() {
  const env = process.env;
  const authType = (env.SMTP_AUTH_TYPE || 'password').toLowerCase();
  const required = ['SMTP_HOST', 'SMTP_USER'];
  if (authType === 'password') {
    required.push('SMTP_PASS');
  } else if (authType === 'oauth2') {
    required.push('SMTP_OAUTH_CLIENT_ID', 'SMTP_OAUTH_CLIENT_SECRET',
      'SMTP_OAUTH_REFRESH_TOKEN', 'SMTP_OAUTH_TOKEN_URL');
  }
  const invalidFields = required.filter(key => !env[key]?.trim());
  if (!['password', 'oauth2'].includes(authType)) invalidFields.push('SMTP_AUTH_TYPE');
  const port = Number(env.SMTP_PORT || 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) invalidFields.push('SMTP_PORT');
  if (authType === 'oauth2' && env.SMTP_OAUTH_TOKEN_URL) {
    try {
      const url = new URL(env.SMTP_OAUTH_TOKEN_URL);
      if (url.protocol !== 'https:' || url.username || url.password) invalidFields.push('SMTP_OAUTH_TOKEN_URL');
    } catch { invalidFields.push('SMTP_OAUTH_TOKEN_URL'); }
  }
  if (invalidFields.length) {
    const error = new Error('Email delivery is not configured.');
    error.code = 'EMAIL_NOT_CONFIGURED';
    error.fields = [...new Set(invalidFields)];
    throw error;
  }
  return { authType, port };
}

function getTransporter() {
  const { authType, port } = validateConfiguration();
  if (!transporter) {
    const env = process.env;
    const auth = authType === 'oauth2'
      ? {
          type: 'OAuth2', user: env.SMTP_USER,
          clientId: env.SMTP_OAUTH_CLIENT_ID,
          clientSecret: env.SMTP_OAUTH_CLIENT_SECRET,
          refreshToken: env.SMTP_OAUTH_REFRESH_TOKEN,
          accessUrl: env.SMTP_OAUTH_TOKEN_URL,
        }
      : { user: env.SMTP_USER, pass: env.SMTP_PASS };
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      tls: { minVersion: 'TLSv1.2' },
      auth,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      logger: false,
      debug: false,
    });
  }
  return transporter;
}

async function sendEmail({ to, subject, text, html }) {
  return getTransporter().sendMail({
    from: process.env.EMAIL_FROM || process.env.SMTP_USER,
    to, subject, text, html,
  });
}

sendEmail.validateConfiguration = validateConfiguration;
// SMTP handshake/authentication only: does not submit a message or touch MongoDB.
sendEmail.verify = () => getTransporter().verify();
module.exports = sendEmail;
