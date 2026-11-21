/** Deterministic gameplay model. Coordinates and speeds use map tiles. */
export interface Point { x: number; y: number }
export interface LevelData {
  width: number; height: number; tileSize: number;
  blocked: boolean[][]; trees: Point[]; ground: string[][];
}
export type UnitKind = 'zombie' | 'farmer' | 'farmwoman';
export type Phase = 'ready' | 'running' | 'won';
export type UnitState = 'idle' | 'walk' | 'run' | 'infecting' | 'turning';
/** Sprite rows: north, west, south, east, northwest, northeast, southwest, southeast. */
export type Direction = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const DIRECTIONS = ['up', 'left', 'down', 'right', 'up-left', 'up-right', 'down-left', 'down-right'] as const;
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
/** Map coordinates have positive Y downward; quantize into eight equal 45-degree sectors. */
export function directionForVector(dx: number, dy: number, previous: Direction = 2): Direction {
  if (Math.hypot(dx, dy) < 0.0001) return previous;
  const sector = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8;
  return ([3, 7, 2, 6, 1, 4, 0, 5] as const)[sector];
}
export interface Unit extends Point {
  id: number; kind: UnitKind; state: UnitState; facing: number;
  direction: Direction;
  alerted: boolean; path: Point[]; targetId: number | null;
  grabbedBy: number | null; progress: number; nextDecision: number;
}
export interface GameEvent extends Point { type: 'placed' | 'alert' | 'converted' | 'won'; id: number }
export interface Rules {
  initialZombies: number; farmerCount: number; farmwomanCount: number;
  deploymentMinRow: number; detectionRadius: number;
  humanWalkSpeed: number; humanRunSpeed: number; zombieWalkSpeed: number; zombieRunSpeed: number;
  infectionDuration: number; contactRadius: number; seed: number; humanPositions?: Point[];
  conversionFollowChance: number;
}
export const DEFAULT_RULES: Rules = {
  initialZombies: 2, farmerCount: 10, farmwomanCount: 10,
  deploymentMinRow: 20, detectionRadius: 4,
  humanWalkSpeed: 0.8, humanRunSpeed: 2.2, zombieWalkSpeed: 1, zombieRunSpeed: 2.5,
  infectionDuration: 0.85, contactRadius: 0.6, seed: 20261120,
  conversionFollowChance: 0.5,
};
export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
const center = (p: Point): Point => ({ x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5 });
const sameCell = (a: Point, b: Point): boolean => Math.floor(a.x) === Math.floor(b.x) && Math.floor(a.y) === Math.floor(b.y);
export function isWalkable(blocked: boolean[][], x: number, y: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const cx = Math.floor(x), cy = Math.floor(y);
  return cy >= 0 && cy < blocked.length && cx >= 0 && cx < blocked[cy].length && !blocked[cy][cx];
}
function canStep(blocked: boolean[][], x: number, y: number, dx: number, dy: number): boolean {
  return isWalkable(blocked, x + dx, y + dy) &&
    (!dx || !dy || (isWalkable(blocked, x + dx, y) && isWalkable(blocked, x, y + dy)));
}
/** Eight-neighbour A* with octile distance. Diagonals may not cut blocked corners. */
export function findPath(blocked: boolean[][], start: Point, goal: Point): Point[] {
  if (!isWalkable(blocked, start.x, start.y) || !isWalkable(blocked, goal.x, goal.y)) return [];
  const h = blocked.length, w = blocked[0].length, gx = Math.floor(goal.x), gy = Math.floor(goal.y);
  const source = Math.floor(start.y) * w + Math.floor(start.x), destination = gy * w + gx;
  if (source === destination) return [];
  const scores = new Float64Array(w * h).fill(Infinity), from = new Int32Array(w * h).fill(-1);
  const closed = new Uint8Array(w * h), queued = new Uint8Array(w * h), open = [source];
  const estimate = (id: number): number => {
    const dx = Math.abs(id % w - gx), dy = Math.abs(Math.floor(id / w) - gy);
    return scores[id] + Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
  };
  scores[source] = 0; queued[source] = 1;
  while (open.length) {
    let best = 0;
    for (let i = 1; i < open.length; i++) if (estimate(open[i]) < estimate(open[best])) best = i;
    const current = open.splice(best, 1)[0];
    if (current === destination) {
      const route: Point[] = [];
      for (let n = destination; n !== source; n = from[n]) route.push({ x: n % w + 0.5, y: Math.floor(n / w) + 0.5 });
      return route.reverse();
    }
    closed[current] = 1;
    const x = current % w, y = Math.floor(current / w);
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = x + dx, ny = y + dy;
      if (!canStep(blocked, x, y, dx, dy)) continue;
      const n = ny * w + nx, cost = scores[current] + (dx && dy ? Math.SQRT2 : 1);
      if (!closed[n] && cost < scores[n]) {
        scores[n] = cost; from[n] = current;
        if (!queued[n]) { open.push(n); queued[n] = 1; }
      }
    }
  }
  return [];
}
export class Simulation {
  readonly level: LevelData; readonly rules: Rules;
  units: Unit[] = []; phase: Phase = 'ready'; paused = false; elapsed = 0;
  remainingZombies = 0; converted = 0; totalHumans = 0;
  private clock = 0; private accumulator = 0; private nextId = 1; private randomState = 1;
  private events: GameEvent[] = [];
  private escapePlans = new Map<number, { goal: Point; until: number; trail: Point[] }>();
  private openness: number[][];
  constructor(level: LevelData, rules: Partial<Rules> = {}) {
    this.level = level; this.rules = { ...DEFAULT_RULES, ...rules };
    if (this.rules.conversionFollowChance < 0 || this.rules.conversionFollowChance > 1 || !Number.isFinite(this.rules.conversionFollowChance)) {
      throw Error('转化后的跟随概率必须在 0 到 1 之间');
    }
    // Static local clearance: prefer room to turn over lakeshores, trunks and map corners.
    this.openness = level.blocked.map((row, y) => row.map((blocked, x) => {
      if (blocked) return 0;
      let clear = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        if (isWalkable(level.blocked, x + dx, y + dy)) clear++;
      }
      return clear / 25;
    }));
    this.reset();
  }
  reset(seed = this.rules.seed): void {
    this.units = []; this.phase = 'ready'; this.paused = false; this.elapsed = 0;
    this.clock = 0; this.accumulator = 0; this.converted = 0; this.nextId = 1;
    this.rules.seed = seed >>> 0;
    this.remainingZombies = this.rules.initialZombies; this.randomState = this.rules.seed; this.events = [];
    this.escapePlans.clear();
    this.totalHumans = this.rules.farmerCount + this.rules.farmwomanCount;
    const positions = this.rules.humanPositions ?? this.chooseSpawns();
    if (positions.length !== this.totalHumans) throw Error('NPC 出生点数量与配置不一致');
    positions.forEach((p, i) => {
      if (!isWalkable(this.level.blocked, p.x, p.y)) throw Error('NPC 出生点不可通行：' + i);
      this.units.push(this.makeUnit(i < this.rules.farmerCount ? 'farmer' : 'farmwoman', p.x, p.y));
    });
  }
  get zombieCount(): number { return this.units.filter(u => u.kind === 'zombie').length; }
  get humanCount(): number { return this.totalHumans - this.converted; }
  drainEvents(): GameEvent[] { const output = this.events; this.events = []; return output; }
  placementError(x: number, y: number): string | null {
    if (this.phase === 'won') return '本关已完成';
    if (this.paused) return '请先继续游戏';
    if (!isWalkable(this.level.blocked, x, y)) return '湖泊和树干不能放置';
    if (y < this.rules.deploymentMinRow) return '请放在下方绿色区域';
    if (this.remainingZombies <= 0) return '初始僵尸已用完，观察感染扩散';
    if (this.units.some(u => distance(u, center({ x, y })) < 0.65)) return '这里有人，请选择旁边的空地';
    return null;
  }
  deploy(x: number, y: number): { ok: boolean; reason: string | null } {
    const reason = this.placementError(x, y);
    if (reason) return { ok: false, reason };
    const p = center({ x, y }), unit = this.makeUnit('zombie', p.x, p.y);
    this.units.push(unit); this.remainingZombies--; this.phase = 'running';
    this.events.push({ type: 'placed', ...p, id: unit.id });
    return { ok: true, reason: null };
  }
  togglePause(): void { if (this.phase !== 'won') this.paused = !this.paused; }
  advance(seconds: number): void {
    if (this.phase === 'won' || this.paused || !Number.isFinite(seconds) || seconds <= 0) return;
    this.accumulator += Math.min(seconds, 0.25);
    const step = 1 / 30;
    while (this.accumulator + 1e-9 >= step) {
      this.tick(step); this.accumulator -= step;
      if ((this.phase as Phase) === 'won') break;
    }
  }
  private makeUnit(kind: UnitKind, x: number, y: number): Unit {
    return { id: this.nextId++, kind, x, y, state: 'idle', facing: 1, direction: 2, alerted: false,
      path: [], targetId: null, grabbedBy: null, progress: 0, nextDecision: 0 };
  }
  private random(): number {
    this.randomState = (Math.imul(this.randomState, 1664525) + 1013904223) >>> 0;
    return this.randomState / 4294967296;
  }
  private chooseSpawns(): Point[] {
    const pool: Point[] = [];
    for (let y = 1; y < this.level.height - 1; y++) for (let x = 1; x < this.level.width - 1; x++) {
      if (isWalkable(this.level.blocked, x, y)) pool.push({ x: x + 0.5, y: y + 0.5 });
    }
    const origin = pool.find(p => p.y >= this.rules.deploymentMinRow);
    if (!origin) throw Error('地图没有可放置区域');
    const reachable = pool.filter(p => sameCell(p, origin) || findPath(this.level.blocked, origin, p).length > 0);
    for (let i = reachable.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [reachable[i], reachable[j]] = [reachable[j], reachable[i]];
    }
    if (reachable.length < this.totalHumans) throw Error('地图无法容纳所有 NPC');
    return reachable.slice(0, this.totalHumans);
  }
  private tick(dt: number): void {
    this.clock += dt;
    if (this.phase === 'running') this.elapsed += dt;
    const humans = this.units.filter(u => u.kind !== 'zombie'), zombies = this.units.filter(u => u.kind === 'zombie');
    for (const human of humans) this.updateHuman(human, zombies, dt);
    for (const zombie of zombies) this.updateZombie(zombie, dt);
    // Commit after contacts, preventing duplicate conversions by simultaneous attackers.
    const conversions: { newborn: Unit; captor: Unit | undefined }[] = [];
    for (const human of humans) {
      if (human.grabbedBy === null) continue;
      human.progress += dt / this.rules.infectionDuration;
      if (human.progress < 1) continue;
      const captor = this.units.find(u => u.id === human.grabbedBy);
      if (captor) { captor.targetId = null; captor.nextDecision = 0; captor.state = 'idle'; }
      human.kind = 'zombie'; human.state = 'idle'; human.grabbedBy = null; human.progress = 0;
      human.path = []; human.targetId = null; human.nextDecision = 0; human.alerted = false; this.converted++;
      this.escapePlans.delete(human.id);
      conversions.push({ newborn: human, captor });
      this.events.push({ type: 'converted', x: human.x, y: human.y, id: human.id });
    }
    // All conversions finish first, so nobody chooses another newly converted unit.
    for (const { newborn, captor } of conversions) {
      if (captor) this.acquireNearestTarget(captor);
      this.assignConvertedTarget(newborn, captor?.targetId ?? null);
    }
    if (this.totalHumans > 0 && this.converted === this.totalHumans) {
      this.phase = 'won'; this.events.push({ type: 'won', x: 0, y: 0, id: 0 });
    }
  }
  private updateHuman(human: Unit, zombies: Unit[], dt: number): void {
    if (human.grabbedBy !== null) { human.state = 'turning'; human.path = []; return; }
    const nearest = zombies.reduce<Unit | null>((best, z) => !best || distance(z, human) < distance(best, human) ? z : best, null);
    if (!human.alerted && nearest && distance(nearest, human) <= this.rules.detectionRadius) {
      human.alerted = true; human.nextDecision = 0;
      this.events.push({ type: 'alert', x: human.x, y: human.y, id: human.id });
    }
    if (!human.path.length || this.clock >= human.nextDecision) {
      human.nextDecision = this.clock + (human.alerted ? 0.55 : 2 + this.random() * 2);
      if (human.alerted && nearest) this.planEscape(human, zombies);
      else for (let i = 0; i < 16; i++) {
        const p = { x: Math.floor(human.x + (this.random() - 0.5) * 7) + 0.5,
          y: Math.floor(human.y + (this.random() - 0.5) * 7) + 0.5 };
        if (!sameCell(p, human) && this.setRoute(human, p)) break;
      }
    }
    this.move(human, human.alerted ? this.rules.humanRunSpeed : this.rules.humanWalkSpeed, dt, human.alerted);
  }
  private planEscape(human: Unit, zombies: Unit[]): void {
    const previous = this.escapePlans.get(human.id);
    const safety = (p: Point): number => Math.min(...zombies.map(z => distance(z, p)));
    // Commit briefly to an escape lane instead of zigzagging on every thinking tick.
    if (previous && this.clock < previous.until && human.path.length && distance(human, previous.goal) > 0.7 &&
      safety(human.path[0]) > 1.1 && safety(previous.goal) > 1.5) return;
    const trail = [...(previous?.trail ?? []), { x: human.x, y: human.y }].slice(-6);
    const heading = human.path[0] ?? human;
    const hx = heading.x - human.x, hy = heading.y - human.y, headingLength = Math.hypot(hx, hy);
    // Dijkstra distance keeps the search radius equal for straight and diagonal escape.
    const start = center(human), queue = [{ ...start, cost: 0 }], costs = new Map<string, number>();
    const candidates: { point: Point; cost: number; score: number }[] = [];
    costs.set(start.x + ',' + start.y, 0);
    while (queue.length) {
      let index = 0;
      for (let i = 1; i < queue.length; i++) if (queue[i].cost < queue[index].cost) index = i;
      const p = queue.splice(index, 1)[0];
      if (p.cost > costs.get(p.x + ',' + p.y)!) continue;
      if (p.cost > 0) {
        const dx = p.x - human.x, dy = p.y - human.y;
        const inertia = headingLength ? (dx * hx + dy * hy) / (Math.hypot(dx, dy) * headingLength || 1) : 0;
        const retracing = trail.reduce((sum, point) => sum + Math.max(0, 2 - distance(p, point)), 0);
        // Safety saturates: once reasonably safe, open ground matters more than another corner.
        const score = Math.min(safety(p), 6) + this.openness[Math.floor(p.y)][Math.floor(p.x)] * 4 +
          inertia * 0.7 - retracing * 0.45 + this.random() * 0.35;
        candidates.push({ point: p, cost: p.cost, score });
      }
      for (const [dx, dy] of NEIGHBOURS) {
        const x = p.x + dx, y = p.y + dy, key = x + ',' + y;
        const cost = p.cost + (dx && dy ? Math.SQRT2 : 1);
        if (cost <= 5 && cost < (costs.get(key) ?? Infinity) && canStep(this.level.blocked, p.x, p.y, dx, dy)) {
          costs.set(key, cost); queue.push({ x, y, cost });
        }
      }
    }
    // Never choose the current cell as a hiding place. In tight passages use the longest
    // available exit; a physically sealed cell cannot be escaped without teleportation.
    const longest = Math.max(0, ...candidates.map(p => p.cost));
    const exits = candidates.filter(p => p.cost >= Math.min(3, longest)).sort((a, b) => b.score - a.score);
    for (const exit of exits) {
      if (this.setRoute(human, exit.point)) {
        this.escapePlans.set(human.id, { goal: exit.point, until: this.clock + 1.4, trail });
        return;
      }
    }
  }
  private availableTargets(zombie: Unit): Unit[] {
    return this.units.filter(u => u.kind !== 'zombie' && u.grabbedBy === null)
      .sort((a, b) => distance(a, zombie) - distance(b, zombie) || a.id - b.id);
  }
  private assignTarget(zombie: Unit, target: Unit): boolean {
    if (!this.setRoute(zombie, target)) return false;
    zombie.targetId = target.id; zombie.nextDecision = this.clock + 0.35;
    return true;
  }
  private acquireNearestTarget(zombie: Unit): Unit | undefined {
    zombie.targetId = null;
    for (const target of this.availableTargets(zombie)) if (this.assignTarget(zombie, target)) return target;
    zombie.path = []; return undefined;
  }
  private assignConvertedTarget(zombie: Unit, sharedId: number | null): void {
    const candidates = this.availableTargets(zombie), shared = candidates.find(u => u.id === sharedId);
    if (!shared) { this.acquireNearestTarget(zombie); return; }
    const follows = this.random() < this.rules.conversionFollowChance;
    if (follows && this.assignTarget(zombie, shared)) return;
    const others = candidates.filter(u => u.id !== sharedId);
    // Shuffle then take the first reachable NPC: uniform among reachable alternatives.
    for (let i = others.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [others[i], others[j]] = [others[j], others[i]];
    }
    for (const target of others) if (this.assignTarget(zombie, target)) return;
    if (!this.assignTarget(zombie, shared)) this.acquireNearestTarget(zombie);
  }
  private updateZombie(zombie: Unit, dt: number): void {
    let target = this.units.find(u => u.id === zombie.targetId && u.kind !== 'zombie' && (u.grabbedBy === null || u.grabbedBy === zombie.id));
    if (target?.grabbedBy === zombie.id) { zombie.state = 'infecting'; return; }
    if (!target) target = this.acquireNearestTarget(zombie);
    else if (this.clock >= zombie.nextDecision || !zombie.path.length) {
      zombie.nextDecision = this.clock + 0.35;
      // Refresh the path, not the choice. Otherwise the 50/50 split lasts only 0.35s.
      if (!this.setRoute(zombie, target)) target = this.acquireNearestTarget(zombie);
    }
    if (!target) { zombie.state = 'idle'; zombie.path = []; return; }
    if (distance(zombie, target) <= this.rules.contactRadius) {
      target.grabbedBy = zombie.id; target.state = 'turning'; target.path = [];
      zombie.state = 'infecting'; zombie.path = []; return;
    }
    if (!zombie.path.length) this.setRoute(zombie, target);
    this.move(zombie, target.alerted ? this.rules.zombieRunSpeed : this.rules.zombieWalkSpeed, dt, target.alerted);
  }
  private setRoute(unit: Unit, destination: Point): boolean {
    if (!isWalkable(this.level.blocked, destination.x, destination.y)) return false;
    // Finish the current segment before turning; do not repeatedly pull back to a cell centre.
    const anchor = unit.path[0] ?? center(unit), path = findPath(this.level.blocked, anchor, destination);
    if (!sameCell(anchor, destination) && !path.length) return false;
    unit.path = distance(unit, anchor) > 0.001 ? [{ x: anchor.x, y: anchor.y }, ...path] : path;
    const last = unit.path[unit.path.length - 1] ?? unit;
    if (distance(last, destination) > 0.001) unit.path.push({ x: destination.x, y: destination.y });
    return true;
  }
  private move(unit: Unit, speed: number, dt: number, running: boolean): void {
    let remaining = speed * dt;
    unit.state = unit.path.length ? (running ? 'run' : 'walk') : 'idle';
    while (remaining > 0 && unit.path.length) {
      const next = unit.path[0], dx = next.x - unit.x, dy = next.y - unit.y, d = Math.hypot(dx, dy);
      if (Math.abs(dx) > 0.001) unit.facing = dx >= 0 ? 1 : -1;
      if (d < 0.0001) { unit.path.shift(); continue; }
      unit.direction = directionForVector(dx, dy, unit.direction);
      const ratio = Math.min(1, remaining / d), x = unit.x + dx * ratio, y = unit.y + dy * ratio;
      if (!isWalkable(this.level.blocked, x, y)) { unit.path = []; unit.nextDecision = 0; return; }
      unit.x = x; unit.y = y; remaining -= d * ratio;
      if (ratio === 1) unit.path.shift();
    }
  }
}
