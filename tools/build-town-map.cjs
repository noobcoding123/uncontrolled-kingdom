// Assemble Breezewind Town from native 32px terrain and the six generated building cutouts.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),sharp=require('sharp');
const root=path.resolve(__dirname,'..'),out=path.join(root,'art/town'),res=path.join(root,'game/assets/resources');
const props={townhouse:[128,192],redhouse:[160,192],chapel:[192,256],inn:[192,224],market:[128,96],fountain:[128,96]};
const write=(p,data)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,JSON.stringify(data,null,2)+'\n');};
function assetMeta(file,type){
 if(fs.existsSync(file+'.meta'))return;
 let template=JSON.parse(fs.readFileSync(path.join(res,type==='json'?'data/meadow-lake.json.meta':'map/farm/ground.png.meta')));
 const previous=template.uuid,id=crypto.randomUUID();let text=JSON.stringify(template).replaceAll(previous,id);
 text=text.replaceAll('ground',path.basename(file,'.png'));write(file+'.meta',JSON.parse(text));
}
const svg=s=>Buffer.from(s);
(async()=>{
 fs.mkdirSync(out,{recursive:true});fs.mkdirSync(path.join(res,'map/town'),{recursive:true});
 const source=path.join(root,'art/source/town/props-source.png'),meta=await sharp(source).metadata();
 const images={};let index=0;
 for(const [kind,[width,height]] of Object.entries(props)){
  const col=index%3,row=Math.floor(index/3),left=Math.round(col*meta.width/3),top=Math.round(row*meta.height/2);
  const cell=await sharp(source).extract({left,top,width:Math.round((col+1)*meta.width/3)-left,height:Math.round((row+1)*meta.height/2)-top}).png().toBuffer();
  const crop=await sharp(cell).trim().png().toBuffer();
  images[kind]=await sharp(crop).resize(width-4,height-4,{fit:'inside',kernel:'nearest'}).png().toBuffer();
  const size=await sharp(images[kind]).metadata();
  const image=await sharp({create:{width,height,channels:4,background:'#00000000'}}).composite([{input:images[kind],left:Math.floor((width-size.width)/2),top:height-size.height}]).png().toBuffer();
  fs.writeFileSync(path.join(res,`map/town/${kind}.png`),image);assetMeta(path.join(res,`map/town/${kind}.png`),'image');images[kind]=image;index++;
 }
 const W=64,H=80,T=32,ground=Array.from({length:H},()=>Array(W).fill('grass'));
 const blocked=Array.from({length:H},()=>Array(W).fill(false)),objects=[],trees=[],layers=[];
 const rect=(x,y,w,h,kind)=>{for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)ground[j][i]=kind;};
 rect(30,4,4,74,'road');rect(14,8,3,63,'road');rect(47,8,3,63,'road');
 for(const y of [18,38,57])rect(4,y,56,4,'road');
 rect(24,30,16,17,'road');rect(23,64,18,8,'road');
 for(let x=2;x<=61;x++){ground[2][x]='wall';ground[76][x]=x>=28&&x<=35?'road':'wall';}
 for(let y=2;y<=76;y++)for(const x of [2,61])ground[y][x]='wall';
 for(let y=42;y<=47;y++)for(let x=52;x<=58;x++)if(((x-55)/3.2)**2+((y-44.5)/2.7)**2<1)ground[y][x]='water';
 const stone=svg('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path fill="#898373" d="M0 0h32v32H0z"/><path stroke="#66685e" fill="none" d="M0 1h32M0 10h32M0 21h32M0 31h32M9 1v9m16 0V1M3 10v11m17-11v11M10 21v10m18-10v10"/><path stroke="#a29b85" d="M1 3h7m4 0h11M5 13h13m4 0h8M1 24h8m3 0h14"/></svg>');
 const wall=svg('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path fill="#5c6258" d="M0 0h32v32H0z"/><path fill="#8a8c78" d="M0 1h32v5H0zM1 8h13v9H1zm16 0h14v9H17zM0 20h7v9H0zm10 0h14v9H10zm17 0h5v9h-5z"/><path fill="#abb09a" d="M1 8h13v2H1zm16 0h14v2H17z"/></svg>');
 const tiles={grass:fs.readFileSync(path.join(root,'art/v2/environment/grass.png')),road:await sharp(stone).png().toBuffer(),wall:await sharp(wall).png().toBuffer()};
 const water={};for(const d of ['nw','n','ne','w','center','e','sw','s','se'])water[d]=fs.readFileSync(path.join(root,`art/v2/environment/water_${d}.png`));
 const isWater=(x,y)=>ground[y]?.[x]==='water';
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const kind=ground[y][x];let input=tiles[kind];
  if(kind==='wall'||kind==='water')blocked[y][x]=true;
  if(kind==='water'){
   const h=!isWater(x-1,y)?'w':!isWater(x+1,y)?'e':'';
   const v=!isWater(x,y-1)?'n':!isWater(x,y+1)?'s':'';input=water[v+h||'center'];
  }
  layers.push({input,left:x*T,top:y*T});
 }
 for(const [row,kinds] of [[15,['townhouse','redhouse','townhouse','redhouse']],[33,['redhouse','townhouse','redhouse','townhouse']],[54,['townhouse','redhouse','townhouse','redhouse']]]){
  [9,23,42,55].forEach((x,i)=>objects.push({kind:kinds[i],x,y:row}));
 }
 objects.push({kind:'chapel',x:32,y:15},{kind:'inn',x:10,y:43},
  {kind:'townhouse',x:9,y:69},{kind:'redhouse',x:19,y:69},{kind:'redhouse',x:45,y:69},{kind:'townhouse',x:55,y:69},
  {kind:'market',x:25,y:45},{kind:'market',x:40,y:45},{kind:'market',x:24,y:25},{kind:'market',x:41,y:25},
  {kind:'fountain',x:32,y:38});
 for(const p of objects){const [w,h]=props[p.kind];for(let y=Math.floor(p.y-h/T);y<p.y;y++)for(let x=Math.floor(p.x-w/T/2);x<Math.ceil(p.x+w/T/2);x++)blocked[y][x]=true;}
 const candidates=[];for(let y=0;y<H;y+=4)candidates.push({x:0,y},{x:63,y});for(let x=4;x<61;x+=4)candidates.push({x,y:0},{x,y:78});
 candidates.push(...[{x:5,y:7},{x:59,y:7},{x:5,y:30},{x:58,y:30},{x:5,y:55},{x:59,y:55},{x:50,y:43},{x:59,y:48},{x:27,y:26},{x:37,y:26},{x:6,y:71},{x:57,y:71}]);
 for(const p of candidates)if(!blocked[p.y][p.x]&&ground[p.y][p.x]==='grass'){trees.push(p);blocked[p.y][p.x]=true;}
 const soldierSpawns=[[29,63],[34,63],[15,56],[48,56],[28,42],[35,42],[28,19],[35,19],[15,20],[48,20]].map(([x,y])=>({x:x+.5,y:y+.5}));
 if(soldierSpawns.some(p=>blocked[Math.floor(p.y)][Math.floor(p.x)]))throw Error('Guard spawn is blocked');
 const data={name:'微风小镇',chapter:'第一章第二节',width:W,height:H,tileSize:T,blocked,ground,trees,props:objects,soldierSpawns,
  spawnArea:{minX:4,maxX:59,minY:5,maxY:66},gameplay:{farmerCount:40,farmwomanCount:40,deploymentMinRow:68,initialZombies:2,initialSkeletons:4,initialBrutes:1}};
 const raw=Buffer.alloc(W*T*H*T*4),tilePixels=new Map();
 for(const layer of layers){
  let pixels=tilePixels.get(layer.input);
  if(!pixels){pixels=await sharp(layer.input).ensureAlpha().raw().toBuffer();tilePixels.set(layer.input,pixels);}
  for(let row=0;row<T;row++)pixels.copy(raw,((layer.top+row)*W*T+layer.left)*4,row*T*4,(row+1)*T*4);
 }
 const groundFile=path.join(out,'ground.png');await sharp(raw,{raw:{width:W*T,height:H*T,channels:4}}).png().toFile(groundFile);
 const sceneLayers=objects.map(p=>({input:images[p.kind],left:p.x*T-props[p.kind][0]/2,top:p.y*T-props[p.kind][1]}));
 const tree=path.join(res,'map/tree.png'),treeSize=await sharp(tree).metadata();
 for(const t of trees){const left=Math.round((t.x+.5)*T-treeSize.width/2),top=(t.y+1)*T-treeSize.height;
  const cutX=Math.max(0,-left),cutY=Math.max(0,-top),w=Math.min(treeSize.width-cutX,W*T-Math.max(0,left)),h=Math.min(treeSize.height-cutY,H*T-Math.max(0,top));
  if(w>0&&h>0)sceneLayers.push({input:await sharp(tree).extract({left:cutX,top:cutY,width:w,height:h}).png().toBuffer(),left:Math.max(0,left),top:Math.max(0,top)});
 }
 await sharp(groundFile).composite(sceneLayers).png().toFile(path.join(out,'town-overview.png'));
 await sharp(path.join(out,'town-overview.png')).resize(128,160,{kernel:'nearest'}).png().toFile(path.join(out,'minimap.png'));
 for(const name of ['ground','minimap']){const target=path.join(res,`map/town/${name}.png`);fs.copyFileSync(path.join(out,name+'.png'),target);assetMeta(target,'image');}
 write(path.join(out,'breezewind-town.json'),data);const target=path.join(res,'data/breezewind-town.json');write(target,data);assetMeta(target,'json');
 const sceneFile=path.join(root,'game/assets/scenes/Town.scene'),sceneMeta=sceneFile+'.meta';
 const uuid=fs.existsSync(sceneMeta)?JSON.parse(fs.readFileSync(sceneMeta)).uuid:crypto.randomUUID();
 const scene=JSON.parse(fs.readFileSync(path.join(root,'game/assets/scenes/Farm.scene')));
 scene[0]._name='Town';scene[1]._name='Town';scene[1]._id=uuid;scene[3].initialLevel='town';
 write(sceneFile,scene);write(sceneMeta,{ver:'1.1.50',importer:'scene',imported:true,uuid,files:['.json'],subMetas:{},userData:{}});
 const folder=path.join(res,'map/town.meta');if(!fs.existsSync(folder)){const template=fs.readFileSync(path.join(res,'map/farm.meta'),'utf8');fs.writeFileSync(folder,template.replaceAll(JSON.parse(template).uuid,crypto.randomUUID()));}
 console.log(`Town: ${W}x${H}, ${objects.length} buildings/props, 80 civilians, ${soldierSpawns.length} guards, 2+4+1 summons.`);
})().catch(e=>{console.error(e);process.exitCode=1;});
