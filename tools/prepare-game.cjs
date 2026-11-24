const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'game/assets/resources');
const write = (name, value) => { const p = path.join(root, name); fs.mkdirSync(path.dirname(p), {recursive:true}); fs.writeFileSync(p, JSON.stringify(value, null, 2) + '\n'); };
const copy = (source, target) => { const p = path.join(output, target); fs.mkdirSync(path.dirname(p), {recursive:true}); fs.copyFileSync(path.join(root, source), p); };
const scriptUUID = '4e428ea2-c3bf-4d45-8dd7-456e086e0042';
function compressUuid(uuid) {
  const hex = uuid.replaceAll('-', ''), chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  // Creator's script class IDs retain five hex digits (23 chars), unlike asset IDs.
  let result = hex.slice(0,5);
  for (let i=5;i<32;i+=3) { const n=parseInt(hex.slice(i,i+3),16); result += chars[n>>6]+chars[n&63]; }
  return result;
}
async function main() {
  const level = JSON.parse(fs.readFileSync(path.join(root, 'art/maps/meadow-lake.json'), 'utf8'));
  level.status = 'tutorial-gameplay'; delete level.spawnPoints;
  level.placementRule = '仅允许下方第21至30行未阻挡、未被角色占用的格子；初始库存2只。';
  write('game/assets/resources/data/meadow-lake.json', level);
  fs.mkdirSync(path.join(output,'map'), {recursive:true});
  level.tileSize = 32;
  write('game/assets/resources/data/meadow-lake.json', level);
  copy('art/v2/maps/ground.png', 'map/ground.png');
  copy('art/v2/environment/tree.png', 'map/tree.png');
  for (const kind of ['farmer','farmwoman','zombie','skeleton','brute','soldier']) for (const action of ['idle','walk','run']) copy(`art/v3/characters/${kind}/${action}.png`, `characters/${kind}/${action}.png`);
  for (const kind of ['zombie','skeleton','brute','soldier']) copy(`art/v3/characters/${kind}/attack.png`, `characters/${kind}/attack.png`);
  for (const name of fs.readdirSync(path.join(root,'art/v2/licenses'))) {
    const dest=path.join(root,'game/LICENSES/lpc',name); fs.mkdirSync(path.dirname(dest),{recursive:true}); fs.copyFileSync(path.join(root,'art/v2/licenses',name),dest);
  }
  for (const name of ['source-permissions.txt','kenney-tiny-town.txt','kenney-tiny-battle.txt']) {
    const dest=path.join(root,'game/LICENSES',name); fs.mkdirSync(path.dirname(dest),{recursive:true}); fs.copyFileSync(path.join(root,'art/licenses',name),dest);
  }
  fs.copyFileSync(path.join(root,'art/source/diagonals/ATTRIBUTION.txt'),path.join(root,'game/LICENSES/lpc/diagonal-extensions.txt'));
  fs.copyFileSync(path.join(root,'art/v3/manifest.json'),path.join(root,'game/LICENSES/lpc/eight-direction-manifest.json'));
  write('game/assets/scripts/TutorialController.ts.meta', {ver:'4.0.24',importer:'typescript',imported:true,uuid:scriptUUID,files:[],subMetas:{},userData:{}});
  const ref = __id__ => ({__id__});
  const transform = {_lpos:{__type__:'cc.Vec3',x:0,y:0,z:0},_lrot:{__type__:'cc.Quat',x:0,y:0,z:0,w:1},_lscale:{__type__:'cc.Vec3',x:1,y:1,z:1}};
  write('game/assets/scenes/Tutorial.scene', [
    {__type__:'cc.SceneAsset',_name:'Tutorial',_objFlags:0,_native:'',scene:ref(1)},
    {__type__:'cc.Scene',_name:'Tutorial',_objFlags:0,_parent:null,_children:[ref(2)],_active:true,_components:[],_prefab:null,...transform,_layer:1073741824,_id:'cb59a6ae-c62e-4b36-a5be-3d2dcfa951fa',autoReleaseAssets:false},
    {__type__:'cc.Node',_name:'Bootstrap',_objFlags:0,_parent:ref(1),_children:[],_active:true,_components:[ref(3)],_prefab:null,...transform,_layer:1073741824,_id:'tutorial-bootstrap'},
    {__type__:compressUuid(scriptUUID),_name:'',_objFlags:0,node:ref(2),_enabled:true,__prefab:null,_id:'tutorial-controller'},
  ]);
  write('game/assets/scenes/Tutorial.scene.meta', {ver:'1.1.50',importer:'scene',imported:true,uuid:'cb59a6ae-c62e-4b36-a5be-3d2dcfa951fa',files:['.json'],subMetas:{},userData:{}});
  write('game/settings/v2/packages/project.json', {general:{designResolution:{width:720,height:1440,fitWidth:false,fitHeight:true}}});
  console.log('Cocos resources ready: Tutorial.scene, 64px eight-direction characters, 32px terrain, LPC + diagonal credits.');
}
main().catch(error => { console.error(error); process.exitCode=1; });
