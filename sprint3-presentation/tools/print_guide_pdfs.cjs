const { resolve, join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { writeFileSync } = require('node:fs');
const root = resolve(__dirname, '..');
const { browserHarness } = require(join(root, '../frontend/tests/browserHarness.cjs'));
const browser = browserHarness(join(root, 'previews'));
async function main() {
  await browser.connect();
  for (const name of ['Sprint3_Presenter_Script', 'Sprint3_Live_Demo_Guide']) {
    const page = await browser.newPage(pathToFileURL(join(__dirname, 'pdf-html', name + '.html')).href);
    await page.wait("document.readyState === 'complete'");
    await page.evaluate('document.fonts.ready');
    const result = await page.send('Page.printToPDF', {
      printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: '<div style="width:100%;font-size:8px;color:#53616a;padding:0 56px;display:flex;justify-content:space-between"><span>THE MATRIX / SPRINT 03</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>'
    });
    writeFileSync(join(root, name + '.pdf'), Buffer.from(result.data, 'base64'));
    console.log('Exported ' + name + '.pdf');
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => browser.close());
