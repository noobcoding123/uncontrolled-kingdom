/* Requires an open Cocos 3.8.6 preview on :7456. Run with node --experimental-websocket.
 * Uses real browser mouse/touch input; never advances or mutates the simulation.
 */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.join(root,'artifacts/prologue-runtime');
fs.mkdirSync(out,{recursive:true});
const profile=path.join(out,'browser-'+Date.now());
const child=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--disable-gpu','--no-sandbox','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--disable-background-timer-throttling','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let ws,id=0;const pending=new Map(),errors=[];
function command(method,params={}){return new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});ws.send(JSON.stringify({id:n,method,params}))})}
async function evaluate(expression){const r=await command('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result.value}
async function until(expression,timeout=30000){const start=Date.now();while(Date.now()-start<timeout){if(await evaluate(expression))return;await sleep(150)}throw Error('Timed out: '+expression)}
async function snapshot(){return evaluate('(()=>{const c=window.gameController;return {stage:c.guideFlow.stage,paused:c.model.paused,remaining:c.model.remainingZombies,converted:c.model.converted,humans:c.model.humanCount,zombies:c.model.zombieCount,elapsed:c.model.elapsed,phase:c.model.phase,comic:c.prologue.busy,hint:c.hint.string}})()')}
async function coords(expression){return evaluate(`(()=>{const c=window.gameController;const world=${expression};const cam=c.root.getComponent(cc.Canvas).cameraComponent;const p=cam.worldToScreen(world);const canvas=document.querySelector('#GameCanvas'),r=canvas.getBoundingClientRect();return {x:r.left+p.x/canvas.width*r.width,y:r.top+(canvas.height-p.y)/canvas.height*r.height}})()`)}
let touch=false;
async function tapPoint(p){if(touch){await command('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x,y:p.y,radiusX:1,radiusY:1,force:1,id:1}]});await sleep(40);await command('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}else{await command('Input.dispatchMouseEvent',{type:'mousePressed',x:p.x,y:p.y,button:'left',clickCount:1});await command('Input.dispatchMouseEvent',{type:'mouseReleased',x:p.x,y:p.y,button:'left',clickCount:1})}await sleep(160)}
async function tap(x,y){return tapPoint(await coords(`new cc.Vec3(c.root.worldPosition.x+${x},c.root.worldPosition.y+${y},c.root.worldPosition.z)`))}
async function click(text){const literal=JSON.stringify(text);await until(`window.gameController.root.getComponentsInChildren(cc.Label).some(l=>l.string===${literal}&&l.node.activeInHierarchy)`);return tapPoint(await coords(`c.root.getComponentsInChildren(cc.Label).find(l=>l.string===${literal}&&l.node.activeInHierarchy).node.worldPosition`))}
async function screenshot(name){const image=await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(image.data,'base64'))}
async function chooseCell(){return evaluate('(()=>{const c=window.gameController,m=c.model;let best=null;for(let y=m.rules.deploymentMinRow;y<m.level.height;y++)for(let x=0;x<m.level.width;x++){if(m.placementError(x,y))continue;const score=Math.min(...m.units.filter(u=>u.kind!=="zombie").map(u=>Math.hypot(u.x-x-.5,u.y-y-.5)));if(score<1.5)continue;if(!best||score<best.score)best={x:x+.5,y:y+.5,score}}return best})()')}
async function tapCell(cell){await tap(cell.x*32-320,520-cell.y*32)}
(async()=>{try{
 const portFile=path.join(profile,'DevToolsActivePort');for(let i=0;!fs.existsSync(portFile)&&i<100;i++)await sleep(100);
 const port=fs.readFileSync(portFile,'utf8').split(String.fromCharCode(10))[0].trim();
 const targets=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject});
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result)}if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails);if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')errors.push(m.params.args.map(a=>a.value||a.description).join(' '))};
 await command('Runtime.enable');await command('Page.enable');
 await command('Page.addScriptToEvaluateOnNewDocument',{source:'document.addEventListener("DOMContentLoaded",()=>document.querySelector("#view-select")?.setAttribute("value","WebpageFullScreen"))'});
 const report={date:'2026-11-22',engine:'Cocos Creator 3.8.6',method:'Real canvas mouse and touch input in editor webpage fullscreen preview; no simulation fast-forward',cases:[],runtimeErrors:errors,notTested:['Physical Android and WeChat devices']};
 const cases=process.argv.includes('--setup-only')?[[393,852,2,false]]:[[393,852,2,true],[900,1000,1,false],[360,640,2,false]];
 for(const [width,height,dpr,full] of cases){
  touch=width<500;await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:dpr,mobile:touch});
  await command('Emulation.setTouchEmulationEnabled',{enabled:touch,maxTouchPoints:1});
  await command('Page.navigate',{url:'http://127.0.0.1:7456/?autoReload=false'});
  await until('typeof cc!=="undefined"&&!!cc.director.getScene()');
  await until('(()=>{const walk=n=>n.getComponents(cc.Component).find(c=>c.guideFlow)||n.children.map(walk).find(Boolean);window.gameController=walk(cc.director.getScene());return !!window.gameController?.prologue?.busy&&!!window.gameController.root.getChildByName("PrologueComic")?.getChildByName("ComicArtwork")})()');
  assert.equal((await snapshot()).remaining,2);if(width===393)await screenshot('opening');
  await click('前往湖畔村落 →');assert.equal((await snapshot()).stage,'stone');assert.equal((await snapshot()).comic,false);
  const frozen=await evaluate('JSON.stringify(gameController.model.units)');await tap(-150,-150);await sleep(250);assert.equal(await evaluate('JSON.stringify(gameController.model.units)'),frozen);assert.equal((await snapshot()).remaining,2);
  await click('听她说下去 →');assert.equal((await snapshot()).stage,'chaos');await click('听她说下去 →');
  assert.equal((await snapshot()).stage,'promise');assert.match((await snapshot()).hint,/被感染、被杀的人/);
  if(width===393)await screenshot('goddess-promise');
  await click('记住约定 · 开始召唤');assert.equal((await snapshot()).stage,'select');assert.equal((await snapshot()).paused,false);
  const cell=await chooseCell();await tapCell(cell);assert.equal((await snapshot()).remaining,2);assert.equal((await snapshot()).stage,'select');
  await tap(-232,-607);assert.equal((await snapshot()).stage,'place-first');
  const blocked=await evaluate('(()=>{const m=gameController.model;for(let y=m.rules.deploymentMinRow;y<m.level.height;y++)for(let x=0;x<m.level.width;x++)if(m.level.blocked[y][x])return{x:x+.5,y:y+.5};return null})()');
  if(blocked){await tapCell(blocked);assert.equal((await snapshot()).remaining,2);assert.equal((await snapshot()).stage,'place-first')}
  await tapCell(await chooseCell());assert.equal((await snapshot()).remaining,1);assert.equal((await snapshot()).stage,'place-second');
  if(width===393)await screenshot('goddess-first-zombie');
  if(full){await until('gameController.model.converted>0',45000);assert.equal((await snapshot()).stage,'place-second');assert.match((await snapshot()).hint,/第二只/)}
  await tapCell(await chooseCell());assert.equal((await snapshot()).remaining,0);
  if(width===393)await screenshot('goddess-guidance');
  const item={width,height,dpr,input:touch?'touch':'mouse',checks:{openingComic:true,dialogueFrozen:true,resurrectionBeforeAction:true,requiresSelection:true,invalidPlacementPreservesInventory:!!blocked,twoDeployments:true},afterDeployment:await snapshot()};
  report.cases.push(item);console.log('Input checks passed',width+'x'+height);
  if(full){
   let last=-1;const start=Date.now();while((await snapshot()).phase!=='won'&&Date.now()-start<180000){const s=await snapshot();if(Math.floor(s.converted/5)>last){last=Math.floor(s.converted/5);console.log('Infected',s.converted+'/20')}await sleep(1000)}
   const won=await snapshot();assert.equal(won.phase,'won');assert.equal(won.converted,20);assert.equal(won.zombies,22);assert.equal(won.comic,true);
   await until('!!gameController.root.getChildByName("PrologueComic")?.getChildByName("ComicArtwork")');await screenshot('ending');
   await click('查看序章结算 →');assert.equal((await snapshot()).comic,false);await screenshot('victory');
   item.victory=won;item.checks.endingComic=true;
   await click('再试一次');assert.equal((await snapshot()).stage,'select');assert.equal((await snapshot()).remaining,2);assert.equal((await snapshot()).comic,false);
   await click('暂停');assert.equal((await snapshot()).paused,true);await click('回看序章漫画');
   for(let p=0;p<3;p++){await until('!!gameController.root.getChildByName("PrologueComic")?.getChildByName("ComicArtwork")');await click('下一页 →')}
   await until('!!gameController.root.getChildByName("PrologueComic")?.getChildByName("ComicArtwork")');await click('返回暂停菜单');assert.equal((await snapshot()).paused,true);
   await click('继续游戏');assert.equal((await snapshot()).paused,false);item.checks.restartWithoutIntro=true;item.checks.pauseComicReviewRestoresPause=true;
  }
 }
 assert.equal(errors.length,0,'no runtime errors');fs.writeFileSync(path.join(root,'game/verification/prologue-runtime.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:true,cases:report.cases.length,runtimeErrors:errors.length}));
 }catch(error){try{await screenshot('failure');console.log('Failure state',await snapshot())}catch{}throw error}
 finally{if(ws){try{ws.send(JSON.stringify({id:99999,method:'Browser.close'}));ws.close()}catch{}}child.kill()}
})().catch(e=>{console.error(e);process.exitCode=1});
