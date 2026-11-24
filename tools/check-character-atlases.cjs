const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const sharp=require('sharp');
const fs=require('node:fs');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
(async()=>{
  let frames=0;
  for(const kind of ['zombie','farmer','farmwoman','skeleton','brute','soldier'])for(const action of ['idle','walk','run',...(['zombie','skeleton','brute','soldier'].includes(kind)?['attack']:[])]){
    const columns=action==='idle'?3:8,file=`art/v3/characters/${kind}/${action}.png`;
    const meta=await sharp(file).metadata();
    assert.equal(meta.width,columns*64);assert.equal(meta.height,512);
    if(!['skeleton','brute','soldier'].includes(kind)&&action!=='attack'){
      const old=await sharp(`art/v2/characters/${kind}/${action}.png`).ensureAlpha().raw().toBuffer();
      const preserved=await sharp(file).extract({left:0,top:0,width:columns*64,height:256}).ensureAlpha().raw().toBuffer();
      assert.deepEqual(preserved,old,`${kind}/${action}: original cardinal art changed`);
    }
    assert.equal(hash(fs.readFileSync(file)),hash(fs.readFileSync(`game/assets/resources/characters/${kind}/${action}.png`)),'Cocos atlas is stale');
    for(let row=0;row<8;row++){
      const unique=new Set();
      for(let column=0;column<columns;column++){
        const data=await sharp(file).extract({left:column*64,top:row*64,width:64,height:64}).ensureAlpha().raw().toBuffer();
        assert.equal(data[3],0,`${kind}/${action}/${row}/${column}: opaque background`);
        const opaque=[];
        for(let i=3;i<data.length;i+=4)if(data[i])opaque.push((i-3)/4);
        assert.ok(opaque.length>150,`${kind}/${action}/${row}/${column}: missing pose`);
        assert.ok(opaque.every(p=>p%64>0&&p%64<63&&Math.floor(p/64)>0),'pose crosses side/top of frame');
        unique.add(hash(data));frames++;
      }
      if(action!=='idle')assert.ok(unique.size>=6,`${kind}/${action}/${row}: insufficient distinct motion frames`);
    }
  }
  console.log(`Atlas checks passed: ${frames} frames, 8 directions, preserved original artwork, matching Cocos assets.`);
})().catch(e=>{console.error(e);process.exitCode=1;});
