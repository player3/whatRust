// Optional integration test: Node + Playwright + a Chromium executable.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
function contrast([foreground, background]) {
  function luminance(rgb) {
    const [r, g, b] = rgb.match(/[\d.]+/g).map(channel => {
      const value = Number(channel) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const a = luminance(foreground), b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.route('https://web.whatsapp.com/**', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><style>.fixture-dark { color: #e9edef; --primary: #e9edef; --panel-background: #202c33; background: #101719 }</style><div id="main"><header>Alice</header><div class="message-in" data-id="false_alice_1" style="width: 280px; box-sizing: border-box; padding: 6px 9px"><span class="selectable-text copyable-text">Bonjour</span></div><footer><div contenteditable="true" role="textbox"></div></footer></div>` }));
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
    const message = page.locator('.message-in');
    const history = message.getByRole('button', { name: 'Translate → zh', exact: true });
    const draft = page.getByRole('button', { name: 'Translate draft → fr', exact: true });
    const editor = page.locator('footer [contenteditable]');
    await history.waitFor();
    assert.equal(await history.evaluate(button => getComputedStyle(button).opacity), '0');
    assert.equal(await draft.count(), 0, 'the draft tool is hidden for an empty composer');
    const idleHeight = (await message.boundingBox()).height;
    await history.focus();
    await page.waitForFunction(() => getComputedStyle(document.activeElement).opacity === '1');
    await history.blur();
    await message.hover();
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.wr-translate-history')).opacity === '1');
    assert.equal((await message.boundingBox()).height, idleHeight, 'hovering does not shift the conversation');
    const bubble = await message.boundingBox();
    const pill = await history.boundingBox();
    assert.ok(pill.x - (bubble.x + bubble.width) >= 7.5, 'button has a gap outside the bubble');
    await page.mouse.move(pill.x + pill.width / 2, pill.y + pill.height / 2, { steps: 18 });
    assert.equal(await history.evaluate(button => button.matches(':hover')), true, 'the button stays reachable across the gap');
    const colors = button => {
      const style = getComputedStyle(button);
      return [style.color, style.backgroundColor];
    };
    assert.ok(contrast(await history.evaluate(colors)) >= 4.5, 'light hovered button has legible contrast');
    // WhatsApp can provide a light foreground in dark mode without a hover color.
    await page.locator('body').evaluate(body => body.classList.add('fixture-dark'));
    await page.waitForFunction(() => document.documentElement.dataset.wrTranslationTheme === 'dark');
    assert.ok(contrast(await history.evaluate(colors)) >= 4.5, 'dark hovered button has legible contrast without a site hover token');
    assert.equal(await page.evaluate(() => requests.length), 0, 'never transmits automatically');
    await history.click();
    await page.getByRole('status').filter({ hasText: '你好 <script>evil()</script>' }).waitFor();
    assert.equal(await page.locator('.message-in .selectable-text').innerText(), 'Bonjour');
    assert.equal(await page.locator('.message-in script').count(), 0, 'translation renders as text');
    await editor.fill('Hello there');
    await draft.click();
    const preview = page.locator('[data-wr-translation="preview"]');
    await preview.getByRole('button', { name: 'Use in composer', exact: true }).waitFor();
    await page.waitForFunction(() => !document.querySelector('[data-wr-translation="preview"]').shadowRoot.querySelector('textarea').value.includes('undefined') && document.querySelector('[data-wr-translation="preview"]').shadowRoot.querySelector('textarea').value.length > 0);
    assert.equal(await page.locator('footer [contenteditable]').innerText(), 'Hello there', 'preview leaves the draft unchanged');
    await preview.locator('textarea').fill('');
    assert.equal(await preview.getByRole('button', { name: 'Use in composer', exact: true }).isDisabled(), true);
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
    await page.keyboard.press('Escape');
    await preview.waitFor({ state: 'detached' });
    await page.evaluate(() => { window.fail = true; });
    await message.hover();
    await history.click();
    await page.getByRole('status').filter({ hasText: 'Translation quota exceeded' }).waitFor();
    await page.evaluate(() => { window.prefs.enabled = false; });
    await page.locator('[data-wr-translation]').first().waitFor({ state: 'detached', timeout: 10000 });
    console.log('PASS browser translation: explicit requests, original preservation, text escaping, editable preview, safe insertion, stale-chat rejection, quota error, disable cleanup');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
