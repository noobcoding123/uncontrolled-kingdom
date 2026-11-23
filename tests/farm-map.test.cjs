const test=require('node:test'),assert=require('node:assert/strict');
const {MapViewport}=require('../artifacts/test/MapViewport.cjs');
const {Simulation,isWalkable}=require('../artifacts/test/Simulation.cjs');
const farm=require('../game/assets/resources/data/breezewind-farm.json');
test('farm camera clamps to all four edges; minimap frame exactly matches visible world',()=>{
 const v=new MapViewport(1536,1920);v.centerAt(768,960);
 assert.deepEqual({x:v.x,y:v.y},{x:448,y:480});
 assert.deepEqual(v.normalizedRect,{x:448/1536,y:.25,width:640/1536,height:.5});
 v.centerAt(-100,-100);assert.equal(v.x,0);assert.equal(v.y,0);
 v.centerAt(10000,10000);assert.equal(v.x,896);assert.equal(v.y,960);
 assert.deepEqual(v.minimapWorld(0,0),{x:0,y:0});assert.deepEqual(v.minimapWorld(1,1),{x:1536,y:1920});
 assert.deepEqual(v.worldFromView(320,480),{x:1216,y:1440});
 v.moveTo(NaN,Infinity);assert.equal(v.x,896);assert.equal(v.y,960);
 const small=new MapViewport(640,960);small.moveTo(100,100);assert.deepEqual(small.normalizedRect,{x:0,y:0,width:1,height:1});
});
test('farm is 4.8 tutorial areas, has fields and structures, and all open cells are connected',()=>{
 assert.equal(farm.width*farm.height,600*4.8);assert.equal(farm.tileSize,32);
 assert.equal(farm.fields.length,4);assert.ok(farm.props.some(p=>p.kind==='barn'));
 assert.ok(farm.props.some(p=>p.kind==='farmhouse'));assert.ok(farm.trees.length>30);
 const start={x:23,y:58},queue=[start],seen=new Set([start.x+','+start.y]);
 for(let i=0;i<queue.length;i++)for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
  const p={x:queue[i].x+dx,y:queue[i].y+dy},key=p.x+','+p.y;
  if(!seen.has(key)&&isWalkable(farm.blocked,p.x,p.y)){seen.add(key);queue.push(p);}
 }
 let open=0;for(let y=0;y<farm.height;y++)for(let x=0;x<farm.width;x++)if(!farm.blocked[y][x])open++;
 assert.equal(seen.size,open,'some NPCs could spawn in an unreachable field');
 for(const f of farm.fields)assert.ok(seen.has((f.x+Math.floor(f.w/2))+','+(f.y+Math.floor(f.h/2))),'field lacks an accessible gate');
});
test('farm spawns twenty reachable villagers; deployment and full combat work after scrolling',()=>{
 const sim=new Simulation(farm,{farmerCount:10,farmwomanCount:10,deploymentMinRow:48,seed:7});
 assert.equal(sim.totalHumans,20);const v=new MapViewport(1536,1920);v.moveTo(8*32,30*32);
 let point;for(let y=48;y<60&&!point;y++)for(let x=8;x<28&&!point;x++)if(!sim.placementError(x+.5,y+.5))point={x:x+.5,y:y+.5};
 const local={x:point.x*32-v.x,y:point.y*32-v.y},world=v.worldFromView(local.x,local.y);
 assert.ok(sim.deploy(world.x/32,world.y/32).ok);assert.equal(sim.remainingZombies,1);
 for(let i=0;i<30*360&&sim.phase!=='won';i++)sim.advance(1/30);
 assert.equal(sim.phase,'won');assert.equal(sim.converted,20);assert.equal(sim.zombieCount,21);
});
