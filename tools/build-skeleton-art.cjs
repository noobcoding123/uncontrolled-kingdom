// Compile the AI-assisted neutral/run atlas into native 64px, eight-direction LPC-style sprites.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),sharp=require('sharp');
const root=path.resolve(__dirname,'..'),source=path.join(root,'art/source/skeleton/idle-run-source.png');
const out=path.join(root,'art/v3/characters/skeleton'),game=path.join(root,'game/assets/resources/characters/skeleton');
const blank=(w,h)=>sharp({create:{width:w,height:h,channels:4,background:'#00000000'}});
const palette=['171a17','383730','585348','7b7260','a1967d','c5b899','e5d5b3','f3e8cf','332822','514031','74573c','99734c','b59468','4b5354','6e797a','9ea9a8','d0d5cd','9ca398'].map(hex=>[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)));
(async()=>{
 fs.mkdirSync(out,{recursive:true});fs.mkdirSync(game,{recursive:true});
 const meta=await sharp(source).metadata(),frames=[];
 for(let row=0;row<5;row++){
  const raw=[];let bottom=0;
  for(let col=0;col<9;col++){
   const left=Math.round(col*meta.width/9),top=Math.round(row*meta.height/5),width=Math.round((col+1)*meta.width/9)-left,height=Math.round((row+1)*meta.height/5)-top;
   const {data}=await sharp(source).extract({left,top,width,height}).resize(64,64,{kernel:'nearest'}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
   for(let i=0;i<data.length;i+=4){
    if(data[i+3]<128){data.fill(0,i,i+4);continue;}
    let color=palette[0],best=Infinity;for(const p of palette){const d=2*(p[0]-data[i])**2+3*(p[1]-data[i+1])**2+(p[2]-data[i+2])**2;if(d<best){best=d;color=p;}}
    data[i]=color[0];data[i+1]=color[1];data[i+2]=color[2];data[i+3]=255;bottom=Math.max(bottom,Math.floor(i/4/64));
   }
   raw.push(data);
  }
  const shift=62-bottom;frames[row]=[];
  for(const data of raw){
   const moved=Buffer.alloc(64*64*4);for(let y=0;y<64;y++)if(y+shift>=0&&y+shift<64)data.copy(moved,(y+shift)*64*4,y*64*4,(y+1)*64*4);
   frames[row].push(await sharp(moved,{raw:{width:64,height:64,channels:4}}).png().toBuffer());
  }
 }
 // Source rows N,S,E,NE,SE; mirrored west facings share the same animation phases.
 const directions=[[0,false],[2,true],[1,false],[2,false],[3,true],[3,false],[4,true],[4,false]],preview=[];
 for(const action of ['idle','walk','run']){
  const cols=action==='idle'?3:8,layers=[];
  for(let row=0;row<8;row++)for(let col=0;col<cols;col++){
   const [r,mirror]=directions[row];let input=frames[r][action==='idle'?0:col+1];
   if(mirror)input=await sharp(input).flop().png().toBuffer();layers.push({input,left:col*64,top:row*64});
   if(action==='run'&&col===0)preview.push({input:await sharp(input).resize(128,128,{kernel:'nearest'}).png().toBuffer(),left:row*128,top:128});
   if(action==='idle'&&col===0)preview.push({input:await sharp(input).resize(128,128,{kernel:'nearest'}).png().toBuffer(),left:row*128,top:0});
  }
  const file=path.join(out,action+'.png');await blank(cols*64,512).composite(layers).png().toFile(file);fs.copyFileSync(file,path.join(game,action+'.png'));
 }
 await sharp({create:{width:1024,height:256,channels:4,background:'#27362e'}}).composite(preview).png().toFile(path.join(root,'art/v3/skeleton-directions-preview.png'));
 fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify({built:'2026-11-23',frameSize:64,rows:['up','left','down','right','up-left','up-right','down-left','down-right'],source:'art/source/skeleton/idle-run-source.png',sha256:crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex'),method:'Built-in imagegen followed by transparent-background edit; deterministic nearest-neighbour slicing, palette matching, foot alignment and west-facing mirroring. Idle repeats a neutral standing pose. Walk atlas is an unused compatibility copy of run; current undead always run.',reference:'LPC Revised zombie run sheet used for proportions and style; original LPC credits remain in game/LICENSES/lpc.'},null,2)+'\n');
 console.log('Skeleton: 64px, 8 directions, 8 run frames/direction, neutral idle, transparent background.');
})().catch(e=>{console.error(e);process.exitCode=1;});
