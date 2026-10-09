# Gmail password-reset email setup

The backend's private `.env` now selects Gmail SMTP: `smtp.gmail.com`, port `587`, STARTTLS, and password authentication. The email adapter already supports these settings. Sender credentials remain blank until you enter them privately. OTP recipients continue to be existing GUC accounts.

## Finish setup

1. Enable 2-Step Verification on the Gmail account that will send the emails. Then create an App Password named The Matrix at https://myaccount.google.com/apppasswords. Google requires 2-Step Verification for App Passwords; this option may be unavailable under some account policies.
2. In the existing private `backend/.env`, set `SMTP_USER` to the full Gmail sender address and `SMTP_PASS` to the generated App Password without display spaces. Keep the current MongoDB and JWT entries. Leave `EMAIL_FROM` blank to use the sender address. Use the App Password for SMTP authentication, not the normal Google sign-in password. Do not paste secrets into chat.
3. From `backend`, run `node scripts/checkEmailConfig.js --verify`. This checks the required fields and then SMTP connection/authentication without sending email or connecting to MongoDB. It prints no credential values.
4. Restart Express so it reloads `.env`. Refresh the frontend and use the existing account's exact GUC email for the OTP request. OTPs expire after ten minutes; resend is limited to once per minute.

Google documentation:
- https://support.google.com/accounts/answer/185833?hl=en
- https://support.google.com/mail/answer/7104828?hl=en

## Validation and scope

The prior environment-loading fix, lazy mail transport, required-settings preflight, safe diagnostic logging, and OAuth support remain in place. Missing deployment settings return HTTP 503 before account lookup or OTP writes. Recipient-specific responses remain generic to protect account membership.

Run `node --test tests/emailConfiguration.test.js` from `backend` for the seven offline checks. The Gmail switch changes configuration and instructions; no password-reset or database logic changes. Actual Gmail authentication and delivery remain unverified until you add a sender address and App Password. No real OTP, email, database write, commit, push, branch, or merge finalization was performed for this switch.
