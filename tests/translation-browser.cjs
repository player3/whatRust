// Optional integration test: Node + Playwright + a Chromium executable.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.route('https://web.whatsapp.com/**', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><div id="main"><header>Alice</header><div class="message-in" data-id="false_alice_1"><span class="selectable-text copyable-text">Bonjour</span></div><footer><div contenteditable="true" role="textbox">Hello there</div></footer></div>` }));
    await page.addInitScript(() => {
      window.requests = [];
      window.prefs = { enabled: true, engine: 'deepl-free', incoming_target: 'zh', outgoing_target: 'fr' };
      window.__TAURI__ = { core: { invoke: async (cmd, args) => {
        if (cmd === 'translation_state') return JSON.parse(JSON.stringify(window.prefs));
        window.requests.push({ cmd, ...args });
        if (window.fail) throw 'Translation quota exceeded';
        if (window.delay) return new Promise(resolve => { window.reply = resolve; });
        return args.direction === 'incoming' ? '你好 <script>evil()</script>' : 'Bonjour à tous';
      } } };
    });
    await page.addInitScript({ content: fs.readFileSync('src-tauri/resources/translation.js', 'utf8') });
    await page.goto('https://web.whatsapp.com/');
    await page.getByRole('button', { name: 'Translate → zh', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => requests.length), 0, 'never transmits automatically');
    await page.getByRole('button', { name: 'Translate → zh', exact: true }).click();
    await page.getByRole('status').filter({ hasText: '你好 <script>evil()</script>' }).waitFor();
    assert.equal(await page.locator('.message-in .selectable-text').innerText(), 'Bonjour');
    assert.equal(await page.locator('.message-in script').count(), 0, 'translation renders as text');
    await page.getByRole('button', { name: 'Translate draft → fr', exact: true }).click();
    const preview = page.locator('[data-wr-translation="preview"]');
    await preview.getByRole('button', { name: 'Use in composer', exact: true }).waitFor();
    await page.waitForFunction(() => !document.querySelector('[data-wr-translation="preview"]').shadowRoot.querySelector('textarea').value.includes('undefined') && document.querySelector('[data-wr-translation="preview"]').shadowRoot.querySelector('textarea').value.length > 0);
    assert.equal(await page.locator('footer [contenteditable]').innerText(), 'Hello there', 'preview leaves the draft unchanged');
    await preview.locator('textarea').fill('Edited translation');
    await preview.getByRole('button', { name: 'Use in composer', exact: true }).click();
    assert.equal(await page.locator('footer [contenteditable]').innerText(), 'Edited translation');
    assert.equal(await preview.count(), 0);
    await page.evaluate(() => { window.delay = true; });
    await page.getByRole('button', { name: 'Translate draft → fr', exact: true }).click();
    await page.waitForFunction(() => !!window.reply);
    await page.locator('#main header').evaluate(el => { el.textContent = 'Bob'; });
    await page.evaluate(() => { window.reply('Stale translation'); window.delay = false; });
    await preview.getByRole('status').filter({ hasText: 'The chat or draft changed' }).waitFor();
    assert.equal(await preview.getByRole('button', { name: 'Use in composer', exact: true }).isDisabled(), true);
    assert.equal(await page.locator('footer [contenteditable]').innerText(), 'Edited translation');
    await preview.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.evaluate(() => { window.fail = true; });
    await page.getByRole('button', { name: 'Translate → zh', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Translation quota exceeded' }).waitFor();
    await page.evaluate(() => { window.prefs.enabled = false; });
    await page.locator('[data-wr-translation]').first().waitFor({ state: 'detached', timeout: 10000 });
    console.log('PASS browser translation: explicit requests, original preservation, text escaping, editable preview, safe insertion, stale-chat rejection, quota error, disable cleanup');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
