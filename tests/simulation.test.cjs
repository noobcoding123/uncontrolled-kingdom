const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {Simulation,DEFAULT_RULES,findPath,isWalkable,distance,directionForVector} = require('../artifacts/test/Simulation.cjs');
const map = require('../game/assets/resources/data/meadow-lake.json');
function openMap(w=20,h=20) {return {width:w,height:h,tileSize:16,blocked:Array.from({length:h},()=>Array(w).fill(false)),trees:[],ground:[]};}
function small(positions,extra={}) {return new Simulation(openMap(),{farmerCount:positions.length,farmwomanCount:0,humanPositions:positions,deploymentMinRow:0,...extra});}
function advance(sim,seconds,callback=()=>{}) {for(let i=0;i<seconds*30&&sim.phase!=='won';i++){sim.advance(1/30);callback();}}
function deployFirst(sim) {for(let y=sim.rules.deploymentMinRow;y<sim.level.height;y++)for(let x=0;x<sim.level.width;x++)if(sim.deploy(x,y).ok)return;throw Error('No valid deployment cell');}

test('20 villagers, 10 of each, unique walkable and reachable spawns; inventory exactly two',()=>{
  const sim=new Simulation(map);
  assert.equal(sim.units.filter(u=>u.kind==='farmer').length,10);
  assert.equal(sim.units.filter(u=>u.kind==='farmwoman').length,10);
  assert.equal(new Set(sim.units.map(u=>u.x+','+u.y)).size,20);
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
  const sim=small([{x:8.5,y:10.5},{x:14.5,y:10.5}],{humanWalkSpeed:0,infectionDuration:100});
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
test('real tutorial map: 5 seeds reach 20/20 without stepping on water or trunks',()=>{
  const results=[];
  for(const seed of [20261120,1,13,77,2026]) {
    const sim=new Simulation(map,{seed});advance(sim,2);deployFirst(sim);deployFirst(sim);
    const alerts=new Map();advance(sim,240,()=>{
      for(const u of sim.units)assert.ok(isWalkable(map.blocked,u.x,u.y),`blocked position: ${u.id}`);
      for(const e of sim.drainEvents())if(e.type==='alert')alerts.set(e.id,(alerts.get(e.id)||0)+1);
    });
    assert.equal(sim.phase,'won',`seed ${seed}: ${sim.converted}/20`);
    assert.equal(sim.zombieCount,22);assert.ok([...alerts.values()].every(count=>count===1));
    results.push({seed,seconds:Number(sim.elapsed.toFixed(2)),converted:sim.converted,zombies:sim.zombieCount});
  }
  fs.writeFileSync('artifacts/test/tutorial-results.json',JSON.stringify(results,null,2));
  console.log('Full-level outcomes:',JSON.stringify(results));
});
