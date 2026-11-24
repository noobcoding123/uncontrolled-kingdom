const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sharp = require('sharp');
const root = path.resolve(__dirname, '..');
const source = path.join(root, 'art/source/soldier');
const output = path.join(root, 'art/v3/characters/soldier');
const resources = path.join(root, 'game/assets/resources/characters/soldier');
const directions = [[0,false], [2,true], [1,false], [2,false], [3,true], [3,false], [4,true], [4,false]];
const palette = ['171c20','30383e','515c62','79848a','a4adb0','d2d7d3',
  '18293d','28415e','3b5b7d','557697','8dabb8',
  '32291f','51402d','755337','9a7550','c2a176','744c35','b88154','d9a475','edc399']
  .map(hex => [0,2,4].map(index => parseInt(hex.slice(index,index+2),16)));
const blank = (width,height) => sharp({create:{width,height,channels:4,background:'#00000000'}});

async function readPoses(file, columns) {
  const meta = await sharp(file).metadata(), rows = [], cache = new Map();
  for (let row=0; row<5; row++) {
    const poses = [];
    for (let column=0; column<columns; column++) {
      const left=Math.round(column*meta.width/columns), top=Math.round(row*meta.height/5);
      const width=Math.round((column+1)*meta.width/columns)-left, height=Math.round((row+1)*meta.height/5)-top;
      const data=await sharp(file).extract({left,top,width,height}).ensureAlpha().raw().toBuffer();
      let first=height, bottom=0;
      for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
        if(data[(y*width+x)*4+3]>127) { first=Math.min(first,y); bottom=Math.max(bottom,y); }
      }
      poses.push({data,width,height,first,bottom});
    }
    const neutral=poses[0], scale=46/(neutral.bottom-neutral.first+1);
    rows[row]=[];
    for(const pose of poses) {
      const width=Math.round(pose.width*scale), height=Math.round(pose.height*scale);
      const data=await sharp(pose.data,{raw:{width:pose.width,height:pose.height,channels:4}})
        .resize(width,height,{kernel:'nearest'}).raw().toBuffer();
      const frame=Buffer.alloc(64*64*4), offsetX=Math.round(32-width/2), offsetY=61-Math.round(pose.bottom*scale);
      for(let y=0; y<height; y++) for(let x=0; x<width; x++) {
        const index=(y*width+x)*4, px=x+offsetX, py=y+offsetY;
        if(data[index+3]<128) continue;
        if(px<1||px>62||py<1||py>62) throw Error('Soldier pose exceeds 64px cell');
        const key=data.readUInt32BE(index)>>>8;
        let color=cache.get(key);
        if(!color) {
          let best=Infinity;
          for(const candidate of palette) {
            const distance=2*(candidate[0]-data[index])**2+3*(candidate[1]-data[index+1])**2+(candidate[2]-data[index+2])**2;
            if(distance<best) { best=distance; color=candidate; }
          }
          cache.set(key,color);
        }
        const target=(py*64+px)*4;
        frame[target]=color[0]; frame[target+1]=color[1]; frame[target+2]=color[2]; frame[target+3]=255;
      }
      rows[row].push(await sharp(frame,{raw:{width:64,height:64,channels:4}}).png().toBuffer());
    }
  }
  return rows;
}
async function main() {
  fs.mkdirSync(output,{recursive:true}); fs.mkdirSync(resources,{recursive:true});
  const locomotion=await readPoses(path.join(source,'idle-run-source.png'),9);
  const attack=await readPoses(path.join(source,'attack-source.png'),8);
  const previews=[];
  for(const action of ['idle','walk','run','attack']) {
    const columns=action==='idle'?3:8, layers=[];
    for(let row=0; row<8; row++) for(let column=0; column<columns; column++) {
      const [sourceRow,mirror]=directions[row];
      let input=action==='attack'?attack[sourceRow][column]:locomotion[sourceRow][action==='idle'?0:column+1];
      if(mirror) input=await sharp(input).flop().png().toBuffer();
      layers.push({input,left:column*64,top:row*64});
    }
    const file=path.join(output,action+'.png');
    await blank(columns*64,512).composite(layers).png().toFile(file);
    fs.copyFileSync(file,path.join(resources,action+'.png'));
    const metadataFile=path.join(resources,action+'.png.meta');
    if(!fs.existsSync(metadataFile)) {
      const template=JSON.parse(fs.readFileSync(path.join(root,'game/assets/resources/characters/skeleton/run.png.meta'),'utf8'));
      const json=JSON.stringify(template).replaceAll(template.uuid,crypto.randomUUID()).replaceAll('"run"',JSON.stringify(action));
      fs.writeFileSync(metadataFile,JSON.stringify(JSON.parse(json),null,2)+'\n');
    }
    if(action!=='walk') previews.push({input:await sharp(file).resize(columns*128,1024,{kernel:'nearest'}).png().toBuffer(),
      left:action==='idle'?0:action==='run'?384:1408,top:0});
  }
  await sharp({create:{width:2432,height:1024,channels:4,background:'#27362e'}})
    .composite(previews).png().toFile(path.join(root,'art/v3/soldier-directions-preview.png'));
  const manifest={frameSize:64,directions:['up','left','down','right','up-left','up-right','down-left','down-right'],
    actions:{idle:3,run:8,walk:8,attack:8},contactFrame:4,
    method:'Built-in imagegen with existing LPC-style unit references, transparent alpha, nearest-neighbour slicing, palette matching, foot alignment and west-facing mirroring. Walk is a compatibility copy of run.',
    sources:['idle-run-source.png','attack-source.png'].map(file=>({file:'art/source/soldier/'+file,
      sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(source,file))).digest('hex')})),
    attribution:'AI-assisted kingdom soldier extension. LPC style references retain their original attribution in game/LICENSES/lpc.'};
  fs.writeFileSync(path.join(source,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  fs.mkdirSync(path.join(root,'game/LICENSES/soldier'),{recursive:true});
  fs.copyFileSync(path.join(source,'manifest.json'),path.join(root,'game/LICENSES/soldier/manifest.json'));
  console.log('Built kingdom soldier: idle, run, walk and attack, eight directions, 216 frames.');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
