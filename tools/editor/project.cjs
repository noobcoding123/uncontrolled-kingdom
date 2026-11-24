const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const sharp = require('sharp');
const ts = require('typescript');

const MAPS = {
  tutorial: { title: '序章 · 湖畔村落', data: 'game/assets/resources/data/meadow-lake.json',
    source: 'art/maps/meadow-lake.json', ground: 'game/assets/resources/map/ground.png',
    groundSource: 'art/v2/maps/ground.png', defaults: { farmerCount: 5, farmwomanCount: 5, deploymentMinRow: 20, initialZombies: 2, initialSkeletons: 0 } },
  farm: { title: '关卡 1 · 微风小镇外农场', data: 'game/assets/resources/data/breezewind-farm.json',
    source: 'art/farm/breezewind-farm.json', ground: 'game/assets/resources/map/farm/ground.png',
    groundSource: 'art/farm/ground.png', defaults: { farmerCount: 10, farmwomanCount: 10, deploymentMinRow: 48, initialZombies: 3, initialSkeletons: 3 } },
  town: { title: '关卡 2 · 微风小镇', data: 'game/assets/resources/data/breezewind-town.json',
    source: 'art/town/breezewind-town.json', ground: 'game/assets/resources/map/town/ground.png',
    groundSource: 'art/town/ground.png', defaults: { farmerCount: 40, farmwomanCount: 40, deploymentMinRow: 68, initialZombies: 2, initialSkeletons: 4, initialBrutes: 1 } },
};
const PROP_KINDS = ['barn', 'farmhouse', 'silo', 'stable', 'hay', 'trough', 'beehives'];
const TOWN_PROPS = ['townhouse', 'redhouse', 'chapel', 'inn', 'market', 'fountain'];
PROP_KINDS.push(...TOWN_PROPS);
const TERRAIN_KINDS = ['grass', 'grass_flower', 'grass_detail', 'road', 'soil', 'water'];
const clone = value => structuredClone(value);
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const water = tile => tile.startsWith('water');

function inside(root, relative) {
  const resolved = path.resolve(root, relative);
  if (!resolved.startsWith(root + path.sep)) throw Error('文件路径超出工程目录');
  return resolved;
}
async function exists(file) { try { await fs.access(file); return true; } catch { return false; } }
async function atomicWrite(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = file + '.editor-' + crypto.randomUUID();
  try { await fs.writeFile(temp, data); await fs.rename(temp, file); }
  finally { await fs.rm(temp, { force: true }); }
}

class EditorStore {
  constructor(root) {
    this.root = path.resolve(root);
    this.projectFile = inside(this.root, 'art/editor/project.json');
    this.transaction = inside(this.root, 'artifacts/editor-transaction');
    this.bases = {}; this.tiles = new Map(); this.saving = false;
  }
  file(relative) { return inside(this.root, relative); }
  async readJson(relative) { return JSON.parse(await fs.readFile(this.file(relative), 'utf8')); }
  async init() {
    await this.recover();
    const compiled = this.file('artifacts/editor-runtime');
    await fs.mkdir(compiled, { recursive: true });
    for (const name of ['UnitConfig', 'Simulation']) {
      const source = await fs.readFile(this.file(`game/assets/scripts/core/${name}.ts`), 'utf8');
      const result = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } });
      await fs.writeFile(path.join(compiled, name + '.cjs'), result.outputText.replaceAll('require("./UnitConfig")', 'require("./UnitConfig.cjs")'));
    }
    this.parseUnits = require(path.join(compiled, 'UnitConfig.cjs')).parseUnitConfig;
    this.Simulation = require(path.join(compiled, 'Simulation.cjs')).Simulation;
    this.props = {};
    for (const kind of PROP_KINDS) {
      const theme = TOWN_PROPS.includes(kind) ? 'town' : 'farm';
      const meta = await sharp(this.file(`game/assets/resources/map/${theme}/${kind}.png`)).metadata();
      this.props[kind] = { width: meta.width, height: meta.height, theme };
    }
    const maps = {};
    for (const [id, info] of Object.entries(MAPS)) {
      const base = `art/editor/bases/${id}`;
      if (!await exists(this.file(base + '.json'))) {
        await fs.mkdir(path.dirname(this.file(base)), { recursive: true });
        await fs.copyFile(this.file(info.data), this.file(base + '.json'));
        await fs.copyFile(this.file(info.ground), this.file(base + '.png'));
      }
      this.bases[id] = await this.readJson(base + '.json');
      const level = clone(this.bases[id]);
      level.gameplay = { ...info.defaults, ...level.gameplay };
      level.props ??= []; level.soldierSpawns ??= [];
      const collision = level.blocked.map(row => [...row]);
      const automatic = this.automaticBlocks(level);
      for (let y = 0; y < level.height; y++) for (let x = 0; x < level.width; x++) {
        if (automatic[y][x]) collision[y][x] = false;
      }
      maps[id] = { level, paint: {}, collision };
    }
    if (!await exists(this.projectFile)) {
      await atomicWrite(this.projectFile, json({ version: 1, units: (await this.readJson('game/assets/resources/data/unit-stats.json')).units, maps }));
    } else {
      const existing = await this.readJson('art/editor/project.json'); let migrated = false;
      for (const [id, entry] of Object.entries(maps)) if (!existing.maps[id]) { existing.maps[id] = entry; migrated = true; }
      if (migrated) await atomicWrite(this.projectFile, json(existing));
    }
    return this;
  }
  automaticBlocks(level) {
    const grid = level.ground.map(row => row.map(tile => water(tile) || tile === 'wall'));
    for (const tree of level.trees) if (grid[tree.y]?.[tree.x] !== undefined) grid[tree.y][tree.x] = true;
    for (const prop of level.props ?? []) {
      const size = this.props[prop.kind];
      if (!size) continue;
      for (let y = Math.max(0, Math.floor(prop.y - size.height / 32)); y < prop.y; y++) {
        for (let x = Math.max(0, Math.floor(prop.x - size.width / 64)); x < Math.ceil(prop.x + size.width / 64); x++) {
          if (grid[y]?.[x] !== undefined) grid[y][x] = true;
        }
      }
    }
    return grid;
  }
  normalize(project) {
    if (!project || project.version !== 1 || !project.maps) throw Error('编辑工程格式不正确');
    const units = this.parseUnits({ version: 1, units: project.units }).units;
    const maps = {};
    for (const [id, info] of Object.entries(MAPS)) {
      const entry = clone(project.maps[id]), base = this.bases[id];
      if (!entry?.level || entry.level.width !== base.width || entry.level.height !== base.height || entry.level.tileSize !== 32) throw Error(info.title + ' 的尺寸不正确');
      const level = { ...clone(base), trees: entry.level.trees, props: entry.level.props,
        soldierSpawns: entry.level.soldierSpawns, gameplay: entry.level.gameplay };
      level.ground = clone(base.ground);
      if (!entry.paint || Array.isArray(entry.paint) || typeof entry.paint !== 'object') throw Error('地形绘制数据不正确');
      for (const [key, terrain] of Object.entries(entry.paint)) {
        const index = Number(key);
        if (!Number.isInteger(index) || String(index) !== key || index < 0 || index >= base.width * base.height || !TERRAIN_KINDS.includes(terrain)) throw Error('地形笔刷数据不正确');
        level.ground[Math.floor(index / base.width)][index % base.width] = terrain;
      }
      if (!Array.isArray(entry.collision) || entry.collision.length !== base.height || entry.collision.some(row =>
        !Array.isArray(row) || row.length !== base.width || row.some(value => typeof value !== 'boolean'))) throw Error('阻挡网格不正确');
      for (const field of ['trees', 'props', 'soldierSpawns']) {
        if (!Array.isArray(level[field]) || level[field].length > base.width * base.height) throw Error('地图物件数据不正确');
      }
      for (const point of level.trees) {
        if (!Number.isInteger(point.x) || !Number.isInteger(point.y) || point.x < 0 || point.x >= base.width || point.y < 0 || point.y >= base.height) throw Error('树木坐标超出地图');
      }
      for (const prop of level.props) {
        const size = this.props[prop.kind];
        if (id === 'tutorial' || !size || size.theme !== id || !Number.isInteger(prop.x) || !Number.isInteger(prop.y) ||
          prop.x * 32 - size.width / 2 < 0 || prop.x * 32 + size.width / 2 > base.width * 32 ||
          prop.y * 32 - size.height < 0 || prop.y > base.height) throw Error('建筑应完整放在对应地图内');
      }
      const gameplay = level.gameplay;
      if (!gameplay) throw Error('缺少关卡配置');
      for (const key of ['farmerCount', 'farmwomanCount', 'initialZombies', 'initialSkeletons']) {
        if (!Number.isInteger(gameplay[key]) || gameplay[key] < 0 || gameplay[key] > 100) throw Error('关卡人数与库存应为 0 到 100 的整数');
      }
      if (gameplay.initialZombies !== info.defaults.initialZombies || gameplay.initialSkeletons !== info.defaults.initialSkeletons) throw Error('基础版保留当前关卡的召唤库存');
      if ((gameplay.initialBrutes ?? 0) !== (info.defaults.initialBrutes ?? 0)) throw Error('本关的大块头召唤次数固定');
      if (!Number.isInteger(gameplay.deploymentMinRow) || gameplay.deploymentMinRow < 0 || gameplay.deploymentMinRow >= base.height) throw Error('可放置区域的起始行超出地图');
      const automatic = this.automaticBlocks(level);
      level.blocked = automatic.map((row, y) => row.map((value, x) => value || entry.collision[y][x]));
      const occupied = new Set();
      for (const spawn of level.soldierSpawns) {
        const x = Math.floor(spawn.x), y = Math.floor(spawn.y), key = x + ',' + y;
        if (spawn.x !== x + .5 || spawn.y !== y + .5 || level.blocked[y]?.[x] !== false) throw Error(`士兵出生点 (${x}, ${y}) 位于阻挡格或地图外`);
        if (occupied.has(key)) throw Error('同一格只能放置一个士兵出生点');
        occupied.add(key);
      }
      if (gameplay.farmerCount + gameplay.farmwomanCount + level.soldierSpawns.length === 0) throw Error('关卡至少需要一名村民或士兵');
      new this.Simulation(level, { ...gameplay, soldierCount: level.soldierSpawns.length,
        soldierPositions: level.soldierSpawns, unitStats: units });
      this.checkSoldierRoutes(level);
      maps[id] = { level, paint: entry.paint, collision: entry.collision };
    }
    return { version: 1, units, maps };
  }
  checkSoldierRoutes(level) {
    const seen = new Set(), queue = [];
    const add = (x, y) => { const key = x + ',' + y; if (level.blocked[y]?.[x] === false && !seen.has(key)) { seen.add(key); queue.push({ x, y }); } };
    for (let y = level.gameplay.deploymentMinRow; y < level.height; y++) for (let x = 0; x < level.width; x++) add(x, y);
    if (!queue.length) throw Error('可放置区域至少需要一个可通行格');
    for (let i = 0; i < queue.length; i++) {
      const point = queue[i];
      for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
        if (dx && dy && (level.blocked[point.y]?.[point.x + dx] !== false || level.blocked[point.y + dy]?.[point.x] !== false)) continue;
        add(point.x + dx, point.y + dy);
      }
    }
    if (level.soldierSpawns.some(point => !seen.has(Math.floor(point.x) + ',' + Math.floor(point.y)))) throw Error('有士兵出生点与可放置区域之间没有通路');
  }
  async load() {
    const project = await this.readJson('art/editor/project.json');
    // Unit profiles are shared with the running game and can also be edited externally.
    project.units = this.parseUnits(await this.readJson('game/assets/resources/data/unit-stats.json')).units;
    return { project, revision: await this.revision() };
  }
  async revision() {
    const hash = crypto.createHash('sha256');
    for (const relative of ['art/editor/project.json', 'game/assets/resources/data/unit-stats.json', ...Object.values(MAPS).flatMap(info => [info.data, info.ground])]) hash.update(await fs.readFile(this.file(relative)));
    return hash.digest('hex');
  }
  async tile(kind) {
    if (this.tiles.has(kind)) return this.tiles.get(kind);
    let image;
    if (kind === 'road') image = await sharp(this.file('art/source/lpc/revised/Terrain/terrain_summer.png')).extract({ left: 128, top: 128, width: 32, height: 32 }).png().toBuffer();
    else if (kind === 'soil') image = await sharp(this.file('art/source/farm/tilled_soil.png')).extract({ left: 32, top: 32, width: 32, height: 32 }).png().toBuffer();
    else {
      const name = kind === 'water' ? 'water_center' : kind;
      if (![...TERRAIN_KINDS, ...['center','n','ne','e','se','s','sw','w','nw'].map(value => 'water_' + value)].includes(kind)) throw Error('未知地块');
      image = await fs.readFile(this.file('art/v2/environment/' + name + '.png'));
    }
    this.tiles.set(kind, image); return image;
  }
  async render(id, entry) {
    const level = entry.level, width = level.width * 32, height = level.height * 32;
    const cells = new Set(Object.keys(entry.paint).map(Number));
    for (const index of [...cells]) {
      const x = index % level.width, y = Math.floor(index / level.width);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const tile = level.ground[y + dy]?.[x + dx];
        if (x + dx >= 0 && x + dx < level.width && tile && water(tile)) cells.add((y + dy) * level.width + x + dx);
      }
    }
    const base = await sharp(this.file(`art/editor/bases/${id}.png`)).ensureAlpha().raw().toBuffer();
    for (const index of cells) {
      const x = index % level.width, y = Math.floor(index / level.width);
      let terrain = level.ground[y][x];
      if (water(terrain)) {
        const isWater = (px, py) => water(level.ground[py]?.[px] ?? '');
        const horizontal = !isWater(x - 1, y) ? 'w' : !isWater(x + 1, y) ? 'e' : '';
        const vertical = !isWater(x, y - 1) ? 'n' : !isWater(x, y + 1) ? 's' : '';
        terrain = 'water_' + (vertical + horizontal || 'center');
      }
      const data = await sharp(await this.tile(terrain)).ensureAlpha().raw().toBuffer();
      for (let row = 0; row < 32; row++) data.copy(base, ((y * 32 + row) * width + x * 32) * 4, row * 128, (row + 1) * 128);
    }
    const ground = await sharp(base, { raw: { width, height, channels: 4 } }).png().toBuffer();
    const objects = [...level.trees.map(tree => ({ file: 'game/assets/resources/map/tree.png', x: (tree.x + .5) * 32, y: (tree.y + 1) * 32 })),
      ...level.props.map(prop => ({ file: `game/assets/resources/map/${this.props[prop.kind].theme}/${prop.kind}.png`, x: prop.x * 32, y: prop.y * 32 }))].sort((a, b) => a.y - b.y);
    const layers = [];
    for (const object of objects) {
      const image = await fs.readFile(this.file(object.file)), meta = await sharp(image).metadata();
      const left = Math.round(object.x - meta.width / 2), top = Math.round(object.y - meta.height);
      const cutX = Math.max(0, -left), cutY = Math.max(0, -top);
      const cutWidth = Math.min(meta.width - cutX, width - Math.max(0, left));
      const cutHeight = Math.min(meta.height - cutY, height - Math.max(0, top));
      if (cutWidth > 0 && cutHeight > 0) layers.push({ input: await sharp(image).extract({ left: cutX, top: cutY, width: cutWidth, height: cutHeight }).png().toBuffer(), left: Math.max(0, left), top: Math.max(0, top) });
    }
    const overview = await sharp(ground).composite(layers).png().toBuffer();
    const minimap = await sharp(overview).resize(128, 160, { kernel: 'nearest' }).png().toBuffer();
    return { ground, overview, minimap };
  }
  async save(project, revision) {
    if (this.saving) throw Object.assign(Error('另一个保存正在进行，请稍后重试'), { status: 409 });
    this.saving = true;
    try {
      if (revision !== await this.revision()) throw Object.assign(Error('工程已被其他窗口修改，请重新打开编辑器后再保存'), { status: 409 });
      const normalized = this.normalize(project), previous = (await this.load()).project;
      const files = new Map([['art/editor/project.json', json(normalized)],
        ['game/assets/resources/data/unit-stats.json', json({ version: 1, units: normalized.units })]]);
      for (const [id, entry] of Object.entries(normalized.maps)) {
        if (JSON.stringify(entry) === JSON.stringify(previous.maps[id])) continue;
        const info = MAPS[id], images = await this.render(id, entry);
        files.set(info.data, json(entry.level)); files.set(info.source, json(entry.level));
        files.set(info.ground, images.ground); files.set(info.groundSource, images.ground);
        if (id !== 'tutorial') {
          files.set(`game/assets/resources/map/${id}/minimap.png`, images.minimap);
          files.set(`art/${id}/minimap.png`, images.minimap);
          files.set(`art/${id}/${id === 'town' ? 'town' : 'farm'}-overview.png`, images.overview);
        }
      }
      // Detect external edits made while rendering, before changing any game resource.
      if (revision !== await this.revision()) throw Object.assign(Error('渲染期间工程发生了变化，请重新加载后再保存'), { status: 409 });
      await this.commit(files);
      return this.load();
    } finally { this.saving = false; }
  }
  async reapply(id) {
    const project = this.normalize((await this.load()).project);
    const entry = project.maps[id], info = MAPS[id], images = await this.render(id, entry);
    const files = new Map([[info.data, json(entry.level)], [info.source, json(entry.level)],
      [info.ground, images.ground], [info.groundSource, images.ground]]);
    if (id !== 'tutorial') {
      files.set(`game/assets/resources/map/${id}/minimap.png`, images.minimap);
      files.set(`art/${id}/minimap.png`, images.minimap);
      files.set(`art/${id}/${id === 'town' ? 'town' : 'farm'}-overview.png`, images.overview);
    }
    await this.commit(files);
  }
  async commit(files) {
    await fs.mkdir(this.transaction, { recursive: true });
    const journal = [];
    for (const [relative] of files) {
      const target = this.file(relative), backup = String(journal.length) + '.bak';
      const present = await exists(target);
      if (present) await fs.copyFile(target, path.join(this.transaction, backup));
      journal.push({ relative, backup, present });
    }
    await atomicWrite(path.join(this.transaction, 'journal.json'), json(journal));
    try {
      for (const [relative, data] of files) await atomicWrite(this.file(relative), data);
      await fs.rm(path.join(this.transaction, 'journal.json'));
      await fs.rm(this.transaction, { recursive: true, force: true });
    } catch (error) { await this.recover(); throw error; }
  }
  async recover() {
    const journalFile = path.join(this.transaction, 'journal.json');
    if (!await exists(journalFile)) return;
    const journal = JSON.parse(await fs.readFile(journalFile, 'utf8'));
    for (const entry of journal) {
      const target = this.file(entry.relative);
      if (entry.present) await atomicWrite(target, await fs.readFile(path.join(this.transaction, entry.backup)));
      else await fs.rm(target, { force: true });
    }
    await fs.rm(journalFile);
    await fs.rm(this.transaction, { recursive: true, force: true });
  }
}
module.exports = { EditorStore, MAPS, PROP_KINDS, TERRAIN_KINDS };
