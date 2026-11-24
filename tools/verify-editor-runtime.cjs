/* Run the local editor first, then node --experimental-websocket tools/verify-editor-runtime.cjs.
 * Edits through real mouse/keyboard input and verifies saved data in the Cocos scene.
 * Restores the starting project after verification, including on failure.
 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'artifacts/editor-runtime-check');
fs.mkdirSync(output, { recursive: true });
const profile = path.join(output, 'browser-' + Date.now());
const browser = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--no-default-browser-check',
  '--disable-background-timer-throttling', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const pending = new Map(), errors = [], sockets = [];
let socket, nextId = 0, original, apiPort;
async function api(route, data) {
  const response = await fetch('http://127.0.0.1:7460' + route, data ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  } : undefined);
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result;
}
function command(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId; pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function connect(url) {
  const connection = new WebSocket(url); sockets.push(connection);
  await new Promise((resolve, reject) => { connection.onopen = resolve; connection.onerror = reject; });
  connection.onmessage = event => {
    const message = JSON.parse(event.data);
    if (pending.has(message.id)) {
      const request = pending.get(message.id); pending.delete(message.id);
      message.error ? request.reject(Error(JSON.stringify(message.error))) : request.resolve(message.result);
    }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args.map(arg => arg.value || arg.description).join(' '));
  };
  socket = connection; await command('Runtime.enable'); await command('Page.enable');
  return connection;
}
async function evaluate(expression) {
  const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
}
async function until(expression, timeout = 90000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (await evaluate(expression)) return; await sleep(150); }
  throw Error('Timed out: ' + expression);
}
async function point(selector) {
  return evaluate(`(() => { const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; })()`);
}
async function clickAt(position) {
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', ...position, button: 'left', clickCount: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', ...position, button: 'left', clickCount: 1 });
  await sleep(70);
}
async function click(selector) { await clickAt(await point(selector)); }
async function fill(selector, value) {
  await click(selector);
  await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', modifiers: 2, windowsVirtualKeyCode: 65 });
  await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', modifiers: 2, windowsVirtualKeyCode: 65 });
  await command('Input.insertText', { text: String(value) });
  await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
}
async function cell(x, y) {
  return evaluate(`(() => { const r=document.querySelector('#map-canvas').getBoundingClientRect(); return {x:r.left+${x+.5}/48*r.width,y:r.top+${y+.5}/60*r.height}; })()`);
}
async function screenshot(name) {
  await sleep(100);
  const result = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(output, name + '.png'), Buffer.from(result.data, 'base64'));
}
async function main() {
  original = (await api('/api/project')).project;
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; !fs.existsSync(portFile) && i < 100; i++) await sleep(100);
  apiPort = fs.readFileSync(portFile, 'utf8').split('\n')[0].trim();
  const targets = await (await fetch(`http://127.0.0.1:${apiPort}/json/list`)).json();
  const editor = await connect(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await command('Page.navigate', { url: 'http://127.0.0.1:7460/' });
  await until('!document.querySelector("#save-button").disabled');
  assert.equal(await evaluate('document.querySelectorAll("#unit-table-body tr").length'), 5);
  await screenshot('editor-map');
  await click('[data-page="units"]');
  await fill('[data-kind="soldier"][data-unit-field="maxHp"]', 18);
  await fill('[data-kind="soldier"][data-unit-field="maxMana"]', 30);
  await fill('[data-kind="soldier"][data-unit-field="attacksPerSecond"]', 3);
  await screenshot('editor-unit-stats');
  await click('[data-page="map"]');
  await click('[data-tool="terrain:road"]'); await clickAt(await cell(26,42));
  await click('[data-tool="block"]'); await clickAt(await cell(26,43));
  await click('[data-tool="tree"]'); await clickAt(await cell(26,44));
  await click('[data-tool="soldier"]'); await clickAt(await cell(26,48));
  await click('[data-tool="select"]');
  const from = await cell(26,48), to = await cell(25,48);
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', ...from, button: 'left', clickCount: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseMoved', ...to, button: 'left', buttons: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', ...to, button: 'left', clickCount: 1 });
  await sleep(100);
  assert.equal(await evaluate('document.querySelector("#object-x").value'), '25');
  await click('#undo-button');
  assert.equal(await evaluate('document.querySelector("#spawn-count").textContent'), '3 个');
  await click('#redo-button');
  await click('[data-tool="prop:hay"]'); await clickAt(await cell(24,52));
  await click('#show-collision');
  await screenshot('editor-painted-map');
  await click('#save-button');
  await until('document.querySelector("#message").classList.contains("success")');
  const saved = await api('/api/project'), level = saved.project.maps.farm.level;
  assert.equal(saved.project.units.soldier.maxHp,18); assert.equal(saved.project.units.soldier.maxMana,30);
  assert.equal(saved.project.units.soldier.attacksPerSecond,3);
  assert.equal(level.ground[42][26],'road'); assert.equal(level.blocked[43][26],true);
  assert.ok(level.trees.some(tree=>tree.x===26 && tree.y===44));
  assert.ok(level.soldierSpawns.some(spawn=>spawn.x===25.5 && spawn.y===48.5));
  assert.ok(level.props.some(prop=>prop.kind==='hay' && prop.x===24 && prop.y===53));
  await click('#preview-button');
  await until('!document.querySelector("#save-button").disabled');
  let gameTarget;
  const start = Date.now();
  while (!gameTarget && Date.now()-start<90000) {
    const targets = await (await fetch(`http://127.0.0.1:${apiPort}/json/list`)).json();
    gameTarget = targets.find(target=>target.type==='page' && target.url.includes('7456'));
    if (!gameTarget) await sleep(150);
  }
  assert.ok(gameTarget,await evaluate('document.querySelector("#message").textContent'));
  await connect(gameTarget.webSocketDebuggerUrl);
  await command('Emulation.setDeviceMetricsOverride', { width: 393, height: 852, deviceScaleFactor: 2, mobile: true });
  await until('typeof cc!=="undefined" && !!cc.director.getScene()');
  const findController = `(() => {
    const find=node=>node.getComponents(cc.Component).find(c=>c.guideFlow)||node.children.map(find).find(Boolean);
    window.gameController=find(cc.director.getScene());return !!gameController?.model && !!gameController?.prologue;
  })()`;
  await until(findController);
  const actual = await evaluate(`(() => { const c=gameController,m=c.model;return {
    farm:!!c.farmMap,soldiers:m.units.filter(u=>u.kind==='soldier').map(u=>({hp:u.hp,mana:u.mana,damage:u.attackDamage,interval:u.attackInterval})),
    terrain:m.level.ground[42][26],blocked:m.level.blocked[43][26],tree:m.level.trees.some(t=>t.x===26&&t.y===44),
    hay:m.level.props.some(p=>p.kind==='hay'&&p.x===24&&p.y===53)}; })()`);
  assert.equal(actual.farm,true); assert.equal(actual.soldiers.length,3);
  assert.ok(actual.soldiers.every(soldier=>soldier.hp===18&&soldier.mana===30&&Math.abs(soldier.interval-1/3)<1e-9));
  assert.equal(actual.terrain,'road'); assert.equal(actual.blocked,true); assert.equal(actual.tree,true); assert.equal(actual.hay,true);
  await evaluate('gameController.advanceGuide();gameController.advanceGuide();gameController.advanceGuide()');
  await screenshot('editor-game-preview');
  assert.equal(errors.length,0,JSON.stringify(errors));
  socket=editor;
  await click('[data-page="units"]');
  await fill('[data-kind="soldier"][data-unit-field="maxHp"]', 19);
  await fill('[data-kind="soldier"][data-unit-field="maxMana"]', 35);
  await click('#preview-button');
  await until('!document.querySelector("#save-button").disabled');
  const reloadedTargets=await (await fetch(`http://127.0.0.1:${apiPort}/json/list`)).json();
  const reloaded=reloadedTargets.find(target=>target.type==='page' && target.url.includes('7456') && target.id!==gameTarget.id);
  assert.ok(reloaded,'Second test tab was opened');
  await connect(reloaded.webSocketDebuggerUrl);
  await until('typeof cc!=="undefined" && !!cc.director.getScene()'); await until(findController);
  assert.equal(await evaluate('gameController.model.units.find(unit=>unit.kind==="soldier").hp'),19);
  assert.equal(await evaluate('gameController.model.units.find(unit=>unit.kind==="soldier").mana'),35);
  socket=editor;
  await command('Emulation.setDeviceMetricsOverride', { width: 1100, height: 800, deviceScaleFactor: 1, mobile: false });
  await click('[data-page="units"]'); await screenshot('editor-unit-stats-1100');
  const report={date:new Date().toISOString(),method:'Real mouse/keyboard input in local editor, saved JSON/PNG checks and actual Cocos scene loading',
    verified:['unit fields','terrain paint','manual collision','tree placement','soldier placement and drag','undo/redo','prop placement','save','save and test','runtime stats and mana','runtime map changes','repeat playtest reads latest saved data'],actual,runtimeErrors:errors};
  fs.writeFileSync(path.join(root,'game/verification/editor-runtime.json'),JSON.stringify(report,null,2)+'\n');
  for(const name of ['editor-map','editor-unit-stats','editor-game-preview']) fs.copyFileSync(path.join(output,name+'.png'),path.join(root,'game/verification',name+'.png'));
  console.log(JSON.stringify({passed:true,checks:report.verified.length,errors:errors.length}));
}
main().catch(async error=>{
  console.error(error);try{await screenshot('failure')}catch{}process.exitCode=1;
}).finally(async()=>{
  if(original){try{const current=await api('/api/project');await api('/api/save',{project:original,revision:current.revision});console.log('Restored starting editor project.')}catch(error){console.error('Restore failed',error);process.exitCode=1}}
  for(const connection of sockets) connection.close(); browser.kill();
});
