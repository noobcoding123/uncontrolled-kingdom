import {
  BlockInputEvents, Color, EventTouch, Graphics, Label, Layers, Node, Sprite, SpriteFrame,
  UITransform, isValid,
} from 'cc';
import { PrologueFlow } from './core/PrologueFlow';

const PAGE_IDS = ['01-exile', '02-bargain', '03-promise', '04-aftermath'];
const FALLBACK = [
  '同样来自地球，他们成了勇者。\n无法召唤的他，却遭到排挤与放逐。\n\n希望女神：你想回去吗？我可以帮你。',
  '希望女神：我被封印在这里。\n拿到帝国国库的勇者之石，解除封印，\n我就能送你回家。\n\n也许，可以先制造一些混乱。',
  '召唤师：可村民是无辜的。他们会死。\n\n希望女神：恢复力量后，\n被感染、被杀的人都能回来。\n所有人。我向你保证。\n\n召唤师：……好。但你一定要救回他们。',
  '湖畔村落，终于安静了。\n\n召唤师：你答应过，会让他们回来。\n希望女神：我记得。先拿到勇者之石。\n\n召唤师：那就继续。我必须拿到它。',
];

/** Presentation only: original comic images plus a compact, non-blocking guide. */
export class PrologueView {
  readonly hint: Label;
  private guide: Node;
  private backdrop: Graphics;
  private portrait: Node;
  private name: Label;
  private next: Label;
  private step: Label;
  private arrow: Label;
  private comic: Node | null = null;
  get busy(): boolean { return this.comic !== null; }

  constructor(
    private root: Node,
    private flow: PrologueFlow,
    private goddessPortrait: SpriteFrame,
    private loadFrame: (id: string) => Promise<SpriteFrame>,
    advance: () => void,
    private soldierPortrait?: SpriteFrame,
  ) {
    this.guide = this.node('GoddessGuide', root, 640, 100, 0, -493);
    this.guide.addComponent(BlockInputEvents);
    this.backdrop = this.guide.addComponent(Graphics);
    this.portrait = this.node('HopeGoddessPortrait', this.guide, 90, 90);
    const face = this.portrait.addComponent(Sprite); face.sizeMode = Sprite.SizeMode.CUSTOM; face.spriteFrame = this.goddessPortrait;
    this.name = this.label(this.guide, '希望女神', -263, -40, 110, 24, 17, '#F4CB70');
    this.hint = this.label(this.guide, '', 54, 0, 500, 82, 23);
    this.hint.horizontalAlign = Label.HorizontalAlign.LEFT;
    this.next = this.button(this.guide, '', 150, -65, 300, 54, advance);
    this.step = this.label(this.guide, '', -70, -65, 150, 40, 20, '#C8B586');
    this.arrow = this.label(root, '▼', -232, -545, 50, 30, 22, '#F4CB70');
    this.refresh();
  }

  refresh(): void {
    const talking = this.flow.hasDialogue;
    const soldier = this.flow.speaker === 'soldier';
    this.portrait.getComponent(Sprite)!.spriteFrame = soldier ? this.soldierPortrait ?? this.goddessPortrait : this.goddessPortrait;
    this.portrait.name = soldier ? 'SoldierPortrait' : 'HopeGoddessPortrait';
    this.name.string = this.flow.speakerName;
    this.name.color = Color.fromHEX(new Color(), soldier ? '#C7D7DC' : '#F4CB70');
    this.guide.setPosition(0, talking ? -431 : -493);
    this.guide.getComponent(UITransform)!.setContentSize(640, talking ? 210 : 100);
    this.backdrop.clear();
    this.backdrop.fillColor = Color.fromHEX(new Color(), soldier ? '#26343B' : '#23352D');
    this.backdrop.strokeColor = Color.fromHEX(new Color(), soldier ? '#91A8B2' : '#B59B60'); this.backdrop.lineWidth = 2;
    this.backdrop.roundRect(-320, talking ? -105 : -50, 640, talking ? 210 : 100, 10);
    this.backdrop.fill(); this.backdrop.stroke();
    this.portrait.setPosition(talking ? -249 : -263, talking ? 27 : 9);
    this.portrait.getComponent(UITransform)!.setContentSize(talking ? 128 : 80, talking ? 128 : 80);
    this.name.node.setPosition(talking ? -249 : -263, talking ? -52 : -40);
    this.name.fontSize = talking ? 20 : 17;
    this.name.node.getComponent(UITransform)!.setContentSize(110, talking ? 24 : 20);
    this.hint.node.setPosition(talking ? 70 : 54, talking ? 33 : 1);
    this.hint.node.getComponent(UITransform)!.setContentSize(talking ? 460 : 500, talking ? 122 : 82);
    this.hint.fontSize = talking ? 25 : 23; this.hint.lineHeight = talking ? 34 : 31;
    this.hint.string = this.flow.text;
    this.next.node.parent!.active = talking; this.next.string = this.flow.actionText;
    this.step.node.active = talking;
    this.step.string = this.flow.dialogueProgress;
    this.arrow.node.active = this.flow.stage === 'select';
    this.arrow.node.setPosition(this.flow.highlightSummon === 'brute' ? 0 : this.flow.highlightSummon === 'skeleton' ? -116 : -232, -545);
  }

  showComic(pages: number[], endText: string, done: () => void): void {
    if (!pages.length || this.busy) return;
    let index = 0;
    const finish = () => { this.comic?.destroy(); this.comic = null; done(); };
    const render = () => {
      this.comic?.destroy();
      const layer = this.node('PrologueComic', this.root, 720, 1440);
      this.comic = layer; layer.addComponent(BlockInputEvents);
      const bg = layer.addComponent(Graphics); bg.fillColor = Color.fromHEX(new Color(), '#101914');
      bg.rect(-360, -720, 720, 1440); bg.fill();
      const loading = this.label(layer, '正在翻开故事……', 0, 40, 620, 700, 28);
      const previous = this.button(layer, '← 上一页', -256, -624, 152, 76, () => { if (index > 0) { index--; render(); } });
      previous.node.parent!.active = index > 0;
      const next = this.button(layer, index < pages.length - 1 ? '下一页 →' : endText, 91, -624, 426, 76,
        () => { if (index < pages.length - 1) { index++; render(); } else finish(); });
      next.node.parent!.active = false;
      this.label(layer, `${index + 1} / ${pages.length}  ·  点击按钮继续`, 0, -690, 640, 36, 20, '#C2AE7E');
      const page = pages[index];
      this.loadFrame(PAGE_IDS[page]).then(frame => {
        if (!isValid(layer, true)) return;
        loading.node.destroy();
        const art = this.node('ComicArtwork', layer, 684, 1216, 0, 64).addComponent(Sprite);
        art.sizeMode = Sprite.SizeMode.CUSTOM; art.spriteFrame = frame;
        // Add the art below navigation and input controls.
        art.node.setSiblingIndex(1);
        next.node.parent!.active = true;
      }).catch(() => {
        if (!isValid(layer, true)) return;
        loading.string = FALLBACK[page]; loading.lineHeight = 44;
        next.node.parent!.active = true;
        this.button(layer, '重新载入漫画', 0, -460, 300, 64, render);
      });
    };
    render();
  }

  private node(name: string, parent: Node, w: number, h: number, x = 0, y = 0): Node {
    const node = new Node(name); node.layer = Layers.Enum.UI_2D; parent.addChild(node);
    node.setPosition(x, y); node.addComponent(UITransform).setContentSize(w, h); return node;
  }
  private label(parent: Node, text: string, x: number, y: number, w: number, h: number, font: number, color = '#F4E8C5'): Label {
    const label = this.node('Text', parent, w, h, x, y).addComponent(Label);
    label.string = text; label.fontSize = font; label.lineHeight = font + 8;
    label.horizontalAlign = Label.HorizontalAlign.CENTER; label.verticalAlign = Label.VerticalAlign.CENTER;
    label.overflow = Label.Overflow.SHRINK; label.color = Color.fromHEX(new Color(), color); return label;
  }
  private button(parent: Node, text: string, x: number, y: number, w: number, h: number, action: () => void): Label {
    const node = this.node('Button', parent, w, h, x, y);
    const g = node.addComponent(Graphics); g.fillColor = Color.fromHEX(new Color(), '#344A38');
    g.strokeColor = Color.fromHEX(new Color(), '#B59B60'); g.lineWidth = 2;
    g.roundRect(-w / 2, -h / 2, w, h, 6); g.fill(); g.stroke();
    const label = this.label(node, text, 0, 0, w - 16, h - 6, 24, '#F4CB70');
    node.on(Node.EventType.TOUCH_END, (event: EventTouch) => { event.propagationStopped = true; action(); });
    return label;
  }
}
