import { BlockInputEvents, Color, EventTouch, Graphics, Label, Layers, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { Unit, UnitKind } from './core/Simulation';
import { UnitConfig, UNIT_KINDS } from './core/UnitConfig';
import { CampaignProgress } from './core/CampaignProgress';
import { UNIT_INFO, attackSpeed } from './core/UnitInfo';

const ink = '#18211E', cream = '#F4E8C5', gold = '#F4CB70', green = '#B7EB80';
function node(parent: Node, name: string, x: number, y: number, w: number, h: number): Node {
  const n = new Node(name); n.layer = Layers.Enum.UI_2D; parent.addChild(n); n.setPosition(x, y);
  n.addComponent(UITransform).setContentSize(w, h); return n;
}
function panel(parent: Node, name: string, x: number, y: number, w: number, h: number, color = '#273A32'): Node {
  const n = node(parent, name, x, y, w, h), g = n.addComponent(Graphics);
  g.fillColor = Color.fromHEX(new Color(), color); g.strokeColor = Color.fromHEX(new Color(), '#647354'); g.lineWidth = 2;
  g.roundRect(-w / 2, -h / 2, w, h, 6); g.fill(); g.stroke(); return n;
}
function text(parent: Node, value: string, x: number, y: number, w: number, h: number, size = 24, color = cream): Label {
  const l = node(parent, 'Text', x, y, w, h).addComponent(Label); l.string = value; l.fontSize = size; l.lineHeight = size + 7;
  l.horizontalAlign = Label.HorizontalAlign.CENTER; l.verticalAlign = Label.VerticalAlign.CENTER;
  l.overflow = Label.Overflow.SHRINK; l.color = Color.fromHEX(new Color(), color); return l;
}
function button(parent: Node, value: string, x: number, y: number, w: number, action: () => void): Node {
  const n = panel(parent, 'Button-' + value, x, y, w, 52); text(n, value, 0, 0, w - 10, 48, 22, gold);
  n.on(Node.EventType.TOUCH_END, (e: EventTouch) => { e.propagationStopped = true; action(); });
  return n;
}
function sprite(parent: Node, name: string, frame: SpriteFrame, x: number, y: number, size: number): Sprite {
  const s = node(parent, name, x, y, size, size).addComponent(Sprite); s.sizeMode = Sprite.SizeMode.CUSTOM; s.spriteFrame = frame; return s;
}

export class UnitInspector {
  readonly root: Node;
  selectedId: number | null = null;
  private heading: Label; private stats: Label; private outcome: Label; private image: Sprite; private marker: Graphics;
  private last: Unit | null = null;
  constructor(parent: Node, world: Node, private frames: Map<string, SpriteFrame[]>) {
    this.root = panel(parent, 'UnitInspector', 0, -294, 620, 224); this.root.addComponent(BlockInputEvents);
    this.image = sprite(this.root, 'UnitPortrait', frames.get('characters/zombie/idle/2')![0], -245, -10, 112);
    this.heading = text(this.root, '', 8, 72, 430, 40, 26, gold);
    this.stats = text(this.root, '', 52, 0, 470, 94, 24);
    this.outcome = text(this.root, '', 40, -76, 470, 36, 20, green);
    button(this.root, '×', 276, 77, 54, () => this.close());
    this.marker = node(world, 'SelectedUnitMarker', 0, 0, 54, 22).addComponent(Graphics);
    this.root.active = this.marker.node.active = false;
  }
  select(unit: Unit): void { this.selectedId = unit.id; this.last = { ...unit }; this.root.active = true; this.update([unit]); }
  update(units: Unit[]): void {
    if (this.selectedId === null || !this.last) return;
    const current = units.find(u => u.id === this.selectedId), unit = current ?? { ...this.last, hp: 0 };
    if (current) this.last = { ...current };
    this.heading.string = `${UNIT_INFO[unit.kind].name}${current ? '' : ' · 已阵亡'}`;
    this.image.spriteFrame = this.frames.get(`characters/${unit.kind}/idle/2`)![0];
    this.stats.string = `生命 ${unit.hp} / ${unit.maxHp}    法力 ${unit.mana} / ${unit.maxMana}\n攻击力 ${unit.attackDamage}    攻速 ${attackSpeed(unit)} 次/秒`;
    if (unit.maxStamina > 0) this.stats.string += `\n耐力 ${unit.stamina.toFixed(1)} / ${unit.maxStamina}秒${unit.staminaCooldown > 0 ? ` · 喘息 ${unit.staminaCooldown.toFixed(1)}秒` : ''}`;
    this.outcome.string = UNIT_INFO[unit.kind].faction + (unit.attackDamage > 0 ? unit.infectsOnKill ? ' · 击杀感染' : ' · 击杀死亡' : ' · 不会攻击');
    this.marker.node.active = !!current;
    if (current) {
      this.marker.node.setPosition(unit.x * 32 - 320, 480 - unit.y * 32);
      this.marker.clear(); this.marker.strokeColor = Color.fromHEX(new Color(), gold); this.marker.lineWidth = 2;
      this.marker.ellipse(0, 1, 18, 7); this.marker.stroke();
    }
  }
  close(): void { this.selectedId = null; this.last = null; this.root.active = this.marker.node.active = false; }
}

export class UnitCodex {
  private detail: Node | null = null;
  private model: Sprite | null = null;
  private selected: UnitKind = 'zombie';
  private direction = 2; private action = 'idle'; private clock = 0;
  private attackButton!: Node;
  constructor(private parent: Node, private config: UnitConfig, private progress: CampaignProgress, private frames: Map<string, SpriteFrame[]>) {
    UNIT_KINDS.forEach((kind, i) => {
      const unlocked = progress.isUnitUnlocked(kind), n = panel(parent, 'CodexEntry-' + kind, (i - (UNIT_KINDS.length - 1) / 2) * 104, 312, 98, 142);
      if (unlocked) sprite(n, 'Portrait', frames.get(`characters/${kind}/idle/2`)![0], 0, 15, 88);
      else text(n, '?', 0, 15, 96, 86, 42, '#74806A');
      text(n, unlocked ? UNIT_INFO[kind].name : '未解锁', 0, -48, 94, 34, 18, unlocked ? cream : '#8F9985');
      n.on(Node.EventType.TOUCH_END, (e: EventTouch) => { e.propagationStopped = true;
        if (!unlocked) return; this.selected = kind; this.action = 'idle'; this.direction = 2; this.render(); });
    });
    ['idle', 'run', 'attack'].forEach((action, i) => {
      const n = button(parent, ['待机', '奔跑', '攻击'][i], (i - 1) * 172, -464, 150, () => {
        if (this.frames.has(`characters/${this.selected}/${action}/${this.direction}`)) { this.action = action; this.clock = 0; this.update(0); }
      });
      if (action === 'attack') this.attackButton = n;
    });
    this.render();
  }
  private render(): void {
    if (this.detail) { this.detail.active = false; this.detail.destroy(); }
    const kind = this.selected, info = UNIT_INFO[kind], profile = this.config.units[kind];
    const attackLabel = this.attackButton.getComponentInChildren(Label)!;
    attackLabel.string = profile.attackDamage > 0 ? '攻击' : '无攻击';
    attackLabel.color = Color.fromHEX(new Color(), profile.attackDamage > 0 ? gold : '#8F9985');
    this.detail = panel(this.parent, 'CodexUnitDetails', 0, -104, 628, 620, ink);
    const p = this.detail;
    text(p, info.name, 0, 245, 570, 58, 34, green); text(p, info.faction, 0, 198, 570, 40, 23, gold);
    const stage = panel(p, 'ModelStage', -155, 15, 252, 266, '#202E27');
    this.model = sprite(stage, 'UnitModel', this.frames.get(`characters/${kind}/idle/2`)![0], 0, 0, 256);
    text(p, `生命值  ${profile.maxHp}\n攻击力  ${profile.attackDamage}\n攻速  ${profile.attacksPerSecond.toFixed(2)} 次/秒\n法力上限  ${profile.maxMana}\n奔跑  ${profile.runSpeed} 格/秒`, 136, 15, 278, 240, 25);
    button(p, '← 转向', -220, -160, 120, () => { this.direction = (this.direction + 7) % 8; this.update(0); });
    button(p, '转向 →', -80, -160, 120, () => { this.direction = (this.direction + 1) % 8; this.update(0); });
    text(p, info.description, 0, -239, 574, 100, 23);
    this.update(0);
  }
  update(dt: number): void {
    this.clock += dt;
    const frames = this.frames.get(`characters/${this.selected}/${this.action}/${this.direction}`);
    if (this.model && frames) this.model.spriteFrame = frames[Math.floor(this.clock * (this.action === 'idle' ? 4 : 12)) % frames.length];
  }
}
