const test=require('node:test'),assert=require('node:assert/strict');
const {CampaignProgress,LEVELS}=require('../artifacts/test/CampaignProgress.cjs');
const {Simulation}=require('../artifacts/test/Simulation.cjs');
const level={width:20,height:20,tileSize:32,blocked:Array.from({length:20},()=>Array(20).fill(false)),trees:[],ground:[]};
function fight(kind){
  const sim=new Simulation(level,{farmerCount:1,farmwomanCount:1,humanPositions:[{x:10.5,y:10.5},{x:12.5,y:10.5}],
    initialSkeletons:1,deploymentMinRow:0,humanWalkSpeed:0,humanRunSpeed:0});
  sim.deploy(9,10,kind); for(let i=0;i<600&&sim.phase!=='won';i++)sim.advance(1/30);
  assert.equal(sim.phase,'won');return sim;
}
test('chapter numbering and scenes remain 0=prologue and 1=farm',()=>{
  assert.deepEqual(LEVELS.map(l=>[l.id,l.scene]),[[0,'Tutorial'],[1,'Farm'],[2,'Town']]);
  const save=new CampaignProgress();assert.equal(save.canEnter(0),true);assert.equal(save.canEnter(1),false);
  save.complete(0);assert.equal(save.canEnter(1),true);assert.equal(save.isComplete(1),false);
});
test('completion survives reload, is idempotent and repairs prior chapter prerequisites',()=>{
  const save=new CampaignProgress();save.complete(0);save.complete(0);
  const next=new CampaignProgress(save.serialize());assert.equal(next.isComplete(0),true);assert.equal(next.canEnter(1),true);
  next.complete(1);const reloaded=new CampaignProgress(next.serialize());
  assert.equal(reloaded.isComplete(1),true);assert.deepEqual(JSON.parse(reloaded.serialize()).completed,[0,1]);
  const direct=new CampaignProgress();direct.complete(1);assert.equal(direct.canEnter(1),true);
});
test('broken or foreign saves do not block the first chapter',()=>{
  for(const raw of [null,'{','null','[]','42','{"version":2,"completed":[0]}','{"version":1,"completed":"0"}']){
    const save=new CampaignProgress(raw);assert.equal(save.canEnter(0),true);assert.equal(save.canEnter(1),false);
  }
  const save=new CampaignProgress('{"version":1,"completed":[0,0,"1",9]}');
  assert.deepEqual(JSON.parse(save.serialize()).completed,[0]);
});
test('each killed villager leaves exactly one persistent, revivable bone pile at the death position',()=>{
  const sim=fight('skeleton'),events=sim.drainEvents(),deaths=events.filter(e=>e.type==='died');
  assert.equal(sim.deadHumans,2);assert.equal(sim.remains.length,2);assert.equal(sim.skeletonCount,1);
  for(const bone of sim.remains){
    const death=deaths.find(e=>e.id===bone.sourceUnitId);assert.ok(death);
    assert.equal(bone.x,death.x);assert.equal(bone.y,death.y);assert.equal(bone.id,death.id);
    assert.equal(bone.revivable,true);assert.equal(bone.state,'available');assert.ok(bone.createdAt>0);
    assert.equal(sim.units.some(u=>u.id===bone.sourceUnitId),false);
  }
  assert.deepEqual(sim.remains.map(b=>b.sourceKind),['farmer','farmwoman']);
  const before=JSON.stringify(sim.remains);sim.advance(60);assert.equal(JSON.stringify(sim.remains),before);
  assert.equal(sim.humanCount,0);assert.equal(sim.remainingSkeletons,0);
});
test('infection leaves no bones, while every fatal hit is emitted before its outcome and victory',()=>{
  for(const kind of ['zombie','skeleton']){
    const sim=fight(kind),events=sim.drainEvents();
    assert.equal(sim.remains.length,kind==='zombie'?0:2);
    for(let i=0;i<events.length;i++)if(events[i].type==='converted'||events[i].type==='died'){
      assert.equal(events[i-1].type,'hit');assert.equal(events[i-1].id,events[i].id);assert.equal(events[i-1].remainingHp,0);
    }
    assert.equal(events.at(-1).type,'won');
    assert.equal(events.filter(e=>e.type==='hit'&&e.remainingHp===0).length,2);
  }
});
test('restarting clears bones independently of preserved campaign progress',()=>{
  const sim=fight('skeleton'),save=new CampaignProgress();save.complete(1);sim.reset();
  assert.equal(sim.remains.length,0);assert.equal(sim.deadHumans,0);assert.equal(sim.humanCount,2);
  assert.equal(save.isComplete(1),true);assert.equal(sim.remainingSkeletons,1);
});
