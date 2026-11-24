const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {Simulation,isWalkable,isFriendly}=require('../artifacts/test/Simulation.cjs');
const {parseUnitConfig}=require('../artifacts/test/UnitConfig.cjs');
const {CampaignProgress}=require('../artifacts/test/CampaignProgress.cjs');
const {PrologueFlow}=require('../artifacts/test/PrologueFlow.cjs');
const town=JSON.parse(fs.readFileSync('game/assets/resources/data/breezewind-town.json'));
const config=JSON.parse(fs.readFileSync('game/assets/resources/data/unit-stats.json'));
const arena=(width=200)=>({width,height:20,tileSize:32,blocked:Array.from({length:20},()=>Array(width).fill(false)),trees:[],ground:[]});
function runner(extra={}){const s=new Simulation(arena(),{farmerCount:1,farmwomanCount:0,humanPositions:[{x:190.5,y:10.5}],
 deploymentMinRow:0,initialBrutes:1,humanWalkSpeed:0,humanRunSpeed:0,...extra});assert.equal(s.deploy(1,10,'brute').ok,true);return{s,b:s.units.at(-1)};}
test('town begins with exactly 40 farmers, 40 farmwomen, ten guards and stocks 2+4+1',()=>{
 const s=new Simulation(town,{...town.gameplay,soldierCount:town.soldierSpawns.length,soldierPositions:town.soldierSpawns,seed:9});
 assert.deepEqual(['farmer','farmwoman','soldier'].map(k=>s.units.filter(u=>u.kind===k).length),[40,40,10]);
 assert.equal(s.humanCount,90);assert.equal(s.remainingSummons,7);assert.deepEqual([s.stock('zombie'),s.stock('skeleton'),s.stock('brute')],[2,4,1]);
 assert.ok(s.deploy(30,70,'brute').ok);assert.equal(s.deploy(31,70,'brute').ok,false);assert.equal(s.friendlyCount,1);
 for(const u of s.units)assert.ok(isWalkable(town.blocked,u.x,u.y));
 s.reset();assert.equal(s.remainingBrutes,1);assert.equal(s.bruteCount,0);assert.equal(s.humanCount,90);
});
test('brute has triple zombie HP, damage 15 and matching speed, including legacy and edited unit profiles',()=>{
 const legacy=structuredClone(config);delete legacy.units.brute;legacy.units.zombie.maxHp=20;legacy.units.zombie.runSpeed=4;
 const parsed=parseUnitConfig(legacy);assert.equal(parsed.units.brute.maxHp,60);assert.equal(parsed.units.brute.runSpeed,4);
 const {s,b}=runner({unitStats:parsed.units});assert.equal(b.hp,60);assert.equal(b.attackDamage,15);assert.equal(b.infectsOnKill,true);
 const x=b.x;s.advance(1/30);assert.ok(Math.abs(b.x-x-4/30)<1e-8);assert.equal(isFriendly(b),true);
 const plain=runner({zombieMaxHp:12});assert.equal(plain.b.maxHp,36);
});
test('five actual running seconds exhaust stamina, followed by exactly 1.5 seconds of recovery',()=>{
 const {s,b}=runner();for(let i=0;i<150;i++)s.advance(1/30);
 assert.ok(Math.abs(b.x-1.5-3.75*5)<1e-7);assert.equal(b.stamina,0);assert.equal(b.state,'recovering');
 assert.equal(b.staminaCooldown,1.5);const x=b.x;
 for(let i=0;i<44;i++)s.advance(1/30);assert.equal(b.x,x);assert.ok(b.staminaCooldown>0);
 s.advance(1/30);assert.equal(b.staminaCooldown,0);assert.ok(b.stamina>4.9);assert.equal(b.state,'run');assert.ok(b.x>x);
});
test('pause freezes exhaustion and recovery; idle and attacks do not spend stamina',()=>{
 const {s,b}=runner();for(let i=0;i<150;i++)s.advance(1/30);s.paused=true;const before=JSON.stringify(b);
 s.advance(.25,4);assert.equal(JSON.stringify(b),before);s.paused=false;
 const idle=runner({humanPositions:[{x:3.5,y:10.5}]});idle.s.units[0].kind='zombie';idle.s.advance(.2);assert.equal(idle.b.stamina,5);
 const melee=new Simulation(arena(20),{farmerCount:0,farmwomanCount:0,soldierCount:1,soldierPositions:[{x:3.5,y:10.5}],deploymentMinRow:0,initialBrutes:1});
 melee.deploy(2,10,'brute');const brute=melee.units.at(-1);for(let i=0;i<200&&!melee.finished;i++)melee.advance(1/30);
 assert.equal(melee.converted,1);assert.equal(melee.zombieCount,1);assert.equal(melee.bruteCount,1);assert.equal(brute.hp,25);
 assert.ok(brute.stamina>4.5);assert.ok(melee.units.find(u=>u.kind==='zombie').maxHp===10,'infection must create a basic zombie');
});
test('brute fatigue is deterministic at 30/60 FPS',()=>{
 const snapshots=[];for(const fps of [30,60]){
  const {s,b}=runner();for(let i=0;i<fps*12;i++)s.advance(1/fps);
  snapshots.push({x:b.x,stamina:b.stamina,cooldown:b.staminaCooldown,state:b.state,elapsed:s.elapsed});
 }
 for(const snapshot of snapshots)assert.deepEqual(snapshot,snapshots[0]);
});
test('town guard posts and civilian spawns are reachable from the southern deployment area',()=>{
 const s=new Simulation(town,{...town.gameplay,soldierCount:10,soldierPositions:town.soldierSpawns,seed:7});
 for(const u of s.units.filter(u=>u.kind!=='soldier'))assert.ok(u.x>=4&&u.x<=60&&u.y>=5&&u.y<=67);
 const visited=new Set(),queue=[{x:30,y:70}];visited.add('30,70');
 for(let i=0;i<queue.length;i++){const p=queue[i];for(const [dx,dy]of[[1,0],[-1,0],[0,1],[0,-1]]){
  const x=p.x+dx,y=p.y+dy,key=x+','+y;if(isWalkable(town.blocked,x,y)&&!visited.has(key)){visited.add(key);queue.push({x,y});}
 }}
 assert.ok(s.units.every(u=>visited.has(Math.floor(u.x)+','+Math.floor(u.y))));
 assert.ok(town.props.some(p=>p.kind==='chapel'));assert.ok(town.props.some(p=>p.kind==='market'));
});
test('chapter two unlock and brute discovery preserve old saves and require the town gift',()=>{
 const p=new CampaignProgress('{"version":1,"completed":[0,1]}');assert.equal(p.canEnter(2),true);assert.equal(p.isUnitUnlocked('brute'),false);
 const flow=new PrologueFlow('town',undefined,{maxHp:30,attackDamage:15});assert.equal(flow.stage,'town-arrival');assert.equal(flow.canDeploy,false);
 flow.advance();assert.match(flow.text,/30点生命、15点攻击/);assert.equal(flow.bruteUnlocked,false);flow.advance();assert.equal(flow.bruteUnlocked,true);
 flow.selectSummon('brute');assert.equal(flow.canDeploy,true);p.unlockUnit('brute');p.complete(2);
 const reloaded=new CampaignProgress(p.serialize());assert.deepEqual(JSON.parse(reloaded.serialize()).completed,[0,1,2]);assert.equal(reloaded.isUnitUnlocked('brute'),true);
});
test('town mixed army can clear all ninety opponents while preserving unit and kill counts',()=>{
 const s=new Simulation(town,{...town.gameplay,soldierCount:10,soldierPositions:town.soldierSpawns,unitStats:config.units,seed:19});
 for(const [kind,x,y] of [['brute',31,69],['zombie',24,69],['zombie',39,69],['skeleton',28,69],['skeleton',29,70],['skeleton',34,69],['skeleton',35,70]])assert.equal(s.deploy(x,y,kind).ok,true);
 for(let i=0;i<30*240&&!s.finished;i++)s.advance(1/30);
 assert.equal(s.phase,'won',`elapsed=${s.elapsed}, opponents=${s.humanCount}, allies=${s.friendlyCount}`);
 assert.equal(s.converted+s.deadHumans,90);assert.equal(s.humanCount,0);assert.equal(s.remainingSummons,0);assert.ok(s.converted>0);
});
