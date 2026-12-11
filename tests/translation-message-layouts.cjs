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
   <div id="outgoing" class="message-out" data-id="true_me_1"><span class="selectable-text">A sent message</span><div data-testid="quoted-message" data-id="false_alice_quote"><span class="selectable-text">Quoted text</span></div></div>
   <div role="row" data-id="opaque-message"><div data-virtualized="true"><div id="modern" data-testid="msg-container"><div data-pre-plain-text="[time] Alice:"><div data-testid="quoted-message"><span class="selectable-text">Quoted text</span></div><div><span class="selectable-text">Modern group message</span></div><div data-testid="msg-meta"><span dir="auto">01:25</span></div></div></div></div></div>
   <div class="message-in" data-id="false_alice_mixed"><div id="mixed" data-testid="msg-container"><span data-testid="selectable-text">Mixed markers</span></div></div>
   <div id="image-only" data-testid="msg-container"><img alt="Photo"><div data-testid="msg-meta"><span dir="auto">01:24</span></div></div>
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
  async function clickTranslate(id) {
   const message=page.locator('#'+id);
   await message.hover();
   await message.getByRole('button',{name:'Translate → zh',exact:true}).click();
  }
  await page.waitForFunction(()=>document.querySelectorAll('[data-wr-translation="history"]').length===7,{},{timeout:5000});
  for(const id of ['legacy','id-only','test-id','wrapper-only','outgoing','modern','mixed'])assert.equal(await page.locator('#'+id+' [data-wr-translation="history"]').count(),1,id+' has one button');
  assert.equal(await page.locator('#system [data-wr-translation]').count(),0);
  assert.equal(await page.locator('#image-only [data-wr-translation]').count(),0);
  assert.equal(await page.locator('[data-testid="quoted-message"] [data-wr-translation]').count(),0);
  assert.equal(await page.evaluate(()=>requests.length),0,'no automatic disclosure');
  await clickTranslate('id-only');
  await page.waitForFunction(()=>requests.length===1);
  assert.equal(await page.evaluate(()=>requests[0].text),'Hello\nworld 😀','request contains full text with line break and emoji, excluding quoted content');
  await page.locator('#id-only [data-wr-translation] [role="status"]').filter({hasText:'译文'}).waitFor();
  await clickTranslate('wrapper-only');
  await page.waitForFunction(()=>requests.length===2);
  assert.equal(await page.evaluate(()=>requests[1].text),'Hola','previous controls and translations are excluded from extraction');
  await page.locator('#test-id [data-testid="msg-text"]').evaluate(e=>{e.firstChild.data='Updated incoming message';});
  await page.waitForFunction(()=>document.querySelector('#test-id [data-wr-translation]').__sourceText==='Updated incoming message');
  await clickTranslate('test-id');
  await page.waitForFunction(()=>requests.length===3);
  assert.equal(await page.evaluate(()=>requests[2].text),'Updated incoming message','character-data edits rebind to the current message');
  await clickTranslate('outgoing');
  assert.deepEqual(await page.evaluate(()=>requests[3]),{text:'A sent message',direction:'incoming'},'sent history uses the reading language, without the quote');
  await clickTranslate('modern');
  assert.deepEqual(await page.evaluate(()=>requests[4]),{text:'Modern group message',direction:'incoming'},'directionless bubble excludes quoted text and the timestamp');

  // The history panel can render without #main and prepend an older batch
  // while keeping more than 150 recent messages mounted.
  await page.locator('#main').evaluate((main)=>{
   main.removeAttribute('id');
   main.setAttribute('role','main');
   const panel=document.createElement('section');
   panel.dataset.testid='conversation-panel-messages';
   for(let i=0;i<155;i++){
    const row=document.createElement('div');
    row.dataset.id='false_alice_recent'+i;
    row.innerHTML='<div data-pre-plain-text="[time] Alice:">Recent text</div>';
    panel.append(row);
   }
   main.replaceChildren(panel);
  });
  await page.waitForFunction(()=>document.querySelectorAll('[data-wr-translation="history"]').length===155);
  await page.getByTestId('conversation-panel-messages').evaluate((panel)=>{
   const older=document.createElement('div');
   older.id='older';
   older.dataset.id='false_alice_older';
   older.innerHTML='<div data-pre-plain-text="[time] Alice:">Older text</div>';
   panel.prepend(older);
  });
  const translateOlder=page.locator('#older').getByRole('button',{name:'Translate → zh',exact:true});
  await translateOlder.waitFor({timeout:2000});
  assert.equal(await page.evaluate(()=>requests.length),5,'loading older history sends no request');
  await clickTranslate('older');
  assert.equal(await page.evaluate(()=>requests[5].text),'Older text');
  await page.locator('#older [data-pre-plain-text]').evaluate((body)=>{body.textContent='';});
  await translateOlder.waitFor({state:'detached',timeout:2000});
  console.log('PASS message layouts: received and sent history, quotes, text edits, and older messages loaded before a long history');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
