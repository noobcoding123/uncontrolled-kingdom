const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {Simulation,DEFAULT_RULES,findPath,isWalkable,distance,directionForVector} = require('../artifacts/test/Simulation.cjs');
const map = require('../game/assets/resources/data/meadow-lake.json');
function openMap(w=20,h=20) {return {width:w,height:h,tileSize:16,blocked:Array.from({length:h},()=>Array(w).fill(false)),trees:[],ground:[]};}
function small(positions,extra={}) {return new Simulation(openMap(),{farmerCount:positions.length,farmwomanCount:0,humanPositions:positions,deploymentMinRow:0,...extra});}
function advance(sim,seconds,callback=()=>{}) {for(let i=0;i<seconds*30&&sim.phase!=='won';i++){sim.advance(1/30);callback();}}
function deployFirst(sim) {for(let y=sim.rules.deploymentMinRow;y<sim.level.height;y++)for(let x=0;x<sim.level.width;x++)if(sim.deploy(x,y).ok)return;throw Error('No valid deployment cell');}

test('tutorial has 10 villagers, 5 of each, unique walkable spawns; inventory exactly two',()=>{
  const sim=new Simulation(map);
  assert.equal(sim.units.filter(u=>u.kind==='farmer').length,5);
  assert.equal(sim.units.filter(u=>u.kind==='farmwoman').length,5);
  assert.equal(new Set(sim.units.map(u=>u.x+','+u.y)).size,10);
  assert.equal(sim.remainingZombies,2);
  deployFirst(sim);deployFirst(sim);
  assert.equal(sim.remainingZombies,0);
  assert.equal(sim.zombieCount,2);
  assert.equal(sim.deploy(8,28).ok,false);
});
test('villagers walk before deployment; pause and restart preserve the intended state',()=>{
  const sim=new Simulation(map),before=JSON.stringify(sim.units.map(u=>[u.x,u.y]));
  advance(sim,2);assert.notEqual(JSON.stringify(sim.units.map(u=>[u.x,u.y])),before);
  assert.equal(sim.phase,'ready');assert.equal(sim.elapsed,0);
  assert.ok(sim.units.some(u=>u.state==='walk'));
  sim.togglePause();const paused=JSON.stringify(sim.units);advance(sim,2);assert.equal(JSON.stringify(sim.units),paused);
  sim.reset();assert.equal(JSON.stringify(sim.units.map(u=>[u.x,u.y])),before);assert.equal(sim.paused,false);
});
test('invalid water, trunk, outside-map and locked-zone taps spend no inventory',()=>{
  const sim=new Simulation(map);
  for(const p of [[11,7],[1,22],[-1,21],[20,25],[3,10],[NaN,20]])assert.equal(sim.deploy(...p).ok,false);
  assert.equal(sim.remainingZombies,2);
});
test('nearest reachable target is acquired; detection emits exactly one alert and both run',()=>{
  const sim=small([{x:8.5,y:10.5},{x:14.5,y:10.5}],{humanWalkSpeed:0,zombieAttackInterval:50});
  assert.equal(sim.deploy(6,10).ok,true);sim.advance(1/30);
  const zombie=sim.units.find(u=>u.kind==='zombie'),human=sim.units[0];
  assert.equal(zombie.targetId,human.id);assert.equal(human.alerted,true);
  assert.equal(human.state,'run');assert.equal(zombie.state,'run');
  const events=sim.drainEvents();advance(sim,6,()=>events.push(...sim.drainEvents()));
  assert.equal(events.filter(e=>e.type==='alert'&&e.id===human.id).length,1);
  assert.ok(DEFAULT_RULES.zombieRunSpeed>DEFAULT_RULES.humanRunSpeed);
  assert.ok(DEFAULT_RULES.zombieRunSpeed/DEFAULT_RULES.humanRunSpeed<1.2);
});
test('outside detection radius: NPC remains calm and zombie approaches at walking speed',()=>{
  const sim=small([{x:12.5,y:10.5}],{humanWalkSpeed:0});sim.deploy(2,10);sim.advance(1/30);
  assert.equal(sim.units[0].alerted,false);assert.equal(sim.units.at(-1).state,'walk');
  assert.equal(sim.drainEvents().filter(e=>e.type==='alert').length,0);
});
test('running displacement matches configured speeds; escape increases separation from the original threat',()=>{
  const sim=small([{x:10.5,y:10.5}],{humanWalkSpeed:0});sim.deploy(7,10);
  const human=sim.units[0],zombie=sim.units[1],h0={...human},z0={...zombie};sim.advance(1/30);
  assert.ok(Math.abs(distance(human,h0)-2.2/30)<1e-6);
  assert.ok(Math.abs(distance(zombie,z0)-2.5/30)<1e-6);
  assert.ok(distance(human,z0)>distance(h0,z0));
});
test('path goes around water and does not select a nearer unreachable NPC',()=>{
  const level=openMap(12,12);for(let y=0;y<12;y++)level.blocked[y][5]=true;
  const sim=new Simulation(level,{farmerCount:2,farmwomanCount:0,humanPositions:[{x:6.5,y:5.5},{x:1.5,y:10.5}],deploymentMinRow:0,humanWalkSpeed:0});
  sim.deploy(4,5);sim.advance(1/30);assert.equal(sim.units.at(-1).targetId,sim.units[1].id);
  const path=findPath(map.blocked,{x:10.5,y:7.5},{x:18.5,y:7.5});
  assert.ok(path.length>8);assert.ok(path.every(p=>isWalkable(map.blocked,p.x,p.y)));
});
test('two attackers convert a single NPC once; converted zombies do not refill the hotbar',()=>{
  const sim=small([{x:10.5,y:10.5}],{humanRunSpeed:0,humanWalkSpeed:0});
  sim.deploy(9,10);sim.deploy(11,10);const events=[];advance(sim,15,()=>events.push(...sim.drainEvents()));
  assert.equal(sim.phase,'won');assert.equal(sim.units.length,3);assert.equal(sim.zombieCount,3);
  assert.equal(sim.converted,1);assert.equal(sim.remainingZombies,0);
  assert.equal(events.filter(e=>e.type==='converted').length,1);assert.equal(events.filter(e=>e.type==='won').length,1);
});
test('same seed and input produce equal results at 30 and 60 FPS',()=>{
  const a=new Simulation(map),b=new Simulation(map);deployFirst(a);deployFirst(b);
  for(let i=0;i<180;i++)a.advance(1/30);
  for(let i=0;i<360;i++)b.advance(1/60);
  assert.deepEqual(a.units,b.units);assert.equal(a.converted,b.converted);
});
test('walking and running select all eight direction rows at equal world speed',()=>{
  for(const running of [false,true])for(const [dx,dy,direction] of [[0,-1,0],[-1,0,1],[0,1,2],[1,0,3],[-1,-1,4],[1,-1,5],[-1,1,6],[1,1,7]]){
    const sim=small([{x:10.5,y:10.5}]);
    const unit=sim.units[0];unit.path=[{x:10.5+dx,y:10.5+dy}];unit.nextDecision=Infinity;
    unit.alerted=running;
    sim.advance(1/30);assert.equal(unit.direction,direction);assert.equal(unit.state,running?'run':'walk');
    assert.ok(Math.abs(distance(unit,{x:10.5,y:10.5})-(running?2.2:0.8)/30)<1e-8);
  }
});
test('facing uses 22.5 degree boundaries and keeps its facing when stopped',()=>{
  for(const [angle,row] of [[22,3],[23,7],[67,7],[68,2],[-22,3],[-23,5],[-67,5],[-68,0],[157,6],[158,1]]){
    assert.equal(directionForVector(Math.cos(angle*Math.PI/180),Math.sin(angle*Math.PI/180)),row);
  }
  assert.equal(directionForVector(0,0,5),5);
});
test('A* uses the shortest diagonal route but cannot slip between blocked corners',()=>{
  const level=openMap(6,6),start={x:0.5,y:0.5},end={x:4.5,y:4.5};
  assert.deepEqual(findPath(level.blocked,start,end),[1.5,2.5,3.5,4.5].map(n=>({x:n,y:n})));
  level.blocked[0][1]=true;
  const route=findPath(level.blocked,start,end);
  assert.deepEqual(route[0],{x:0.5,y:1.5});
  let previous=start;
  for(const point of route){
    if(point.x!==previous.x&&point.y!==previous.y){
      assert.ok(isWalkable(level.blocked,point.x,previous.y));
      assert.ok(isWalkable(level.blocked,previous.x,point.y));
    }
    previous=point;
  }
  level.blocked[1][0]=true;
  assert.deepEqual(findPath(level.blocked,start,end),[]);
});
test('panicked villagers leave all four corners and keep moving into open ground',()=>{
  for(const [x,y,zx,zy] of [[0.5,0.5,3.5,3.5],[19.5,0.5,16.5,3.5],[0.5,19.5,3.5,16.5],[19.5,19.5,16.5,16.5]]){
    const sim=small([{x,y}],{humanWalkSpeed:0,zombieWalkSpeed:0,zombieRunSpeed:0,detectionRadius:5});
    sim.deploy(zx,zy);let still=0,maxStill=0,travel=0;const human=sim.units[0];
    let last={...human};
    advance(sim,12,()=>{const moved=distance(human,last);travel+=moved;still=moved<1e-6?still+1:0;maxStill=Math.max(maxStill,still);last={...human};});
    assert.equal(human.grabbedBy,null,'escape should not run straight into the stationary pursuer');
    assert.ok(distance(human,{x,y})>4,'villager remained in the starting corner');
    assert.ok(travel>23,'villager stopped fleeing');
    assert.ok(maxStill<6,'villager paused in place');
    assert.ok(human.x>1&&human.x<19&&human.y>1&&human.y<19,'villager stayed pinned to the map edge');
  }
});
test('escape routes leave a dead end and never cross its blocked corners',()=>{
  const level=openMap(12,12);
  for(let y=0;y<7;y++){level.blocked[y][3]=true;level.blocked[y][7]=true;}
  const sim=new Simulation(level,{farmerCount:1,farmwomanCount:0,humanPositions:[{x:5.5,y:0.5}],deploymentMinRow:0,zombieWalkSpeed:0,zombieRunSpeed:0,humanWalkSpeed:0,detectionRadius:12});
  sim.deploy(1,2);const human=sim.units[0];
  advance(sim,12,()=>assert.ok(isWalkable(level.blocked,human.x,human.y)));
  assert.ok(human.y>6,'villager hid at the closed end instead of taking the exit');
});
function firstConversion(extra={},positions=[{x:10.5,y:10.5},{x:13.5,y:10.5},{x:10.5,y:15.5},{x:3.5,y:10.5}]){
  const sim=small(positions,{humanWalkSpeed:0,humanRunSpeed:0,zombieAttackInterval:0.05,...extra});
  sim.deploy(9,10);const captor=sim.units.at(-1),newborn=sim.units[0];
  for(let i=0;i<150&&sim.converted===0;i++)sim.advance(1/30);
  assert.equal(newborn.kind,'zombie');assert.ok(captor.targetId);assert.ok(newborn.targetId);
  return {sim,captor,newborn};
}
test('converted zombies follow or split once, then keep the chosen target across path refreshes',()=>{
  for(const conversionFollowChance of [0,1]){
    const {sim,captor,newborn}=firstConversion({conversionFollowChance});
    assert.equal(newborn.targetId===captor.targetId,conversionFollowChance===1);
    const target=newborn.targetId;
    sim.rules.zombieWalkSpeed=0;sim.rules.zombieRunSpeed=0;
    advance(sim,2);assert.equal(newborn.targetId,target,'path refresh erased the branch choice');
  }
});
test('default conversion choices statistically split 50/50 and use different alternative NPCs',()=>{
  let follows=0;const alternatives=new Set(),trials=400;
  for(let i=0;i<trials;i++){
    const {captor,newborn}=firstConversion({seed:Math.imul(i+1,2654435761)>>>0});
    if(newborn.targetId===captor.targetId)follows++;else alternatives.add(newborn.targetId);
  }
  assert.equal(DEFAULT_RULES.conversionFollowChance,0.5);
  assert.ok(follows>trials*0.42&&follows<trials*0.58,`followed ${follows}/${trials}`);
  assert.equal(alternatives.size,2);
  console.log(`Conversion split: ${follows} follow, ${trials-follows} choose another NPC.`);
});
test('when only one reachable NPC remains, both branches fall back to that NPC',()=>{
  const level=openMap(12,12);for(let y=0;y<12;y++)level.blocked[y][5]=true;
  const sim=new Simulation(level,{farmerCount:3,farmwomanCount:0,humanPositions:[{x:2.5,y:2.5},{x:2.5,y:8.5},{x:8.5,y:2.5}],deploymentMinRow:0,humanWalkSpeed:0,humanRunSpeed:0,zombieAttackInterval:0.05,conversionFollowChance:0});
  sim.deploy(1,2);for(let i=0;i<150&&sim.converted===0;i++)sim.advance(1/30);
  assert.equal(sim.units[0].kind,'zombie');assert.equal(sim.units[0].targetId,sim.units[1].id);
  assert.equal(sim.units.at(-1).targetId,sim.units[1].id);
});
test('reset accepts a fresh seed, clears old escape plans, and remains replayable',()=>{
  const sim=new Simulation(map);deployFirst(sim);advance(sim,4);sim.reset(79);
  const replay=new Simulation(map,{seed:79});assert.deepEqual(sim.units,replay.units);
  deployFirst(sim);deployFirst(replay);advance(sim,8);advance(replay,8);assert.deepEqual(sim.units,replay.units);
});
test('real tutorial map: 5 seeds reach 10/10 without stepping on water or trunks',()=>{
  const results=[];
  for(const seed of [20261120,1,13,77,2026]) {
    const sim=new Simulation(map,{seed});advance(sim,2);deployFirst(sim);deployFirst(sim);
    const alerts=new Map(),positions=new Map(),stationary=new Map(),cornerDwell=new Map();
    let maxStationary=0,maxCornerDwell=0;
    advance(sim,240,()=>{
      for(const u of sim.units)assert.ok(isWalkable(map.blocked,u.x,u.y),`blocked position: ${u.id}`);
      for(const u of sim.units.filter(u=>u.kind!=='zombie'&&u.alerted&&u.grabbedBy===null)){
        const before=positions.get(u.id),stopped=before&&distance(before,u)<1e-6;
        stationary.set(u.id,stopped?(stationary.get(u.id)||0)+1:0);
        const corner=(u.x<2||u.x>map.width-2)&&(u.y<2||u.y>map.height-2);
        cornerDwell.set(u.id,corner?(cornerDwell.get(u.id)||0)+1:0);
        maxStationary=Math.max(maxStationary,stationary.get(u.id));maxCornerDwell=Math.max(maxCornerDwell,cornerDwell.get(u.id));
        positions.set(u.id,{x:u.x,y:u.y});
      }
      for(const e of sim.drainEvents())if(e.type==='alert')alerts.set(e.id,(alerts.get(e.id)||0)+1);
    });
    assert.equal(sim.phase,'won',`seed ${seed}: ${sim.converted}/10`);
    assert.equal(sim.converted,10);assert.equal(sim.zombieCount,12);assert.ok([...alerts.values()].every(count=>count===1));
    assert.ok(maxStationary<8,`seed ${seed}: fleeing NPC stopped for ${maxStationary/30}s`);
    assert.ok(maxCornerDwell<90,`seed ${seed}: fleeing NPC camped in corner for ${maxCornerDwell/30}s`);
    results.push({seed,seconds:Number(sim.elapsed.toFixed(2)),converted:sim.converted,zombies:sim.zombieCount,maxFleeStationarySeconds:maxStationary/30,maxCornerDwellSeconds:maxCornerDwell/30});
  }
  fs.writeFileSync('artifacts/test/tutorial-results.json',JSON.stringify(results,null,2));
  console.log('Full-level outcomes:',JSON.stringify(results));
});
