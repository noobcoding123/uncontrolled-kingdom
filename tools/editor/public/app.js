'use strict';
const $ = selector => document.querySelector(selector);
const names = { zombie: '基础僵尸', skeleton: '骷髅兵', brute: '大块头僵尸', soldier: '王国士兵', farmer: '农夫', farmwoman: '农妇' };
const roles = { zombie: '感染与扩张', skeleton: '近战高伤害', brute: '生命3倍 · 奔跑5秒 / 喘息1.5秒', soldier: '敌方近战', farmer: '村民', farmwoman: '村民' };
const terrainNames = { grass: '草地', grass_flower: '花草', grass_detail: '碎草', road: '道路', soil: '耕地', water: '水面' };
const propNames = { barn: '谷仓', farmhouse: '农舍', silo: '粮仓', stable: '马厩', hay: '干草', trough: '水槽', beehives: '蜂箱',townhouse:'木架住宅',redhouse:'红顶住宅',chapel:'教堂',inn:'旅店',market:'集市摊位',fountain:'喷泉' };
const help = { select: '点击选择物件，拖动调整位置。', pan: '拖动画布平移视野。', block: '拖动添加不可通行格。',
  unblock: '拖动解除手绘阻挡。水面、树木和建筑会自动阻挡。', tree: '点击空地种树，使用选择工具移动。',
  erase: '点击移除树木、建筑或出生点。', soldier: '点击可通行格放置士兵出生点。' };
const images = new Map(), undo = [], redo = [];
let project, revision, catalog, savedSnapshot, pendingSnapshot;
let currentMap = 'farm', currentPage = 'map', tool = 'select', zoom = 1, ready = false, busy = false, dirty = false;
let selection = null, pointer = null, hover = null, spaceHeld = false, renderQueued = false;
const canvas = $('#map-canvas'), context = canvas.getContext('2d');
const viewport = $('#viewport');
const entry = () => project.maps[currentMap];
const snapshot = () => JSON.stringify(project);
const isWater = tile => tile?.startsWith('water');

function notify(text = '', success = false) {
  const box = $('#message'); box.textContent = text; box.hidden = !text; box.classList.toggle('success', success);
}
function updateStatus(text) {
  $('#save-state').textContent = text ?? (dirty ? '有未保存的修改' : '已保存到游戏');
  $('#save-button').disabled = !ready || busy;
  $('#preview-button').disabled = !ready || busy;
  $('#undo-button').disabled = !undo.length || busy;
  $('#redo-button').disabled = !redo.length || busy;
  for (const selector of ['#map-page', '#units-page', '.sidebar']) $(selector).inert = busy || !ready;
}
function beginChange() { pendingSnapshot ??= snapshot(); }
function finishChange() {
  if (pendingSnapshot && pendingSnapshot !== snapshot()) {
    undo.push(pendingSnapshot); if (undo.length > 50) undo.shift(); redo.length = 0;
  }
  pendingSnapshot = undefined;
  dirty = snapshot() !== savedSnapshot || !!document.querySelector('input:invalid'); updateStatus();
}
function change(action) {
  if (!ready || busy) return;
  beginChange(); action(); finishChange(); scheduleRender();
}
function restore(from, to) {
  if (!from.length || busy) return;
  finishChange(); to.push(snapshot()); project = JSON.parse(from.pop()); selection = null;
  dirty = snapshot() !== savedSnapshot; renderSettings(); renderUnits(); updateStatus(); scheduleRender();
}
async function request(url, input) {
  const response = await fetch(url, input ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) } : undefined);
  const result = await response.json();
  if (!response.ok) throw Error(result.error || '读取失败，请稍后重试');
  return result;
}
async function loadImage(url) {
  const image = new Image(); image.src = url;
  await image.decode(); images.set(url, image);
}
function image(url) { return images.get(url); }
function setTool(value) {
  tool = value;
  document.querySelectorAll('[data-tool]').forEach(button => button.classList.toggle('selected', button.dataset.tool === value));
  $('#tool-help').textContent = help[value] ?? (value.startsWith('terrain:') ? '按住鼠标绘制地形，水面会自动设为阻挡。' : '点击摆放建筑，位置按建筑底部中心对齐。');
  canvas.classList.toggle('selecting', value === 'select'); canvas.classList.toggle('panning', value === 'pan');
  scheduleRender();
}
function setPage(page) {
  currentPage = page;
  $('#map-page').hidden = page !== 'map'; $('#units-page').hidden = page !== 'units';
  document.querySelectorAll('[data-page]').forEach(button => button.classList.toggle('active', button.dataset.page === page));
  $('#page-title').textContent = page === 'units' ? '单位数值' : catalog.maps[currentMap].title.split(' · ').at(-1);
  $('#breadcrumb').textContent = page === 'units' ? '单位数值 / 全部关卡共用' : '地图编辑 / ' + (currentMap === 'town' ? '关卡 2' : currentMap === 'farm' ? '关卡 1' : '序章');
  if (page === 'map') scheduleRender();
}
function selectMap(id) {
  currentMap = id; selection = null;
  if (id === 'tutorial' && tool.startsWith('prop:')) setTool('select');
  document.querySelectorAll('[data-map]').forEach(button => button.classList.toggle('active', button.dataset.map === id));
  document.querySelectorAll('.prop-button').forEach(button => { button.disabled = catalog.props[button.dataset.tool.slice(5)].theme !== id; });
  renderSettings(); setPage('map'); requestAnimationFrame(fitCanvas);
}
function renderSettings() {
  const level = entry().level;
  $('#map-size').textContent = `${level.width} × ${level.height} 格`;
  $('#farmer-count').value = level.gameplay.farmerCount;
  $('#farmwoman-count').value = level.gameplay.farmwomanCount;
  $('#deployment-row').value = level.gameplay.deploymentMinRow + 1;
  $('#deployment-row').max = level.height;
  $('#summon-summary').textContent = `召唤库存 · 僵尸 ${level.gameplay.initialZombies} / 骷髅兵 ${level.gameplay.initialSkeletons}`;
  if (level.gameplay.initialBrutes) $('#summon-summary').textContent += ` / 大块头 ${level.gameplay.initialBrutes}`;
  renderSelection();
}
function renderSelection() {
  $('#spawn-count').textContent = `${entry().level.soldierSpawns.length} 个`;
  const object = selectedObject();
  $('#selection-panel').hidden = !object;
  if (!object) return;
  $('#selection-name').textContent = selection.type === 'trees' ? '树木' : selection.type === 'props' ? propNames[object.kind] : '王国士兵出生点';
  const half = selection.type === 'soldierSpawns' ? .5 : 0;
  $('#object-x').value = object.x - half; $('#object-y').value = object.y - half;
}
function selectedObject() { return selection ? entry().level[selection.type]?.[selection.index] : undefined; }
function renderUnits() {
  for (const input of document.querySelectorAll('[data-unit-field]')) {
    const value = project.units[input.dataset.kind][input.dataset.unitField];
    input.value = Number.isInteger(value) ? value : Number(value.toFixed(4));
  }
  for (const kind of Object.keys(names)) {
    const stats = project.units[kind];
    $(`[data-dps="${kind}"]`).textContent = (stats.attackDamage * stats.attacksPerSecond).toFixed(2);
  }
}
function buildControls() {
  for (const [id, info] of Object.entries(catalog.maps)) {
    const button = document.createElement('button'); button.className = 'map-item'; button.dataset.map = id;
    const number = document.createElement('span'); number.className = 'map-number'; number.textContent = id === 'town' ? '2' : id === 'farm' ? '1' : '0';
    const label = document.createElement('span'); label.textContent = info.title.split(' · ').at(-1);
    const small = document.createElement('small'); small.textContent = id === 'town' ? '第一章 · 第二节' : id === 'farm' ? '第一章 · 第一节' : '序章';
    label.append(small); button.append(number, label); button.onclick = () => selectMap(id); $('#map-list').append(button);
  }
  for (const kind of catalog.terrain) {
    const button = document.createElement('button'); button.className = 'palette-button'; button.dataset.tool = 'terrain:' + kind;
    const picture = document.createElement('img'); picture.src = '/assets/tile/' + kind + '.png'; picture.alt = '';
    const label = document.createElement('span'); label.textContent = terrainNames[kind];
    button.append(picture, label); $('#terrain-palette').append(button);
  }
  for (const kind of Object.keys(catalog.props)) {
    const button = document.createElement('button'); button.className = 'prop-button'; button.dataset.tool = 'prop:' + kind;
    const picture = document.createElement('img'); picture.src = '/assets/prop/' + kind + '.png'; picture.alt = '';
    const label = document.createElement('span'); label.textContent = propNames[kind];
    button.append(picture, label); $('#prop-palette').append(button);
  }
  const fields = ['maxHp', 'attackDamage', 'attacksPerSecond', 'maxMana', 'walkSpeed', 'runSpeed'];
  for (const [kind, name] of Object.entries(names)) {
    const row = document.createElement('tr'), title = document.createElement('td');
    const identity = document.createElement('div'); identity.className = 'unit-name';
    const portrait = document.createElement('span'); portrait.className = 'unit-portrait'; portrait.style.backgroundImage = `url('/assets/unit/${kind}.png')`;
    const label = document.createElement('div'), strong = document.createElement('strong'), subtitle = document.createElement('small');
    strong.textContent = name; subtitle.textContent = roles[kind]; label.append(strong, subtitle); identity.append(portrait, label); title.append(identity); row.append(title);
    for (const field of fields) {
      const cell = document.createElement('td'), input = document.createElement('input');
      input.type = 'number'; input.required = true; input.dataset.kind = kind; input.dataset.unitField = field;
      input.setAttribute('aria-label', name + ' ' + ({ maxHp: '生命值', attackDamage: '攻击力', attacksPerSecond: '攻速', maxMana: '法力上限', walkSpeed: '行走移速', runSpeed: '奔跑移速' })[field]);
      const fractional = ['attacksPerSecond','walkSpeed','runSpeed'].includes(field);
      const civilian = ['farmer','farmwoman'].includes(kind);
      input.min = field === 'maxHp' || field === 'attackDamage' && !civilian ? '1' : field === 'attacksPerSecond' && !civilian ? '.1' : '0';
      input.max = fractional ? '30' : '100000'; input.step = fractional ? 'any' : '1';
      input.disabled = civilian && ['attackDamage','attacksPerSecond'].includes(field);
      input.readOnly = kind === 'brute' && ['maxHp','runSpeed','walkSpeed'].includes(field);
      input.addEventListener('focus', beginChange);
      input.addEventListener('input', () => {
        if (!Number.isFinite(input.valueAsNumber)) { dirty = true; updateStatus('请填写有效数值'); return; }
        project.units[kind][field] = input.valueAsNumber;
        if (kind === 'zombie' && ['maxHp','runSpeed'].includes(field)) {
          project.units.brute.maxHp = project.units.zombie.maxHp * 3; project.units.brute.runSpeed = project.units.zombie.runSpeed;
          for (const key of ['maxHp','runSpeed']) $(`[data-kind="brute"][data-unit-field="${key}"]`).value = project.units.brute[key];
        }
        const stats = project.units[kind];
        $(`[data-dps="${kind}"]`).textContent = Number.isFinite(stats.attackDamage * stats.attacksPerSecond) ? (stats.attackDamage * stats.attacksPerSecond).toFixed(2) : '—';
        dirty = true; updateStatus();
      });
      input.addEventListener('change', finishChange); input.addEventListener('blur', finishChange);
      cell.append(input); row.append(cell);
    }
    const dps = document.createElement('td'); dps.className = 'dps'; dps.dataset.dps = kind; row.append(dps); $('#unit-table-body').append(row);
  }
  document.querySelectorAll('[data-tool]').forEach(button => button.onclick = () => setTool(button.dataset.tool));
  document.querySelectorAll('[data-page]').forEach(button => button.onclick = () => setPage(button.dataset.page));
}

function collisionGrid(exclude = null) {
  const data = entry(), level = data.level;
  const grid = data.collision.map((row, y) => row.map((blocked, x) => blocked || isWater(level.ground[y][x]) || level.ground[y][x] === 'wall'));
  level.trees.forEach((tree, index) => {
    if (exclude?.type === 'trees' && exclude.index === index) return;
    if (grid[tree.y]?.[tree.x] !== undefined) grid[tree.y][tree.x] = true;
  });
  level.props.forEach((prop, index) => {
    if (exclude?.type === 'props' && exclude.index === index) return;
    const size = catalog.props[prop.kind];
    for (let y = Math.max(0, Math.floor(prop.y - size.height / 32)); y < prop.y; y++) {
      for (let x = Math.max(0, Math.floor(prop.x - size.width / 64)); x < Math.ceil(prop.x + size.width / 64); x++) if (grid[y]?.[x] !== undefined) grid[y][x] = true;
    }
  });
  return grid;
}
function waterTile(x, y) {
  const ground = entry().level.ground;
  const horizontal = !isWater(ground[y]?.[x - 1]) ? 'w' : !isWater(ground[y]?.[x + 1]) ? 'e' : '';
  const vertical = !isWater(ground[y - 1]?.[x]) ? 'n' : !isWater(ground[y + 1]?.[x]) ? 's' : '';
  return 'water_' + (vertical + horizontal || 'center');
}
function sceneObjects() {
  const level = entry().level;
  return [...level.trees.map((tree, index) => ({ type: 'trees', index, x: (tree.x + .5) * 32, y: (tree.y + 1) * 32, image: image('/assets/tree.png') })),
    ...level.props.map((prop, index) => ({ type: 'props', index, x: prop.x * 32, y: prop.y * 32, image: image('/assets/prop/' + prop.kind + '.png') })),
    ...level.soldierSpawns.map((point, index) => ({ type: 'soldierSpawns', index, x: point.x * 32, y: point.y * 32, image: image('/assets/unit/soldier.png'), soldier: true }))]
    .sort((a, b) => a.y - b.y);
}
function drawScene(target, overlays) {
  const data = entry(), level = data.level, width = level.width * 32, height = level.height * 32;
  target.imageSmoothingEnabled = false; target.clearRect(0, 0, width, height);
  target.drawImage(image('/assets/base/' + currentMap + '.png'), 0, 0);
  const cells = new Set(Object.keys(data.paint).map(Number));
  for (const index of [...cells]) {
    const x = index % level.width, y = Math.floor(index / level.width);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (x + dx >= 0 && x + dx < level.width && isWater(level.ground[y + dy]?.[x + dx])) cells.add((y + dy) * level.width + x + dx);
    }
  }
  for (const index of cells) {
    const x = index % level.width, y = Math.floor(index / level.width);
    const kind = isWater(level.ground[y][x]) ? waterTile(x, y) : level.ground[y][x];
    target.drawImage(image('/assets/tile/' + kind + '.png'), x * 32, y * 32);
  }
  if (overlays && $('#show-deployment').checked) {
    target.fillStyle = '#c3ee5a35'; target.fillRect(0, level.gameplay.deploymentMinRow * 32, width, height);
  }
  for (const object of sceneObjects()) {
    const size = object.soldier ? { width: 64, height: 64 } : object.image;
    const left = object.x - size.width / 2, top = object.y - size.height;
    if (object.soldier) {
      target.drawImage(object.image, 0, 128, 64, 64, left, top, 64, 64);
      target.fillStyle = '#ef554d'; target.beginPath(); target.arc(object.x, object.y + 2, 4, 0, Math.PI * 2); target.fill();
    } else target.drawImage(object.image, left, top);
    if (overlays && selection?.type === object.type && selection.index === object.index) {
      target.strokeStyle = '#e0f692'; target.lineWidth = 2 / zoom; target.strokeRect(left, top, size.width, size.height);
    }
  }
  if (!overlays) return;
  if ($('#show-collision').checked) {
    const grid = collisionGrid(); target.fillStyle = '#e4555b55';
    for (let y = 0; y < level.height; y++) for (let x = 0; x < level.width; x++) if (grid[y][x]) target.fillRect(x * 32, y * 32, 32, 32);
  }
  if ($('#show-grid').checked) {
    target.strokeStyle = '#192d2330'; target.lineWidth = 1 / zoom; target.beginPath();
    for (let x = 0; x <= width; x += 32) { target.moveTo(x, 0); target.lineTo(x, height); }
    for (let y = 0; y <= height; y += 32) { target.moveTo(0, y); target.lineTo(width, y); }
    target.stroke();
  }
  if (hover && tool.startsWith('terrain:') || hover && ['block','unblock'].includes(tool)) {
    const radius = Number($('#brush-size').value);
    target.fillStyle = '#e4f7a333'; target.strokeStyle = '#e3f99c'; target.lineWidth = 2 / zoom;
    target.fillRect(hover.x * 32, hover.y * 32, radius * 32, radius * 32);
    target.strokeRect(hover.x * 32, hover.y * 32, radius * 32, radius * 32);
  }
}
const overviewScene = document.createElement('canvas');
function draw() {
  renderQueued = false; if (!ready) return;
  const level = entry().level;
  if (canvas.width !== level.width * 32 || canvas.height !== level.height * 32) { canvas.width = level.width * 32; canvas.height = level.height * 32; }
  drawScene(context, true);
  overviewScene.width = canvas.width; overviewScene.height = canvas.height;
  drawScene(overviewScene.getContext('2d'), false);
  const overview = $('#overview'), mini = overview.getContext('2d');
  mini.imageSmoothingEnabled = false; mini.clearRect(0, 0, overview.width, overview.height); mini.drawImage(overviewScene, 0, 0, overview.width, overview.height);
  const canvasRect = canvas.getBoundingClientRect(), viewRect = viewport.getBoundingClientRect();
  const x = Math.max(0, (viewRect.left - canvasRect.left) / canvasRect.width), y = Math.max(0, (viewRect.top - canvasRect.top) / canvasRect.height);
  mini.strokeStyle = '#f5e096'; mini.lineWidth = 1.5;
  mini.strokeRect(x * overview.width, y * overview.height, Math.min(1 - x, viewport.clientWidth / canvasRect.width) * overview.width,
    Math.min(1 - y, viewport.clientHeight / canvasRect.height) * overview.height);
  renderSelection();
}
function scheduleRender() { if (ready && !renderQueued) { renderQueued = true; requestAnimationFrame(draw); } }
function setZoom(value, center = true) {
  const old = zoom; zoom = Math.max(.15, Math.min(2.5, value));
  const x = (viewport.scrollLeft + viewport.clientWidth / 2 - 35) / old;
  const y = (viewport.scrollTop + viewport.clientHeight / 2 - 35) / old;
  const level = entry().level;
  canvas.style.width = level.width * 32 * zoom + 'px'; canvas.style.height = level.height * 32 * zoom + 'px';
  $('#zoom-label').textContent = Math.round(zoom * 100) + '%';
  if (center) { viewport.scrollLeft = x * zoom + 35 - viewport.clientWidth / 2; viewport.scrollTop = y * zoom + 35 - viewport.clientHeight / 2; }
  scheduleRender();
}
function fitCanvas() {
  if (!ready || currentPage !== 'map') return;
  const level = entry().level;
  setZoom(Math.min((viewport.clientWidth - 70) / (level.width * 32), (viewport.clientHeight - 70) / (level.height * 32)), false);
  viewport.scrollLeft = 0; viewport.scrollTop = 0;
}
function mapPoint(event) {
  const bounds = canvas.getBoundingClientRect();
  const px = (event.clientX - bounds.left) / zoom, py = (event.clientY - bounds.top) / zoom;
  return { x: Math.floor(px / 32), y: Math.floor(py / 32), px, py };
}
function validCell(point) { const level = entry().level; return point.x >= 0 && point.y >= 0 && point.x < level.width && point.y < level.height; }
function hitTest(point) {
  return sceneObjects().reverse().find(object => {
    const width = object.soldier ? 64 : object.image.width, height = object.soldier ? 64 : object.image.height;
    return point.px >= object.x - width / 2 && point.px <= object.x + width / 2 && point.py >= object.y - height && point.py <= object.y + 8;
  });
}
function place(point) {
  if (!validCell(point)) return;
  const data = entry(), level = data.level;
  if (tool.startsWith('terrain:') || ['block','unblock'].includes(tool)) {
    const size = Number($('#brush-size').value);
    for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) {
      const x = point.x + dx, y = point.y + dy;
      if (!validCell({ x, y })) continue;
      if (tool.startsWith('terrain:')) {
        const kind = tool.slice(8); data.paint[y * level.width + x] = kind; level.ground[y][x] = kind;
        data.collision[y][x] = false;
      } else data.collision[y][x] = tool === 'block';
    }
  } else if (tool === 'tree') {
    if (collisionGrid()[point.y][point.x]) return;
    level.trees.push({ x: point.x, y: point.y });
  } else if (tool === 'soldier') {
    if (collisionGrid()[point.y][point.x] || level.soldierSpawns.some(spawn => spawn.x === point.x + .5 && spawn.y === point.y + .5)) return;
    level.soldierSpawns.push({ x: point.x + .5, y: point.y + .5 });
    selection = { type: 'soldierSpawns', index: level.soldierSpawns.length - 1 };
  } else if (tool.startsWith('prop:')) {
    const kind = tool.slice(5), size = catalog.props[kind];
    const x = Math.max(Math.ceil(size.width / 64), Math.min(level.width - Math.ceil(size.width / 64), point.x));
    const y = Math.max(Math.ceil(size.height / 32), Math.min(level.height, point.y + 1));
    level.props.push({ kind, x, y }); selection = { type: 'props', index: level.props.length - 1 };
  } else if (tool === 'erase') {
    const object = hitTest(point);
    if (object) { level[object.type].splice(object.index, 1); selection = null; }
  }
  dirty = true; updateStatus(); scheduleRender();
}
function moveSelection(x, y) {
  const object = selectedObject(), level = entry().level;
  if (!object) return;
  if (selection.type === 'soldierSpawns') {
    x = Math.max(.5, Math.min(level.width - .5, x)); y = Math.max(.5, Math.min(level.height - .5, y));
    if (collisionGrid()[Math.floor(y)][Math.floor(x)] || level.soldierSpawns.some((spawn, index) => index !== selection.index && spawn.x === x && spawn.y === y)) return;
  } else if (selection.type === 'trees') {
    x = Math.max(0, Math.min(level.width - 1, x)); y = Math.max(0, Math.min(level.height - 1, y));
    if (collisionGrid(selection)[y][x]) return;
  } else {
    const size = catalog.props[object.kind];
    x = Math.max(Math.ceil(size.width / 64), Math.min(level.width - Math.ceil(size.width / 64), x));
    y = Math.max(Math.ceil(size.height / 32), Math.min(level.height, y));
  }
  object.x = x; object.y = y; scheduleRender();
}
function paintLine(from, to) {
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y), 1);
  for (let i = 1; i <= steps; i++) place({ x: Math.round(from.x + (to.x - from.x) * i / steps), y: Math.round(from.y + (to.y - from.y) * i / steps) });
}
canvas.addEventListener('pointerdown', event => {
  if (!ready || busy || event.button === 2) return;
  event.preventDefault(); canvas.setPointerCapture(event.pointerId); viewport.focus({ preventScroll: true });
  const point = mapPoint(event), pan = tool === 'pan' || spaceHeld || event.button === 1;
  pointer = { pan, last: point, clientX: event.clientX, clientY: event.clientY, start: point };
  if (pan) return;
  beginChange();
  if (tool === 'select') {
    const object = hitTest(point); selection = object ? { type: object.type, index: object.index } : null;
    const selected = selectedObject(); if (selected) pointer.anchor = { x: selected.x, y: selected.y };
    scheduleRender();
  } else place(point);
});
canvas.addEventListener('pointermove', event => {
  if (!ready) return;
  const point = mapPoint(event); hover = validCell(point) ? point : null;
  if (hover) $('#coordinates').textContent = `格子 ${point.x}, ${point.y} · ${terrainNames[entry().level.ground[point.y][point.x]] ?? '水岸'} · ${collisionGrid()[point.y][point.x] ? '阻挡' : '可通行'}`;
  if (pointer) {
    if (pointer.pan) { viewport.scrollLeft -= event.clientX - pointer.clientX; viewport.scrollTop -= event.clientY - pointer.clientY; }
    else if (tool === 'select' && pointer.anchor) moveSelection(pointer.anchor.x + point.x - pointer.start.x, pointer.anchor.y + point.y - pointer.start.y);
    else if (tool.startsWith('terrain:') || ['block','unblock','tree','erase'].includes(tool)) paintLine(pointer.last, point);
    pointer.last = point; pointer.clientX = event.clientX; pointer.clientY = event.clientY;
  }
  scheduleRender();
});
function endPointer() { if (pointer && !pointer.pan) finishChange(); pointer = null; scheduleRender(); }
canvas.addEventListener('pointerup', endPointer); canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('lostpointercapture', endPointer);
canvas.addEventListener('pointerleave', () => { hover = null; scheduleRender(); });
canvas.addEventListener('contextmenu', event => event.preventDefault());
viewport.addEventListener('wheel', event => { if (event.ctrlKey) { event.preventDefault(); setZoom(zoom * (event.deltaY > 0 ? .9 : 1.1)); } }, { passive: false });
viewport.addEventListener('scroll', scheduleRender);
$('#overview').onclick = event => {
  const bounds = event.currentTarget.getBoundingClientRect();
  const level = entry().level;
  viewport.scrollLeft = (event.clientX - bounds.left) / bounds.width * level.width * 32 * zoom + 35 - viewport.clientWidth / 2;
  viewport.scrollTop = (event.clientY - bounds.top) / bounds.height * level.height * 32 * zoom + 35 - viewport.clientHeight / 2;
};
for (const [selector, key] of [['#farmer-count','farmerCount'],['#farmwoman-count','farmwomanCount'],['#deployment-row','deploymentMinRow']]) {
  $(selector).required = true;
  $(selector).addEventListener('focus', beginChange);
  $(selector).addEventListener('input', event => {
    if (!Number.isFinite(event.target.valueAsNumber)) { dirty = true; updateStatus('请填写有效数值'); return; }
    entry().level.gameplay[key] = event.target.valueAsNumber - (key === 'deploymentMinRow' ? 1 : 0);
    dirty = true; updateStatus(); scheduleRender();
  });
  $(selector).addEventListener('change', finishChange); $(selector).addEventListener('blur', finishChange);
}
for (const axis of ['x','y']) $('#object-' + axis).addEventListener('change', event => change(() => {
  const object = selectedObject(); if (!object || !Number.isInteger(event.target.valueAsNumber)) return;
  const value = event.target.valueAsNumber + (selection.type === 'soldierSpawns' ? .5 : 0);
  moveSelection(axis === 'x' ? value : object.x, axis === 'y' ? value : object.y);
}));
$('#delete-object').onclick = () => change(() => { if (selection) entry().level[selection.type].splice(selection.index, 1); selection = null; });
$('#undo-button').onclick = () => restore(undo, redo); $('#redo-button').onclick = () => restore(redo, undo);
$('#zoom-in').onclick = () => setZoom(zoom * 1.25); $('#zoom-out').onclick = () => setZoom(zoom / 1.25); $('#fit-button').onclick = fitCanvas;
for (const id of ['#show-grid','#show-collision','#show-deployment']) $(id).onchange = scheduleRender;
window.addEventListener('keydown', event => {
  if (event.target.matches('input,select,textarea')) return;
  if (event.code === 'Space') { event.preventDefault(); spaceHeld = true; }
  if ((event.ctrlKey || event.metaKey) && ['z','y','s'].includes(event.key.toLowerCase())) {
    event.preventDefault();
    if (event.key.toLowerCase() === 's') void save(false);
    else if (event.key.toLowerCase() === 'y' || event.shiftKey) restore(redo, undo);
    else restore(undo, redo);
  }
  if (event.key === 'Delete' && selection) $('#delete-object').click();
});
window.addEventListener('keyup', event => { if (event.code === 'Space') spaceHeld = false; });
window.addEventListener('blur', () => { spaceHeld = false; endPointer(); });
window.addEventListener('beforeunload', event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });
window.addEventListener('resize', scheduleRender);
async function save(test) {
  if (!ready || busy) return;
  const invalid = [...document.querySelectorAll('input')].find(input => !input.disabled && !input.checkValidity());
  if (invalid) { if (invalid.dataset.unitField) setPage('units'); invalid.reportValidity(); return; }
  finishChange(); busy = true; notify(); updateStatus('正在保存与生成地图…');
  const previewWindow = test ? window.open('about:blank', '_blank') : null;
  if (previewWindow) { previewWindow.document.title = '正在打开测试关卡'; previewWindow.document.body.textContent = '正在保存并启动 Cocos 关卡预览…'; }
  try {
    const result = await request('/api/save', { project, revision });
    project = result.project; revision = result.revision; savedSnapshot = snapshot(); dirty = false;
    renderSettings(); renderUnits(); scheduleRender();
    if (test) {
      updateStatus('正在启动 Cocos 预览…');
      const result = await request('/api/preview', { mapId: currentMap });
      if (previewWindow) previewWindow.location.replace(result.url);
      else notify('保存完成，浏览器拦截了测试窗口。请允许此页面打开弹出窗口后重试。');
    } else notify('已保存到游戏。切回 Cocos 等待资源导入后，刷新预览即可查看。', true);
  } catch (error) { previewWindow?.close(); notify(error.message); }
  finally { busy = false; updateStatus(); }
}
$('#save-button').onclick = () => void save(false); $('#preview-button').onclick = () => void save(true);
async function start() {
  try {
    const result = await request('/api/project');
    project = result.project; revision = result.revision; catalog = result.catalog; savedSnapshot = snapshot();
    const urls = ['/assets/tree.png', ...Object.keys(names).map(kind => '/assets/unit/' + kind + '.png'),
      ...Object.keys(catalog.maps).map(id => '/assets/base/' + id + '.png'),
      ...Object.keys(catalog.props).map(kind => '/assets/prop/' + kind + '.png'),
      ...[...catalog.terrain, ...['center','n','ne','e','se','s','sw','w','nw'].map(value => 'water_' + value)].map(kind => '/assets/tile/' + kind + '.png')];
    await Promise.all(urls.map(loadImage));
    buildControls(); ready = true; $('#loading').hidden = true;
    renderUnits(); selectMap(currentMap); setTool('select'); updateStatus();
  } catch (error) { $('#loading').textContent = '编辑器加载失败'; notify(error.message); }
}
void start();
