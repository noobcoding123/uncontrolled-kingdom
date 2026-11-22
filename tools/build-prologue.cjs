/* Render original generated comic artwork with editable Chinese dialogue in a browser.
 * Default source: art/story/prologue-v2/production/story.json. Use --legacy for v1.
 * Does not alter generated original paintings.
 */
const fs = require('node:fs');
const path = require('node:path');
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
const {pathToFileURL} = require('node:url');
const sharp = require('sharp');
const run = promisify(execFile);
const root = path.resolve(__dirname, '..');
const legacy = process.argv.includes('--legacy');
const dir = path.join(root, 'art/story', legacy ? 'prologue-v1' : 'prologue-v2');
const story = JSON.parse(fs.readFileSync(path.join(dir,'production/story.json'),'utf8'));
const browser = process.env.COMIC_BROWSER || ['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>fs.existsSync(p));
async function main(){
 if(!browser)throw new Error('未找到 Chrome 或 Edge；请设置 COMIC_BROWSER。');
 fs.mkdirSync(path.join(dir,'pages'),{recursive:true});
 const htmlFile=path.join(dir,'preview.html');
 const publicStory={title:story.title,chapter:story.chapter,pages:story.pages};
 const html=fs.readFileSync(htmlFile,'utf8').replace(/^const STORY=.*;$/m,'const STORY='+JSON.stringify(publicStory)+';');
 fs.writeFileSync(htmlFile,html);
 const gameDir=path.join(root,'game/assets/resources/story',legacy ? 'prologue' : 'prologue-v2');
 fs.mkdirSync(gameDir,{recursive:true});
 if(!legacy)await sharp(path.join(dir,'ui/hope-goddess-source.png')).resize(256,256,{fit:'contain',background:'#00000000'}).png().toFile(path.join(gameDir,'hope-goddess.png'));
 const pageArg=process.argv.find(arg=>arg.startsWith('--page='));
 for(let i=0;i<story.pages.length;i++){
  if(pageArg && i!==Number(pageArg.slice(7)))continue;
  const page=story.pages[i], output=path.join(dir,'pages',page.id+'.png');
  if(!fs.existsSync(path.join(dir,'raw',page.id+'.png')))throw new Error('原画缺失：'+page.id);
  const url=pathToFileURL(path.join(dir,'preview.html'));url.search='?export=1&page='+i;
  const profile=path.join(root,'artifacts/prologue-render/profile-'+i);
  const args=['--headless=new','--disable-gpu','--no-sandbox','--no-first-run','--no-default-browser-check','--hide-scrollbars','--force-device-scale-factor=1','--window-size=900,1600','--allow-file-access-from-files','--user-data-dir='+profile,'--virtual-time-budget=1800','--screenshot='+output,url.href];
  await run(browser,args,{windowsHide:true,timeout:45000,maxBuffer:2e6});
  const info=await sharp(output).metadata();
  if(info.width!==900||info.height!==1600)throw new Error('漫画导出尺寸错误：'+page.id);
  await sharp(output).png({compressionLevel:9}).toFile(path.join(gameDir,page.id+'.png'));
  console.log('Rendered',page.id,info.width+'x'+info.height);
 }
 // Ship only public page metadata, never production secrets or character notes.
 fs.writeFileSync(path.join(gameDir,'pages.json'),JSON.stringify({version:story.version,pages:story.pages.map(p=>({id:p.id,title:p.title,part:p.part,trigger:p.trigger}))},null,2)+String.fromCharCode(10));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
