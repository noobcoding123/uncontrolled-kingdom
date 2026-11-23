import { Color, Graphics, Label, LabelOutline, Layers, Node, Sprite, SpriteFrame, UIOpacity, UITransform } from 'cc';
import { GameEvent, Remains } from './core/Simulation';

interface Effect { node: Node; age: number; duration: number; tick: (t: number) => void; }
/** Feedback belongs to the world, never to an actor that can die or change faction. */
export class BattleFeedback {
  readonly remainsLayer: Node;
  readonly effectsLayer: Node;
  private bones = new Set<number>();
  private effects: Effect[] = [];
  constructor(parent: Node, private frameFor: (kind: string) => SpriteFrame) {
    this.remainsLayer = this.node('BattlefieldRemains', parent);
    this.effectsLayer = this.node('CombatFeedback', parent);
    // Remains lie beneath feet; floating numbers remain above scenery and units.
    this.remainsLayer.setSiblingIndex(parent.children.findIndex(n => n.name === 'Actors'));
  }
  private node(name: string, parent: Node, x = 0, y = 0): Node {
    const node = new Node(name); node.layer = Layers.Enum.UI_2D; parent.addChild(node);
    node.addComponent(UITransform).setContentSize(64, 64); node.setPosition(x, y); return node;
  }
  hit(event: Extract<GameEvent, { type: 'hit' }>): void {
    const fatal = event.remainingHp === 0;
    const node = this.node(fatal ? 'LethalDamage' : 'Damage', this.effectsLayer, event.x * 32 - 320, 542 - event.y * 32);
    const label = node.addComponent(Label); label.string = `−${event.damage}`;
    label.fontSize = fatal ? 28 : 24; label.lineHeight = 34; label.isBold = true;
    label.horizontalAlign = Label.HorizontalAlign.CENTER; label.verticalAlign = Label.VerticalAlign.CENTER;
    label.color = Color.fromHEX(new Color(), fatal ? '#FFD28B' : '#FFF0CF');
    const outline = node.addComponent(LabelOutline); outline.color = new Color(34, 25, 23); outline.width = 2;
    const opacity = node.addComponent(UIOpacity), origin = node.position.clone();
    this.effects.push({ node, age: 0, duration: .8, tick: t => {
      node.setPosition(origin.x, origin.y + t * 30);
      const scale = 1 + Math.max(0, 1 - t * 5) * (fatal ? .25 : .12); node.setScale(scale, scale, 1);
      opacity.opacity = 255 * Math.min(1, (1 - t) * 4);
    } });
  }
  conversion(x: number, y: number): void { this.burst(x, y, '#B7EB80'); }
  private burst(x: number, y: number, color: string): void {
    const node = this.node('ImpactParticles', this.effectsLayer, x * 32 - 320, 500 - y * 32);
    const g = node.addComponent(Graphics), opacity = node.addComponent(UIOpacity);
    this.effects.push({ node, age: 0, duration: .45, tick: t => {
      g.clear(); g.fillColor = Color.fromHEX(new Color(), color);
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3, r = 6 + t * 20;
        g.rect(Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r), 3, 3); g.fill(); }
      opacity.opacity = 200 * (1 - t);
    } });
  }
  syncRemains(remains: Remains[]): void {
    for (const bone of remains) {
      if (this.bones.has(bone.id)) continue; this.bones.add(bone.id);
      const x = bone.x * 32 - 320, y = 480 - bone.y * 32;
      const node = this.node('Remains-' + bone.id, this.remainsLayer, x, y);
      const g = node.addComponent(Graphics);
      // Crisp 2px bone pile: skull, eye sockets, ribs and crossed long bones.
      const pixels = [
        '    dddd        ', '   dbbbbd       ', '   bdbdbb       ', '    bbbbd       ',
        ' d   db    d    ', ' db  bbb  bd    ', '  dbbbdbbbd     ', '   dbbbbd       ',
        '  dbdbbdbbd     ', ' db   bd  bd    ', ' d    dd   d    ',
      ];
      g.fillColor = new Color(17, 24, 20, 90); g.ellipse(0, -1, 17, 7); g.fill();
      for (let row = 0; row < pixels.length; row++) for (let col = 0; col < pixels[row].length; col++) {
        const p = pixels[row][col]; if (p === ' ') continue;
        g.fillColor = Color.fromHEX(new Color(), p === 'b' ? '#C6BEA1' : '#746F5E');
        g.rect((col - 8) * 2, (5 - row) * 2, 2, 2); g.fill();
      }
      const opacity = node.addComponent(UIOpacity); opacity.opacity = 0;
      // A brief falling silhouette separates death from the final, permanent bone pile.
      const fall = this.node('FallingNPC', this.effectsLayer, x, y + 22);
      const sprite = fall.addComponent(Sprite); sprite.spriteFrame = this.frameFor(bone.sourceKind);
      sprite.sizeMode = Sprite.SizeMode.CUSTOM; const fade = fall.addComponent(UIOpacity);
      this.effects.push({ node: fall, age: 0, duration: .4, tick: t => {
        fall.angle = -70 * t; fall.setScale(1 - t * .2, 1 - t * .55, 1);
        fade.opacity = 200 * (1 - t); opacity.opacity = 255 * Math.min(1, t * 2);
      } });
      this.burst(bone.x, bone.y, '#C6BEA1');
    }
  }
  update(dt: number): void {
    for (const effect of this.effects) { effect.age += dt; effect.tick(Math.min(1, effect.age / effect.duration)); }
    this.effects = this.effects.filter(effect => { if (effect.age < effect.duration) return true; effect.node.destroy(); return false; });
  }
  reset(): void {
    this.effects.forEach(e => e.node.destroy()); this.effects = []; this.bones.clear();
    [...this.remainsLayer.children].forEach(node => node.destroy());
  }
}
