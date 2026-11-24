export type GestureMode = 'idle' | 'pending' | 'pan' | 'continuous';
/** Uses real time so game speed never changes the input threshold or summon frequency. */
export class SummonGesture {
  static readonly holdSeconds = .45;
  static readonly repeatSeconds = .18;
  mode: GestureMode = 'idle';
  elapsed = 0;
  dx = 0; dy = 0;
  private pointer: number | null = null;
  private origin = { x: 0, y: 0 };
  private nextRepeat = SummonGesture.holdSeconds;
  private allowHold = false;
  begin(id: number, x: number, y: number, allowHold: boolean): boolean {
    if (this.pointer !== null) return false;
    this.pointer = id; this.origin = { x, y }; this.dx = this.dy = this.elapsed = 0;
    this.allowHold = allowHold; this.nextRepeat = SummonGesture.holdSeconds; this.mode = 'pending'; return true;
  }
  move(id: number, x: number, y: number): boolean {
    if (this.pointer !== id) return false;
    this.dx = x - this.origin.x; this.dy = y - this.origin.y;
    if (this.mode === 'pending' && Math.hypot(this.dx, this.dy) > 12) this.mode = 'pan';
    return true;
  }
  advance(dt: number): number {
    if (!this.allowHold || !['pending', 'continuous'].includes(this.mode) || !Number.isFinite(dt) || dt <= 0) return 0;
    this.elapsed += Math.min(dt, .25);
    let summons = 0;
    while (this.elapsed + 1e-9 >= this.nextRepeat) {
      this.mode = 'continuous'; this.nextRepeat += SummonGesture.repeatSeconds; summons++;
    }
    return summons;
  }
  end(id: number): GestureMode {
    if (this.pointer !== id) return 'idle';
    const mode = this.mode; this.cancel(); return mode;
  }
  cancel(): void { this.pointer = null; this.mode = 'idle'; this.elapsed = this.dx = this.dy = 0; }
}
