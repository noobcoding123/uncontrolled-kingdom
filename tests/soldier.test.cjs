const test = require('node:test');
const assert = require('node:assert/strict');
const { Simulation, DEFAULT_RULES, isFriendly } = require('../artifacts/test/Simulation.cjs');
const farm = require('../game/assets/resources/data/breezewind-farm.json');
const level = {width:20,height:20,tileSize:32,blocked:Array.from({length:20},()=>Array(20).fill(false)),trees:[],ground:[]};

function encounter(kind='zombie', extra={}) {
  const sim = new Simulation(level, {farmerCount:0,farmwomanCount:0,soldierCount:1,
    soldierPositions:[{x:10.5,y:10.5}],humanPositions:[],deploymentMinRow:0,
    initialZombies:kind==='zombie'?1:0,initialSkeletons:kind==='skeleton'?1:0,...extra});
  assert.ok(sim.deploy(8,10,kind).ok);
  const ally=sim.units.at(-1); ally.x=10;
  return {sim,ally,soldier:sim.units[0]};
}
function run(sim,seconds=3,fps=30,rate=1) {
  for(let i=0;i<seconds*fps&&!sim.finished;i++) sim.advance(1/fps,rate);
}

test('ordinary soldier is hostile with 15 HP, 5 damage and 1.2 times zombie attack frequency',()=>{
  const {sim,soldier}=encounter();
  assert.equal(soldier.maxHp,15); assert.equal(soldier.hp,15); assert.equal(soldier.attackDamage,5);
  assert.equal(soldier.attackInterval,DEFAULT_RULES.zombieAttackInterval/1.2);
  assert.equal(soldier.infectsOnKill,false); assert.equal(isFriendly(soldier),false);
  assert.equal(sim.soldierCount,1); assert.equal(sim.humanCount,1);
  const custom=encounter('zombie',{zombieAttackInterval:1.2}).soldier;
  assert.equal(custom.attackInterval,1);
});

test('soldiers exchange independent delayed blows, kill undead and produce a recoverable defeat',()=>{
  const {sim,ally,soldier}=encounter();
  for(let i=0;i<10;i++) sim.advance(1/30);
  assert.equal(ally.hp,10); assert.equal(soldier.hp,15);
  sim.advance(1/30); assert.equal(ally.hp,5); assert.equal(soldier.hp,15);
  sim.advance(2/30); assert.equal(soldier.hp,10);
  run(sim);
  assert.equal(sim.phase,'lost'); assert.equal(sim.deadFriendlies,1);
  assert.equal(sim.deadHumans,0); assert.equal(sim.converted,0); assert.equal(sim.humanCount,1);
  assert.equal(sim.friendlyCount,0); assert.equal(sim.remains[0].sourceKind,'zombie');
  const events=sim.drainEvents();
  assert.equal(events.filter(event=>event.type==='lost').length,1);
  assert.equal(events.find(event=>event.type==='died').friendly,true);
  assert.ok(!events.some(event=>event.type==='won'));
  assert.equal(sim.placementError(1,1),'本关已结束');
  const elapsed=sim.elapsed; run(sim); assert.equal(sim.elapsed,elapsed);
  sim.reset(); assert.equal(sim.phase,'ready'); assert.equal(sim.deadFriendlies,0);
  assert.equal(sim.soldierCount,1); assert.equal(sim.remainingZombies,1);
});

test('one skeleton is defeated before its first slower hit, with no damage to civilians',()=>{
  const {sim,soldier}=encounter('skeleton'); run(sim);
  assert.equal(sim.phase,'lost'); assert.equal(soldier.hp,15);
  assert.equal(sim.deadHumans,0); assert.equal(sim.skeletonCount,0);
  assert.equal(sim.drainEvents().filter(event=>event.type==='hit').length,1);
});

test('multiple undead surround a soldier and lethal zombie hits convert him exactly once',()=>{
  const {sim}=encounter('zombie',{initialZombies:3});
  for(const [x,y] of [[10.5,10],[11,10.5]]) {
    assert.ok(sim.deploy(8,8).ok);
    Object.assign(sim.units.at(-1),{x,y});
  }
  run(sim);
  assert.equal(sim.phase,'won'); assert.equal(sim.soldierCount,0); assert.equal(sim.converted,1);
  assert.equal(sim.zombieCount,4); assert.equal(sim.deadHumans,0); assert.equal(sim.remains.length,0);
  assert.equal(sim.drainEvents().filter(event=>event.type==='converted').length,1);
});

test('skeleton lethal hits leave soldier remains and allied deaths stay outside enemy progress',()=>{
  const {sim}=encounter('skeleton',{initialSkeletons:3});
  for(const [x,y] of [[10.5,10],[11,10.5]]) {
    assert.ok(sim.deploy(8,8,'skeleton').ok); Object.assign(sim.units.at(-1),{x,y});
  }
  run(sim);
  assert.equal(sim.phase,'won'); assert.equal(sim.deadFriendlies,1); assert.equal(sim.deadHumans,1);
  assert.equal(sim.humanCount,0); assert.equal(sim.converted,0); assert.equal(sim.skeletonCount,2);
  assert.deepEqual(sim.remains.map(bone=>bone.sourceKind),['skeleton','soldier']);
});

test('soldiers release captured civilians when killing their captor and keep spare summons playable',()=>{
  const {sim,ally}=encounter('zombie',{farmerCount:1,humanPositions:[{x:9.5,y:10.5}],
    initialZombies:2,soldierAttackDamage:10,soldierAttackSpeedMultiplier:20,
    humanWalkSpeed:0,humanRunSpeed:0});
  const civilian=sim.units[0],soldier=sim.units.find(unit=>unit.kind==='soldier');
  ally.targetId=civilian.id; civilian.grabbedBy=ally.id;
  ally.state='attacking'; civilian.state='captured';
  soldier.x=10.5;
  sim.advance(1/30);
  assert.equal(sim.friendlyCount,0); assert.equal(civilian.grabbedBy,null); assert.equal(civilian.hp,10);
  assert.equal(sim.phase,'running'); assert.equal(sim.remainingZombies,1);
  assert.ok(sim.deploy(1,1).ok); assert.equal(sim.deadHumans,0);
});

test('pause and 1x/2x/4x at 15/30/60 FPS preserve soldier duel outcomes and cooldowns',()=>{
  const snapshots=[];
  for(const fps of [15,30,60]) for(const rate of [1,2,4]) {
    const {sim}=encounter(); sim.advance(.1); sim.paused=true;
    const before=JSON.stringify(sim.units),elapsed=sim.elapsed;
    sim.advance(.25,rate); assert.equal(JSON.stringify(sim.units),before); assert.equal(sim.elapsed,elapsed);
    sim.paused=false; run(sim,3,fps,rate);
    snapshots.push({units:sim.units,phase:sim.phase,dead:sim.deadFriendlies,elapsed:sim.elapsed,events:sim.drainEvents()});
  }
  for(const result of snapshots) assert.deepEqual(result,snapshots[0]);
});

test('farm test soldiers spawn on reachable ground and restart with their original stats',()=>{
  assert.equal(farm.soldierSpawns.length,2);
  for(let seed=1;seed<=5;seed++) {
    const sim=new Simulation(farm,{farmerCount:10,farmwomanCount:10,deploymentMinRow:48,
      initialZombies:3,initialSkeletons:3,soldierCount:2,soldierPositions:farm.soldierSpawns,seed});
    assert.equal(sim.soldierCount,2); assert.equal(sim.totalHumans,22); assert.equal(sim.humanCount,22);
    for(const soldier of sim.units.filter(unit=>unit.kind==='soldier')) {
      assert.equal(farm.blocked[Math.floor(soldier.y)][Math.floor(soldier.x)],false);
      assert.ok(sim.units.every(unit=>unit.id===soldier.id||Math.hypot(unit.x-soldier.x,unit.y-soldier.y)>=.65));
    }
    sim.reset(); assert.equal(sim.soldierCount,2); assert.equal(sim.units.at(-1).hp,15);
  }
});

test('the first farm remains completable with both kingdom soldiers at several seeds and frame rates',()=>{
  for(const seed of [1,7,19,42,101]) {
    const results=[];
    for(const fps of [30,60]) {
      const sim=new Simulation(farm,{farmerCount:10,farmwomanCount:10,deploymentMinRow:48,
        initialZombies:3,initialSkeletons:3,soldierCount:2,soldierPositions:farm.soldierSpawns,seed});
      for(const kind of ['zombie','zombie','zombie','skeleton','skeleton','skeleton']) {
        const cells=[];
        for(let y=48;y<52;y++) for(let x=18;x<27;x++) if(!sim.placementError(x,y,kind)) {
          cells.push({x,y,distance:Math.hypot(x+.5-21.5,y+.5-46.5)});
        }
        cells.sort((a,b)=>a.distance-b.distance);
        assert.ok(sim.deploy(cells[0].x,cells[0].y,kind).ok);
      }
      run(sim,180,fps);
      assert.equal(sim.phase,'won',`farm seed ${seed}`);
      assert.equal(sim.converted+sim.deadHumans,22); assert.equal(sim.soldierCount,0);
      results.push({units:sim.units,elapsed:sim.elapsed,deaths:sim.deadFriendlies,events:sim.drainEvents()});
    }
    assert.deepEqual(results[0],results[1]);
  }
});
