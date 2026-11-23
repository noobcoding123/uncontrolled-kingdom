const test=require('node:test');
const assert=require('node:assert/strict');
const {Simulation,DEFAULT_RULES}=require('../artifacts/test/Simulation.cjs');
const level={width:20,height:20,tileSize:32,blocked:Array.from({length:20},()=>Array(20).fill(false)),trees:[],ground:[]};
function encounter(kind='farmer',extra={}){
  const sim=new Simulation(level,{farmerCount:kind==='farmer'?1:0,farmwomanCount:kind==='farmwoman'?1:0,
    humanPositions:[{x:10.5,y:10.5}],deploymentMinRow:0,humanWalkSpeed:0,humanRunSpeed:0,...extra});
  sim.deploy(9,10);return {sim,victim:sim.units[0],attacker:sim.units[1]};
}
function capture(sim,victim){for(let i=0;i<300&&victim.grabbedBy===null;i++)sim.advance(1/30);assert.notEqual(victim.grabbedBy,null);}
function finish(sim){for(let i=0;i<600&&sim.phase!=='won';i++)sim.advance(1/30);assert.equal(sim.phase,'won');}

test('zombie base stats and unarmed villagers are initialized independently',()=>{
  for(const kind of ['farmer','farmwoman']){
    const {attacker,victim}=encounter(kind);
    assert.equal(attacker.hp,10);assert.equal(attacker.maxHp,10);assert.equal(attacker.attackDamage,5);
    assert.equal(attacker.attackInterval,0.425);assert.equal(attacker.infectsOnKill,true);
    assert.equal(victim.hp,10);assert.equal(victim.maxHp,10);assert.equal(victim.attackDamage,0);assert.equal(victim.infectsOnKill,false);
  }
});
test('two actual hits reduce 10→5→0 HP and preserve the old 0.85-second capture duration',()=>{
  for(const kind of ['farmer','farmwoman']){
    const {sim,victim,attacker}=encounter(kind);capture(sim,victim);
    let captureTicks=1,legacyProgress=(1/30)/0.85;const hits=[];
    assert.equal(victim.hp,10,'contact itself must not deal an instant hit');
    while(sim.converted===0){
      sim.advance(1/30);captureTicks++;legacyProgress+=(1/30)/0.85;
      for(const e of sim.drainEvents())if(e.type==='hit')hits.push({...e,ticks:captureTicks});
      if(hits.length===1){assert.equal(victim.hp,5);assert.equal(victim.kind,kind);assert.equal(sim.converted,0);}
      if(captureTicks<26)assert.ok(legacyProgress<1,'legacy timer would have already converted');
      assert.ok(captureTicks<=26,'new combat takes longer than the old capture timer');
    }
    assert.equal(captureTicks,26);assert.ok(legacyProgress>=1);
    assert.deepEqual(hits.map(h=>[h.damage,h.remainingHp,h.sourceId,h.ticks]),[[5,5,attacker.id,13],[5,0,attacker.id,26]]);
    assert.ok(Math.abs(captureTicks/30-0.85)<1/30);
    assert.equal(attacker.hp,10,'unarmed villagers must not retaliate');
    assert.equal(victim.kind,'zombie');assert.equal(victim.hp,10);assert.equal(victim.attackDamage,5);assert.equal(victim.infectsOnKill,true);
  }
});
test('damage determines defeat: high HP needs extra hits and high attack damage needs fewer',()=>{
  for(const [humanMaxHp,zombieAttackDamage,expectedHp] of [[15,5,[10,5,0]],[10,10,[0]],[10,3,[7,4,1,0]]]){
    const {sim}=encounter('farmer',{humanMaxHp,zombieAttackDamage});finish(sim);
    const hits=sim.drainEvents().filter(e=>e.type==='hit');assert.deepEqual(hits.map(e=>e.remainingHp),expectedHp);
    assert.equal(sim.converted,1);assert.equal(sim.deadHumans,0);
    assert.ok(hits.every(e=>e.damage>0&&e.remainingHp>=0));
  }
});
test('damage-only attackers kill without conversion, stock gain or stale enemy counts',()=>{
  const {sim,attacker,victim}=encounter();attacker.infectsOnKill=false;finish(sim);
  const events=sim.drainEvents();assert.equal(sim.converted,0);assert.equal(sim.deadHumans,1);assert.equal(sim.humanCount,0);
  assert.equal(victim.hp,0);assert.ok(!sim.units.includes(victim));assert.equal(sim.zombieCount,1);assert.equal(sim.remainingZombies,1);
  assert.equal(events.filter(e=>e.type==='hit').length,2);assert.equal(events.filter(e=>e.type==='converted').length,0);
  assert.equal(events.filter(e=>e.type==='died').length,1);assert.equal(events.filter(e=>e.type==='won').length,1);
  assert.equal(events.find(e=>e.type==='died').sourceId,attacker.id);
});
test('only the lethal source decides infection, including previously wounded targets',()=>{
  for(const finalInfects of [false,true]){
    const {sim,victim,attacker}=encounter();attacker.infectsOnKill=!finalInfects;capture(sim,victim);
    while(victim.hp===10)sim.advance(1/30);
    assert.equal(victim.hp,5);sim.deploy(11,10);
    const replacement=sim.units.at(-1);replacement.infectsOnKill=finalInfects;
    sim.units=sim.units.filter(u=>u.id!==attacker.id); // Original attacker removed before the finishing hit.
    sim.drainEvents();finish(sim);const events=sim.drainEvents();
    assert.equal(sim.converted,finalInfects?1:0);assert.equal(sim.deadHumans,finalInfects?0:1);
    assert.equal(events.filter(e=>e.type==='hit').length,1,'prior damage was incorrectly reset on retarget');
    assert.equal(events.find(e=>e.type==='hit').sourceId,replacement.id);
  }
});
test('two nearby attackers cannot double-resolve defeat or shorten the default two-hit capture',()=>{
  const {sim,victim}=encounter();sim.deploy(11,10);capture(sim,victim);let ticks=1;
  while(sim.phase!=='won'){sim.advance(1/30);ticks++;}
  const events=sim.drainEvents();assert.equal(ticks,26);assert.equal(events.filter(e=>e.type==='hit').length,2);
  assert.equal(new Set(events.filter(e=>e.type==='hit').map(e=>e.sourceId)).size,1);
  assert.equal(sim.converted,1);assert.equal(events.filter(e=>e.type==='converted').length,1);assert.equal(sim.units.length,3);
});
test('pause freezes damage and 30/60 FPS or 2x/4x keep identical combat results',()=>{
  const {sim,victim}=encounter();capture(sim,victim);sim.paused=true;
  const before=JSON.stringify(sim.units);sim.advance(.2,4);assert.equal(JSON.stringify(sim.units),before);
  sim.paused=false;finish(sim);
  const outcomes=[];
  for(const fps of [30,60])for(const scale of [1,2,4]){
    const {sim:s}=encounter();for(let i=0;i<fps*5&&s.phase!=='won';i++)s.advance(1/fps,scale);
    assert.equal(s.phase,'won');outcomes.push({units:s.units,events:s.drainEvents(),elapsed:s.elapsed});
  }
  for(const outcome of outcomes)assert.deepEqual(outcome,outcomes[0]);
});
test('restart clears wounds, attack timers, deaths and conversion state',()=>{
  const {sim,attacker}=encounter();attacker.infectsOnKill=false;finish(sim);sim.reset();
  assert.equal(sim.deadHumans,0);assert.equal(sim.converted,0);assert.equal(sim.units[0].hp,10);assert.equal(sim.units[0].attackElapsed,0);
  assert.equal(sim.humanCount,1);assert.equal(sim.remainingZombies,2);
  for(const field of ['humanMaxHp','zombieMaxHp','zombieAttackDamage','zombieAttackInterval']){
    for(const value of [0,-1,NaN,Infinity])assert.throws(()=>encounter('farmer',{[field]:value}));
  }
  assert.equal(Math.ceil(DEFAULT_RULES.humanMaxHp/DEFAULT_RULES.zombieAttackDamage)*DEFAULT_RULES.zombieAttackInterval,0.85);
});
