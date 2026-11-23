import {
  _decorator, BlockInputEvents, Camera, Canvas, Color, Component, EventTouch,
  Graphics, JsonAsset, Label, Layers, Mask, Node, Rect, ResolutionPolicy, resources,
  Size, Sprite, SpriteFrame, Texture2D, UIOpacity, UITransform, Vec3, view, isValid, director, sys,
} from 'cc';
import { Simulation, LevelData, Unit, DIRECTIONS, SummonKind, isFriendly } from './core/Simulation';
import { PrologueFlow } from './core/PrologueFlow';
import { PrologueView } from './PrologueView';
import { FarmMapView, FARM_PROP_KINDS } from './FarmMapView';
import { BattleFeedback } from './BattleFeedback';
import { CampaignProgress, CAMPAIGN_STORAGE_KEY, LEVELS, LevelId } from './core/CampaignProgress';

const { ccclass, property } = _decorator;
const C = { ink: '#18211E', panel: '#273A32', edge: '#51634E', cream: '#F4E8C5', green: '#B7EB80', gold: '#F4CB70' };
interface ActorView {
  node: Node; body: Sprite; alert: Label; health: Graphics;
  alertUntil: number; hitUntil: number; attackUntil: number;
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

  onLoad(): void {
    this.enteredFromMenu = TutorialController.requestedLevel !== null;
    TutorialController.requestedLevel = null;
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
    const farm = this.initialLevel === 'farm';
    const paths = ['map/ground', 'map/tree', 'story/prologue-v2/hope-goddess', 'story/prologue-v2/01-exile',
      ...(farm ? ['map/farm/ground', 'map/farm/minimap', ...FARM_PROP_KINDS.map(kind => 'map/farm/' + kind)] : []),
      ...['farmer','farmwoman','zombie', ...(farm ? ['skeleton'] : [])].flatMap(kind => ['idle','walk','run'].map(action => `characters/${kind}/${action}`))];
    const [level, textures] = await Promise.all([
      new Promise<LevelData>((resolve, reject) => resources.load(farm ? 'data/breezewind-farm' : 'data/meadow-lake', JsonAsset,
        (error, asset) => error ? reject(error) : resolve(asset.json as LevelData))),
      Promise.all(paths.map(path => new Promise<Texture2D>((resolve, reject) => resources.load(path + '/texture', Texture2D,
        (error, asset) => error ? reject(error) : resolve(asset))))),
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
    this.model = new Simulation(level, { seed: this.newRoundSeed(),
      ...(farm ? { farmerCount: 10, farmwomanCount: 10, deploymentMinRow: 48, initialZombies: 3, initialSkeletons: 3 } : {}) });
    this.guideFlow = new PrologueFlow(farm ? 'farm' : 'tutorial');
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
    const farm = this.initialLevel === 'farm';
    this.label(this.root, '失 控 王 国', -140, farm ? 690 : 650, 360, farm ? 44 : 56, farm ? 32 : 36);
    this.label(this.root, farm ? '第一章 · 第一节\n微风小镇外农场' : '序章 · 湖畔村落', -140, farm ? 632 : 604, 360, farm ? 64 : 42, 24, C.green);
    this.pauseText = this.button(this.root, '暂停', 258, 644, 112, 64, () => this.togglePause());
    this.progress = this.label(this.root, '', 0, 555, 640, 44, 24);
    if (farm) {
      this.farmMap = new FarmMapView(this.root, model.level, this.frames, model.rules.deploymentMinRow, (x, y) => this.deployAt(x, y));
      this.board = this.farmMap.board; this.actors = this.farmMap.actors; this.placement = this.farmMap.placement;
      this.treeDepths.push(...this.farmMap.treeDepths);
      this.pauseText.node.parent!.setPosition(-258, 571);
      this.root.children.filter(node => node.name.startsWith('Speed-')).forEach((node, i) => node.setPosition(-132 + i * 84, 571));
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
    this.board.on(Node.EventType.TOUCH_END, this.placeAtTouch, this);
    }
    this.feedback = new BattleFeedback(this.farmMap?.world ?? this.board,
      kind => this.frames.get(`characters/${kind}/idle/2`)![0]);
    this.panel(this.root, 'Hotbar', 0, -607, 604, 128, '#101815');
    for (let i = 0; i < 5; i++) {
      const x = (i - 2) * 116;
      const slot = this.panel(this.root, 'Slot' + i, x, -607, 104, 104, C.panel);
      // Separate child keeps the fill and outline independently adjustable.
      const outline = this.node2D('Outline', slot.node, 104, 104).addComponent(Graphics);
      outline.strokeColor = Color.fromHEX(new Color(), C.edge); outline.lineWidth = 4;
      outline.rect(-50, -50, 100, 100); outline.stroke();
      if (i === 0 || (farm && i === 1)) {
        const kind: SummonKind = i === 0 ? 'zombie' : 'skeleton';
        const icon = this.sprite(slot.node, kind === 'zombie' ? 'ZombieIcon' : 'SkeletonIcon', this.frames.get(`characters/${kind}/idle/2`)![0], 80, 80, 0, 4);
        const inventory = this.label(slot.node, String(model.stock(kind)), 32, -32, 32, 32, 26);
        if (kind === 'zombie') { this.slotBorder = outline; this.inventory = inventory; }
        else { this.skeletonBorder = outline; this.skeletonInventory = inventory; this.skeletonIcon = icon; }
        slot.node.on(Node.EventType.TOUCH_END, () => {
          if (this.prologue.busy || this.model!.paused || this.guideFlow.hasDialogue) return;
          if (kind === 'skeleton' && !this.guideFlow.skeletonUnlocked) return;
          this.guideFlow.selectSummon(kind); this.selected = true; this.selectedKind = kind;
          this.prologue.refresh(); this.refreshHUD();
        });
      } else this.label(slot.node, '—', 0, 0, 80, 80, 26, C.edge);
    }
    this.label(this.root, '僵尸', -232, -688, 104, 32, 22, C.green);
    if (farm) this.label(this.root, '骷髅兵', -116, -688, 104, 32, 22, C.green);
    this.label(this.root, farm ? `制造混乱 · 清除 ${model.totalHumans} 名村民` : `感染全部 ${model.totalHumans} 名村民`, farm ? 130 : 58, -688, farm ? 360 : 430, 32, farm ? 20 : 22);
    this.selected = false;
    this.prologue = new PrologueView(this.root, this.guideFlow,
      this.frames.get('story/prologue-v2/hope-goddess')![0], id => this.loadStoryFrame(id), () => this.advanceGuide());
    this.hint = this.prologue.hint;
  }
  private advanceGuide(): void {
    if (this.prologue.busy || !this.guideFlow.hasDialogue) return;
    this.guideFlow.advance(); this.model!.paused = this.guideFlow.hasDialogue;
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
  private placeAtTouch(event: EventTouch): void {
    // This canvas is centred at world origin. UI coordinates assume a different
    // origin; use the rendering camera so letterboxing and phone DPR stay correct.
    const p = event.getLocation();
    const camera = this.root.getComponent(Canvas)!.cameraComponent!;
    const world = camera.screenToWorld(new Vec3(p.x, p.y, 0));
    const local = this.board.getComponent(UITransform)!.convertToNodeSpaceAR(world);
    this.deployAt((local.x + 320) / 32, (480 - local.y) / 32);
  }
  private deployAt(x: number, y: number): void {
    if (!this.model || this.prologue.busy || this.model.paused) return;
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
    const health = this.node2D('Health', node, 40, 6, 0, 48).addComponent(Graphics);
    const alert = this.label(node, '!', 0, 54, 40, 46, 36, C.gold);
    alert.isBold = true; alert.node.active = false;
    return { node, body, alert, health, alertUntil: -1, hitUntil: -1, attackUntil: -1 };
  }
  private bodyFrames(unit: Unit): SpriteFrame[] {
    const action = unit.state === 'run' ? 'run' : unit.state === 'walk' ? 'walk' : 'idle';
    return this.frames.get(`characters/${unit.kind}/${action}/${unit.direction}`)!;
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
      const frames = this.bodyFrames(unit), fps = unit.state === 'run' ? 18 : unit.state === 'walk' ? 10.5 : 4;
      actor.body.spriteFrame = frames[Math.floor(this.clock * fps + unit.id) % frames.length];
      actor.body.node.getComponent(UITransform)!.setContentSize(64, 64);
      actor.body.color = this.clock < actor.hitUntil ? new Color(255, 155, 130) : Color.WHITE;
      const lunging = this.clock < actor.attackUntil;
      const dx = [0, -1, 0, 1, -0.7, 0.7, -0.7, 0.7][unit.direction];
      const dy = [1, 0, -1, 0, 0.7, 0.7, -0.7, -0.7][unit.direction];
      actor.body.node.setPosition(lunging ? dx * 3 : 0, lunging ? dy * 3 : 0);
      actor.alert.node.active = this.clock < actor.alertUntil && !isFriendly(unit);
      actor.alert.node.setPosition(0, 50 + Math.max(0, 0.8 - (actor.alertUntil - this.clock)) * 16);
      actor.health.clear();
      if (unit.state === 'captured' || unit.hp < unit.maxHp) {
        actor.health.fillColor = new Color(24, 33, 30); actor.health.rect(-19, -1, 38, 7); actor.health.fill();
        actor.health.fillColor = isFriendly(unit) ? new Color(183, 235, 128) : new Color(243, 164, 103);
        actor.health.rect(-18, 0, 36 * Math.max(0, unit.hp / unit.maxHp), 5); actor.health.fill();
      }
      depths.push({ node: actor.node, y: unit.y });
    }
    depths.sort((a, b) => a.y - b.y).forEach((item, index) => item.node.setSiblingIndex(index));
    this.farmMap?.sync(model.units);
    this.feedback.syncRemains(model.remains);
  }
  update(dt: number): void {
    if (!this.model) return;
    // Readability is measured in real seconds, including the last hit after simulation stops.
    const feedbackDt = this.model.paused ? 0 : Math.min(dt, .25);
    this.feedback.update(feedbackDt);
    if (this.victoryDelay >= 0) {
      this.victoryDelay -= feedbackDt;
      if (this.victoryDelay <= 0) {
        this.victoryDelay = -1;
        if (this.farmMap) this.showVictory();
        else this.prologue.showComic([3], '前往选关界面 →', () => this.showLevelSelect());
      }
    }
    if (!this.model.paused && this.model.phase !== 'won') {
      this.clock += Math.min(dt, 0.25);
    }
    this.model.advance(dt);
    for (const event of this.model.drainEvents()) {
      if (event.type === 'hit') {
        this.feedback.hit(event);
        const victim = this.actorViews.get(event.id), attacker = this.actorViews.get(event.sourceId);
        if (victim) {
          victim.hitUntil = this.clock + 0.12;
        }
        if (attacker) attacker.attackUntil = this.clock + 0.12;
      } else if (event.type === 'alert') {
        const actor = this.actorViews.get(event.id); if (actor) actor.alertUntil = this.clock + 0.8;
        if (!this.firstAlert) { this.firstAlert = true; this.guideFlow.alerted(); this.prologue.refresh(); }
      } else if (event.type === 'converted') {
        const actor = this.actorViews.get(event.id);
        if (actor) actor.hitUntil = -1;
        this.feedback.conversion(event.x, event.y);
        if (!this.firstInfection) { this.firstInfection = true; this.guideFlow.converted(); this.prologue.refresh(); }
      } else if (event.type === 'died') {
        this.guideFlow.killed(); this.prologue.refresh();
      } else if (event.type === 'won') {
        this.hasWon = true; this.guideFlow.won(); this.prologue.refresh();
        this.campaign.complete(this.farmMap ? 1 : 0);
        try { sys.localStorage.setItem(CAMPAIGN_STORAGE_KEY, this.campaign.serialize()); } catch { /* The current session still retains progress. */ }
        this.victoryDelay = .9;
      }
    }
    this.syncActors(); this.refreshHUD();
  }
  private refreshHUD(): void {
    if (!this.model) return;
    const deaths = this.model.deadHumans ? `   死亡 ${this.model.deadHumans}` : '';
    this.progress.string = this.farmMap ? `混乱 ${this.model.converted + this.model.deadHumans}/${this.model.totalHumans}   感染 ${this.model.converted}   击杀 ${this.model.deadHumans}   我方 ${this.model.friendlyCount}` :
      `感染 ${this.model.converted} / ${this.model.totalHumans}     村民 ${this.model.humanCount}     僵尸 ${this.model.zombieCount}${deaths}`;
    this.inventory.string = String(this.model.remainingZombies);
    this.inventory.color = Color.fromHEX(new Color(), this.model.remainingZombies ? C.cream : C.edge);
    this.placement.node.active = this.selected && this.model.stock(this.selectedKind) > 0 && this.model.phase !== 'won' && !this.guideFlow.hasDialogue;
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
    this.pauseText.string = this.guideFlow.hasDialogue ? (this.farmMap ? '提示中' : '约定中') : this.model.paused ? '继续' : '暂停';

  }
  private togglePause(): void {
    if (!this.model || this.model.phase === 'won' || this.prologue.busy || this.guideFlow.hasDialogue) return;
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
    this.label(this.modal, this.farmMap ? '第一章第一节 · 农场陷入混乱' : '序章完成 · 第一场混乱', 0, 170, 660, 90, 40, C.green);
    const result = this.model!.deadHumans ? `感染 ${this.model!.converted} · 死亡 ${this.model!.deadHumans}` : `${this.model!.converted} / ${this.model!.totalHumans}`;
    this.label(this.modal, `${result}\n用时 ${Math.ceil(this.model!.elapsed)} 秒`, 0, 45, 500, 120, 30);
    this.button(this.modal, '再试一次', 0, -130, 320, 80, () => this.restart());
    this.button(this.modal, '选择关卡', 0, -250, 420, 80, () => this.showLevelSelect());
  }
  private showLevelSelect(): void {
    this.modal?.destroy(); this.model!.paused = true;
    const menu = this.panel(this.root, 'LevelSelect', 0, 0, 720, 1440, C.ink).node;
    this.modal = menu; menu.addComponent(BlockInputEvents);
    this.label(menu, '失 控 王 国', 0, 566, 620, 70, 40, C.green);
    this.label(menu, '选 择 关 卡', 0, 480, 600, 60, 30);
    this.label(menu, this.hasWon ? `${this.farmMap ? '关卡 1' : '关卡 0'} 已完成 · 感染 ${this.model!.converted} · 死亡 ${this.model!.deadHumans}` : '从这里选择你的下一场混乱', 0, 405, 640, 52, 23, C.gold);
    LEVELS.forEach((level, index) => {
      const y = 226 - index * 280, unlocked = this.campaign.canEnter(level.id);
      const card = this.panel(menu, 'LevelCard-' + level.id, 0, y, 628, 230, unlocked ? C.panel : '#202B25').node;
      const border = card.getComponent(Graphics)!; border.strokeColor = Color.fromHEX(new Color(), unlocked ? C.edge : '#364238');
      border.lineWidth = 2; border.rect(-314, -115, 628, 230); border.stroke();
      this.panel(card, 'LevelNumber', -246, 30, 86, 86, unlocked ? '#41553A' : '#2C372F');
      this.label(card, String(level.id), -246, 30, 80, 80, 42, unlocked ? C.gold : C.edge);
      this.label(card, level.title, 28, 62, 410, 44, 27, unlocked ? C.cream : C.edge);
      this.label(card, level.subtitle, 28, 14, 410, 44, 29, unlocked ? C.green : C.edge);
      this.label(card, level.description, 0, -51, 580, 38, 21, unlocked ? '#C6CFB4' : C.edge);
      this.label(card, unlocked ? this.campaign.isComplete(level.id) ? '已通关 · 点击重玩 →' : '已解锁 · 点击进入 →' : '完成关卡 0 后解锁', 0, -91, 570, 32, 21, unlocked ? C.gold : C.edge);
      if (unlocked) card.on(Node.EventType.TOUCH_END, (event: EventTouch) => {
        event.propagationStopped = true; this.enterLevel(level.id);
      });
    });
    this.label(menu, '关卡进度会自动保存在本机', 0, -306, 600, 40, 21, '#9EA58B');
    if (!this.hasWon) this.button(menu, '返回当前关卡', 0, -436, 360, 76, () => {
      menu.destroy(); this.modal = null; this.model!.paused = this.guideFlow.hasDialogue; this.refreshHUD();
    });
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
    for (const frames of this.frames.values()) for (const frame of frames) frame.destroy();
    for (const texture of this.textures) texture.decRef();
  }
  private newRoundSeed(): number {
    // The core remains replayable with a known seed; normal play gets a fresh round.
    const seed = Math.floor(Math.random() * 0x100000000) >>> 0;
    return seed === this.model?.rules.seed ? (seed + 1) >>> 0 : seed;
  }
}
