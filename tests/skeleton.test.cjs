const test=require('node:test'),assert=require('node:assert/strict');
const {Simulation,DEFAULT_RULES,isFriendly,distance,canTravelStraight}=require('../artifacts/test/Simulation.cjs');
const {PrologueFlow}=require('../artifacts/test/PrologueFlow.cjs');
const farm=require('../game/assets/resources/data/breezewind-farm.json');
const level={width:20,height:20,tileSize:32,blocked:Array.from({length:20},()=>Array(20).fill(false)),trees:[],ground:[]};
function sim(extra={}){return new Simulation(level,{farmerCount:1,farmwomanCount:0,humanPositions:[{x:10.5,y:10.5}],deploymentMinRow:0,initialZombies:3,initialSkeletons:3,humanWalkSpeed:0,humanRunSpeed:0,...extra});}
function finish(s){for(let i=0;i<30*240&&s.phase!=='won';i++)s.advance(1/30);assert.equal(s.phase,'won');}
test('farm summon stocks are independent, capped at three each, and reset correctly',()=>{
 const s=sim({humanPositions:[{x:18.5,y:18.5}]});
 assert.equal(s.remainingSummons,6);
 for(let i=0;i<3;i++){assert.ok(s.deploy(i*2,0,'skeleton').ok);assert.equal(s.remainingZombies,3);}
 assert.equal(s.deploy(8,0,'skeleton').ok,false);assert.equal(s.stock('skeleton'),0);
 for(let i=0;i<3;i++)assert.ok(s.deploy(i*2,2,'zombie').ok);
 assert.equal(s.remainingSummons,0);assert.equal(s.friendlyCount,6);assert.equal(s.humanCount,1);
 s.reset();assert.equal(s.remainingSkeletons,3);assert.equal(s.remainingZombies,3);assert.equal(s.friendlyCount,0);
 const tutorial=new Simulation(level,{farmerCount:1,farmwomanCount:0,humanPositions:[{x:18.5,y:18.5}],deploymentMinRow:0});
 assert.equal(tutorial.deploy(1,1,'skeleton').ok,false);assert.equal(tutorial.remainingZombies,2);
});
test('skeleton has 5 HP, 10 damage, one lethal strike and no infection or extra unit',()=>{
 const s=sim();s.deploy(9,10,'skeleton');const skeleton=s.units.at(-1),victim=s.units[0];
 assert.equal(skeleton.hp,5);assert.equal(skeleton.maxHp,5);assert.equal(skeleton.attackDamage,10);assert.equal(skeleton.infectsOnKill,false);
 while(victim.grabbedBy===null)s.advance(1/30);assert.equal(victim.hp,10);
 let ticks=1;while(s.phase!=='won'){s.advance(1/30);ticks++;}
 assert.equal(ticks,13);const events=s.drainEvents(),hits=events.filter(e=>e.type==='hit');
 assert.deepEqual(hits.map(e=>[e.damage,e.remainingHp]),[[10,0]]);assert.equal(s.converted,0);assert.equal(s.deadHumans,1);
 assert.equal(s.units.length,1);assert.equal(s.skeletonCount,1);assert.equal(s.zombieCount,0);assert.equal(s.friendlyCount,1);
 assert.equal(s.stock('skeleton'),2);assert.equal(events.filter(e=>e.type==='converted').length,0);assert.equal(events.filter(e=>e.type==='died').length,1);
});
test('zombies and skeletons are allies, never target each other, and both alert villagers',()=>{
 const s=sim({farmerCount:2,humanPositions:[{x:10.5,y:10.5},{x:15.5,y:15.5}],humanRunSpeed:3.3});
 s.deploy(8,10,'skeleton');s.deploy(7,10,'zombie');s.advance(1/30);
 assert.equal(s.units[0].alerted,true);const allies=s.units.filter(isFriendly);
 assert.equal(allies.length,2);assert.ok(allies.every(u=>s.units.find(v=>v.id===u.targetId)?.kind==='farmer'));
 assert.equal(s.humanCount,2);assert.ok(allies.every(u=>u.state==='run'));
});
test('all movement is 1.5x and undead run even when their target is calm',()=>{
 assert.ok(Math.abs(DEFAULT_RULES.humanWalkSpeed-1.2)<1e-8);assert.ok(Math.abs(DEFAULT_RULES.humanRunSpeed-3.3)<1e-8);
 assert.equal(DEFAULT_RULES.zombieRunSpeed,3.75);assert.equal(DEFAULT_RULES.skeletonRunSpeed,3.75);
 for(const kind of ['zombie','skeleton']){
  const s=sim({humanPositions:[{x:18.5,y:18.5}]});s.deploy(1,1,kind);const u=s.units.at(-1),before={...u};s.advance(1/30);
  assert.equal(s.units[0].alerted,false);assert.equal(u.state,'run');assert.ok(Math.abs(distance(u,before)-3.75/30)<1e-8);
 }
});
test('clear-line pursuit catches a faster-moving escape route without cutting obstacles',()=>{
 const blocked=level.blocked.map(row=>[...row]);
 assert.ok(canTravelStraight(blocked,{x:.5,y:.5},{x:18.5,y:12.5}));
 blocked[0][1]=true;assert.equal(canTravelStraight(blocked,{x:.5,y:.5},{x:1.5,y:1.5}),false);
 blocked[0][1]=false;blocked[5][5]=true;assert.equal(canTravelStraight(blocked,{x:.5,y:.5},{x:10.5,y:10.5}),false);
 assert.ok(canTravelStraight(blocked,{x:10.1,y:10.1},{x:10.9,y:10.9}));
 const s=sim({humanRunSpeed:3.3});s.deploy(7,10,'zombie');finish(s);assert.equal(s.converted,1);
 assert.ok(s.elapsed<25,'pursuer wasted its speed advantage returning to cell centres');
});
test('farm goddess pages unlock the skeleton only after accepting the new ability',()=>{
 const f=new PrologueFlow('farm');assert.equal(f.stage,'farm-arrival');assert.equal(f.hasDialogue,true);assert.equal(f.canDeploy,false);
 assert.match(f.text,/最近.*微风小镇/);assert.match(f.text,/农场/);f.selectSummon('skeleton');assert.equal(f.stage,'farm-arrival');
 f.advance();assert.match(f.text,/更多混乱.*恢复更多实力/);f.advance();assert.match(f.text,/召唤骷髅兵/);assert.equal(f.skeletonUnlocked,false);
 assert.equal(f.actionText,'接受能力 →');f.advance();assert.equal(f.skeletonUnlocked,true);assert.equal(f.highlightSummon,'skeleton');
 assert.equal(f.stage,'farm-warning');assert.equal(f.speaker,'soldier');assert.equal(f.speakerName,'王国士兵');
 assert.equal(f.text,'什么人？经过这里必须出示证件');assert.equal(f.canDeploy,false);assert.equal(f.hasDialogue,true);
 f.selectSummon('skeleton');assert.equal(f.stage,'farm-warning');assert.equal(f.actionText,'开始行动 →');
 f.advance();assert.equal(f.stage,'select');assert.equal(f.hasDialogue,false);assert.equal(f.speakerName,'希望女神');
 f.selectSummon('skeleton');assert.equal(f.canDeploy,true);f.deployed(5);f.converted();f.killed();assert.equal(f.stage,'farm-place');
 f.deployed(0);assert.equal(f.stage,'farm-observe');assert.match(f.text,/不会产生新单位/);f.won();assert.equal(f.stage,'farm-complete');assert.equal(f.canDeploy,false);
 f.restart();assert.equal(f.stage,'select');assert.equal(f.skeletonUnlocked,true);f.selectZombie();assert.equal(f.canDeploy,true);
});
test('mixed farm force finishes with both infections and deaths, including 30/60 FPS consistency',()=>{
 const snapshots=[];
 for(const fps of [30,60]){
  const s=new Simulation(farm,{farmerCount:10,farmwomanCount:10,deploymentMinRow:48,initialZombies:3,initialSkeletons:3,seed:19});
  for(const kind of ['skeleton','zombie'])for(let i=0;i<3;i++){
   const xs=Array.from({length:20},(_,i)=>kind==='skeleton'?i:47-i);
   let placed=false;for(let y=48;y<60&&!placed;y++)for(const x of xs)if(!placed&&!s.placementError(x,y,kind)){s.deploy(x,y,kind);placed=true;}
   assert.ok(placed);
  }
  for(let i=0;i<fps*240&&s.phase!=='won';i++)s.advance(1/fps);
  assert.equal(s.phase,'won');assert.equal(s.converted+s.deadHumans,20);assert.ok(s.converted>0);assert.ok(s.deadHumans>0);
  assert.equal(s.skeletonCount,3);assert.equal(s.friendlyCount,6+s.converted);assert.equal(s.remainingSummons,0);
  snapshots.push({units:s.units,elapsed:s.elapsed,converted:s.converted,dead:s.deadHumans,events:s.drainEvents()});
 }
 assert.deepEqual(snapshots[0],snapshots[1]);
});
