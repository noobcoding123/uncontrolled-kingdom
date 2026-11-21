// Compile approved cardinal LPC sprites and AI-assisted diagonal extensions into Cocos atlases.
// Only atlas slicing, nearest-neighbour resampling, palette matching and mirroring happen here.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sharp = require('sharp');
const root = path.resolve(__dirname, '..');
const kinds = ['zombie', 'farmer', 'farmwoman'];
const directions = ['up', 'left', 'down', 'right', 'up-left', 'up-right', 'down-left', 'down-right'];
const output = path.join(root, 'art/v3');
const transparent = { r: 0, g: 0, b: 0, alpha: 0 };
const blank = (width, height) => sharp({create:{width,height,channels:4,background:transparent}});

async function main() {
  const manifest = {frameSize:64,directions,characters:{},sources:[],notes:[
    'Rows 0–3 preserve LPC Revised cardinal artwork byte-for-byte after decoding.',
    'Rows 4–7 are AI-assisted diagonal extensions of the same licensed characters; west-facing diagonals mirror east-facing poses.',
    'Diagonal idle holds a planted walking pose. Walk/run each have 8 frames per direction.',
    'Source images are committed; rebuilding atlases requires no image service or API key.',
  ]};
  const preview = [];
  for (let k = 0; k < kinds.length; k++) {
    const kind = kinds[k], source = path.join(root, `art/source/diagonals/${kind}.png`);
    const meta = await sharp(source).metadata();
    const colors = new Map();
    for (const action of ['idle','walk','run']) {
      const {data} = await sharp(path.join(root,`art/v2/characters/${kind}/${action}.png`)).ensureAlpha().raw().toBuffer({resolveWithObject:true});
      for (let i=0;i<data.length;i+=4) if(data[i+3]>127) colors.set(`${data[i]},${data[i+1]},${data[i+2]}`,[data[i],data[i+1],data[i+2]]);
    }
    const palette = [...colors.values()], cache = new Map();
    const diagonal = [];
    for(let row=0;row<4;row++) {
      diagonal[row]=[];
      for(let column=0;column<8;column++) {
        const left=Math.round(column*meta.width/8),top=Math.round(row*meta.height/4);
        const width=Math.round((column+1)*meta.width/8)-left,height=Math.round((row+1)*meta.height/4)-top;
        let frame = sharp(source).extract({left,top,width,height}).resize(64,64,{kernel:'nearest'});
        // The farmer's front walking row was drawn facing SW; normalize it to SE.
        if(kind==='farmer'&&row===1)frame=frame.flop();
        const {data}=await frame.ensureAlpha().raw().toBuffer({resolveWithObject:true});
        for(let i=0;i<data.length;i+=4) {
          if(data[i+3]<128){data.fill(0,i,i+4);continue;}
          const key=(data[i]<<16)|(data[i+1]<<8)|data[i+2];
          let color=cache.get(key);
          if(!color) {
            let best=Infinity;
            for(const c of palette){const d=2*(c[0]-data[i])**2+3*(c[1]-data[i+1])**2+(c[2]-data[i+2])**2;if(d<best){best=d;color=c;}}
            cache.set(key,color);
          }
          data[i]=color[0];data[i+1]=color[1];data[i+2]=color[2];data[i+3]=255;
        }
        diagonal[row][column]=await sharp(data,{raw:{width:64,height:64,channels:4}}).png().toBuffer();
      }
    }
    manifest.characters[kind]={};
    fs.mkdirSync(path.join(output,'characters',kind),{recursive:true});
    for(const action of ['idle','walk','run']) {
      const columns=action==='idle'?3:8,atlasWidth=columns*64;
      const cardinal=path.join(root,`art/v2/characters/${kind}/${action}.png`);
      const layers=[{input:cardinal,left:0,top:0}];
      for(let row=4;row<8;row++)for(let column=0;column<columns;column++){
        const sourceRow=(action==='run'?2:0)+(row>=6?1:0);
        let input=diagonal[sourceRow][action==='idle'?0:column];
        if(row===4||row===6)input=await sharp(input).flop().png().toBuffer();
        layers.push({input,left:column*64,top:row*64});
      }
      const file=path.join(output,`characters/${kind}/${action}.png`);
      await blank(atlasWidth,512).composite(layers).png().toFile(file);
      manifest.characters[kind][action]={file:`characters/${kind}/${action}.png`,columns,rows:8};
      if(action!=='idle')for(let row=0;row<8;row++) {
        const input=await sharp(file).extract({left:0,top:row*64,width:64,height:64}).resize(128,128,{kernel:'nearest'}).png().toBuffer();
        preview.push({input,left:row*128,top:k*256+(action==='run'?128:0)});
      }
    }
    manifest.sources.push({file:`art/source/diagonals/${kind}.png`,sha256:crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex'),method:'Built-in imagegen, referenced LPC Revised run sheet, 2026-11-21'});
  }
  await sharp({create:{width:1024,height:768,channels:4,background:'#27362e'}}).composite(preview).png().toFile(path.join(output,'eight-directions-preview.png'));
  fs.writeFileSync(path.join(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  console.log('Built 9 eight-direction atlases: 456 total frames; cardinal art preserved.');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
