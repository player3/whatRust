// Node + Playwright + Chromium. Exercises the real compact settings navigation.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
(async () => {
 const browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox']});
 try {
  const page = await browser.newPage({viewport:{width:440,height:520}});
  await page.route('http://whatrust.test/**',route=>{
   const name = new URL(route.request().url()).pathname.slice(1) || 'index.html';
   if (name.includes('..')) return route.abort();
   const file = path.join('settings-ui',name);
   if (!fs.existsSync(file)) return route.fulfill({status:404,body:''});
   route.fulfill({body:fs.readFileSync(file),contentType:name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html'});
  });
  await page.addInitScript(()=>{
   window.__WR_LANG='en';
   window.__TAURI__={core:{invoke:async(cmd)=>{
    if(cmd==='get_translation_settings')return {preferences:{enabled:false,engine:'deepl-free',incoming_target:'zh',outgoing_target:'en'},deepl_configured:false,volcengine_configured:false};
    if(cmd==='get_settings')return {platform:'macos',language:'en',hotkey:'CmdOrCtrl+Shift+W',blur_hotkey:'CmdOrCtrl+Shift+B',zoom:1,proxy_mode:'off',quiet_start:'22:00',quiet_end:'08:00'};
    if(cmd==='list_accounts')return {accounts:[]};
    if(cmd==='notification_diagnostics')return {accounts:[],adapters:{},native:{},activity:[],history:[]};
    return {};
   }}};
  });
  await page.goto('http://whatrust.test/');
  const link=page.locator('a[href="#sec-traducao"]');
  await link.waitFor();
  assert.notEqual(await link.locator('svg path').getAttribute('d'),'undefined','compact navigation needs a real translation icon');
  assert.ok((await link.locator('svg path').getAttribute('d')).startsWith('M'),'icon has SVG path data');
  assert.equal(await link.getAttribute('title'),'Translation');
  await link.click();
  assert.equal(await page.locator('#sec-traducao').isVisible(),true);
  assert.equal(await page.locator('#translation_incoming_target').inputValue(),'zh');
  assert.equal(await page.locator('#translation_outgoing_target').inputValue(),'en');
  const about=page.locator('.settings-nav .nav-about');
  await about.click();
  assert.equal(await page.locator('#sec-atualizacoes').isVisible(),true,'bottom navigation remains reachable in a short window');
  await page.setViewportSize({width:1000,height:760});
  await link.click();
  assert.notEqual(await link.evaluate(e=>getComputedStyle(e).fontSize),'0px','wide window shows Translation text');
  console.log('PASS settings navigation at 440×520 and 1000×760: translation icon, tooltip, navigation, language fields, sidebar scrolling');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
