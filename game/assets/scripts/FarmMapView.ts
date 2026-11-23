import { Canvas, Color, EventTouch, Graphics, Label, Layers, Mask, Node, Sprite, SpriteFrame, UIOpacity, UITransform, Vec3 } from 'cc';
import { LevelData, Unit, isFriendly } from './core/Simulation';
import { MapViewport } from './core/MapViewport';

export const FARM_PROP_KINDS = ['barn', 'farmhouse', 'silo', 'stable', 'hay', 'trough', 'beehives'];
export class FarmMapView {
  readonly board: Node; readonly world: Node; readonly actors: Node; readonly placement: Graphics;
  readonly viewport: MapViewport; readonly minimap: Node;
  readonly treeDepths: { node: Node; x: number; y: number; opacity: UIOpacity }[] = [];
  private markers: Graphics; private viewFrame: Graphics;
  private panStart: { x: number; y: number; cameraX: number; cameraY: number } | null = null;
  private dragged = false;
  private minimapOffset: { x: number; y: number } | null = null;

  constructor(private root: Node, private level: LevelData, frames: Map<string, SpriteFrame[]>,
    deploymentMinRow: number, private place: (x: number, y: number) => void) {
    const width = level.width * level.tileSize, height = level.height * level.tileSize;
    this.viewport = new MapViewport(width, height);
    this.viewport.moveTo(8 * 32, height - 960);
    this.board = this.node('Map', root, 640, 960, 0, 40);
    this.board.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
    this.world = this.node('FarmWorld', this.board, 640, 960);
    this.sprite(this.world, 'Ground', frames.get('map/farm/ground')![0], width, height, width / 2 - 320, 480 - height / 2);
    this.placement = this.node('PlacementArea', this.world, width, height).addComponent(Graphics);
    this.placement.fillColor = new Color(130, 235, 100, 32);
    this.placement.strokeColor = new Color(185, 241, 132, 110); this.placement.lineWidth = 1;
    for (let y = deploymentMinRow; y < level.height; y++) for (let x = 0; x < level.width; x++) {
      if (level.blocked[y][x]) continue;
      this.placement.rect(x * 32 - 320, 480 - (y + 1) * 32, 32, 32); this.placement.fill();
      this.placement.rect(x * 32 - 320, 480 - (y + 1) * 32, 32, 32); this.placement.stroke();
    }
    this.actors = this.node('Actors', this.world, width, height);
    const objects = [...level.trees.map(t => ({ kind: 'tree', x: t.x + 0.5, y: t.y + 1, depthY: t.y + 0.65 })),
      ...(level.props ?? []).map(p => ({ ...p, depthY: p.y }))];
    for (const p of objects) {
      const frame = frames.get(p.kind === 'tree' ? 'map/tree' : 'map/farm/' + p.kind)![0];
      const sprite = this.sprite(this.actors, p.kind, frame, frame.rect.width, frame.rect.height, p.x * 32 - 320, 480 - p.y * 32);
      sprite.node.getComponent(UITransform)!.setAnchorPoint(0.5, 0);
      this.treeDepths.push({ node: sprite.node, x: p.x, y: p.depthY, opacity: sprite.node.addComponent(UIOpacity) });
    }
    const panel = this.node('MinimapPanel', root, 148, 188, 246, 618).addComponent(Graphics);
    panel.fillColor = new Color(22, 33, 28); panel.strokeColor = new Color(128, 142, 99); panel.lineWidth = 2;
    panel.rect(-74, -94, 148, 188); panel.fill(); panel.stroke();
    this.minimap = this.node('FarmMinimap', panel.node, 128, 160, 0, 5);
    this.sprite(this.minimap, 'Terrain', frames.get('map/farm/minimap')![0], 128, 160);
    this.viewFrame = this.node('ViewportFrame', this.minimap, 128, 160).addComponent(Graphics);
    this.markers = this.node('UnitMarkers', this.minimap, 128, 160).addComponent(Graphics);
    for (const [text, x, color] of [['我方', -40, new Color(91, 238, 100)], ['NPC', 25, Color.WHITE]] as const) {
      const g = this.node('LegendSquare', panel.node, 6, 6, x - 19, -83).addComponent(Graphics);
      g.fillColor = color; g.rect(-3, -3, 6, 6); g.fill();
      const label = this.node('Legend', panel.node, 34, 18, x + 4, -83).addComponent(Label);
      label.string = text; label.fontSize = 12; label.lineHeight = 16; label.color = Color.WHITE;
      label.horizontalAlign = Label.HorizontalAlign.CENTER; label.verticalAlign = Label.VerticalAlign.CENTER;
    }
    // The map itself owns gestures; events stop here before reaching placement.
    this.minimap.on(Node.EventType.TOUCH_START, this.minimapStart, this);
    this.minimap.on(Node.EventType.TOUCH_MOVE, this.minimapMove, this);
    this.minimap.on(Node.EventType.TOUCH_END, this.minimapEnd, this);
    this.minimap.on(Node.EventType.TOUCH_CANCEL, this.minimapEnd, this);
    this.board.on(Node.EventType.TOUCH_START, this.panBegin, this);
    this.board.on(Node.EventType.TOUCH_MOVE, this.panMove, this);
    this.board.on(Node.EventType.TOUCH_END, this.panEnd, this);
    this.board.on(Node.EventType.TOUCH_CANCEL, () => { this.panStart = null; this.dragged = false; });
    this.refreshView();
  }
  private node(name: string, parent: Node, w: number, h: number, x = 0, y = 0): Node {
    const node = new Node(name); node.layer = Layers.Enum.UI_2D; parent.addChild(node); node.setPosition(x, y);
    node.addComponent(UITransform).setContentSize(w, h); return node;
  }
  private sprite(parent: Node, name: string, frame: SpriteFrame, w: number, h: number, x = 0, y = 0): Sprite {
    const sprite = this.node(name, parent, w, h, x, y).addComponent(Sprite);
    sprite.sizeMode = Sprite.SizeMode.CUSTOM; sprite.spriteFrame = frame; return sprite;
  }
  private local(event: EventTouch, node: Node): Vec3 {
    const p = event.getLocation(), camera = this.root.getComponent(Canvas)!.cameraComponent!;
    return node.getComponent(UITransform)!.convertToNodeSpaceAR(camera.screenToWorld(new Vec3(p.x, p.y, 0)));
  }
  private panBegin(event: EventTouch): void {
    const p = this.local(event, this.board); this.panStart = { x: p.x, y: p.y, cameraX: this.viewport.x, cameraY: this.viewport.y }; this.dragged = false;
  }
  private panMove(event: EventTouch): void {
    if (!this.panStart) return;
    const p = this.local(event, this.board), dx = p.x - this.panStart.x, dy = p.y - this.panStart.y;
    if (Math.hypot(dx, dy) > 12) this.dragged = true;
    if (this.dragged) { this.viewport.moveTo(this.panStart.cameraX - dx, this.panStart.cameraY + dy); this.refreshView(); }
  }
  private panEnd(event: EventTouch): void {
    if (!this.panStart) return;
    if (!this.dragged) { const p = this.local(event, this.world); this.place((p.x + 320) / 32, (480 - p.y) / 32); }
    this.panStart = null; this.dragged = false;
  }
  private minimapPoint(event: EventTouch): { x: number; y: number } {
    const p = this.local(event, this.minimap); return this.viewport.minimapWorld((p.x + 64) / 128, (80 - p.y) / 160);
  }
  private minimapStart(event: EventTouch): void {
    event.propagationStopped = true;
    const p = this.minimapPoint(event), v = this.viewport;
    const inside = p.x >= v.x && p.x <= v.x + v.width && p.y >= v.y && p.y <= v.y + v.height;
    this.minimapOffset = inside ? { x: p.x - v.x - v.width / 2, y: p.y - v.y - v.height / 2 } : { x: 0, y: 0 };
    if (!inside) { v.centerAt(p.x, p.y); this.refreshView(); }
  }
  private minimapMove(event: EventTouch): void {
    event.propagationStopped = true; if (!this.minimapOffset) return;
    const p = this.minimapPoint(event); this.viewport.centerAt(p.x - this.minimapOffset.x, p.y - this.minimapOffset.y); this.refreshView();
  }
  private minimapEnd(event: EventTouch): void { event.propagationStopped = true; this.minimapOffset = null; }
  private refreshView(): void {
    this.world.setPosition(-this.viewport.x, this.viewport.y);
    const r = this.viewport.normalizedRect, g = this.viewFrame; g.clear();
    const x = -64 + r.x * 128 + 2, y = 80 - (r.y + r.height) * 160 + 2;
    const width = r.width * 128 - 4, height = r.height * 160 - 4;
    g.fillColor = new Color(255, 230, 150, 20); g.rect(x, y, width, height); g.fill();
    g.strokeColor = new Color(10, 20, 13); g.lineWidth = 5; g.rect(x, y, width, height); g.stroke();
    g.strokeColor = new Color(255, 223, 109); g.lineWidth = 2.5; g.rect(x, y, width, height); g.stroke();
  }
  sync(units: Unit[]): void {
    const g = this.markers; g.clear();
    for (const unit of units) {
      g.fillColor = isFriendly(unit) ? new Color(91, 238, 100) : Color.WHITE;
      const x = Math.max(-61.5, Math.min(61.5, unit.x / this.level.width * 128 - 64));
      const y = Math.max(-77.5, Math.min(77.5, 80 - unit.y / this.level.height * 160));
      g.rect(x - 2.5, y - 2.5, 5, 5); g.fill();
    }
  }
  resetView(): void { this.viewport.moveTo(8 * 32, this.viewport.mapHeight - 960); this.refreshView(); }
}
