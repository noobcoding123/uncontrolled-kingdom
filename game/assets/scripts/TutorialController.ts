import {
  _decorator, BlockInputEvents, Camera, Canvas, Color, Component, EventTouch,
  Graphics, JsonAsset, Label, Layers, Mask, Node, Rect, ResolutionPolicy, resources,
  Size, Sprite, SpriteFrame, Texture2D, UIOpacity, UITransform, Vec3, view, isValid, director, sys, assetManager, ImageAsset,
} from 'cc';
import { Simulation, LevelData, Unit, DIRECTIONS, SummonKind, isFriendly } from './core/Simulation';
import { PrologueFlow } from './core/PrologueFlow';
import { PrologueView } from './PrologueView';
import { FarmMapView, FARM_PROP_KINDS, TOWN_PROP_KINDS } from './FarmMapView';
import { BattleFeedback } from './BattleFeedback';
import { CampaignProgress, CAMPAIGN_STORAGE_KEY, LEVELS, LevelId } from './core/CampaignProgress';
import { parseUnitConfig, UnitConfig } from './core/UnitConfig';
import { SummonGesture } from './core/SummonGesture';
import { continuousPlacement, unitAtPoint } from './core/UnitInfo';
import { UnitCodex, UnitInspector } from './UnitPanels';

const { ccclass, property } = _decorator;
const C = { ink: '#18211E', panel: '#273A32', edge: '#51634E', cream: '#F4E8C5', green: '#B7EB80', gold: '#F4CB70' };
interface ActorView {
  node: Node; body: Sprite; alert: Label; health: Graphics; stamina: Graphics; rest: Label;
  alertUntil: number; hitUntil: number;
  attackRemaining: number; attackDuration: number; attackDirection: Unit['direction'];
}

@ccclass('TutorialController')
export class TutorialController extends Component {
  private static requestedLevel: LevelId | null = null;
  private enteredFromMenu = false;
  @property initialLevel = 'tutorial';
  private farmMap: FarmMapView | null = null;
  private root!: Node;
  private board!: Node;
  private actors!: Node;
  private placement!: Graphics;
  private progress!: Label;
  private hint!: Label;
  private inventory!: Label;
  private pauseText!: Label;
  private slotBorder!: Graphics;
  private selectedKind: SummonKind = 'zombie';
  private skeletonInventory: Label | null = null;
  private skeletonBorder: Graphics | null = null;
  private skeletonIcon: Sprite | null = null;
  private bruteInventory: Label | null = null;
  private bruteBorder: Graphics | null = null;
  private bruteIcon: Sprite | null = null;
  private modal: Node | null = null;
  private model: Simulation | null = null;
  private frames = new Map<string, SpriteFrame[]>();
  private actorViews = new Map<number, ActorView>();
  private treeDepths: { node: Node; x: number; y: number; opacity: UIOpacity }[] = [];
  private clock = 0;
  private selected = true;
  private firstAlert = false;
  private firstInfection = false;
  private textures: Texture2D[] = [];
  private guideFlow = new PrologueFlow();
  private prologue!: PrologueView;
  private storyLoads = new Map<string, Promise<SpriteFrame>>();
  private hasWon = false;
  private feedback!: BattleFeedback;
  private victoryDelay = -1;
  private campaign = new CampaignProgress();
  private unitConfig!: UnitConfig;
  private inspector!: UnitInspector;
  private codex: UnitCodex | null = null;
  private gesture = new SummonGesture();
  private summonReticle!: Graphics;
  private mapInput: { x: number; y: number; cameraX: number; cameraY: number; inspectId: number | null } | null = null;
  private cancelOnBlur = (): void => this.cancelMapInput();
  private get levelId(): LevelId { return this.initialLevel === 'town' ? 2 : this.initialLevel === 'farm' ? 1 : 0; }

  onLoad(): void {
    this.enteredFromMenu = TutorialController.requestedLevel !== null;
    if (sys.isBrowser) {
      const editorLevel = new URLSearchParams(window.location.search).get('editorLevel');
      if (editorLevel === 'farm' || editorLevel === 'tutorial' || editorLevel === 'town') {
        this.initialLevel = editorLevel; this.enteredFromMenu = true;
      }
    }
    TutorialController.requestedLevel = null;
    if (sys.isBrowser) window.addEventListener('blur', this.cancelOnBlur);
    try { this.campaign = new CampaignProgress(sys.localStorage.getItem(CAMPAIGN_STORAGE_KEY)); } catch { /* Storage may be unavailable in preview. */ }
    view.setDesignResolutionSize(720, 1440, ResolutionPolicy.SHOW_ALL);
    view.resizeWithBrowserSize(true);
    this.root = this.node2D('TutorialCanvas', this.node, 720, 1440);
    const canvas = this.root.addComponent(Canvas);
    const cameraNode = this.node2D('UICamera', this.root, 0, 0);
    cameraNode.setPosition(0, 0, 1000);
    const camera = cameraNode.addComponent(Camera);
    camera.projection = Camera.ProjectionType.ORTHO;
    camera.orthoHeight = 720; camera.near = 1; camera.far = 2000;
    camera.visibility = Layers.Enum.UI_2D;
    camera.clearFlags = Camera.ClearFlag.SOLID_COLOR;
    camera.clearColor = Color.fromHEX(new Color(), C.ink);
    canvas.cameraComponent = camera;
    this.panel(this.root, 'Background', 0, 0, 720, 1440, C.ink);
    const loading = this.label(this.root, '正在布置湖畔村落…', 0, 0, 620, 80, 30);
    this.loadGame().then(() => { if (isValid(loading.node)) loading.node.destroy(); })
      .catch((error: unknown) => {
        console.error(error);
        if (isValid(loading.node)) { loading.string = '资源加载失败\n请查看 Cocos 控制台后重新运行'; loading.color = new Color(255, 130, 110); }
      });
  }
  private async loadGame(): Promise<void> {
    const farm = this.initialLevel !== 'tutorial', town = this.initialLevel === 'town';
    const editorMode = sys.isBrowser && new URLSearchParams(window.location.search).has('editorLevel');
    const editorMap = town ? 'town' : farm ? 'farm' : 'tutorial';
    let edited: { level: LevelData; unitConfig: UnitConfig; revision: string } | null = null;
    if (editorMode) {
      const response = await fetch(`http://127.0.0.1:7460/api/playtest/${editorMap}`);
      if (!response.ok) throw Error('编辑器测试数据读取失败，请保持本地编辑器运行');
      edited = await response.json();
    }
    const paths = ['map/ground', 'map/tree', 'story/prologue-v2/hope-goddess', 'story/prologue-v2/kingdom-soldier', 'story/prologue-v2/01-exile',
      ...(farm ? [`map/${editorMap}/ground`, `map/${editorMap}/minimap`, ...(town ? TOWN_PROP_KINDS : FARM_PROP_KINDS).map(kind => `map/${editorMap}/` + kind)] : []),
      ...['farmer','farmwoman','zombie','skeleton','brute','soldier'].flatMap(kind =>
        ['idle','walk','run', ...(['zombie','skeleton','brute','soldier'].includes(kind) ? ['attack'] : [])]
          .map(action => `characters/${kind}/${action}`))];
    const [level, textures, unitConfig] = await Promise.all([
      edited ? Promise.resolve(edited.level) : new Promise<LevelData>((resolve, reject) => resources.load(town ? 'data/breezewind-town' : farm ? 'data/breezewind-farm' : 'data/meadow-lake', JsonAsset,
        (error, asset) => error ? reject(error) : resolve(asset.json as LevelData))),
      Promise.all(paths.map(path => new Promise<Texture2D>((resolve, reject) => {
        if (edited && ['map/ground', `map/${editorMap}/ground`, `map/${editorMap}/minimap`].includes(path)) {
          const image = path.endsWith('minimap') ? 'minimap' : 'ground';
          assetManager.loadRemote<ImageAsset>(`http://127.0.0.1:7460/assets/playtest/${editorMap}/${image}.png?v=${edited.revision}`, { ext: '.png' },
            (error, asset) => { if (error) reject(error); else { const texture = new Texture2D(); texture.image = asset; resolve(texture); } });
        } else resources.load(path + '/texture', Texture2D, (error, asset) => error ? reject(error) : resolve(asset));
      }))),
      edited ? Promise.resolve(parseUnitConfig(edited.unitConfig)) : new Promise<UnitConfig>((resolve, reject) => resources.load('data/unit-stats', JsonAsset,
        (error, asset) => { if (error) reject(error); else { try { resolve(parseUnitConfig(asset.json)); } catch (failure) { reject(failure); } } })),
    ]);
    if (!isValid(this.node)) return;
    textures.forEach((texture, index) => {
      texture.addRef();
      const filter = paths[index].startsWith('story/') ? Texture2D.Filter.LINEAR : Texture2D.Filter.NEAREST;
      texture.setFilters(filter, filter);
      this.textures.push(texture);
      const path = paths[index], character = path.startsWith('characters/');
      const width = character ? 64 : texture.width, height = character ? 64 : texture.height;
      const columns = texture.width / width, rows = texture.height / height;
      if (character && (rows !== DIRECTIONS.length || columns !== (path.endsWith('/idle') ? 3 : 8))) {
        throw new Error(`八方向角色图集尺寸不符：${path} (${texture.width}×${texture.height})`);
      }
      for (let row = 0; row < rows; row++) this.frames.set(character ? path + '/' + row : path,
        Array.from({ length: columns }, (_, column) => {
          const frame = new SpriteFrame(); frame.texture = texture;
          frame.rect = new Rect(column * width, row * height, width, height);
          frame.originalSize = new Size(width, height); frame.packable = false;
          return frame;
        }));
    });
    this.model = new Simulation(level, { seed: this.newRoundSeed(), unitStats: unitConfig.units,
      ...(town ? { farmerCount: 40, farmwomanCount: 40, deploymentMinRow: 68, initialZombies: 2, initialSkeletons: 4, initialBrutes: 1 } : farm ? { farmerCount: 10, farmwomanCount: 10, deploymentMinRow: 48, initialZombies: 3, initialSkeletons: 3 } : {}),
      ...level.gameplay, soldierCount: level.soldierSpawns?.length ?? 0, soldierPositions: level.soldierSpawns });
    this.guideFlow = new PrologueFlow(town ? 'town' : farm ? 'farm' : 'tutorial', unitConfig.units.skeleton, unitConfig.units.brute);
    this.unitConfig = unitConfig;
    this.model.units.forEach(unit => this.campaign.unlockUnit(unit.kind)); this.saveCampaign();
    this.buildUI(); this.syncActors(); this.refreshHUD();
    if (farm) { this.model.paused = this.guideFlow.hasDialogue; return; }
    if (this.campaign.isComplete(0) && !this.enteredFromMenu) { this.showLevelSelect(); return; }
    this.model.paused = true;
    this.prologue.showComic([0], '前往湖畔村落 →', () => {
      this.model!.paused = this.guideFlow.hasDialogue; this.prologue.refresh(); this.refreshHUD();
    });
  }
  private node2D(name: string, parent: Node, width: number, height: number, x = 0, y = 0): Node {
    const node = new Node(name); node.layer = Layers.Enum.UI_2D;
    parent.addChild(node); node.setPosition(x, y); node.addComponent(UITransform).setContentSize(width, height);
    return node;
  }
  private panel(parent: Node, name: string, x: number, y: number, width: number, height: number, color: string): Graphics {
    const g = this.node2D(name, parent, width, height, x, y).addComponent(Graphics);
    g.fillColor = Color.fromHEX(new Color(), color); g.rect(-width / 2, -height / 2, width, height); g.fill(); return g;
  }
  private label(parent: Node, text: string, x: number, y: number, width: number, height: number, fontSize: number, color = C.cream): Label {
    const label = this.node2D('Text', parent, width, height, x, y).addComponent(Label);
    label.string = text; label.fontSize = fontSize; label.lineHeight = fontSize + 8;
    label.horizontalAlign = Label.HorizontalAlign.CENTER; label.verticalAlign = Label.VerticalAlign.CENTER;
    label.overflow = Label.Overflow.SHRINK; label.color = Color.fromHEX(new Color(), color); return label;
  }
  private sprite(parent: Node, name: string, frame: SpriteFrame, width: number, height: number, x = 0, y = 0): Sprite {
    const node = this.node2D(name, parent, width, height, x, y), sprite = node.addComponent(Sprite);
    sprite.sizeMode = Sprite.SizeMode.CUSTOM; sprite.spriteFrame = frame; return sprite;
  }
  private button(parent: Node, text: string, x: number, y: number, width: number, height: number, action: () => void): Label {
    const panel = this.panel(parent, 'Button', x, y, width, height, C.panel);
    const label = this.label(panel.node, text, 0, 0, width - 12, height, 24);
    panel.node.on(Node.EventType.TOUCH_END, (event: EventTouch) => { event.propagationStopped = true; action(); });
    return label;
  }
  private buildUI(): void {
    const model = this.model!;
    const farm = this.initialLevel !== 'tutorial', town = this.initialLevel === 'town';
    this.label(this.root, '失 控 王 国', -140, farm ? 690 : 650, 360, farm ? 44 : 56, farm ? 32 : 36);
    this.label(this.root, town ? '第一章 · 第二节\n微风小镇' : farm ? '第一章 · 第一节\n微风小镇外农场' : '序章 · 湖畔村落', -140, farm ? 632 : 604, 360, farm ? 64 : 42, 24, C.green);
    this.pauseText = this.button(this.root, '暂停', 268, 667, 104, 52, () => this.togglePause());
    this.progress = this.label(this.root, '', -4, 544, 640, 36, 24);
    if (farm) {
      this.farmMap = new FarmMapView(this.root, model.level, this.frames, model.rules.deploymentMinRow, () => this.cancelMapInput(), town ? 'town' : 'farm');
      this.board = this.farmMap.board; this.actors = this.farmMap.actors; this.placement = this.farmMap.placement;
      this.treeDepths.push(...this.farmMap.treeDepths);
      this.pauseText.node.parent!.setPosition(-258, 571);
      this.progress.node.setPosition(-86, 532); this.progress.node.getComponent(UITransform)!.setContentSize(460, 24);
    } else {
    this.board = this.node2D('Map', this.root, 640, 960, 0, 40);
    this.board.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
    this.sprite(this.board, 'Ground', this.frames.get('map/ground')![0], 640, 960);
    this.placement = this.node2D('PlacementArea', this.board, 640, 960).addComponent(Graphics);
    this.placement.fillColor = new Color(130, 235, 100, 34);
    this.placement.strokeColor = new Color(185, 241, 132, 135); this.placement.lineWidth = 1;
    for (let y = model.rules.deploymentMinRow; y < model.level.height; y++) for (let x = 0; x < model.level.width; x++) {
      if (model.level.blocked[y][x]) continue;
      this.placement.rect(x * 32 - 320, 480 - (y + 1) * 32, 32, 32); this.placement.fill();
      this.placement.rect(x * 32 - 320, 480 - (y + 1) * 32, 32, 32); this.placement.stroke();
    }
    this.actors = this.node2D('Actors', this.board, 640, 960);
    model.level.trees.forEach(tree => {
      const treeFrame = this.frames.get('map/tree')![0];
      const sprite = this.sprite(this.actors, 'Tree', treeFrame, treeFrame.rect.width, treeFrame.rect.height,
        (tree.x + 0.5) * 32 - 320, 480 - (tree.y + 1) * 32);
      sprite.node.getComponent(UITransform)!.setAnchorPoint(0.5, 0);
      this.treeDepths.push({ node: sprite.node, x: tree.x + 0.5, y: tree.y + 0.65, opacity: sprite.node.addComponent(UIOpacity) });
    });
    }
    this.feedback = new BattleFeedback(this.farmMap?.world ?? this.board,
      kind => this.frames.get(`characters/${kind}/idle/2`)![0]);
    this.summonReticle = this.node2D('SummonReticle', this.feedback.effectsLayer, 80, 80).addComponent(Graphics);
    this.summonReticle.node.active = false;
    this.board.on(Node.EventType.TOUCH_START, this.beginMapInput, this);
    this.board.on(Node.EventType.TOUCH_MOVE, this.moveMapInput, this);
    this.board.on(Node.EventType.TOUCH_END, this.endMapInput, this);
    this.board.on(Node.EventType.TOUCH_CANCEL, this.cancelMapInput, this);
    this.panel(this.root, 'Hotbar', 0, -607, 604, 128, '#101815');
    for (let i = 0; i < 5; i++) {
      const x = (i - 2) * 116;
      const slot = this.panel(this.root, 'Slot' + i, x, -607, 104, 104, C.panel);
      // Separate child keeps the fill and outline independently adjustable.
      const outline = this.node2D('Outline', slot.node, 104, 104).addComponent(Graphics);
      outline.strokeColor = Color.fromHEX(new Color(), C.edge); outline.lineWidth = 4;
      outline.rect(-50, -50, 100, 100); outline.stroke();
      if (i === 0 || (farm && i === 1) || (town && i === 2)) {
        const kind: SummonKind = i === 0 ? 'zombie' : i === 1 ? 'skeleton' : 'brute';
        const icon = this.sprite(slot.node, kind === 'zombie' ? 'ZombieIcon' : kind === 'brute' ? 'BruteIcon' : 'SkeletonIcon', this.frames.get(`characters/${kind}/idle/2`)![0], 80, 80, 0, 4);
        const inventory = this.label(slot.node, String(model.stock(kind)), 32, -32, 32, 32, 26);
        if (kind === 'zombie') { this.slotBorder = outline; this.inventory = inventory; }
        else if (kind === 'skeleton') { this.skeletonBorder = outline; this.skeletonInventory = inventory; this.skeletonIcon = icon; }
        else { this.bruteBorder = outline; this.bruteInventory = inventory; this.bruteIcon = icon; }
        slot.node.on(Node.EventType.TOUCH_END, () => {
          if (this.prologue.busy || this.model!.paused || this.guideFlow.hasDialogue) return;
          if (kind === 'skeleton' && !this.guideFlow.skeletonUnlocked) return;
          if (kind === 'brute' && !this.guideFlow.bruteUnlocked) return;
          this.cancelMapInput(); this.inspector.close();
          this.guideFlow.selectSummon(kind); this.selected = true; this.selectedKind = kind;
          this.prologue.refresh(); this.refreshHUD();
        });
      } else this.label(slot.node, '—', 0, 0, 80, 80, 26, C.edge);
    }
    this.label(this.root, '僵尸', -232, -688, 104, 32, 22, C.green);
    if (farm) this.label(this.root, '骷髅兵', -116, -688, 104, 32, 22, C.green);
    if (town) this.label(this.root, '大块头', 0, -688, 104, 32, 22, C.green);
    this.label(this.root, farm ? `清除 ${model.totalHumans} 名敌方` : `感染全部 ${model.totalHumans} 名村民`, town ? 180 : farm ? 130 : 58, -688, town ? 240 : farm ? 360 : 430, 32, farm ? 20 : 22);
    this.selected = false;
    this.prologue = new PrologueView(this.root, this.guideFlow,
      this.frames.get('story/prologue-v2/hope-goddess')![0], id => this.loadStoryFrame(id), () => this.advanceGuide(),
      this.frames.get('story/prologue-v2/kingdom-soldier')![0]);
    this.hint = this.prologue.hint;
    this.inspector = new UnitInspector(this.root, this.feedback.effectsLayer, this.frames);
  }
  private advanceGuide(): void {
    if (this.prologue.busy || !this.guideFlow.hasDialogue) return;
    this.guideFlow.advance(); this.model!.paused = this.guideFlow.hasDialogue;
    if (this.guideFlow.skeletonUnlocked) { this.campaign.unlockUnit('skeleton'); this.saveCampaign(); }
    if (this.guideFlow.bruteUnlocked) { this.campaign.unlockUnit('brute'); this.saveCampaign(); }
    this.prologue.refresh(); this.refreshHUD();
  }
  private loadStoryFrame(id: string): Promise<SpriteFrame> {
    const path = 'story/prologue-v2/' + id;
    const cached = this.frames.get(path)?.[0]; if (cached) return Promise.resolve(cached);
    const pending = this.storyLoads.get(path); if (pending) return pending;
    const promise = new Promise<SpriteFrame>((resolve, reject) => {
      resources.load(path + '/texture', Texture2D, (error, texture) => {
        if (error) { this.storyLoads.delete(path); reject(error); return; }
        if (!isValid(this.node, true)) { reject(new Error('Scene closed')); return; }
        texture.addRef(); texture.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
        this.textures.push(texture);
        const frame = new SpriteFrame(); frame.texture = texture;
        frame.rect = new Rect(0, 0, texture.width, texture.height);
        frame.originalSize = new Size(texture.width, texture.height); frame.packable = false;
        this.frames.set(path, [frame]); resolve(frame);
      });
    });
    this.storyLoads.set(path, promise); return promise;
  }
  private mapCoordinates(event: EventTouch): { x: number; y: number; screenX: number; screenY: number } {
    // This canvas is centred at world origin. UI coordinates assume a different
    // origin; use the rendering camera so letterboxing and phone DPR stay correct.
    const p = event.getLocation();
    const camera = this.root.getComponent(Canvas)!.cameraComponent!;
    const world = camera.screenToWorld(new Vec3(p.x, p.y, 0));
    const local = (this.farmMap?.world ?? this.board).getComponent(UITransform)!.convertToNodeSpaceAR(world);
    const screen = this.board.getComponent(UITransform)!.convertToNodeSpaceAR(world);
    return { x: (local.x + 320) / 32, y: (480 - local.y) / 32, screenX: screen.x, screenY: screen.y };
  }
  private beginMapInput(event: EventTouch): void {
    if (!this.model || this.model.paused || this.model.finished || this.modal || this.prologue.busy) return;
    const p = this.mapCoordinates(event), unit = unitAtPoint(this.model.units, p);
    const pointer = event.getID(); if (pointer === null) return;
    if (!this.gesture.begin(pointer, p.screenX, p.screenY,
      !unit && this.selected && this.guideFlow.canDeploy && this.model.stock(this.selectedKind) > 0)) return;
    this.mapInput = { x: p.x, y: p.y, cameraX: this.farmMap?.viewport.x ?? 0, cameraY: this.farmMap?.viewport.y ?? 0, inspectId: unit?.id ?? null };
    if (!unit) this.inspector.close();
  }
  private moveMapInput(event: EventTouch): void {
    if (!this.mapInput) return;
    const p = this.mapCoordinates(event);
    const pointer = event.getID(); if (pointer === null || !this.gesture.move(pointer, p.screenX, p.screenY)) return;
    this.mapInput.x = p.x; this.mapInput.y = p.y;
    if (this.gesture.mode === 'pan') this.farmMap?.panTo(this.mapInput.cameraX - this.gesture.dx, this.mapInput.cameraY + this.gesture.dy);
  }
  private endMapInput(event: EventTouch): void {
    const pointer = event.getID(); if (pointer === null) return;
    const point = this.mapInput, mode = this.gesture.end(pointer);
    if (mode === 'idle') return;
    this.cancelMapInput();
    if (mode !== 'pending' || !point || this.model!.paused || this.modal) return;
    if (point.inspectId !== null) {
      const target = this.model!.units.find(u => u.id === point.inspectId);
      if (target) this.inspector.select(target);
      return; // A unit dying before release must never turn inspection into a summon.
    }
    const unit = unitAtPoint(this.model!.units, point);
    if (unit) { this.inspector.select(unit); return; }
    this.deployAt(point.x, point.y);
  }
  private cancelMapInput(): void {
    const active = this.gesture.mode === 'continuous';
    this.gesture.cancel(); this.mapInput = null;
    if (this.summonReticle) this.summonReticle.node.active = false;
    if (active && this.prologue) this.prologue.refresh();
  }
  private updateMapInput(dt: number): void {
    if (this.model!.paused || this.model!.finished || this.modal || this.prologue.busy) { this.cancelMapInput(); return; }
    if (!this.mapInput) return;
    const count = this.gesture.advance(dt);
    for (let i = 0; i < count && this.mapInput; i++) {
      const point = continuousPlacement(this.model!, this.mapInput, this.selectedKind);
      if (point) this.deployAt(point.x, point.y);
      if (this.model!.stock(this.selectedKind) <= 0) { this.cancelMapInput(); return; }
    }
    const g = this.summonReticle, p = this.mapInput;
    const legal = !!p && !!continuousPlacement(this.model!, p, this.selectedKind);
    if (this.gesture.mode === 'continuous') this.hint.string = legal ? '连续召唤中 · 松手停止\n可缓慢移动手指，选择附近的绿色空地。' : '此处无法召唤 · 移向绿色空地\n松手停止，不会消耗召唤次数。';
    g.node.active = !!p && p.inspectId === null && this.selected && ['pending', 'continuous'].includes(this.gesture.mode);
    if (g.node.active && p) {
      g.node.setPosition(p.x * 32 - 320, 480 - p.y * 32); g.clear();
      g.strokeColor = Color.fromHEX(new Color(), !legal ? '#DD9A77' : this.gesture.mode === 'continuous' ? C.green : C.gold); g.lineWidth = 3;
      g.arc(0, 0, 21, Math.PI / 2, Math.PI / 2 + Math.PI * 2 * Math.min(1, this.gesture.elapsed / SummonGesture.holdSeconds), false); g.stroke();
    }
  }
  private deployAt(x: number, y: number): void {
    if (!this.model || this.prologue.busy || this.model.paused || this.model.finished || this.modal) return;
    if (!this.selected || !this.guideFlow.canDeploy) {
      this.hint.string = this.farmMap ? '先点击下方兵种头像，\n选中后再点击绿色空地。' : '先点击下方发光的僵尸头像，\n选中后再点击绿色空地。'; return;
    }
    const result = this.model.deploy(x, y, this.selectedKind);
    if (result.ok) { this.guideFlow.deployed(this.model.remainingSummons); this.prologue.refresh(); }
    else this.hint.string = result.reason! + '\n请选地图下方的绿色空地。';
    this.syncActors(); this.refreshHUD();
  }
  private createActor(unit: Unit): ActorView {
    const node = this.node2D('Unit-' + unit.id, this.actors, 64, 64);
    const shadow = this.node2D('Shadow', node, 28, 10, 0, -1).addComponent(Graphics);
    shadow.fillColor = new Color(18, 28, 22, 75); shadow.ellipse(0, 0, 12, 4); shadow.fill();
    const body = this.sprite(node, 'Body', this.bodyFrames(unit)[0], 64, 64);
    body.node.getComponent(UITransform)!.setAnchorPoint(0.5, 0);
    const health = this.node2D('Health', node, 40, 6, 0, unit.kind === 'brute' ? 67 : 48).addComponent(Graphics);
    const stamina = this.node2D('Stamina', node, 40, 6, 0, 59).addComponent(Graphics);
    const rest = this.label(node, '喘息', 0, 84, 64, 24, 16, C.gold); rest.node.active = false;
    const alert = this.label(node, '!', 0, 54, 40, 46, 36, C.gold);
    alert.isBold = true; alert.node.active = false;
    return { node, body, alert, health, stamina, rest, alertUntil: -1, hitUntil: -1,
      attackRemaining: 0, attackDuration: 0, attackDirection: unit.direction };
  }
  private bodyFrames(unit: Unit, action = unit.state === 'run' ? 'run' : unit.state === 'walk' ? 'walk' : 'idle',
    direction: number = unit.direction): SpriteFrame[] {
    return this.frames.get(`characters/${unit.kind}/${action}/${direction}`)!;
  }
  private syncActors(): void {
    const model = this.model!;
    const liveIds = new Set(model.units.map(unit => unit.id));
    for (const [id, actor] of this.actorViews) if (!liveIds.has(id)) {
      actor.node.destroy(); this.actorViews.delete(id);
    }
    const depths: { node: Node; y: number }[] = [...this.treeDepths];
    for (const tree of this.treeDepths) tree.opacity.opacity = model.units.some(unit =>
      Math.abs(unit.x - tree.x) < 1.5 && unit.y < tree.y && unit.y > tree.y - 2.6) ? 155 : 255;
    for (const unit of model.units) {
      let actor = this.actorViews.get(unit.id);
      if (!actor) { actor = this.createActor(unit); this.actorViews.set(unit.id, actor); }
      actor.node.setPosition(unit.x * 32 - 320, 480 - unit.y * 32);
      const recovering = actor.attackRemaining > 0;
      const attacking = unit.attackDamage > 0 && (unit.state === 'attacking' || recovering);
      const action = attacking ? 'attack' : unit.state === 'run' ? 'run' : unit.state === 'walk' ? 'walk' : 'idle';
      const direction = recovering ? actor.attackDirection : unit.direction;
      const frames = this.bodyFrames(unit, action, direction);
      const fps = unit.state === 'run' ? 18 : unit.state === 'walk' ? 10.5 : 4;
      // Contact waits for the existing damage interval. Hit events start frame 4,
      // including lethal hits whose target has already left the combat state.
      const attackFrame = recovering ? 4 + Math.min(3, Math.floor((1 - actor.attackRemaining / actor.attackDuration) * 4)) :
        Math.min(3, Math.floor(unit.attackElapsed / unit.attackInterval * 4));
      actor.body.spriteFrame = frames[attacking ? attackFrame : Math.floor(this.clock * fps + unit.id) % frames.length];
      actor.body.node.getComponent(UITransform)!.setContentSize(64, 64);
      actor.body.color = this.clock < actor.hitUntil ? new Color(255, 155, 130) : Color.WHITE;
      const lunge = recovering ? 3 * actor.attackRemaining / actor.attackDuration : 0;
      const dx = [0, -1, 0, 1, -0.7, 0.7, -0.7, 0.7][direction];
      const dy = [1, 0, -1, 0, 0.7, 0.7, -0.7, -0.7][direction];
      actor.body.node.setPosition(dx * lunge, dy * lunge);
      actor.alert.node.active = this.clock < actor.alertUntil && !isFriendly(unit);
      actor.alert.node.setPosition(0, 50 + Math.max(0, 0.8 - (actor.alertUntil - this.clock)) * 16);
      actor.health.clear();
      if (unit.kind === 'soldier' || unit.kind === 'brute' || unit.state === 'captured' || unit.hp < unit.maxHp) {
        actor.health.fillColor = new Color(24, 33, 30); actor.health.rect(-19, -1, 38, 7); actor.health.fill();
        actor.health.fillColor = unit.kind === 'soldier' ? new Color(239, 85, 77) : isFriendly(unit) ? new Color(183, 235, 128) : new Color(243, 164, 103);
        actor.health.rect(-18, 0, 36 * Math.max(0, unit.hp / unit.maxHp), 5); actor.health.fill();
      }
      actor.stamina.clear(); actor.rest.node.active = unit.state === 'recovering';
      if (unit.maxStamina > 0) {
        actor.stamina.fillColor = new Color(24, 33, 30); actor.stamina.rect(-19, -1, 38, 7); actor.stamina.fill();
        const resting = unit.staminaCooldown > 0;
        const ratio = resting ? 1 - unit.staminaCooldown / model.rules.bruteRecoveryTime : unit.stamina / unit.maxStamina;
        actor.stamina.fillColor = resting ? new Color(238, 189, 104) : new Color(103, 209, 218);
        actor.stamina.rect(-18, 0, 36 * Math.max(0, Math.min(1, ratio)), 5); actor.stamina.fill();
      }
      depths.push({ node: actor.node, y: unit.y });
    }
    depths.sort((a, b) => a.y - b.y).forEach((item, index) => item.node.setSiblingIndex(index));
    this.farmMap?.sync(model.units);
    this.feedback.syncRemains(model.remains);
    this.inspector?.update(model.units);
  }
  update(dt: number): void {
    if (!this.model) return;
    this.codex?.update(Math.min(dt, .1)); this.updateMapInput(Math.min(dt, .25));
    // Readability is measured in real seconds, including the last hit after simulation stops.
    const feedbackDt = this.model.paused ? 0 : Math.min(dt, .25);
    this.feedback.update(feedbackDt);
    for (const actor of this.actorViews.values()) {
      actor.attackRemaining = Math.max(0, actor.attackRemaining - feedbackDt);
    }
    if (this.victoryDelay >= 0) {
      this.victoryDelay -= feedbackDt;
      if (this.victoryDelay <= 0) {
        this.victoryDelay = -1;
        if (this.model.phase === 'lost') this.showDefeat();
        else if (this.farmMap) this.showVictory();
        else this.prologue.showComic([3], '前往选关界面 →', () => this.showLevelSelect());
      }
    }
    if (!this.model.paused && !this.model.finished) {
      this.clock += Math.min(dt, 0.25);
    }
    this.model.advance(dt);
    for (const event of this.model.drainEvents()) {
      if (event.type === 'hit') {
        this.feedback.hit(event);
        const victim = this.actorViews.get(event.id);
        if (victim) {
          victim.hitUntil = this.clock + 0.12;
        }
        const source = this.model.units.find(unit => unit.id === event.sourceId);
        if (source) {
          let attacker = this.actorViews.get(source.id);
          if (!attacker) { attacker = this.createActor(source); this.actorViews.set(source.id, attacker); }
          attacker.attackDuration = Math.min(.16, source.attackInterval * .35);
          attacker.attackRemaining = attacker.attackDuration;
          attacker.attackDirection = event.direction;
        }
      } else if (event.type === 'alert') {
        const actor = this.actorViews.get(event.id); if (actor) actor.alertUntil = this.clock + 0.8;
        if (!this.firstAlert) { this.firstAlert = true; this.guideFlow.alerted(); this.prologue.refresh(); }
      } else if (event.type === 'converted') {
        const actor = this.actorViews.get(event.id);
        if (actor) actor.hitUntil = -1;
        this.feedback.conversion(event.x, event.y);
        if (!this.firstInfection) { this.firstInfection = true; this.guideFlow.converted(); this.prologue.refresh(); }
      } else if (event.type === 'died') {
        if (!event.friendly) { this.guideFlow.killed(); this.prologue.refresh(); }
      } else if (event.type === 'lost') {
        this.victoryDelay = .9;
      } else if (event.type === 'won') {
        this.hasWon = true; this.guideFlow.won(); this.prologue.refresh();
        this.campaign.complete(this.levelId);
        this.saveCampaign();
        this.victoryDelay = .9;
      }
    }
    this.syncActors(); this.refreshHUD();
  }
  private refreshHUD(): void {
    if (!this.model) return;
    const deaths = this.model.deadHumans ? `   死亡 ${this.model.deadHumans}` : '';
    this.progress.string = this.farmMap ? `混乱 ${this.model.converted + this.model.deadHumans}/${this.model.totalHumans}  敌军 ${this.model.soldierCount}  我方 ${this.model.friendlyCount}` :
      `感染 ${this.model.converted} / ${this.model.totalHumans}     村民 ${this.model.humanCount}     僵尸 ${this.model.zombieCount}${deaths}`;
    this.inventory.string = String(this.model.remainingZombies);
    this.inventory.color = Color.fromHEX(new Color(), this.model.remainingZombies ? C.cream : C.edge);
    this.placement.node.active = this.selected && this.model.stock(this.selectedKind) > 0 && !this.model.finished && !this.guideFlow.hasDialogue;
    this.slotBorder.clear(); this.slotBorder.lineWidth = 4;
    this.slotBorder.strokeColor = Color.fromHEX(new Color(), this.guideFlow.stage === 'select' && this.guideFlow.highlightSummon === 'zombie' ? C.gold : this.selected && this.selectedKind === 'zombie' && this.model.remainingZombies ? C.green : C.edge);
    this.slotBorder.rect(-50, -50, 100, 100); this.slotBorder.stroke();
    if (this.skeletonInventory && this.skeletonBorder && this.skeletonIcon) {
      const unlocked = this.guideFlow.skeletonUnlocked;
      this.skeletonInventory.string = unlocked ? String(this.model.remainingSkeletons) : '锁';
      this.skeletonInventory.color = Color.fromHEX(new Color(), unlocked && this.model.remainingSkeletons ? C.cream : C.edge);
      this.skeletonIcon.color = unlocked ? Color.WHITE : new Color(90, 100, 90);
      const g = this.skeletonBorder; g.clear(); g.lineWidth = 4;
      g.strokeColor = Color.fromHEX(new Color(), unlocked && this.guideFlow.stage === 'select' ? C.gold : unlocked && this.selected && this.selectedKind === 'skeleton' && this.model.remainingSkeletons ? C.green : C.edge);
      g.rect(-50, -50, 100, 100); g.stroke();
    }
    if (this.bruteInventory && this.bruteBorder && this.bruteIcon) {
      const unlocked = this.guideFlow.bruteUnlocked;
      this.bruteInventory.string = unlocked ? String(this.model.remainingBrutes) : '锁';
      this.bruteInventory.color = Color.fromHEX(new Color(), unlocked && this.model.remainingBrutes ? C.cream : C.edge);
      this.bruteIcon.color = unlocked ? Color.WHITE : new Color(90, 100, 90);
      const g = this.bruteBorder; g.clear(); g.lineWidth = 4;
      g.strokeColor = Color.fromHEX(new Color(), unlocked && this.guideFlow.stage === 'select' ? C.gold : unlocked && this.selected && this.selectedKind === 'brute' && this.model.remainingBrutes ? C.green : C.edge);
      g.rect(-50, -50, 100, 100); g.stroke();
    }
    this.pauseText.string = this.guideFlow.hasDialogue ? (this.farmMap ? '提示中' : '约定中') : this.model.paused ? '继续' : '暂停';

  }
  private togglePause(): void {
    if (!this.model || this.model.finished || this.prologue.busy || this.guideFlow.hasDialogue) return;
    this.model.togglePause();
    if (this.model.paused) {
      this.modal = this.panel(this.root, 'Paused', 0, 0, 720, 1440, '#16251F').node;
      this.modal.addComponent(BlockInputEvents);
      this.label(this.modal, '已暂停', 0, 100, 500, 80, 42);
      this.button(this.modal, '继续游戏', 0, -20, 320, 80, () => this.togglePause());
      this.button(this.modal, '重新开始', 0, -130, 320, 80, () => this.restart());
      this.button(this.modal, '素材署名', 0, -240, 320, 80, () => this.showCredits());
      this.button(this.modal, '回看序章漫画', 0, -350, 320, 80, () => {
        this.modal?.destroy(); this.modal = null;
        this.prologue.showComic(this.hasWon ? [0, 1, 2, 3] : [0, 1, 2], '返回暂停菜单', () => {
          this.model!.paused = false; this.togglePause();
        });
      });
      this.button(this.modal, '选择关卡', 0, -460, 380, 80, () => this.showLevelSelect());
    } else { this.modal?.destroy(); this.modal = null; }
    this.refreshHUD();
  }
  private showVictory(): void {
    this.modal = this.panel(this.root, 'Victory', 0, 0, 720, 1440, C.ink).node;
    this.modal.addComponent(BlockInputEvents);
    this.label(this.modal, this.levelId === 2 ? '第一章第二节 · 小镇陷入混乱' : this.farmMap ? '第一章第一节 · 农场陷入混乱' : '序章完成 · 第一场混乱', 0, 170, 660, 90, 40, C.green);
    const result = this.model!.deadHumans ? `感染 ${this.model!.converted} · 死亡 ${this.model!.deadHumans}` : `${this.model!.converted} / ${this.model!.totalHumans}`;
    this.label(this.modal, `${result}\n用时 ${Math.ceil(this.model!.elapsed)} 秒`, 0, 45, 500, 120, 30);
    this.button(this.modal, '再试一次', 0, -130, 320, 80, () => this.restart());
    this.button(this.modal, '选择关卡', 0, -250, 420, 80, () => this.showLevelSelect());
  }
  private showDefeat(): void {
    this.modal = this.panel(this.root, 'Defeat', 0, 0, 720, 1440, C.ink).node;
    this.modal.addComponent(BlockInputEvents);
    this.label(this.modal, '部队已被王国士兵击败', 0, 170, 660, 90, 36, '#EF554D');
    this.label(this.modal, `制造混乱 ${this.model!.converted + this.model!.deadHumans} / ${this.model!.totalHumans}\n尝试集结部队，再一起进攻。`, 0, 45, 620, 120, 28);
    this.button(this.modal, '再试一次', 0, -130, 320, 80, () => this.restart());
    this.button(this.modal, '选择关卡', 0, -240, 360, 80, () => this.showLevelSelect());
  }
  private showLevelSelect(): void {
    const menu = this.beginHub('levels');
    this.label(menu, this.hasWon ? `关卡 ${this.levelId} 已完成 · 感染 ${this.model!.converted} · 死亡 ${this.model!.deadHumans}` : '从这里选择你的下一场混乱', 0, 405, 640, 52, 23, C.gold);
    LEVELS.forEach((level, index) => {
      const y = 250 - index * 232, unlocked = this.campaign.canEnter(level.id);
      const card = this.panel(menu, 'LevelCard-' + level.id, 0, y, 628, 210, unlocked ? C.panel : '#202B25').node;
      const border = card.getComponent(Graphics)!; border.strokeColor = Color.fromHEX(new Color(), unlocked ? C.edge : '#364238');
      border.lineWidth = 2; border.rect(-314, -105, 628, 210); border.stroke();
      this.panel(card, 'LevelNumber', -246, 30, 86, 86, unlocked ? '#41553A' : '#2C372F');
      this.label(card, String(level.id), -246, 30, 80, 80, 42, unlocked ? C.gold : C.edge);
      this.label(card, level.title, 28, 62, 410, 44, 27, unlocked ? C.cream : C.edge);
      this.label(card, level.subtitle, 28, 14, 410, 44, 29, unlocked ? C.green : C.edge);
      this.label(card, level.description, 0, -51, 580, 38, 21, unlocked ? '#C6CFB4' : C.edge);
      this.label(card, unlocked ? this.campaign.isComplete(level.id) ? '已通关 · 点击重玩 →' : '已解锁 · 点击进入 →' : `完成关卡 ${level.id - 1} 后解锁`, 0, -86, 570, 32, 21, unlocked ? C.gold : C.edge);
      if (unlocked) card.on(Node.EventType.TOUCH_END, (event: EventTouch) => {
        event.propagationStopped = true; this.enterLevel(level.id);
      });
    });
    this.label(menu, '关卡进度会自动保存在本机', 0, -380, 600, 40, 21, '#9EA58B');
    this.addHubReturn(menu, -500);
  }
  private beginHub(tab: 'levels' | 'codex'): Node {
    this.cancelMapInput(); this.inspector.close(); this.codex = null;
    if (this.modal) { this.modal.active = false; this.modal.destroy(); }
    this.model!.paused = true;
    const menu = this.panel(this.root, tab === 'levels' ? 'LevelSelect' : 'UnitCodex', 0, 0, 720, 1440, C.ink).node;
    this.modal = menu; menu.addComponent(BlockInputEvents);
    this.label(menu, '失 控 王 国', 0, 580, 620, 70, 40, C.green);
    const levels = this.button(menu, '选择关卡', -154, 480, 280, 66, () => this.showLevelSelect());
    const codex = this.button(menu, '单位图鉴', 154, 480, 280, 66, () => this.showUnitCodex());
    (tab === 'levels' ? levels : codex).color = Color.fromHEX(new Color(), C.gold);
    return menu;
  }
  private showUnitCodex(): void {
    const menu = this.beginHub('codex');
    const count = Object.keys(this.unitConfig.units).filter(kind => this.campaign.isUnitUnlocked(kind as Unit['kind'])).length;
    this.label(menu, `已解锁 ${count} / ${Object.keys(this.unitConfig.units).length} · 点击头像查看`, 0, 408, 600, 42, 23, C.gold);
    this.codex = new UnitCodex(menu, this.unitConfig, this.campaign, this.frames);
    this.addHubReturn(menu, -596);
  }
  private addHubReturn(menu: Node, y: number): void {
    if (!this.model!.finished) this.button(menu, '返回当前关卡', 0, y, 360, 76, () => {
      menu.destroy(); this.modal = null; this.codex = null;
      this.model!.paused = this.guideFlow.hasDialogue; this.refreshHUD();
    });
  }
  private saveCampaign(): void {
    try { sys.localStorage.setItem(CAMPAIGN_STORAGE_KEY, this.campaign.serialize()); } catch { /* Retain progress for this session if storage is unavailable. */ }
  }
  private enterLevel(id: LevelId): void {
    if (!this.campaign.canEnter(id)) return;
    const level = LEVELS.find(item => item.id === id)!;
    this.modal?.destroy(); this.modal = this.panel(this.root, 'LoadingLevel', 0, 0, 720, 1440, C.ink).node;
    this.modal.addComponent(BlockInputEvents);
    this.label(this.modal, `正在前往${level.subtitle}…`, 0, 0, 620, 90, 30);
    TutorialController.requestedLevel = id;
    director.loadScene(level.scene, error => {
      if (!error || !isValid(this.node, true)) return;
      TutorialController.requestedLevel = null;
      console.error(error); this.showLevelSelect();
    });
  }
  private showCredits(): void {
    this.modal?.destroy();
    this.modal = this.panel(this.root, 'Credits', 0, 0, 720, 1440, C.ink).node;
    this.modal.addComponent(BlockInputEvents);
    this.label(this.modal, '素材署名 · LPC Revised', 0, 470, 640, 80, 36, C.green);
    this.label(this.modal,
      '角色、服装与动画\nEliza Wyatt (DeathsDarling)\nStephen Challener (Redshrike)\nDurrani · BenCreating · BlueCarrot16\n\n地形、植物与树木\nLanea Zimmerman (Sharm)\nEliza Wyatt · Hyptosis\n许可：OGA-BY 3.0\n来源：github.com/ElizaWy/LPC\n\n农场建筑与作物\nbluecarrot16 · TheraHedwig · Ivan Voirol\nDaniel Eddeland · Joshua Taylor · Jetrel\n来源：opengameart.org（LPC Farm / Crops）\n建筑 CC-BY 4.0；作物 CC-BY-SA 3.0+\n农场组合地图：CC-BY-SA 4.0\n完整署名与修改说明见 LICENSES/farm\n\n本项目：图层组合、地图拼接；\n斜向动画经 AI 辅助补绘、调色与镜像。',
      0, 30, 660, 780, 26);
    this.button(this.modal, '返回暂停菜单', 0, -470, 400, 80, () => {
      this.modal?.destroy(); this.modal = null;
      this.model!.paused = false; this.togglePause();
    });
  }
  private restart(): void {
    this.cancelMapInput(); this.inspector.close(); this.codex = null;
    this.modal?.destroy(); this.modal = null;
    for (const actor of this.actorViews.values()) actor.node.destroy();
    this.actorViews.clear(); this.model!.reset(this.newRoundSeed()); this.clock = 0;
    this.feedback.reset(); this.victoryDelay = -1;
    this.farmMap?.resetView(); this.hasWon = false;
    this.selectedKind = 'zombie';
    this.firstAlert = false; this.firstInfection = false; this.selected = false;
    this.guideFlow.restart(); this.prologue.refresh();
    this.syncActors(); this.refreshHUD();
  }
  onDestroy(): void {
    if (sys.isBrowser) window.removeEventListener('blur', this.cancelOnBlur);
    for (const frames of this.frames.values()) for (const frame of frames) frame.destroy();
    for (const texture of this.textures) texture.decRef();
  }
  private newRoundSeed(): number {
    // The core remains replayable with a known seed; normal play gets a fresh round.
    const seed = Math.floor(Math.random() * 0x100000000) >>> 0;
    return seed === this.model?.rules.seed ? (seed + 1) >>> 0 : seed;
  }
}
