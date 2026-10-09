const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const sendEmail = require('../utils/sendEmail');

async function main() {
  try {
    sendEmail.validateConfiguration();
    console.log('SMTP configuration fields are present and valid.');
    if (process.argv.includes('--verify')) {
      await sendEmail.verify();
      console.log('SMTP connection and authentication succeeded. No email was sent.');
    } else {
      console.log('To check connection/authentication without sending mail, rerun with --verify.');
    }
  } catch (error) {
    if (error.code === 'EMAIL_NOT_CONFIGURED') {
      console.error('Missing or invalid email settings: ' + error.fields.join(', '));
    } else {
      const codes = ['EAUTH', 'ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ETLS', 'EOAUTH2'];
      console.error('SMTP verification failed' + (codes.includes(error.code) ? ' (' + error.code + ')' : '') + '.');
      console.error('Check the approved mail-server settings and mailbox authentication policy.');
    }
    process.exitCode = 1;
  }
}
main();
