const test=require('node:test'),assert=require('node:assert/strict');
const {SummonGesture}=require('../artifacts/test/SummonGesture.cjs');
const {CampaignProgress}=require('../artifacts/test/CampaignProgress.cjs');
const {Simulation}=require('../artifacts/test/Simulation.cjs');
const {continuousPlacement,unitAtPoint,attackSpeed,UNIT_INFO}=require('../artifacts/test/UnitInfo.cjs');
function tick(g,seconds){let n=0;for(let t=0;t<seconds-1e-9;t+=1/100)n+=g.advance(Math.min(.01,seconds-t));return n;}
test('short tap summons only on release; holding starts at .45s and repeats at .18s',()=>{
  const g=new SummonGesture();g.begin(1,0,0,true);assert.equal(tick(g,.3),0);assert.equal(g.end(1),'pending');
  g.begin(1,0,0,true);assert.equal(tick(g,.44),0);assert.equal(tick(g,.01),1);assert.equal(g.mode,'continuous');
  assert.equal(tick(g,.17),0);assert.equal(tick(g,.01),1);assert.equal(g.end(1),'continuous');assert.equal(tick(g,1),0);
});
test('drag before threshold pans without summoning; drag after threshold paints without panning',()=>{
  const g=new SummonGesture();g.begin(1,0,0,true);g.move(1,13,0);assert.equal(g.mode,'pan');assert.equal(tick(g,2),0);assert.equal(g.end(1),'pan');
  g.begin(1,0,0,true);tick(g,.45);g.move(1,60,0);assert.equal(g.mode,'continuous');assert.equal(tick(g,.18),1);
});
test('cancel, multitouch and disabled hold cannot leak extra summons',()=>{
  const g=new SummonGesture();g.begin(1,0,0,true);assert.equal(g.begin(2,5,5,true),false);assert.equal(g.end(2),'idle');
  assert.equal(g.move(2,80,80),false);assert.equal(g.mode,'pending');g.cancel();assert.equal(tick(g,1),0);
  g.begin(1,0,0,false);assert.equal(tick(g,2),0);assert.equal(g.end(1),'pending');
});
test('hold thresholds use real time consistently at 30 and 60 FPS',()=>{
  const counts=[];for(const fps of [30,60]){const g=new SummonGesture();g.begin(1,0,0,true);let n=0;for(let i=0;i<fps*2;i++)n+=g.advance(1/fps);counts.push(n);}
  assert.deepEqual(counts,[9,9]);
});
const level={width:12,height:12,tileSize:32,blocked:Array.from({length:12},()=>Array(12).fill(false)),trees:[],ground:[]};
function sim(){return new Simulation(structuredClone(level),{farmerCount:1,farmwomanCount:0,humanPositions:[{x:8.5,y:1.5}],deploymentMinRow:7,initialZombies:3,initialSkeletons:3,humanWalkSpeed:0,humanRunSpeed:0});}
test('stationary continuous placement finds adjacent legal space and consumes only selected stock',()=>{
  const m=sim(),anchor={x:5.5,y:9.5};const points=[];
  for(let i=0;i<3;i++){const p=continuousPlacement(m,anchor,'skeleton');assert.ok(p);assert.equal(m.deploy(p.x,p.y,'skeleton').ok,true);points.push(p.x+','+p.y);}
  assert.equal(new Set(points).size,3);assert.equal(m.remainingSkeletons,0);assert.equal(m.remainingZombies,3);assert.equal(continuousPlacement(m,anchor,'skeleton'),null);
});
test('invalid anchors, closed barriers, paused worlds and out-of-region presses never spend stock',()=>{
  const m=sim();m.level.blocked[9][5]=true;assert.equal(continuousPlacement(m,{x:5.5,y:9.5},'zombie'),null);
  assert.equal(continuousPlacement(m,{x:5.5,y:2.5},'zombie'),null);m.level.blocked[9][5]=false;
  m.paused=true;assert.equal(continuousPlacement(m,{x:5.5,y:9.5},'zombie'),null);assert.equal(m.remainingZombies,3);
});
test('unit inspection hits visible bodies and displays actual attacks per second',()=>{
  const m=sim(),u=m.units[0];assert.equal(unitAtPoint(m.units,{x:u.x,y:u.y-.7})?.id,u.id);
  assert.equal(unitAtPoint(m.units,{x:u.x+1.5,y:u.y}),null);assert.equal(attackSpeed(u),'0.00');
  m.deploy(5,9);const z=m.units.at(-1);assert.equal(attackSpeed(z),'2.35');z.attackInterval=.5;assert.equal(attackSpeed(z),'2.00');
  assert.equal(Object.keys(UNIT_INFO).length,5);
});
test('unit codex unlocks only after learning an ability or encountering a unit, and survives reload',()=>{
  const p=new CampaignProgress();p.complete(0);assert.equal(p.isUnitUnlocked('zombie'),true);assert.equal(p.isUnitUnlocked('skeleton'),false);
  assert.equal(p.isUnitUnlocked('soldier'),false);p.unlockUnit('soldier');p.unlockUnit('skeleton');
  const loaded=new CampaignProgress(p.serialize());assert.equal(loaded.isUnitUnlocked('skeleton'),true);assert.equal(loaded.isUnitUnlocked('soldier'),true);
  const legacy=new CampaignProgress('{"version":1,"completed":[1]}');assert.equal(legacy.isUnitUnlocked('skeleton'),true);
});
