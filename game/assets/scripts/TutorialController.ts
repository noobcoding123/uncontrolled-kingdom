import {
  _decorator, BlockInputEvents, Camera, Canvas, Color, Component, EventTouch,
  Graphics, JsonAsset, Label, Layers, Mask, Node, Rect, ResolutionPolicy, resources,
  Size, Sprite, SpriteFrame, Texture2D, UIOpacity, UITransform, Vec3, view, isValid,
} from 'cc';
import { Simulation, LevelData, Unit, DIRECTIONS } from './core/Simulation';

const { ccclass } = _decorator;
const C = { ink: '#18211E', panel: '#273A32', edge: '#51634E', cream: '#F4E8C5', green: '#B7EB80', gold: '#F4CB70' };
interface ActorView { node: Node; body: Sprite; alert: Label; progress: Graphics; alertUntil: number }

@ccclass('TutorialController')
export class TutorialController extends Component {
  private root!: Node;
  private board!: Node;
  private actors!: Node;
  private placement!: Graphics;
  private progress!: Label;
  private hint!: Label;
  private inventory!: Label;
  private pauseText!: Label;
  private slotBorder!: Graphics;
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

  onLoad(): void {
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
    const paths = ['map/ground', 'map/tree',
      ...['farmer','farmwoman','zombie'].flatMap(kind => ['idle','walk','run'].map(action => `characters/${kind}/${action}`))];
    const [level, textures] = await Promise.all([
      new Promise<LevelData>((resolve, reject) => resources.load('data/meadow-lake', JsonAsset,
        (error, asset) => error ? reject(error) : resolve(asset.json as LevelData))),
      Promise.all(paths.map(path => new Promise<Texture2D>((resolve, reject) => resources.load(path + '/texture', Texture2D,
        (error, asset) => error ? reject(error) : resolve(asset))))),
    ]);
    if (!isValid(this.node)) return;
    textures.forEach((texture, index) => {
      texture.addRef(); texture.setFilters(Texture2D.Filter.NEAREST, Texture2D.Filter.NEAREST);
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
    this.model = new Simulation(level, { seed: this.newRoundSeed() });
    this.buildUI(); this.syncActors(); this.refreshHUD();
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
    this.label(this.root, '失 控 王 国', -140, 650, 360, 56, 36);
    this.label(this.root, '引导关卡 · 湖畔村落', -120, 604, 400, 42, 24, C.green);
    this.pauseText = this.button(this.root, '暂停', 258, 644, 112, 64, () => this.togglePause());
    this.progress = this.label(this.root, '', 0, 555, 640, 44, 24);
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
    this.panel(this.root, 'Guide', 0, -493, 640, 78, C.panel);
    this.hint = this.label(this.root, '僵尸已选中 · 点击绿色空地放置', 0, -493, 600, 70, 24, C.green);
    this.panel(this.root, 'Hotbar', 0, -607, 604, 128, '#101815');
    for (let i = 0; i < 5; i++) {
      const x = (i - 2) * 116;
      const slot = this.panel(this.root, 'Slot' + i, x, -607, 104, 104, C.panel);
      // Separate child keeps the fill and outline independently adjustable.
      const outline = this.node2D('Outline', slot.node, 104, 104).addComponent(Graphics);
      outline.strokeColor = Color.fromHEX(new Color(), C.edge); outline.lineWidth = 4;
      outline.rect(-50, -50, 100, 100); outline.stroke();
      if (i === 0) {
        this.slotBorder = outline;
        this.sprite(slot.node, 'ZombieIcon', this.frames.get('characters/zombie/idle/2')![0], 80, 80, 0, 4);
        this.inventory = this.label(slot.node, '2', 32, -32, 32, 32, 26);
        slot.node.on(Node.EventType.TOUCH_END, () => { this.selected = true; this.hint.string = '点击绿色空地，放置一只僵尸'; this.refreshHUD(); });
      } else this.label(slot.node, '—', 0, 0, 80, 80, 26, C.edge);
    }
    this.label(this.root, '僵尸', -232, -688, 104, 32, 22, C.green);
    this.label(this.root, '感染全部 20 名村民', 58, -688, 430, 32, 22);
  }
  private placeAtTouch(event: EventTouch): void {
    if (!this.model || !this.selected) return;
    // This canvas is centred at world origin. UI coordinates assume a different
    // origin; use the rendering camera so letterboxing and phone DPR stay correct.
    const p = event.getLocation();
    const camera = this.root.getComponent(Canvas)!.cameraComponent!;
    const world = camera.screenToWorld(new Vec3(p.x, p.y, 0));
    const local = this.board.getComponent(UITransform)!.convertToNodeSpaceAR(world);
    const result = this.model.deploy((local.x + 320) / 32, (480 - local.y) / 32);
    this.hint.string = result.ok ? '僵尸开始寻找最近的村民' : result.reason!;
    this.syncActors(); this.refreshHUD();
  }
  private createActor(unit: Unit): ActorView {
    const node = this.node2D('Unit-' + unit.id, this.actors, 64, 64);
    const shadow = this.node2D('Shadow', node, 28, 10, 0, -1).addComponent(Graphics);
    shadow.fillColor = new Color(18, 28, 22, 75); shadow.ellipse(0, 0, 12, 4); shadow.fill();
    const body = this.sprite(node, 'Body', this.bodyFrames(unit)[0], 64, 64);
    body.node.getComponent(UITransform)!.setAnchorPoint(0.5, 0);
    const progress = this.node2D('Conversion', node, 40, 6, 0, 42).addComponent(Graphics);
    const alert = this.label(node, '!', 0, 54, 40, 46, 36, C.gold);
    alert.isBold = true; alert.node.active = false;
    return { node, body, alert, progress, alertUntil: -1 };
  }
  private bodyFrames(unit: Unit): SpriteFrame[] {
    const action = unit.state === 'run' ? 'run' : unit.state === 'walk' ? 'walk' : 'idle';
    return this.frames.get(`characters/${unit.kind}/${action}/${unit.direction}`)!;
  }
  private syncActors(): void {
    const model = this.model!;
    const depths: { node: Node; y: number }[] = [...this.treeDepths];
    for (const tree of this.treeDepths) tree.opacity.opacity = model.units.some(unit =>
      Math.abs(unit.x - tree.x) < 1.5 && unit.y < tree.y && unit.y > tree.y - 2.6) ? 155 : 255;
    for (const unit of model.units) {
      let actor = this.actorViews.get(unit.id);
      if (!actor) { actor = this.createActor(unit); this.actorViews.set(unit.id, actor); }
      actor.node.setPosition(unit.x * 32 - 320, 480 - unit.y * 32);
      const frames = this.bodyFrames(unit), fps = unit.state === 'run' ? 12 : unit.state === 'walk' ? 7 : 4;
      actor.body.spriteFrame = frames[Math.floor(this.clock * fps + unit.id) % frames.length];
      actor.body.node.getComponent(UITransform)!.setContentSize(64, 64);
      actor.body.color = unit.state === 'turning' ? new Color(171, 235, 126) : Color.WHITE;
      actor.alert.node.active = this.clock < actor.alertUntil && unit.kind !== 'zombie';
      actor.alert.node.setPosition(0, 50 + Math.max(0, 0.8 - (actor.alertUntil - this.clock)) * 16);
      actor.progress.clear();
      if (unit.state === 'turning') {
        actor.progress.fillColor = new Color(24, 33, 30); actor.progress.rect(-18, 0, 36, 5); actor.progress.fill();
        actor.progress.fillColor = new Color(183, 235, 128); actor.progress.rect(-18, 0, 36 * unit.progress, 5); actor.progress.fill();
      }
      depths.push({ node: actor.node, y: unit.y });
    }
    depths.sort((a, b) => a.y - b.y).forEach((item, index) => item.node.setSiblingIndex(index));
  }
  update(dt: number): void {
    if (!this.model) return;
    if (!this.model.paused && this.model.phase !== 'won') this.clock += Math.min(dt, 0.25);
    this.model.advance(dt);
    for (const event of this.model.drainEvents()) {
      if (event.type === 'alert') {
        const actor = this.actorViews.get(event.id); if (actor) actor.alertUntil = this.clock + 0.8;
        if (!this.firstAlert) { this.firstAlert = true; this.hint.string = '被发现了！村民逃跑，僵尸加速追赶'; }
      } else if (event.type === 'converted' && !this.firstInfection) {
        this.firstInfection = true; this.hint.string = '感染成功！新僵尸会继续追逐村民';
      } else if (event.type === 'won') this.showVictory();
    }
    this.syncActors(); this.refreshHUD();
  }
  private refreshHUD(): void {
    if (!this.model) return;
    this.progress.string = `感染 ${this.model.converted} / 20     村民 ${this.model.humanCount}     僵尸 ${this.model.zombieCount}`;
    this.inventory.string = String(this.model.remainingZombies);
    this.inventory.color = Color.fromHEX(new Color(), this.model.remainingZombies ? C.cream : C.edge);
    this.placement.node.active = this.selected && this.model.remainingZombies > 0 && this.model.phase !== 'won';
    this.slotBorder.clear(); this.slotBorder.lineWidth = 4;
    this.slotBorder.strokeColor = Color.fromHEX(new Color(), this.model.remainingZombies ? C.green : C.edge);
    this.slotBorder.rect(-50, -50, 100, 100); this.slotBorder.stroke();
    this.pauseText.string = this.model.paused ? '继续' : '暂停';
  }
  private togglePause(): void {
    if (!this.model || this.model.phase === 'won') return;
    this.model.togglePause();
    if (this.model.paused) {
      this.modal = this.panel(this.root, 'Paused', 0, 0, 720, 1440, '#16251F').node;
      this.modal.addComponent(BlockInputEvents);
      this.label(this.modal, '已暂停', 0, 100, 500, 80, 42);
      this.button(this.modal, '继续游戏', 0, -20, 320, 80, () => this.togglePause());
      this.button(this.modal, '重新开始', 0, -130, 320, 80, () => this.restart());
      this.button(this.modal, '素材署名', 0, -240, 320, 80, () => this.showCredits());
    } else { this.modal?.destroy(); this.modal = null; }
    this.refreshHUD();
  }
  private showVictory(): void {
    this.modal = this.panel(this.root, 'Victory', 0, 0, 720, 1440, C.ink).node;
    this.modal.addComponent(BlockInputEvents);
    this.label(this.modal, '村落已感染', 0, 170, 620, 90, 48, C.green);
    this.label(this.modal, `20 / 20\n用时 ${Math.ceil(this.model!.elapsed)} 秒`, 0, 45, 500, 120, 30);
    this.button(this.modal, '再试一次', 0, -130, 320, 80, () => this.restart());
  }
  private showCredits(): void {
    this.modal?.destroy();
    this.modal = this.panel(this.root, 'Credits', 0, 0, 720, 1440, C.ink).node;
    this.modal.addComponent(BlockInputEvents);
    this.label(this.modal, '素材署名 · LPC Revised', 0, 470, 640, 80, 36, C.green);
    this.label(this.modal,
      '角色、服装与动画\nEliza Wyatt (DeathsDarling)\nStephen Challener (Redshrike)\nDurrani · BenCreating · BlueCarrot16\n\n地形、植物与树木\nLanea Zimmerman (Sharm)\nEliza Wyatt · Hyptosis\n\n许可：OGA-BY 3.0\n来源：github.com/ElizaWy/LPC\n\n本项目：图层组合、地图拼接；\n斜向动画经 AI 辅助补绘、调色与镜像。',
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
    this.firstAlert = false; this.firstInfection = false; this.selected = true;
    this.hint.string = '僵尸已选中 · 点击绿色空地放置';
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
