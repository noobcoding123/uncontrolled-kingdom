const fs=require('fs'),path=require('path'),sharp=require('sharp'),crypto=require('crypto');
const root=path.resolve(__dirname,'..'),out=path.join(root,'art/v3/characters/brute'),res=path.join(root,'game/assets/resources/characters/brute');
const palette=['171a18','293326','3f4d32','55673e','74824c','909b64','b3b98a','e0e2bd',
 '282329','3e343d','51434d','68565e','846d75','2b2321','48362c','654b38','876747','ac8961','d5b188'].map(h=>[0,2,4].map(i=>parseInt(h.slice(i,i+2),16)));
const blank=(w,h)=>sharp({create:{width:w,height:h,channels:4,background:'#00000000'}});
async function rows(file,columns){
 const meta=await sharp(file).metadata(),rows=[];
 for(let row=0;row<5;row++){
  const frames=[];let bottom=0;
  for(let col=0;col<columns;col++){
   const left=Math.round(col*meta.width/columns),top=Math.round(row*meta.height/5);
   const data=await sharp(file).extract({left,top,width:Math.round((col+1)*meta.width/columns)-left,height:Math.round((row+1)*meta.height/5)-top}).resize(60,60,{kernel:'nearest'}).extend({top:2,bottom:2,left:2,right:2,background:'#00000000'}).ensureAlpha().raw().toBuffer();
   for(let i=0;i<data.length;i+=4){
    if(data[i+3]<128){data.fill(0,i,i+4);continue;}
    let color=palette[0],best=Infinity;
    for(const p of palette){const d=2*(p[0]-data[i])**2+3*(p[1]-data[i+1])**2+(p[2]-data[i+2])**2;if(d<best){best=d;color=p;}}
    data[i]=color[0];data[i+1]=color[1];data[i+2]=color[2];data[i+3]=255;bottom=Math.max(bottom,Math.floor(i/4/64));
   }
   frames.push(data);
  }
  rows[row]=[];const shift=62-bottom;
  for(const data of frames){const moved=Buffer.alloc(64*64*4);
   for(let y=0;y<64;y++)if(y+shift>=0&&y+shift<64)data.copy(moved,(y+shift)*256,y*256,(y+1)*256);
   rows[row].push(await sharp(moved,{raw:{width:64,height:64,channels:4}}).png().toBuffer());
  }
 }
 return rows;
}
(async()=>{
 fs.mkdirSync(out,{recursive:true});fs.mkdirSync(res,{recursive:true});
 const running=await rows(path.join(root,'art/source/brute/idle-run-source.png'),9),attack=await rows(path.join(root,'art/source/brute/attack-source.png'),8);
 const directions=[[0,false],[2,true],[1,false],[2,false],[3,true],[3,false],[4,true],[4,false]],preview=[];
 for(const action of ['idle','walk','run','attack']){
  const columns=action==='idle'?3:8,layers=[];
  for(let row=0;row<8;row++)for(let col=0;col<columns;col++){
   const [source,mirror]=directions[row];let input=action==='attack'?attack[source][col]:running[source][action==='idle'?0:col+1];
   if(mirror)input=await sharp(input).flop().png().toBuffer();layers.push({input,left:col*64,top:row*64});
   if(col===0&&action!=='walk')preview.push({input:await sharp(input).resize(128,128,{kernel:'nearest'}).png().toBuffer(),left:row*128,top:({idle:0,run:1,attack:2})[action]*128});
  }
  const file=path.join(out,action+'.png');await blank(columns*64,512).composite(layers).png().toFile(file);fs.copyFileSync(file,path.join(res,action+'.png'));
  if(!fs.existsSync(path.join(res,action+'.png.meta'))){const template=fs.readFileSync(path.join(root,`game/assets/resources/characters/zombie/${action}.png.meta`),'utf8');const id=JSON.parse(template).uuid;fs.writeFileSync(path.join(res,action+'.png.meta'),template.replaceAll(id,crypto.randomUUID()));}
 }
 if(!fs.existsSync(res+'.meta')){const template=fs.readFileSync(path.join(root,'game/assets/resources/characters/soldier.meta'),'utf8');fs.writeFileSync(res+'.meta',template.replaceAll(JSON.parse(template).uuid,crypto.randomUUID()));}
 await sharp({create:{width:1024,height:384,channels:4,background:'#27362e'}}).composite(preview).png().toFile(path.join(root,'art/v3/brute-directions-preview.png'));
 console.log('Brute: 64px frames, 8 directions, idle/run/attack, heavy two-handed smash.');
})().catch(e=>{console.error(e);process.exitCode=1;});
