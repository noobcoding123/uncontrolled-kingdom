/* Requires a Cocos Creator 3.8.6 preview on :7456.
 * Run with node --experimental-websocket tools/verify-melee-runtime.cjs.
 * Loads both real scenes, then checks controlled combat fixtures through the
 * controller's normal update method using the real Cocos renderer and resources.
 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'artifacts/melee-runtime');
fs.mkdirSync(output, { recursive: true });
const profile = path.join(output, 'browser-' + Date.now());
const browser = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
  '--no-default-browser-check', '--remote-debugging-port=0',
  '--disable-background-timer-throttling', '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const pending = new Map(), errors = [];
let socket, nextId = 0;

function command(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
}
async function until(expression) {
  const start = Date.now();
  while (Date.now() - start < 45000) {
    if (await evaluate(expression)) return;
    await sleep(150);
  }
  throw new Error('Timed out waiting for ' + expression);
}
const findController = `(() => {
  const find = node => node.getComponents(cc.Component).find(c => c.guideFlow) || node.children.map(find).find(Boolean);
  window.gameController = find(cc.director.getScene());
  return !!window.gameController?.model && !!window.gameController?.prologue;
})()`;
async function clickLabel(text) {
  const label = JSON.stringify(text);
  await until(`gameController.root.getComponentsInChildren(cc.Label).some(l => l.string === ${label} && l.node.activeInHierarchy)`);
  const point = await evaluate(`(() => {
    const c = gameController;
    const label = c.root.getComponentsInChildren(cc.Label).find(l => l.string === ${label} && l.node.activeInHierarchy);
    const screen = c.root.getComponent(cc.Canvas).cameraComponent.worldToScreen(label.node.worldPosition);
    const canvas = document.querySelector('#GameCanvas'), rect = canvas.getBoundingClientRect();
    return {x: rect.left + screen.x / canvas.width * rect.width,
      y: rect.top + (canvas.height - screen.y) / canvas.height * rect.height};
  })()`);
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
  await sleep(120);
}
async function screenshot(name) {
  await sleep(80);
  const result = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(output, name + '.png'), Buffer.from(result.data, 'base64'));
}

async function main() {
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; !fs.existsSync(portFile) && i < 100; i++) await sleep(100);
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0].trim();
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const request = pending.get(message.id);
      pending.delete(message.id);
      message.error ? request.reject(new Error(JSON.stringify(message.error))) : request.resolve(message.result);
    }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(message.params.args.map(arg => arg.value || arg.description).join(' '));
    }
  };
  await command('Runtime.enable');
  await command('Page.enable');
  await command('Emulation.setDeviceMetricsOverride', { width: 393, height: 852, deviceScaleFactor: 2, mobile: true });
  await command('Page.addScriptToEvaluateOnNewDocument', {
    source: 'document.addEventListener("DOMContentLoaded", () => document.querySelector("#view-select")?.setAttribute("value", "WebpageFullScreen"))',
  });
  const tutorialScene = JSON.parse(fs.readFileSync(path.join(root,'game/assets/scenes/Tutorial.scene.meta'),'utf8')).uuid;
  await command('Page.navigate', { url: 'http://127.0.0.1:7456/?autoReload=false&scene=' + tutorialScene });
  await until('typeof cc !== "undefined" && !!cc.director.getScene()');
  await until(findController);
  assert.equal(await evaluate('gameController.frames.get("characters/zombie/attack/2").length'), 8);
  await clickLabel('前往湖畔村落 →');
  await clickLabel('听她说下去 →');
  await clickLabel('听她说下去 →');
  await clickLabel('记住约定 · 开始召唤');

  // Unlocking the farm here is fixture setup. Scene entry and texture loading use
  // the same controller path as the level selection screen.
  await evaluate('gameController.campaign.complete(0); gameController.enterLevel(1)');
  await until(findController + ' && !!gameController.farmMap');
  await evaluate('gameController.advanceGuide(); gameController.advanceGuide(); gameController.advanceGuide()');
  const resources = await evaluate(`['zombie', 'skeleton', 'soldier'].map(kind => ({kind,
    directions: Array.from({length: 8}, (_,direction) => gameController.frames.get('characters/' + kind + '/attack/' + direction).length)
  }))`);
  assert.ok(resources.every(item => item.directions.every(length => length === 8)));
  const farmSoldiers = await evaluate(`gameController.model.units.filter(unit => unit.kind === 'soldier')
    .map(unit => ({hp:unit.hp, damage:unit.attackDamage, interval:unit.attackInterval}))`);
  assert.equal(farmSoldiers.length, 2);
  assert.ok(farmSoldiers.every(unit => unit.hp === 15 && unit.damage === 5 && Math.abs(unit.interval - .425/1.2) < 1e-9));
  await screenshot('soldiers-first-farm-mobile');
  const markerPoints = await evaluate(`(() => {
    const c=gameController, m=c.model, camera=c.root.getComponent(cc.Canvas).cameraComponent;
    return m.units.filter(unit => unit.kind === 'soldier').map(unit => {
      const local=new cc.Vec3(unit.x/m.level.width*128-64,80-unit.y/m.level.height*160,0);
      const world=c.farmMap.minimap.worldPosition.clone(), scale=c.farmMap.minimap.worldScale;
      world.x+=local.x*scale.x; world.y+=local.y*scale.y;
      const screen=camera.worldToScreen(world);
      return {x:Math.round(screen.x),y:Math.round(document.querySelector('#GameCanvas').height-screen.y)};
    });
  })()`);
  const initialImage=await sharp(path.join(output,'soldiers-first-farm-mobile.png')).removeAlpha().raw().toBuffer({resolveWithObject:true});
  for(const point of markerPoints) {
    const index=(point.y*initialImage.info.width+point.x)*3;
    const color=[...initialImage.data.subarray(index,index+3)];
    assert.ok(color[0]>220 && color[1]<110 && color[2]<110, 'Soldier minimap marker must render red: '+color);
  }

  // Exercise the complete farm through ordinary deployment and real engine ticks.
  await evaluate(`(() => {
    const c=gameController; c.model.reset(19); c.syncActors(); c.changeSpeed(4);
    const guards=new Set(c.model.units.filter(unit=>unit.kind==='soldier').map(unit=>unit.id));
    window.naturalHits=[];
    const drain=c.model.drainEvents.bind(c.model);
    c.model.drainEvents=()=>{const events=drain();
      naturalHits.push(...events.filter(event=>event.type==='hit').map(event=>({...event,
        sourceKind:guards.has(event.sourceId)?'soldier':c.model.units.find(unit=>unit.id===event.sourceId)?.kind})));
      return events;};
    for(const kind of ['zombie','zombie','zombie','skeleton','skeleton','skeleton']) {
      c.guideFlow.selectSummon(kind); c.selectedKind=kind; c.selected=true;
      const cells=[];
      for(let y=48;y<52;y++) for(let x=18;x<27;x++) if(!c.model.placementError(x,y,kind)) {
        cells.push({x,y,distance:Math.hypot(x+.5-21.5,y+.5-46.5)});
      }
      cells.sort((a,b)=>a.distance-b.distance); c.deployAt(cells[0].x,cells[0].y);
    }
  })()`);
  await until('gameController.model.finished');
  const farmBattle = await evaluate(`({phase:gameController.model.phase,elapsed:gameController.model.elapsed,
    converted:gameController.model.converted,killed:gameController.model.deadHumans,
    alliedDeaths:gameController.model.deadFriendlies,soldiers:gameController.model.soldierCount,
    soldierHits:naturalHits.filter(event=>event.sourceKind==='soldier').length,
    undeadHits:naturalHits.filter(event=>event.sourceKind!=='soldier').length})`);
  assert.equal(farmBattle.phase,'won');
  assert.equal(farmBattle.converted+farmBattle.killed,22);
  assert.equal(farmBattle.soldiers,0);
  assert.ok(farmBattle.soldierHits>0 && farmBattle.undeadHits>0);
  await until('!!gameController.root.getChildByName("Victory")');
  await screenshot('soldiers-farm-victory-mobile');
  await clickLabel('再试一次');
  assert.equal(await evaluate('gameController.model.soldierCount'),2);

  await evaluate(`window.prepareMeleeFixture = (kind, direction, rate, lethal) => {
    const c = gameController, level = c.model.level, Simulation = c.model.constructor;
    c.enabled = false;
    for (const actor of c.actorViews.values()) actor.node.destroy();
    c.actorViews.clear(); c.feedback.reset(); c.victoryDelay = -1; c.clock = 0; c.hasWon = false;
    c.guideFlow.restart(); c.prologue.refresh(); c.playback.request(rate);
    let target;
    for (let y = 42; y < 54 && !target; y++) for (let x = 11; x < 27 && !target; x++) {
      if ([-1,0,1].every(dy => [-1,0,1].every(dx => !level.blocked[y+dy][x+dx]))) target = {x:x+.5,y:y+.5};
    }
    if (!target) throw new Error('No clear combat fixture position');
    c.model = new Simulation(level, {farmerCount:1, farmwomanCount:0, humanPositions:[target],
      deploymentMinRow:0, initialZombies:1, initialSkeletons:1, humanWalkSpeed:0, humanRunSpeed:0,
      humanMaxHp: lethal ? (kind === 'zombie' ? 5 : 10) : 30});
    const result = c.model.deploy(target.x + 2, target.y, kind);
    if (!result.ok) throw new Error(result.reason);
    const source = c.model.units.at(-1);
    const vectors = [[0,-1],[-1,0],[0,1],[1,0],[-1,-1],[1,-1],[-1,1],[1,1]];
    const [dx,dy] = vectors[direction], length = Math.hypot(dx,dy);
    source.x = target.x - dx/length*.5; source.y = target.y - dy/length*.5;
    source.direction = direction;
    c.farmMap.viewport.moveTo(target.x*32-320, target.y*32-480); c.farmMap.refreshView();
    c.syncActors(); c.refreshHUD();
    window.fixtureSource = source;
    window.fixtureHits = [];
    const drain = c.model.drainEvents.bind(c.model);
    c.model.drainEvents = () => { const events = drain(); fixtureHits.push(...events.filter(e => e.type === 'hit')); return events; };
  }`);

  const report = { date: new Date().toISOString(), engine: 'Cocos Creator 3.8.6', resources, farmSoldiers, farmBattle,
    method: 'Actual Cocos scene loading and renderer; controlled encounter fixtures use TutorialController.update and Simulation.advance', cases: [] };
  for (const kind of ['zombie', 'skeleton']) for (const direction of [0,1,2,3,4,5,6,7]) {
    const result = await evaluate(`(() => {
      prepareMeleeFixture('${kind}', ${direction}, 1, false);
      const c = gameController, source = fixtureSource, frames = [];
      let hitFrame, healthBeforeHit;
      for (let i=0; i<35; i++) {
        const count = fixtureHits.length;
        c.update(1/60);
        const actor = c.actorViews.get(source.id), frame = actor.body.spriteFrame;
        const attack = c.frames.get('characters/${kind}/attack/${direction}');
        const index = attack.indexOf(frame);
        if (index >= 0) frames.push(index);
        if (!fixtureHits.length) healthBeforeHit = c.model.units[0].hp;
        if (fixtureHits.length > count) hitFrame = attack.indexOf(frame);
      }
      c.model.paused = true;
      const actor = c.actorViews.get(source.id), before = actor.body.spriteFrame;
      const remaining = actor.attackRemaining, elapsed = source.attackElapsed;
      c.update(.2);
      return {kind:'${kind}', direction:${direction}, frames:[...new Set(frames)], hitFrame, healthBeforeHit,
        paused: before === actor.body.spriteFrame && remaining === actor.attackRemaining && elapsed === source.attackElapsed};
    })()`);
    assert.deepEqual(result.frames, [0,1,2,3,4,5,6,7]);
    assert.equal(result.hitFrame, 4);
    assert.equal(result.healthBeforeHit, 30);
    assert.equal(result.paused, true);
    report.cases.push(result);
  }
  for (const kind of ['zombie', 'skeleton']) for (const rate of [1,2,4]) for (const fps of [15,30,60]) {
    const result = await evaluate(`(() => {
      prepareMeleeFixture('${kind}', 3, ${rate}, true);
      const c = gameController, source = fixtureSource;
      for (let i=0; !fixtureHits.length && i<120; i++) c.update(1/${fps});
      const actor = c.actorViews.get(source.id), attack = c.frames.get('characters/${kind}/attack/3');
      const hitFrame = attack.indexOf(actor.body.spriteFrame), won = c.model.phase === 'won';
      c.model.paused = true;
      const remaining = actor.attackRemaining;
      c.update(.2);
      const paused = remaining === actor.attackRemaining;
      c.model.paused = false;
      for (let i=0; i<Math.ceil(.2*${fps}/${rate}); i++) c.update(1/${fps});
      return {kind:'${kind}', rate:${rate}, fps:${fps}, hitFrame, won, paused,
        recovered:actor.attackRemaining === 0,
        idle:c.frames.get('characters/${kind}/idle/3').includes(actor.body.spriteFrame),
        hits:fixtureHits.length};
    })()`);
    assert.equal(result.hitFrame, 4);
    assert.equal(result.won, true);
    assert.equal(result.paused, true);
    assert.equal(result.recovered, true);
    assert.equal(result.idle, true);
    assert.equal(result.hits, 1);
    report.cases.push(result);
  }
  for (const kind of ['zombie', 'skeleton']) {
    await evaluate(`prepareMeleeFixture('${kind}', 3, 1, false);
      while (!fixtureHits.length) gameController.update(1/60)`);
    await screenshot(kind + '-melee-contact-mobile');
  }
  await evaluate(`window.prepareSoldierFixture = (direction, duel=false) => {
    prepareMeleeFixture('zombie',direction,1,false);
    const c=gameController, level=c.model.level, Simulation=c.model.constructor;
    const target={x:fixtureSource.x,y:fixtureSource.y};
    for(const actor of c.actorViews.values()) actor.node.destroy(); c.actorViews.clear(); c.feedback.reset();
    c.model=new Simulation(level,{farmerCount:0,farmwomanCount:0,humanPositions:[],soldierCount:1,
      soldierPositions:[target],deploymentMinRow:0,initialZombies:1,initialSkeletons:0,
      zombieMaxHp:duel?10:100,zombieAttackDamage:duel?5:.01,zombieRunSpeed:0,soldierRunSpeed:0});
    const result=c.model.deploy(target.x+2,target.y);
    if(!result.ok) throw new Error(result.reason);
    const [dx,dy]=[[0,-1],[-1,0],[0,1],[1,0],[-1,-1],[1,-1],[-1,1],[1,1]][direction];
    const length=Math.hypot(dx,dy), ally=c.model.units.at(-1);
    ally.x=target.x+dx/length*.5; ally.y=target.y+dy/length*.5;
    window.fixtureSource=c.model.units[0]; fixtureSource.direction=direction;
    window.fixtureHits=[];
    const drain=c.model.drainEvents.bind(c.model);
    c.model.drainEvents=()=>{const events=drain();fixtureHits.push(...events.filter(event=>event.type==='hit'));return events;};
    c.syncActors();c.refreshHUD();
  }`);
  for(const direction of [0,1,2,3,4,5,6,7]) {
    const result=await evaluate(`(() => {
      prepareSoldierFixture(${direction});
      const c=gameController, frames=[], source=fixtureSource, attack=c.frames.get('characters/soldier/attack/${direction}');
      let hitFrame;
      for(let i=0;i<32;i++) {
        const count=fixtureHits.filter(event=>event.sourceId===source.id).length;
        c.update(1/60);
        const frame=attack.indexOf(c.actorViews.get(source.id).body.spriteFrame);
        if(frame>=0) frames.push(frame);
        if(fixtureHits.filter(event=>event.sourceId===source.id).length>count) hitFrame=frame;
      }
      c.model.paused=true;
      const actor=c.actorViews.get(source.id), before=actor.body.spriteFrame, remaining=actor.attackRemaining;
      c.update(.2);
      return {kind:'soldier',direction:${direction},frames:[...new Set(frames)],hitFrame,
        paused:before===actor.body.spriteFrame && remaining===actor.attackRemaining};
    })()`);
    assert.deepEqual(result.frames,[0,1,2,3,4,5,6,7]);
    assert.equal(result.hitFrame,4); assert.equal(result.paused,true);
    report.cases.push(result);
  }
  await evaluate(`prepareSoldierFixture(3);while(!fixtureHits.some(event=>event.sourceId===fixtureSource.id))gameController.update(1/60)`);
  await screenshot('soldier-melee-contact-mobile');
  await evaluate(`prepareSoldierFixture(3,true); for(let i=0;i<150;i++)gameController.update(1/60)`);
  assert.equal(await evaluate('gameController.model.phase'),'lost');
  assert.equal(await evaluate('!!gameController.root.getChildByName("Defeat")'),true);
  await screenshot('soldier-defeat-mobile');
  await clickLabel('再试一次');
  assert.equal(await evaluate('gameController.model.phase'),'ready');
  assert.equal(await evaluate('gameController.model.units.find(unit=>unit.kind==="soldier").hp'),15);
  assert.equal(errors.length, 0, JSON.stringify(errors));
  report.runtimeErrors = errors;
  fs.writeFileSync(path.join(root, 'game/verification/melee-runtime.json'), JSON.stringify(report, null, 2) + '\n');
  for (const kind of ['zombie', 'skeleton']) fs.copyFileSync(path.join(output, kind + '-melee-contact-mobile.png'),
    path.join(root, 'game/verification', kind + '-melee-contact-mobile.png'));
  for(const name of ['soldiers-first-farm-mobile','soldiers-farm-victory-mobile','soldier-melee-contact-mobile','soldier-defeat-mobile']) {
    fs.copyFileSync(path.join(output,name+'.png'),path.join(root,'game/verification',name+'.png'));
  }
  console.log(JSON.stringify({ passed: true, cases: report.cases.length, runtimeErrors: errors.length }));
}
main().catch(async error => {
  console.error(error);
  try { await screenshot('failure'); } catch { /* Preserve the original failure. */ }
  process.exitCode = 1;
}).finally(() => {
  if (socket) socket.close();
  browser.kill();
});
