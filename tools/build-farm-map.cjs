// Assemble licensed LPC farm tiles at native 32px scale. No image service needed.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),sharp=require('sharp');
const root=path.resolve(__dirname,'..'),out=path.join(root,'art/farm'),res=path.join(root,'game/assets/resources');
const source=path.join(root,'art/source/farm');
const barn=path.join(source,'lpc-farm/lpc-farm/barn.png'),crops=path.join(source,'crops/crops-v2/crops.png');
const terrain=path.join(root,'art/source/lpc/revised/Terrain/terrain_summer.png');
const mkdir=p=>fs.mkdirSync(p,{recursive:true});
const write=(p,j)=>{mkdir(path.dirname(p));fs.writeFileSync(p,JSON.stringify(j,null,2)+'\n');};
const crop=async(file,x,y,w,h)=>sharp(file).extract({left:x,top:y,width:w,height:h}).png().toBuffer();
const blank=(w,h)=>sharp({create:{width:w,height:h,channels:4,background:'#00000000'}});
async function main(){
 mkdir(out);mkdir(path.join(out,'props'));mkdir(path.join(res,'map/farm'));
 const W=48,H=60,T=32,blocked=Array.from({length:H},()=>Array(W).fill(false));
 const ground=Array.from({length:H},()=>Array(W).fill('grass')),props=[],trees=[],layers=[];
 const rect=(x,y,w,h,name)=>{for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)if(i>=0&&i<W&&j>=0&&j<H)ground[j][i]=name;};
 rect(22,0,4,60,'road');rect(0,27,48,4,'road');rect(9,47,15,3,'road');
 const fields=[{x:29,y:6,w:13,h:16,crop:'maize'}, {x:4,y:34,w:14,h:12,crop:'cabbage'},
  {x:29,y:35,w:14,h:13,crop:'vegetables'}, {x:4,y:3,w:11,h:3,crop:'seedlings'}];
 for(const f of fields)rect(f.x,f.y,f.w,f.h,'soil');
 for(let y=7;y<=18;y++)for(let x=4;x<=18;x++)if(((x-11)/7)**2+((y-12)/6)**2<1){ground[y][x]='water';blocked[y][x]=true;}
 const tiles={grass:fs.readFileSync(path.join(root,'art/v2/environment/grass.png')),
  road:await crop(terrain,128,128,32,32),soil:await crop(path.join(source,'tilled_soil.png'),32,32,32,32)};
 const water={};for(const d of ['nw','n','ne','w','center','e','sw','s','se'])water[d]=fs.readFileSync(path.join(root,`art/v2/environment/water_${d}.png`));
 const isWater=(x,y)=>ground[y]?.[x]==='water';
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  let input=tiles[ground[y][x]];
  if(isWater(x,y)){
   const horizontal=!isWater(x-1,y)?'w':!isWater(x+1,y)?'e':'';
   const vertical=!isWater(x,y-1)?'n':!isWater(x,y+1)?'s':'';
   input=water[vertical+horizontal||'center'];
  }
  layers.push({input,left:x*T,top:y*T});
 }
 const cropTiles={maize:await crop(crops,960,192,32,64),cabbage:await crop(crops,192,512,32,64),
  vegetables:await crop(crops,864,192,32,64),seedlings:await crop(crops,192,64,32,64)};
 for(const f of fields)for(let y=f.y+1;y<f.y+f.h;y+=2)for(let x=f.x+1;x<f.x+f.w-1;x++){
  layers.push({input:cropTiles[f.crop],left:x*T,top:y*T-32});
 }
 const fenceH=await crop(barn,0,1056,96,32),fenceV=await crop(barn,0,1088,32,32);
 for(const f of fields){
  // Gates at the centre of each side remain open, including the road-facing side.
  for(let x=f.x-1;x<f.x+f.w;x+=3)for(const y of [f.y-1,f.y+f.h]){
   if(Math.abs(x-(f.x+f.w/2))<2)continue;
   layers.push({input:fenceH,left:x*T,top:y*T});
   for(let dx=0;dx<3;dx++)if(x+dx<W)blocked[y][x+dx]=true;
  }
  for(let y=f.y;y<f.y+f.h;y++)for(const x of [f.x-1,f.x+f.w]){
   if(Math.abs(y-(f.y+f.h/2))<2)continue;
   layers.push({input:fenceV,left:x*T,top:y*T});blocked[y][x]=true;
  }
 }
 const building=await blank(192,224).composite([
  {input:await crop(barn,192,96,192,96),left:0,top:128},
  {input:await crop(barn,704,0,128,96),left:32,top:128},
  {input:await crop(barn,192,512,192,160),left:0,top:0},
 ]).png().toBuffer();
 const assets={barn:building,farmhouse:await crop(barn,512,800,128,208),silo:await crop(barn,192,768,64,160),
  stable:await crop(barn,768,1056,128,160),hay:await crop(barn,224,1168,64,80),
  trough:await crop(barn,128,928,64,64),beehives:await crop(barn,256,1056,128,96)};
 const placements=[['barn',9,26],['silo',16,25],['hay',4,25],['hay',5,25],['trough',18,25],
  ['farmhouse',10,55],['stable',39,26],['beehives',35,54],['hay',42,32],['silo',43,25]];
 for(const [kind,x,y] of placements){
  const file=path.join(out,'props',kind+'.png');fs.writeFileSync(file,assets[kind]);
  const m=await sharp(assets[kind]).metadata();props.push({kind,x,y});
  const left=Math.floor(x-m.width/T/2),top=Math.floor(y-m.height/T);
  for(let j=Math.max(0,top);j<y;j++)for(let i=Math.max(0,left);i<Math.min(W,Math.ceil(x+m.width/T/2));i++)blocked[j][i]=true;
 }
 const plant=await crop(path.join(root,'art/source/lpc/revised/Terrain/plants_summer.png'),256,0,32,64);
 for(let y=2;y<H-2;y++)for(let x=2;x<W-2;x++)if(ground[y][x]==='grass'&&!blocked[y][x]&&(x*47+y*83+x*y*13)%59===0){layers.push({input:plant,left:x*T,top:(y-1)*T});}
 const treeCandidates=[];
 for(let x=1;x<W;x+=3){treeCandidates.push({x,y:1},{x,y:58});}
 for(let y=4;y<H-4;y+=4){treeCandidates.push({x:1,y},{x:46,y});}
 treeCandidates.push(...[{x:3,y:19},{x:20,y:7},{x:19,y:16},{x:16,y:19},{x:5,y:52},{x:15,y:52},{x:28,y:51},{x:30,y:54},{x:41,y:54},{x:43,y:51}]);
 for(const p of treeCandidates)if(ground[p.y][p.x]==='grass'&&!blocked[p.y][p.x]){trees.push(p);blocked[p.y][p.x]=true;}
 const groundFile=path.join(out,'ground.png');await sharp({create:{width:W*T,height:H*T,channels:4,background:'#527E39'}}).composite(layers).png().toFile(groundFile);
 const tree=path.join(root,'art/v2/environment/tree.png'),treeMeta=await sharp(tree).metadata();
 const objects=[...props.map(p=>({y:p.y,input:assets[p.kind],x:p.x*T})),...trees.map(p=>({y:p.y+1,input:fs.readFileSync(tree),x:(p.x+.5)*T}))].sort((a,b)=>a.y-b.y);
 const overviewLayers=[];for(const p of objects){const m=await sharp(p.input).metadata();const left=Math.round(p.x-m.width/2),top=Math.round(p.y*T-m.height);if(left>=0&&top>=0&&left+m.width<=W*T&&top+m.height<=H*T)overviewLayers.push({input:p.input,left,top});}
 const overview=await sharp(groundFile).composite(overviewLayers).png().toBuffer();
 await sharp(overview).png().toFile(path.join(out,'farm-overview.png'));
 await sharp(overview).resize(128,160,{kernel:'nearest'}).png().toFile(path.join(out,'minimap.png'));
 const level={id:'breezewind-farm',chapter:'第一章 · 第一节',name:'微风小镇外农场',width:W,height:H,tileSize:T,blocked,ground,trees,props,
   fields,soldierSpawns:[{x:21.5,y:46.5},{x:38.5,y:46.5}],deploymentMinRow:48,initialView:{x:8*T,y:30*T},status:'farm-map-first-playable'};
 write(path.join(out,'breezewind-farm.json'),level);write(path.join(res,'data/breezewind-farm.json'),level);
 for(const name of ['ground','minimap'])fs.copyFileSync(path.join(out,name+'.png'),path.join(res,'map/farm',name+'.png'));
 for(const [kind,data] of Object.entries(assets))fs.writeFileSync(path.join(res,'map/farm',kind+'.png'),data);
 const licenses=path.join(root,'game/LICENSES/farm');mkdir(licenses);
 for(const [from,to] of [[path.join(source,'lpc-farm/lpc-farm/CREDITS-farm.txt'),'CREDITS-farm.txt'],[path.join(source,'crops/crops-v2/CREDITS-crops.txt'),'CREDITS-crops.txt'],[path.join(root,'art/source/lpc/revised/Terrain/Credits.txt'),'CREDITS-terrain.txt']])fs.copyFileSync(from,path.join(licenses,to));
 write(path.join(out,'manifest.json'),{built:'2026-11-23',tileSize:T,dimensions:[W,H],sources:[
  {url:'https://opengameart.org/content/lpc-farm',license:'CC-BY-4.0',file:'lpc-farm.zip'},
  {url:'https://opengameart.org/content/lpc-crops',license:'CC-BY-SA-3.0-or-later',file:'crops-v2.1.zip'},
  {url:'https://github.com/ElizaWy/LPC',license:'OGA-BY-3.0',file:'tilled_soil.png'},
 ].map(s=>({...s,sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(source,s.file))).digest('hex')})),
 mapArtworkLicense:'CC-BY-SA-4.0',changes:'Crop and assemble original LPC art, compose farm buildings, lay out roads/fields/fences/pond; map source and derivatives supplied.'});
 if(fs.existsSync(path.join(root,'art/editor/project.json'))){
  const {EditorStore}=require('./editor/project.cjs');
  const editor=await new EditorStore(root).init();await editor.reapply('farm');
 }
 console.log(JSON.stringify({map:[W,H],areaMultiple:W*H/600,props:props.length,trees:trees.length,fields:fields.length,treeSize:[treeMeta.width,treeMeta.height]}));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
