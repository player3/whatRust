// Additional WhatsApp message layouts: explicit direction ids and nested containers.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try {
  const page=await browser.newPage();
  await page.route('https://web.whatsapp.com/**',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><div id="main"><header>Alice</header>
   <div id="legacy" class="message-in"><div data-id="false_alice_1"><span class="selectable-text">Bonjour</span></div></div>
   <div id="id-only" data-id="false_alice_2"><div class="copyable-text" data-pre-plain-text="[time] Alice:"><div data-testid="quoted-message"><span class="selectable-text">Quoted secret</span></div><span class="selectable-text">Hello<br>world <img alt="😀"></span></div></div>
   <div id="test-id" data-id="false_alice_3"><span data-testid="msg-text">Guten Tag</span></div>
   <div id="wrapper-only" data-id="false_alice_4"><div class="copyable-text" data-pre-plain-text="[time] Alice:">Hola</div></div>
   <div id="outgoing" class="message-out" data-id="true_me_1"><span class="selectable-text">Do not translate automatically</span><div data-testid="quoted-message" data-id="false_alice_quote"><span class="selectable-text">Quoted text</span></div></div>
   <div id="system" data-id="false_alice_5">Encryption notice</div>
   <footer><div role="textbox" contenteditable="true">Draft</div></footer></div>`}));
  await page.addInitScript(()=>{
   window.requests=[];
   window.__TAURI__={core:{invoke:async(cmd,args)=>{
    if(cmd==='translation_state')return {enabled:true,engine:'deepl-free',incoming_target:'zh',outgoing_target:'en'};
    requests.push(args);return '译文';
   }}};
  });
  await page.addInitScript({content:fs.readFileSync('src-tauri/resources/translation.js','utf8')});
  await page.goto('https://web.whatsapp.com/');
  await page.waitForFunction(()=>document.querySelectorAll('[data-wr-translation="incoming"]').length===4);
  for(const id of ['legacy','id-only','test-id','wrapper-only'])assert.equal(await page.locator('#'+id+' [data-wr-translation="incoming"]').count(),1,id+' has one button');
  assert.equal(await page.locator('#outgoing [data-wr-translation]').count(),0);
  assert.equal(await page.locator('#system [data-wr-translation]').count(),0);
  assert.equal(await page.locator('[data-testid="quoted-message"] [data-wr-translation]').count(),0);
  assert.equal(await page.evaluate(()=>requests.length),0,'no automatic disclosure');
  await page.locator('#id-only').getByRole('button',{name:'Translate → zh',exact:true}).click();
  await page.waitForFunction(()=>requests.length===1);
  assert.equal(await page.evaluate(()=>requests[0].text),'Hello\nworld 😀','request contains full text with line break and emoji, excluding quoted content');
  await page.locator('#id-only [data-wr-translation] [role="status"]').filter({hasText:'译文'}).waitFor();
  await page.locator('#wrapper-only').getByRole('button',{name:'Translate → zh',exact:true}).click();
  await page.waitForFunction(()=>requests.length===2);
  assert.equal(await page.evaluate(()=>requests[1].text),'Hola','previous controls and translations are excluded from extraction');
  await page.locator('#test-id [data-testid="msg-text"]').evaluate(e=>{e.firstChild.data='Updated incoming message';});
  await page.waitForFunction(()=>document.querySelector('#test-id [data-wr-translation]').__sourceText==='Updated incoming message');
  await page.locator('#test-id').getByRole('button',{name:'Translate → zh',exact:true}).click();
  await page.waitForFunction(()=>requests.length===3);
  assert.equal(await page.evaluate(()=>requests[2].text),'Updated incoming message','character-data edits rebind to the current message');
  console.log('PASS incoming layouts: legacy/nested/id-only/body/test-id, deduplication, quote/outgoing/system exclusion, full text/emoji, character-data edits');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
