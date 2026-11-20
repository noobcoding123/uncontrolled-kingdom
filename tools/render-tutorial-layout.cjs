// Static layout reference only. It does not replace Cocos runtime verification.
const fs=require('node:fs');
const path=require('node:path');
const sharp=require('sharp');
const {Simulation}=require('../artifacts/test/Simulation.cjs');
const root=path.resolve(__dirname,'..');
const level=require('../game/assets/resources/data/meadow-lake.json');
const model=new Simulation(level);
const art=require('../art/v2/manifest.json');
const overlays=[];
function svg(markup){return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1440"><style>text{font-family:'Microsoft YaHei','SimHei',sans-serif;fill:#F4E8C5;text-anchor:middle;dominant-baseline:central}</style>${markup}</svg>`);}
const rect=(x,y,w,h,fill,stroke='none',sw=0)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
const text=(s,x,y,size,fill='#F4E8C5')=>`<text x="${x}" y="${y}" font-size="${size}" style="fill:${fill}">${s}</text>`;
async function image(file,w,h,left,top,extract,clipMap=false){
  let p=sharp(path.join(root,file));if(extract)p=p.extract(extract);
  let buffer=await p.resize(w,h,{kernel:'nearest'}).png().toBuffer();
  if(clipMap){
    const x=Math.max(left,40),y=Math.max(top,200),right=Math.min(left+w,680),bottom=Math.min(top+h,1160);
    buffer=await sharp(buffer).extract({left:x-left,top:y-top,width:right-x,height:bottom-y}).png().toBuffer();left=x;top=y;
  }
  overlays.push({input:buffer,left,top});
}
async function main(){
  overlays.push({input:svg(rect(0,0,720,1440,'#18211E')+text('失 控 王 国',220,70,36)+text('引导关卡 · 湖畔村落',240,116,24,'#B7EB80')+
    rect(562,44,112,64,'#273A32')+text('暂停',618,76,24)+text('感染 0 / 20     村民 20     僵尸 0',360,165,24)),left:0,top:0});
  await image('game/assets/resources/map/ground.png',640,960,40,200);
  let grid='';for(let y=20;y<30;y++)for(let x=0;x<20;x++)if(!level.blocked[y][x])grid+=rect(40+x*32,200+y*32,32,32,'#82EB6422','#B9F18488',1);
  overlays.push({input:svg(grid),left:0,top:0});
  const items=[...level.trees.map(t=>({type:'tree',x:t.x,y:t.y,depth:t.y+.65})),...model.units.map(u=>({...u,type:'unit',depth:u.y}))].sort((a,b)=>a.depth-b.depth);
  for(const item of items){
    if(item.type==='tree')await image('game/assets/resources/map/tree.png',art.tree.width,art.tree.height,Math.round(40+(item.x+.5)*32-art.tree.width/2),200+(item.y+1)*32-art.tree.height,undefined,true);
    else await image(`art/v2/characters/${item.kind}/walk.png`,64,64,Math.round(40+item.x*32-32),Math.round(200+item.y*32-64),{left:0,top:128,width:64,height:64});
  }
  let ui=rect(40,1174,640,78,'#273A32')+text('僵尸已选中 · 点击绿色空地放置',360,1213,24,'#B7EB80')+rect(58,1263,604,128,'#101815');
  for(let i=0;i<5;i++){
    ui+=rect(76+i*116,1275,104,104,'#273A32',i?'#51634E':'#B7EB80',4);
    if(i)ui+=text('—',128+i*116,1327,26,'#51634E');
  }
  ui+=text('2',160,1359,26)+text('僵尸',128,1408,22,'#B7EB80')+text('感染全部 20 名村民',418,1408,22);
  overlays.push({input:svg(ui),left:0,top:0});
  await image('art/v2/characters/zombie/idle.png',80,80,88,1283,{left:0,top:128,width:64,height:64});
  const out=path.join(root,'game/界面布局预览.png');
  await sharp({create:{width:720,height:1440,channels:4,background:'#18211E'}}).composite(overlays).png().toFile(out);
  console.log('Static layout:',out);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
