// Run the existing appointment and recovery UI checks with their mocked APIs.
// Start only Vite: no application backend, database or mail service is used.
const { spawn } = require('node:child_process');
const { resolve } = require('node:path');
const { freePort } = require('./browserHarness.cjs');
async function main() {
  const { createServer } = await import('vite');
  const port = await freePort();
  const vite = await createServer({ root: resolve(__dirname, '..'), configFile: false, logLevel: 'error', server: { host: '127.0.0.1', port, strictPort: true } });
  await vite.listen();
  try {
    for (const file of ['appointments.browser.cjs', 'backOnTrack.browser.cjs']) {
      const code = await new Promise((done, reject) => {
        const child = spawn(process.execPath, [resolve(__dirname, file)], { windowsHide: true, stdio: 'inherit', env: { ...process.env, FRONTEND_URL: `http://127.0.0.1:${port}/` } });
        child.once('error', reject); child.once('exit', done);
      });
      if (code !== 0) throw new Error(`${file} failed with exit code ${code}`);
    }
  } finally { await vite.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
