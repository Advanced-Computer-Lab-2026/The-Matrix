const nodemailer = require('nodemailer');
const fs = require('fs');

async function setupEthereal() {
    const account = await nodemailer.createTestAccount();
    console.log("Ethereal account generated:", account.user);

    let env = fs.readFileSync('.env', 'utf8');
    env = env.replace(/EMAIL_HOST=.*/, `EMAIL_HOST=smtp.ethereal.email`);
    env = env.replace(/EMAIL_PORT=.*/, `EMAIL_PORT=587`);
    env = env.replace(/EMAIL_USERNAME=.*/, `EMAIL_USERNAME=${account.user}`);
    env = env.replace(/EMAIL_PASSWORD=.*/, `EMAIL_PASSWORD=${account.pass}`);

    fs.writeFileSync('.env', env);
    console.log("Updated .env with Ethereal credentials.");
}

setupEthereal().catch(console.error);

