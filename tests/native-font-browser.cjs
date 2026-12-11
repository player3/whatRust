// Node + Playwright + Chromium. macOS chooses SF at runtime; Linux verifies CSS behavior.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
(async () => {
 const browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium', args:['--no-sandbox']});
 try {
  const page = await browser.newPage({viewport:{width:1100,height:700}});
  await page.route('https://web.whatsapp.com/**',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><style>
   :root{--font-family:Arial}body{font:16px var(--font-family)}#app{display:flex;height:600px;position:relative}
   nav{flex:0 0 64px}#sidebar{flex:0 0 45%;min-width:440px}#conversation{flex:1}
   #drawer-layer{position:absolute;inset:0;display:flex;pointer-events:none}
   [data-testid="drawer-left"]{margin-left:64px;flex:0 0 40%;max-width:40%}
   [data-testid="drawer-middle"]{flex:1;border-left:1px solid gray}
   #pane-side span{font-size:16px;font-weight:400}code{font-family:monospace}strong{font-weight:700}.icon{font-family:"test-icon-font"}
  </style><div id="app"><nav></nav><div id="drawer-layer"><div data-testid="drawer-left"></div><div data-testid="drawer-middle"></div></div><div id="sidebar"><header>Chats</header><div id="side"><div id="pane-side">
   <div role="row"><span id="title" title="Contact" dir="auto">Contact 联系人</span>
   <div data-testid="cell-frame-secondary"><span id="preview" dir="auto" title="Hello">Hello 你好</span></div>
   <div data-testid="cell-frame-primary-detail"><span id="time" dir="auto">03:08</span></div></div>
  </div></div></div><div id="conversation"><div id="message">A message <strong>emphasis</strong> <code>const n = 1;</code><span class="icon">icon</span></div><div contenteditable="true" id="composer">Draft</div><button>Button</button></div></div>`}));
  await page.addInitScript({content:fs.readFileSync('src-tauri/resources/native-font.js','utf8')});
  await page.goto('https://web.whatsapp.com/');
  const css = await page.evaluate(()=>{
   const style=s=>getComputedStyle(document.querySelector(s));
   return {body:style('body').fontFamily,message:style('#message').fontFamily,composer:style('#composer').fontFamily,title:style('#title').fontWeight,code:style('code').fontFamily,bold:style('strong').fontWeight,icon:style('.icon').fontFamily,
    sizes:['#title','#preview','#time','#message','header'].map(selector=>style(selector).fontSize)};
  });
  for(const key of ['body','message','composer']) assert.ok(css[key].startsWith('-apple-system'),`${key} uses the native stack`);
  assert.equal(css.title,'600'); assert.equal(css.bold,'700'); assert.equal(css.code,'monospace'); assert.ok(css.icon.includes('test-icon-font'));
  assert.deepEqual(css.sizes,['14px','13px','12px','16px','16px'],'only chat row text is reduced');
  await page.evaluate(()=>{document.querySelector('[role="row"]').insertAdjacentHTML('beforeend','<span title="New chat" dir="auto" id="new-chat">New chat</span>');});
  assert.equal(await page.locator('#new-chat').evaluate(e=>getComputedStyle(e).fontWeight),'600','newly rendered chats inherit native title styling');
  const handle = page.getByRole('separator');
  await handle.waitFor();
  const sidebar = page.locator('#sidebar');
  const drawer = page.getByTestId('drawer-middle');
  async function checkDivider() {
   const list = await sidebar.boundingBox();
   const edge = await drawer.boundingBox();
   assert.equal(edge.x,list.x+list.width,'the native border follows the edge of the chat list');
   assert.equal(await drawer.evaluate(e=>getComputedStyle(e).borderLeftWidth),'1px','the native border is retained');
  }
  assert.equal((await sidebar.boundingBox()).width,360);
  await checkDivider();
  const divider = await handle.boundingBox();
  const dividerX = divider.x + divider.width / 2;
  const dividerY = divider.y + divider.height / 2;
  await page.mouse.move(dividerX,dividerY);
  await page.mouse.down();
  await page.mouse.move(dividerX-48,dividerY,{steps:6});
  await page.mouse.up();
  assert.equal((await sidebar.boundingBox()).width,312);
  await checkDivider();
  await page.locator('#drawer-layer').evaluate(el=>{
   const replacement = el.cloneNode(true);
   const leftDrawer = replacement.querySelector('[data-testid="drawer-left"]');
   leftDrawer.removeAttribute('data-wr-chat-drawer');
   leftDrawer.style.removeProperty('--wr-chat-width');
   el.replaceWith(replacement);
  });
  await page.waitForFunction(() => {
   const list = document.getElementById('sidebar').getBoundingClientRect();
   return document.querySelector('[data-testid="drawer-middle"]').getBoundingClientRect().left === list.right;
  });
  await page.reload();
  await handle.waitFor();
  assert.equal((await sidebar.boundingBox()).width,312,'dragged width persists across reloads');
  await handle.focus();
  await page.keyboard.press('ArrowRight');
  assert.equal((await sidebar.boundingBox()).width,328,'keyboard adjusts the divider');
  await page.setViewportSize({width:700,height:700});
  await handle.waitFor({state:'detached'});
  await page.setViewportSize({width:1100,height:700});
  await handle.waitFor();
  assert.equal((await sidebar.boundingBox()).width,328,'the normal layout resumes above the narrow breakpoint');
  await checkDivider();
  await handle.dblclick();
  assert.equal((await sidebar.boundingBox()).width,360);
  await page.addScriptTag({content:fs.readFileSync('src-tauri/resources/native-font.js','utf8')});
  assert.equal(await page.locator('#whatrust-native-font').count(),1,'reinjection does not duplicate styles');
  const foreign = await browser.newPage();
  await foreign.route('https://example.test/**',route=>route.fulfill({contentType:'text/html',body:'<p>Other site</p>'}));
  await foreign.addInitScript({content:fs.readFileSync('src-tauri/resources/native-font.js','utf8')});
  await foreign.goto('https://example.test/');
  assert.equal(await foreign.locator('#whatrust-native-font').count(),0,'no styles on another origin');
  console.log('PASS native font and sidebar: scoped sizes, retained code/icons/emphasis, drag and keyboard resize, persistence, narrow layout and origin guards');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
