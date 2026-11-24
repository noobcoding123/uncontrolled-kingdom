const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');
const { EditorStore } = require('../tools/editor/project.cjs');
const root = path.resolve(__dirname, '..');

test('editor saves usable game data, rejects conflicts and restores interrupted writes', async t => {
  const temporary = await fs.mkdtemp(path.join(root, 'artifacts/editor-test-'));
  try {
    for (const relative of ['game/assets/scripts/core', 'game/assets/resources/data', 'game/assets/resources/map',
      'art/maps', 'art/farm', 'art/v2/environment', 'art/v2/maps',
      'art/source/lpc/revised/Terrain/terrain_summer.png', 'art/source/farm/tilled_soil.png']) {
      const target = path.join(temporary, relative);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.cp(path.join(root, relative), target, { recursive: true });
    }
    const store = await new EditorStore(temporary).init();
    await t.test('all existing maps normalize and preserve their original collision', async () => {
      const { project } = await store.load(), normalized = store.normalize(project);
      for (const id of ['farm','tutorial','town']) assert.deepEqual(normalized.maps[id].level.blocked, project.maps[id].level.blocked);
    });
    await t.test('unit changes are loaded by normal spawning, movement and infection', async () => {
      const { project, revision } = await store.load();
      project.units.soldier = { maxHp: 20, attackDamage: 7, attacksPerSecond: 3, maxMana: 40, walkSpeed: 0, runSpeed: 4 };
      project.units.zombie.maxMana = 25; project.units.zombie.runSpeed = 6;
      const saved = await store.save(project, revision);
      const config = await store.readJson('game/assets/resources/data/unit-stats.json');
      assert.deepEqual(config.units.soldier, project.units.soldier);
      const level = saved.project.maps.farm.level;
      const sim = new store.Simulation(level, { ...level.gameplay, soldierCount: 2, soldierPositions: level.soldierSpawns, unitStats: config.units });
      const soldier = sim.units.find(unit => unit.kind === 'soldier');
      assert.equal(soldier.hp,20); assert.equal(soldier.attackDamage,7); assert.equal(soldier.attackInterval,1/3); assert.equal(soldier.mana,40);
      const cell = { x: 23, y: 50 };
      assert.ok(sim.deploy(cell.x,cell.y).ok);
      const zombie = sim.units.at(-1), before = { x:zombie.x, y:zombie.y };
      assert.equal(zombie.mana,25);
      sim.advance(1/30);
      assert.ok(Math.abs(Math.hypot(zombie.x-before.x,zombie.y-before.y)-6/30)<1e-6);
      const profiles = structuredClone(config.units);
      profiles.farmer.walkSpeed = 0; profiles.farmer.runSpeed = 0;
      const arena = { width:20,height:20,tileSize:32,blocked:Array.from({length:20},()=>Array(20).fill(false)),trees:[],ground:[] };
      const infection = new store.Simulation(arena,{farmerCount:1,farmwomanCount:0,humanPositions:[{x:10.5,y:10.5}],deploymentMinRow:0,unitStats:profiles});
      const victim = infection.units[0]; infection.deploy(9,10);
      for(let i=0;i<60&&!infection.finished;i++) infection.advance(1/30);
      assert.equal(victim.kind,'zombie'); assert.equal(victim.mana,25); assert.equal(victim.maxMana,25);
      const malformed = structuredClone(saved.project); malformed.units.soldier.attacksPerSecond = 0;
      await assert.rejects(store.save(malformed,saved.revision),/攻速/);
      assert.equal((await store.load()).revision,saved.revision);
    });
    await t.test('terrain paint, moved objects and soldiers produce matching collision and imagery', async () => {
      const { project, revision } = await store.load(), map = project.maps.farm;
      const oldTree = {...map.level.trees[0]};
      map.level.trees[0] = {x:20,y:40};
      map.level.props[0].x = 24; map.level.props[0].y = 22;
      map.paint[40*48+23] = 'water'; map.collision[40][23] = false;
      map.level.soldierSpawns.push({x:24.5,y:48.5});
      const saved = await store.save(project,revision), level = await store.readJson('game/assets/resources/data/breezewind-farm.json');
      assert.equal(level.blocked[oldTree.y][oldTree.x],false); assert.equal(level.blocked[40][20],true);
      assert.equal(level.blocked[25][8],false); assert.equal(level.blocked[21][24],true);
      assert.equal(level.blocked[40][23],true); assert.equal(level.ground[40][23],'water'); assert.equal(level.soldierSpawns.length,3);
      const cell = await sharp(store.file('game/assets/resources/map/farm/ground.png')).extract({left:23*32,top:40*32,width:32,height:32}).ensureAlpha().raw().toBuffer();
      const tile = await sharp(await store.tile('water_nw')).ensureAlpha().raw().toBuffer();
      assert.deepEqual(cell,tile);
      const restarted = await new EditorStore(temporary).init();
      assert.deepEqual((await restarted.load()).project.maps.farm.paint,saved.project.maps.farm.paint);
      await fs.copyFile(store.file('art/editor/bases/farm.png'),store.file('game/assets/resources/map/farm/ground.png'));
      await store.reapply('farm');
      const reapplied = await sharp(store.file('game/assets/resources/map/farm/ground.png')).extract({left:23*32,top:40*32,width:32,height:32}).ensureAlpha().raw().toBuffer();
      assert.deepEqual(reapplied,tile);
      const invalid = structuredClone(saved.project), guard = invalid.maps.farm.level.soldierSpawns[0];
      invalid.maps.farm.collision[Math.floor(guard.y)][Math.floor(guard.x)] = true;
      await assert.rejects(store.save(invalid,saved.revision),/出生点/);
      assert.equal((await store.load()).revision,saved.revision);
    });
    await t.test('a failed multi-file commit rolls back every earlier write', async () => {
      const original = await fs.readFile(store.projectFile), originalFile = store.file.bind(store);
      let calls = 0;
      store.file = relative => {
        if (relative === 'art/editor/simulated-failure.json' && ++calls === 2) throw Error('simulated write failure');
        return originalFile(relative);
      };
      await assert.rejects(store.commit(new Map([['art/editor/project.json',Buffer.from('{}')],['art/editor/simulated-failure.json',Buffer.from('{}')]])),/simulated write failure/);
      store.file = originalFile;
      assert.deepEqual(await fs.readFile(store.projectFile),original);
    });
    await t.test('an interrupted save is recovered on the next editor launch', async () => {
      const original = await fs.readFile(store.file('game/assets/resources/data/unit-stats.json'));
      await fs.mkdir(store.transaction,{recursive:true});
      await fs.writeFile(path.join(store.transaction,'0.bak'),original);
      await fs.writeFile(path.join(store.transaction,'journal.json'),JSON.stringify([{relative:'game/assets/resources/data/unit-stats.json',backup:'0.bak',present:true}]));
      await fs.writeFile(store.file('game/assets/resources/data/unit-stats.json'),'{}');
      await new EditorStore(temporary).init();
      assert.deepEqual(await fs.readFile(store.file('game/assets/resources/data/unit-stats.json')),original);
    });
    await t.test('stale and concurrent saves are rejected without overwriting newer work', async () => {
      const initial = await store.load();
      const first = await store.save(initial.project,initial.revision);
      first.project.units.soldier.maxHp = 21;
      const second = await store.save(first.project,first.revision);
      await assert.rejects(store.save(initial.project,initial.revision),error=>error.status===409);
      const outcomes = await Promise.allSettled([store.save(second.project,second.revision),store.save(second.project,second.revision)]);
      assert.equal(outcomes.filter(result=>result.status==='fulfilled').length,1);
      assert.equal(outcomes.find(result=>result.status==='rejected').reason.status,409);
      assert.equal((await store.readJson('game/assets/resources/data/unit-stats.json')).units.soldier.maxHp,21);
    });
  } finally {
    if (!temporary.startsWith(path.join(root,'artifacts')+path.sep)) throw Error('Unexpected editor test directory');
    await fs.rm(temporary,{recursive:true,force:true});
  }
});
