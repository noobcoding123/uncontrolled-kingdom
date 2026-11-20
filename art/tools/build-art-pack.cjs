const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sharp = require('sharp');

// Deterministic assembly of existing licensed sprites; no generated character art.
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p));
const saveJson = (p, value) => fs.writeFileSync(path.join(root, p), JSON.stringify(value, null, 2) + '\n');
const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const tile = (pack, id) => `source/kenney-${pack}-official/Tiles/tile_${String(id).padStart(4, '0')}.png`;
const date = '2026-11-20';

async function frame(file, index = 0, size = 32) {
  return sharp(read(file)).extract({left:index * size, top:0, width:size, height:size}).png().toBuffer();
}

async function bounds(buffer) {
  const {data, info} = await sharp(buffer).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  let x0 = info.width, y0 = info.height, x1 = 0, y1 = 0;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    if (data[(y * info.width + x) * 4 + 3] > 0) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y);
      x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  return {x0, y0, x1, y1, width:x1-x0+1, height:y1-y0+1};
}

async function main() {
  for (const dir of ['maps', 'environment', 'previews', 'licenses']) fs.mkdirSync(path.join(root, dir), {recursive:true});
  const roles = [
    {id:'zombie', name:'僵尸', original:'0x72 · Zombie', author:'0x72', license:'CC0 1.0', source:'https://0x72.itch.io/dungeontileset-ii', file:'characters/zombie/zombie_anim_f10.png', size:16},
    {id:'farmer', name:'农夫', original:'Superdark · Townsfolk M', author:'Superdark', license:'作者明示允许免费商用、修改；非正式 CC0 声明', source:'https://superdark.itch.io/16x16-free-npc-pack', file:'characters/farmer/idle.png', size:32},
    {id:'farmwoman', name:'农妇', original:'Superdark · Townsfolk F', author:'Superdark', license:'作者明示允许免费商用、修改；非正式 CC0 声明', source:'https://superdark.itch.io/16x16-free-npc-pack', file:'characters/farmwoman/idle.png', size:32},
  ];
  for (const r of roles) { r.firstFrame = await frame(r.file, 0, r.size); r.bounds = await bounds(r.firstFrame); }

  const environments = {
    grass: ['tiny-battle',0], grass_detail:['tiny-battle',1], grass_flower:['tiny-battle',2],
    water_nw:['tiny-battle',18], water_n:['tiny-battle',19], water_ne:['tiny-battle',20],
    water_w:['tiny-battle',36], water:['tiny-battle',37], water_e:['tiny-battle',38],
    water_sw:['tiny-battle',54], water_s:['tiny-battle',55], water_se:['tiny-battle',56],
    tree_top:['tiny-town',4], tree_bottom:['tiny-town',16], bush:['tiny-town',5],
  };
  for (const [name,[pack,id]] of Object.entries(environments)) fs.copyFileSync(path.join(root,tile(pack,id)),path.join(root,`environment/${name}.png`));

  const width = 20, height = 30, size = 16;
  const ground = [], composites = [], blocked = Array.from({length:height},()=>Array(width).fill(false));
  for (let y = 0; y < height; y++) {
    const row=[];
    for (let x = 0; x < width; x++) {
      const n = ((x * 73856093) ^ (y * 19349663)) >>> 0;
      const name=n % 29===0?'grass_flower':n % 7===0?'grass_detail':'grass';
      row.push(name); composites.push({input:read(`environment/${name}.png`),left:x*size,top:y*size});
    }
    ground.push(row);
  }
  const lake={x:11,y:7,width:7,height:9};
  for (let y=lake.y;y<lake.y+lake.height;y++) for (let x=lake.x;x<lake.x+lake.width;x++) {
    const vert=y===lake.y?'n':y===lake.y+lake.height-1?'s':'';
    const horiz=x===lake.x?'w':x===lake.x+lake.width-1?'e':'';
    const name='water'+(vert||horiz?'_'+vert+horiz:'');
    ground[y][x]=name; blocked[y][x]=true;
    composites.push({input:read(`environment/${name}.png`),left:x*size,top:y*size});
  }
  const trees=[[1,2],[4,2],[7,3],[13,2],[16,3],[18,2],[1,6],[2,9],[1,13],[2,17],[1,22],[2,27],[5,29],[9,28],[14,29],[18,27],[18,23],[17,20],[18,17],[19,12],[19,7],[10,19],[7,16]];
  for (const [x,y] of trees) {
    composites.push({input:read('environment/tree_top.png'),left:x*size,top:(y-1)*size});
    composites.push({input:read('environment/tree_bottom.png'),left:x*size,top:y*size});
    blocked[y][x]=true;
  }
  const spawnPoints=[{id:'zombie',x:5,y:25},{id:'farmer',x:6,y:9},{id:'farmwoman',x:13,y:22}];
  const terrain=await sharp({create:{width:width*size,height:height*size,channels:4,background:'#79bd6a'}}).composite(composites).png().toBuffer();
  await sharp(terrain).toFile(path.join(root,'maps/meadow-lake-terrain.png'));
  const characters=[];
  for (const spawn of spawnPoints) {
    const r=roles.find(v=>v.id===spawn.id);
    characters.push({input:r.firstFrame,left:spawn.x*size+8-Math.floor(r.size/2),top:spawn.y*size+16-r.bounds.y1-1});
  }
  const scene=await sharp(terrain).composite(characters).png().toBuffer();
  await sharp(scene).toFile(path.join(root,'maps/meadow-lake-with-characters.png'));
  const largeMap=await sharp(scene).resize(width*size*2,height*size*2,{kernel:'nearest'}).png().toBuffer();
  await sharp(largeMap).toFile(path.join(root,'previews/map-preview.png'));

  const mapData={id:'meadow-lake-01',name:'小湖草地',status:'art-layout-only',tileSize:size,width,height,ground,trees:trees.map(([x,y])=>({x,y,topTile:'tree_top',baseTile:'tree_bottom'})),lake,blocked,spawnPoints,placementRule:'未来程序只允许在未阻挡的草地格放置；本文件目前仅提供布局数据。',collisionNote:'湖泊整块不可通行；树只阻挡树干所在格，树冠不阻挡。'};
  saveJson('maps/meadow-lake.json',mapData);

  const boardLayers=[];
  const labels=[['初版美术小样',34,48,30],['僵尸 / 农夫 / 农妇',34,80,15],['20 × 30 格 · 草地 / 湖泊 / 树',350,48,20],['原始地块 16 × 16 · 整数倍展示',350,76,14]];
  for (let i=0;i<roles.length;i++) {
    const r=roles[i], top=130+i*260;
    labels.push([r.name,34,top,24],[r.original,34,top+27,13]);
    const image=await sharp(r.firstFrame).extract({left:r.bounds.x0,top:r.bounds.y0,width:r.bounds.width,height:r.bounds.height}).resize(r.bounds.width*6,r.bounds.height*6,{kernel:'nearest'}).png().toBuffer();
    boardLayers.push({input:image,left:Math.floor((325-r.bounds.width*6)/2),top:top+65});
    labels.push([r.id==='zombie'?'4 帧基础循环':'4 帧待机 + 4 帧行走',34,top+238,14]);
  }
  labels.push(['免费商用素材 · 现成资源拼接',34,995,14],['农夫 / 农妇原名为男女村民',34,1021,13],['美术布局预览，尚未接入战斗',350,1083,14]);
  const svg=Buffer.from(`<svg width="1024" height="1100" xmlns="http://www.w3.org/2000/svg"><rect width="1024" height="1100" fill="#f3eedf"/><rect x="325" width="699" height="1100" fill="#e5e9d9"/>${labels.map(([s,x,y,f])=>`<text x="${x}" y="${y}" font-family="Microsoft YaHei, sans-serif" font-size="${f}" fill="#344335">${s.replaceAll('&','&amp;')}</text>`).join('')}</svg>`);
  boardLayers.unshift({input:svg,left:0,top:0});
  boardLayers.push({input:largeMap,left:350,top:94});
  await sharp({create:{width:1024,height:1100,channels:4,background:'#f3eedf'}}).composite(boardLayers).png().toFile(path.join(root,'previews/first-art-board.png'));

  const files=[];
  function scan(dir) { for(const entry of fs.readdirSync(path.join(root,dir),{withFileTypes:true})) { const p=`${dir}/${entry.name}`; if(entry.isDirectory())scan(p); else { const b=read(p); if(p.endsWith('.png')&&!b.subarray(0,8).equals(pngHeader))throw Error('Invalid PNG: '+p); files.push({file:p,bytes:b.length,sha256:crypto.createHash('sha256').update(b).digest('hex')}); } } }
  scan('characters'); scan('environment');
  saveJson('asset-manifest.json',{checkedAt:date,roles:roles.map(({firstFrame,...r})=>r),environment:{author:'Kenney',license:'CC0 1.0',sources:['https://kenney.nl/assets/tiny-town','https://kenney.nl/assets/tiny-battle']},downloadMirrors:{npc:'https://github.com/VincentDouchin/Dungeon-Survivors/tree/main/assets/npc',zombie:'https://github.com/marceloferreira357/bun-crawler-client/tree/main/public/sprites/0x72_DungeonTilesetII_v1.7/frames'},notes:['角色原图未经重绘或换色。','农夫、农妇是本项目角色定位；素材原名是普通男女村民。','NPC 源精灵表为 128×32，每帧 32×32，透明留白内角色约 16 像素高。','当前角色是侧向动画，不是完整四方向动画。','未购买素材、未使用 AI 生图。'],files});
  console.log(JSON.stringify({roles:roles.map(({id,bounds})=>({id,bounds})),selectedImageCount:files.length,mapPixels:[width*size,height*size],preview:'art/previews/first-art-board.png'},null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
