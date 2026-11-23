/** World coordinates are pixels measured from the map's top-left. UI uses the same
 * view width/height on every device; touch positions are converted by the UI camera. */
export class MapViewport {
  x = 0; y = 0;
  constructor(readonly mapWidth: number, readonly mapHeight: number,
    readonly width = 640, readonly height = 960) {}
  moveTo(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.x = Math.max(0, Math.min(Math.max(0, this.mapWidth - this.width), x));
    this.y = Math.max(0, Math.min(Math.max(0, this.mapHeight - this.height), y));
  }
  centerAt(x: number, y: number): void { this.moveTo(x - this.width / 2, y - this.height / 2); }
  worldFromView(x: number, y: number): { x: number; y: number } { return { x: x + this.x, y: y + this.y }; }
  get normalizedRect(): { x: number; y: number; width: number; height: number } {
    return { x: this.x / this.mapWidth, y: this.y / this.mapHeight,
      width: Math.min(1, this.width / this.mapWidth), height: Math.min(1, this.height / this.mapHeight) };
  }
  minimapWorld(nx: number, ny: number): { x: number; y: number } {
    return { x: Math.max(0, Math.min(1, nx)) * this.mapWidth, y: Math.max(0, Math.min(1, ny)) * this.mapHeight };
  }
}
