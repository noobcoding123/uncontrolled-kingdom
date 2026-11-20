const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const root = path.resolve(__dirname, '..');
const rows = [['zombie','僵尸 · 灰绿皮肤'],['farmer','农夫 · 褐色布衣'],['farmwoman','农妇 · 灰白布衣']];
async function main() {
  const layers=[];
  const labels=rows.map(([,label],i)=>`<text x="${160+i*320}" y="325" font-size="25">${label}</text>`).join('');
  layers.push({input:Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="960" height="408"><rect width="960" height="408" fill="#1c2822"/><style>text{font-family:'Microsoft YaHei',sans-serif;fill:#ecdfc4;text-anchor:middle}</style><text x="480" y="46" font-size="28">人物细节预览 · 原始帧 64×64</text>${labels}<text x="480" y="380" font-size="20" fill="#aebca8">3 倍近邻放大展示 · 四方向 · 独立待机 / 行走 / 奔跑</text></svg>`),left:0,top:0});
  const report=[];
  for(let i=0;i<rows.length;i++){
    const [kind]=rows[i];
    const file=path.join(root,`art/v2/characters/${kind}/walk.png`);
    const frame=await sharp(file).extract({left:0,top:128,width:64,height:64}).png().toBuffer();
    layers.push({input:await sharp(frame).resize(192,192,{kernel:'nearest'}).png().toBuffer(),left:64+i*320,top:92});
    const {data}=await sharp(frame).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    let x0=64,y0=64,x1=0,y1=0;
    for(let y=0;y<64;y++)for(let x=0;x<64;x++)if(data[(y*64+x)*4+3]){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}
    for(const [action,columns] of [['idle',3],['walk',8],['run',8]]){
      const m=await sharp(path.join(root,`art/v2/characters/${kind}/${action}.png`)).metadata();
      if(m.width!==columns*64||m.height!==256)throw Error('Unexpected sprite sheet dimensions: '+kind+'/'+action);
    }
    report.push({kind,frame:64,visibleWidth:x1-x0+1,visibleHeight:y1-y0+1,frames:76});
  }
  await sharp({create:{width:960,height:408,channels:4,background:'#1c2822'}}).composite(layers).png().toFile(path.join(root,'art/v2/人物细节预览.png'));
  fs.writeFileSync(path.join(root,'art/v2/图像检查.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
