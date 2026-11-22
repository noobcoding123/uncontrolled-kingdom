const test=require('node:test');
const assert=require('node:assert/strict');
const {PrologueFlow}=require('../artifacts/test/PrologueFlow.cjs');
const {Simulation}=require('../artifacts/test/Simulation.cjs');
const map=require('../game/assets/resources/data/meadow-lake.json');

function accept(flow){while(flow.hasDialogue)flow.advance();flow.selectZombie();}
test('the resurrection promise precedes selecting or deploying a summon',()=>{
  const flow=new PrologueFlow();
  flow.selectZombie();flow.deployed(1);assert.equal(flow.stage,'stone');assert.equal(flow.canDeploy,false);
  flow.advance();flow.advance();assert.equal(flow.stage,'promise');assert.match(flow.text,/被感染、被杀的人/);assert.equal(flow.canDeploy,false);
  flow.advance();assert.equal(flow.stage,'select');assert.equal(flow.canDeploy,false);
  flow.selectZombie();assert.equal(flow.canDeploy,true);
});
test('invalid placement keeps both inventory and the current guide step',()=>{
  const flow=new PrologueFlow(),sim=new Simulation(map);accept(flow);
  const result=sim.deploy(-1,21);if(result.ok)flow.deployed(sim.remainingZombies);
  assert.equal(result.ok,false);assert.equal(sim.remainingZombies,2);assert.equal(flow.stage,'place-first');
});
test('early infection does not hide second-summon instructions, and is remembered afterwards',()=>{
  const flow=new PrologueFlow();accept(flow);flow.deployed(1);flow.alerted();flow.converted();
  assert.equal(flow.stage,'place-second');assert.match(flow.text,/第二只/);
  flow.deployed(0);assert.equal(flow.stage,'spread');
});
test('observing an alert preserves progress and restart removes previous-round infection state',()=>{
  const flow=new PrologueFlow();accept(flow);flow.deployed(1);flow.deployed(0);flow.alerted();
  assert.match(flow.text,/正在逃跑/);flow.converted();assert.equal(flow.stage,'spread');
  flow.won();assert.equal(flow.canDeploy,false);flow.restart();assert.equal(flow.stage,'select');
  flow.selectZombie();flow.deployed(1);flow.deployed(0);assert.equal(flow.stage,'observe');
});
