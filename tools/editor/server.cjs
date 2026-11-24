const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { EditorStore, MAPS, PROP_KINDS, TERRAIN_KINDS } = require('./project.cjs');
const PUBLIC = path.join(__dirname, 'public');

function openBrowser(url) {
  if (process.platform === 'win32') spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { windowsHide: true, stdio: 'ignore' }).unref();
}
async function body(request) {
  const chunks = []; let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 2 * 1024 * 1024) throw Object.assign(Error('保存内容超过编辑器支持的大小'), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Error('请求内容不是有效的 JSON'); }
}
function reply(response, status, data, type = 'application/json; charset=utf-8') {
  response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  response.end(Buffer.isBuffer(data) || typeof data === 'string' ? data : JSON.stringify(data));
}
async function preview(root, mapId) {
  const available = async () => {
    try { return (await fetch('http://127.0.0.1:7456/', { signal: AbortSignal.timeout(1000) })).ok; }
    catch { return false; }
  };
  if (!await available()) {
    const executable = path.join(process.env.LOCALAPPDATA, 'Programs/CocosCreator/3.8.6/CocosCreator.exe');
    try { await fs.access(executable); } catch { throw Error('未找到 Cocos Creator 3.8.6，请先打开 game 工程并启动浏览器预览'); }
    const child = spawn(executable, ['--project', path.join(root, 'game')], { windowsHide: true, stdio: ['ignore','pipe','pipe'] });
    let launchError, output = '';
    const capture = data => { output = (output + data.toString()).slice(-1000); };
    child.stdout.on('data', capture); child.stderr.on('data', capture);
    child.on('error', error => { launchError = error; });
    child.on('exit', code => { if (code) launchError = Error(`进程退出 ${code} ${output}`); });
    const start = Date.now();
    while (!await available()) {
      if (launchError) throw Error('Cocos 启动失败：' + launchError.message);
      if (Date.now() - start > 60000) throw Error('Cocos 正在导入工程，请等待编辑器就绪后再次点击保存并测试');
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }
  // The HTTP listener starts before Cocos finishes compiling its initial scripts.
  // Wait for complete import scopes and a stable compiler snapshot before opening.
  const started = Date.now(); let previous = '', stable = 0;
  while (stable < 4) {
    try {
      const response = await fetch('http://127.0.0.1:7456/scripting/x/import-map.json?editor=' + Date.now(), { signal: AbortSignal.timeout(2000) });
      const text = await response.text(), map = JSON.parse(text);
      for (const name of ['UnitConfig.ts', 'Simulation.ts', 'TutorialController.ts']) {
        const source = Object.keys(map.imports).find(key => key.endsWith('/' + name));
        const module = map.imports[source], scope = map.scopes[module];
        if (!module || !scope) throw Error('Scripts are importing');
        const compiled = path.join(root, 'game/temp/programming/packer-driver/targets/preview', module);
        const code = await fs.readFile(compiled, 'utf8');
        const dependencies = JSON.parse(code.match(/^System.register\((\[[^\n]+?\])/)[1]);
        if (dependencies.some(name => !scope[name] && !map.imports[name])) throw Error('Import map is incomplete');
        if (name === 'TutorialController.ts' && !code.includes('api/playtest/')) throw Error('Editor preview integration is recompiling');
      }
      stable = text === previous ? stable + 1 : 0; previous = text;
    } catch { stable = 0; }
    if (Date.now() - started > 60000) throw Error('Cocos 脚本仍在导入，请稍后再次测试');
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  const scene = JSON.parse(await fs.readFile(path.join(root, 'game/assets/scenes', mapId === 'town' ? 'Town.scene.meta' : mapId === 'farm' ? 'Farm.scene.meta' : 'Tutorial.scene.meta'), 'utf8'));
  return `http://127.0.0.1:7456/?autoReload=false&scene=${scene.uuid}&editorLevel=${mapId}`;
}
async function createEditorServer({ root = path.resolve(__dirname, '../..'), port = 7460 } = {}) {
  const store = await new EditorStore(root).init();
  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://127.0.0.1:' + port);
      const expectedHost = request.headers.host;
      const playtest = request.method === 'GET' && (/^\/api\/playtest\/(farm|tutorial|town)$/.test(url.pathname) || /^\/assets\/playtest\/(farm|tutorial|town)\/(ground|minimap)\.png$/.test(url.pathname));
      const cocosOrigin = ['http://127.0.0.1:7456','http://localhost:7456'].includes(request.headers.origin);
      if (request.headers.origin && new URL(request.headers.origin).host !== expectedHost && !(playtest && cocosOrigin)) throw Object.assign(Error('请从本地编辑器页面保存'), { status: 403 });
      if (playtest && cocosOrigin) response.setHeader('Access-Control-Allow-Origin', request.headers.origin);
      const playtestData = url.pathname.match(/^\/api\/playtest\/(farm|tutorial|town)$/);
      if (playtestData && request.method === 'GET') return reply(response, 200, {
        level: await store.readJson(MAPS[playtestData[1]].data), unitConfig: await store.readJson('game/assets/resources/data/unit-stats.json'), revision: await store.revision(),
      });
      const playtestImage = url.pathname.match(/^\/assets\/playtest\/(farm|tutorial|town)\/(ground|minimap)\.png$/);
      if (playtestImage && request.method === 'GET') {
        const file = playtestImage[2] === 'minimap' ? `game/assets/resources/map/${playtestImage[1]}/minimap.png` : MAPS[playtestImage[1]].ground;
        return reply(response, 200, await fs.readFile(store.file(file)), 'image/png');
      }
      if (request.method === 'GET' && url.pathname === '/api/project') {
        return reply(response, 200, { ...await store.load(), catalog: { maps: Object.fromEntries(Object.entries(MAPS).map(([id, info]) => [id, { title: info.title }])), props: store.props, terrain: TERRAIN_KINDS } });
      }
      if (request.method === 'POST' && url.pathname === '/api/save') {
        const input = await body(request);
        return reply(response, 200, await store.save(input.project, input.revision));
      }
      if (request.method === 'POST' && url.pathname === '/api/preview') {
        const input = await body(request);
        if (!MAPS[input.mapId]) throw Error('未知关卡');
        return reply(response, 200, { url: await preview(store.root, input.mapId) });
      }
      if (request.method !== 'GET') return reply(response, 405, { error: '不支持的操作' });
      if (url.pathname === '/api/health') return reply(response, 200, { app: 'uncontrolled-kingdom-editor', root: store.root });
      const tile = url.pathname.match(/^\/assets\/tile\/([a-z_]+)\.png$/);
      if (tile) return reply(response, 200, await store.tile(tile[1]), 'image/png');
      const base = url.pathname.match(/^\/assets\/base\/(tutorial|farm|town)\.png$/);
      if (base) return reply(response, 200, await fs.readFile(store.file(`art/editor/bases/${base[1]}.png`)), 'image/png');
      const prop = url.pathname.match(/^\/assets\/prop\/([a-z]+)\.png$/);
      if (prop && PROP_KINDS.includes(prop[1])) return reply(response, 200, await fs.readFile(store.file(`game/assets/resources/map/${store.props[prop[1]].theme}/${prop[1]}.png`)), 'image/png');
      const actor = url.pathname.match(/^\/assets\/unit\/(zombie|skeleton|brute|soldier|farmer|farmwoman)\.png$/);
      if (actor) return reply(response, 200, await fs.readFile(store.file(`game/assets/resources/characters/${actor[1]}/idle.png`)), 'image/png');
      if (url.pathname === '/assets/tree.png') return reply(response, 200, await fs.readFile(store.file('game/assets/resources/map/tree.png')), 'image/png');
      const pages = { '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'] };
      const page = pages[url.pathname];
      if (page) return reply(response, 200, await fs.readFile(path.join(PUBLIC, page[0])), page[1]);
      reply(response, 404, { error: '没有找到这个资源' });
    } catch (error) { reply(response, error.status ?? 400, { error: error.message }); }
  });
  server.requestTimeout = 75000;
  return { server, store, port };
}
if (require.main === module) {
  const portArg = process.argv.find(value => value.startsWith('--port='));
  const port = portArg ? Number(portArg.split('=')[1]) : 7460;
  const root = path.resolve(__dirname, '../..');
  const launch = async () => {
    try {
      const existing = await (await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) })).json();
      if (existing.app === 'uncontrolled-kingdom-editor' && existing.root === root) {
        console.log(`编辑器已在运行 http://127.0.0.1:${port}/`);
        if (process.argv.includes('--open')) openBrowser(`http://127.0.0.1:${port}/`);
        return;
      }
    } catch { /* Start a new local editor below. */ }
    const { server, store } = await createEditorServer({ root, port });
    server.on('error', async error => {
      if (error.code === 'EADDRINUSE') {
        try {
          const existing = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
          if (existing.app === 'uncontrolled-kingdom-editor' && existing.root === store.root) {
            if (process.argv.includes('--open')) openBrowser(`http://127.0.0.1:${port}/`);
            return;
          }
        } catch { /* Report the occupied port below. */ }
      }
      console.error('编辑器启动失败：' + error.message); process.exitCode = 1;
    });
    server.listen(port, '127.0.0.1', () => {
      console.log(`失控王国编辑器 http://127.0.0.1:${port}/`);
      console.log('保持此窗口运行；关闭窗口将停止编辑器。');
      if (process.argv.includes('--open')) openBrowser(`http://127.0.0.1:${port}/`);
    });
  };
  launch().catch(error => { console.error(error); process.exitCode = 1; });
}
module.exports = { createEditorServer };
