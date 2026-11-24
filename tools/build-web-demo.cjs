/* Build a distributable phone-browser demo without changing the open Creator project. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const creator = process.env.COCOS_CREATOR_EXE || 'C:/Users/Administrator/AppData/Local/Programs/CocosCreator/3.8.6/CocosCreator.exe';
if (!fs.existsSync(creator)) throw Error('Cocos Creator 3.8.6 not found. Set COCOS_CREATOR_EXE to its executable path.');
const output = path.join(root, 'artifacts', 'web-demo-' + Date.now());
const project = path.join(output, 'game');
fs.mkdirSync(project, { recursive: true });
for (const relative of ['assets', 'settings', 'package.json', 'tsconfig.json']) {
  fs.cpSync(path.join(root, 'game', relative), path.join(project, relative), { recursive: true });
}
// The public demo cannot request the owner's local editing service.
const controller = path.join(project, 'assets/scripts/TutorialController.ts');
fs.writeFileSync(controller, fs.readFileSync(controller, 'utf8')
  .replace("sys.isBrowser && new URLSearchParams(window.location.search).has('editorLevel')", 'false'));
const pkg = JSON.parse(fs.readFileSync(path.join(project, 'package.json')));
pkg.uuid = crypto.randomUUID(); fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify(pkg, null, 2));
const scene = name => ({ url: `db://assets/scenes/${name}.scene`, uuid: JSON.parse(fs.readFileSync(path.join(project, `assets/scenes/${name}.scene.meta`))).uuid });
const scenes = ['Tutorial', 'Farm', 'Town'].map(scene);
const config = { name: 'uncontrolled-kingdom', taskName: 'friend-play', platform: 'web-mobile',
  buildPath: 'project://build', outputName: 'friend-play', debug: false, sourceMaps: false,
  startScene: scenes[0].uuid, scenes, md5Cache: true,
  packages: { 'web-mobile': { orientation: 'portrait', embedWebDebugger: false } } };
const configPath = path.join(output, 'build-config.json'); fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
const log = path.join(output, 'creator-build.log');
const fd = fs.openSync(log, 'w');
console.log(JSON.stringify({ status: 'building', project, log }));
const child = spawn(creator, ['--project', project, '--build', `configPath=${configPath};`], { windowsHide: true, stdio: ['ignore', fd, fd] });
child.on('error', error => { fs.closeSync(fd); console.error(error.message); process.exitCode = 1; });
child.on('exit', code => {
  fs.closeSync(fd);
  const candidates = [path.join(project, 'build/friend-play'), path.join(project, 'build/web-mobile')];
  const directory = candidates.find(p => fs.existsSync(path.join(p, 'index.html')));
  if (![0, 36].includes(code) || !directory) {
    console.error(JSON.stringify({ status: 'failed', code, log })); process.exitCode = 1; return;
  }
  fs.cpSync(path.join(root, 'game/LICENSES'), path.join(directory, 'licenses'), { recursive: true });
  const record = { version: pkg.version, builtAt: new Date().toISOString(), directory, project, log, code };
  fs.writeFileSync(path.join(root, 'artifacts/latest-web-demo.json'), JSON.stringify(record, null, 2));
  console.log(JSON.stringify({ status: 'ready', ...record }));
});
