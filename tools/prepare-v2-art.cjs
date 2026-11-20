// Assemble licensed LPC layers at their native resolution; no AI upscaling.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sharp = require('sharp');
const root = path.resolve(__dirname, '..');
const source = path.join(root, 'art/source/lpc/revised');
const output = path.join(root, 'art/v2');
const baseURL = 'https://raw.githubusercontent.com/ElizaWy/LPC/main/';
const actions = ['Idle', 'Walk', 'Run'];
const M = 'Masculine, Thin', F = 'Feminine, Thin';
const cloth = (body, part) => `Characters/Clothing/${body}/${part}`;
const recipes = {
  farmer: [
    'Characters/Body/Body 02 - Masculine, Thin/Ivory',
    cloth(M, 'Legs/Pants 01 - Hose/Brown'),
    cloth(M, 'Feet/Shoes 02 - Boots/Leather'),
    cloth(M, 'Torso/Shirt 01 - Longsleeve Shirt/Brown'),
    'Characters/Head/Head 02 - Masculine/Ivory',
    'Characters/Hair/Short 02 - Parted/Ash Brown',
  ],
  farmwoman: [
    'Characters/Body/Body 01 - Feminine, Thin/Ivory',
    cloth(F, 'Legs/Pants 01 - Hose/Charcoal'),
    cloth(F, 'Feet/Shoes 02 - Boots/Leather'),
    cloth(F, 'Torso/Shirt 01 - Longsleeve Shirt/Dove'),
    'Characters/Head/Head 01 - Feminine/Ivory',
    'Characters/Hair/Medium 04 - Bangs & Bun/Brown',
  ],
  zombie: [
    'Characters/Body/Body 02 - Masculine, Thin/_Alternate Colors/Fern',
    cloth(M, 'Legs/Pants 01 - Hose/Charcoal'),
    cloth(M, 'Feet/Shoes 02 - Boots/Brown'),
    cloth(M, 'Torso/Shirt 01 - Longsleeve Shirt/Charcoal'),
    'Characters/Head/Head 02 - Masculine/_Alternate Colors/Fern',
    'Characters/Hair/Short 06 - Balding/Gray',
  ],
};
const sourceFiles = new Set(['Characters/Credits.txt','Characters/Clothing/Credits.txt','Characters/Hair/Credits.txt','Terrain/Credits.txt','Terrain/terrain_summer.png','Terrain/trees_summer.png','Terrain/plants_summer.png']);
for (const layers of Object.values(recipes)) for (const layer of layers) for (const action of actions) sourceFiles.add(`${layer}/${action}.png`);
const mkdir = file => fs.mkdirSync(path.dirname(file), {recursive:true});
async function download(relative) {
  const file = path.join(source, relative);
  if (fs.existsSync(file)) return;
  const url = baseURL + relative.split('/').map(encodeURIComponent).join('/');
  const response = await fetch(url);
  if (!response.ok) throw Error(`${response.status} ${relative}`);
  mkdir(file); fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
}
async function main() {
  const files=[...sourceFiles];
  for(let i=0;i<files.length;i+=6) await Promise.all(files.slice(i,i+6).map(download));
  const manifest={source:'https://github.com/ElizaWy/LPC',license:'OGA-BY 3.0',frameSize:64,directions:['up','left','down','right'],characters:{},sources:[]};
  for(const [kind,layers] of Object.entries(recipes)) {
    manifest.characters[kind]={};
    for(const action of actions) {
      const inputs=layers.map(layer=>path.join(source,layer,action+'.png'));
      const meta=await sharp(inputs[0]).metadata();
      for(const input of inputs) {
        const m=await sharp(input).metadata();
        if(m.width!==meta.width||m.height!==meta.height)throw Error('Layer dimensions disagree: '+input);
      }
      const file=path.join(output,'characters',kind,action.toLowerCase()+'.png');mkdir(file);
      await sharp({create:{width:meta.width,height:meta.height,channels:4,background:'#00000000'}})
        .composite(inputs.map(input=>({input,left:0,top:0}))).png().toFile(file);
      manifest.characters[kind][action.toLowerCase()]={file:`characters/${kind}/${action.toLowerCase()}.png`,columns:meta.width/64,rows:meta.height/64};
    }
  }
  const tilePositions={grass:[32,32],grass_detail:[128,32],grass_flower:[96,64],
    water_nw:[0,320],water_n:[32,320],water_ne:[64,320],water_w:[0,352],water:[32,352],water_center:[32,352],water_e:[64,352],water_sw:[0,384],water_s:[32,384],water_se:[64,384]};
  for(const [name,[left,top]] of Object.entries(tilePositions)){
    const file=path.join(output,'environment',name+'.png');mkdir(file);
    await sharp(path.join(source,'Terrain/terrain_summer.png')).extract({left,top,width:32,height:32}).png().toFile(file);
  }
  // Darker leafy variation from the original summer sheet, unchanged palette.
  const treeBuffer=await sharp(path.join(source,'Terrain/trees_summer.png')).extract({left:128,top:272,width:96,height:112}).png().toBuffer();
  const {data,info}=await sharp(treeBuffer).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  let x0=info.width,y0=info.height,x1=0,y1=0;
  for(let y=0;y<info.height;y++)for(let x=0;x<info.width;x++)if(data[(y*info.width+x)*4+3]){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}
  const treeFile=path.join(output,'environment/tree.png');mkdir(treeFile);
  await sharp(treeBuffer).extract({left:x0,top:y0,width:x1-x0+1,height:y1-y0+1}).png().toFile(treeFile);
  manifest.tree={width:x1-x0+1,height:y1-y0+1,footAnchor:'bottom-center'};
  const level=JSON.parse(fs.readFileSync(path.join(root,'art/maps/meadow-lake.json'),'utf8'));
  const ground=path.join(output,'maps/ground.png');mkdir(ground);
  const grassClump=await sharp(path.join(source,'Terrain/plants_summer.png')).extract({left:256,top:0,width:32,height:64}).png().toBuffer();
  const shrub=await sharp(path.join(source,'Terrain/plants_summer.png')).extract({left:192,top:0,width:32,height:32}).png().toBuffer();
  const layers=level.ground.flatMap((row,y)=>row.map((name,x)=>({input:path.join(output,'environment',name+'.png'),left:x*32,top:y*32})));
  for(let y=1;y<29;y++)for(let x=1;x<19;x++) {
    if(level.blocked[y][x])continue;
    const hash=(x*47+y*83+x*y*13)%119;
    if(hash%17===0)layers.push({input:grassClump,left:x*32,top:y*32-32});
    else if(hash%59===0)layers.push({input:shrub,left:x*32,top:y*32});
  }
  await sharp({create:{width:640,height:960,channels:4,background:'#527E39'}}).composite(layers).png().toFile(ground);
  for(const relative of files)manifest.sources.push({path:relative,url:baseURL+relative.split('/').map(encodeURIComponent).join('/'),sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(source,relative))).digest('hex')});
  fs.writeFileSync(path.join(output,'manifest.json'),JSON.stringify(manifest,null,2));
  mkdir(path.join(output,'licenses/credits.txt'));
  for(const folder of ['Characters','Characters/Clothing','Characters/Hair','Terrain'])fs.copyFileSync(path.join(source,folder,'Credits.txt'),path.join(output,'licenses',folder.toLowerCase().replaceAll('/','-')+'-credits.txt'));
  console.log(JSON.stringify({characters:manifest.characters,tree:manifest.tree,sources:files.length},null,2));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
