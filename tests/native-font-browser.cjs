// Node + Playwright + Chromium. macOS chooses SF at runtime; Linux verifies CSS behavior.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
(async () => {
 const browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium', args:['--no-sandbox']});
 try {
  const page = await browser.newPage();
  await page.route('https://web.whatsapp.com/**',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><style>:root{--font-family:Arial}body{font-family:var(--font-family)}#pane-side span{font-weight:400}code{font-family:monospace}strong{font-weight:700}.icon{font-family:"test-icon-font"}</style><div id="app"><div id="pane-side"><div role="row"><span title="Contact" dir="auto">Contact 联系人</span><p id="preview">Hello 你好</p></div></div><div id="message">A message <strong>emphasis</strong> <code>const n = 1;</code><span class="icon">icon</span></div><div contenteditable="true" id="composer">Draft</div><button>Button</button></div>`}));
  await page.addInitScript({content:fs.readFileSync('src-tauri/resources/native-font.js','utf8')});
  await page.goto('https://web.whatsapp.com/');
  const css = await page.evaluate(()=>{
   const style=s=>getComputedStyle(document.querySelector(s));
   return {body:style('body').fontFamily,message:style('#message').fontFamily,composer:style('#composer').fontFamily,title:style('#pane-side span').fontWeight,preview:style('#preview').fontWeight,code:style('code').fontFamily,bold:style('strong').fontWeight,icon:style('.icon').fontFamily};
  });
  for(const key of ['body','message','composer']) assert.ok(css[key].startsWith('-apple-system'),`${key} uses the native stack`);
  assert.equal(css.title,'600'); assert.equal(css.preview,'400'); assert.equal(css.bold,'700'); assert.equal(css.code,'monospace'); assert.ok(css.icon.includes('test-icon-font'));
  await page.evaluate(()=>{document.querySelector('[role="row"]').insertAdjacentHTML('beforeend','<span title="New chat" dir="auto" id="new-chat">New chat</span>');});
  assert.equal(await page.locator('#new-chat').evaluate(e=>getComputedStyle(e).fontWeight),'600','newly rendered chats inherit native title styling');
  await page.addScriptTag({content:fs.readFileSync('src-tauri/resources/native-font.js','utf8')});
  assert.equal(await page.locator('#whatrust-native-font').count(),1,'reinjection does not duplicate styles');
  const foreign = await browser.newPage();
  await foreign.route('https://example.test/**',route=>route.fulfill({contentType:'text/html',body:'<p>Other site</p>'}));
  await foreign.addInitScript({content:fs.readFileSync('src-tauri/resources/native-font.js','utf8')});
  await foreign.goto('https://example.test/');
  assert.equal(await foreign.locator('#whatrust-native-font').count(),0,'no styles on another origin');
  console.log('PASS native font: system stack, semibold chat names, regular previews, retained code/icons/emphasis, dynamic rows, duplicate/origin guards');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
