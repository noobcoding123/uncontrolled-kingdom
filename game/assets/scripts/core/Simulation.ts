import { parseUnitConfig, UnitProfile } from './UnitConfig';
/** Deterministic gameplay model. Coordinates and speeds use map tiles. */
export interface Point { x: number; y: number }
export interface LevelData {
  width: number; height: number; tileSize: number;
  blocked: boolean[][]; trees: Point[]; ground: string[][];
  props?: { kind: string; x: number; y: number }[];
  soldierSpawns?: Point[];
  spawnArea?: { minX: number; maxX: number; minY: number; maxY: number };
  gameplay?: { farmerCount: number; farmwomanCount: number; deploymentMinRow: number;
    initialZombies: number; initialSkeletons: number; initialBrutes?: number };
}
export type SummonKind = 'zombie' | 'skeleton' | 'brute';
export type UnitKind = SummonKind | 'farmer' | 'farmwoman' | 'soldier';
export const isFriendly = (unit: { kind: UnitKind }): boolean => unit.kind === 'zombie' || unit.kind === 'skeleton' || unit.kind === 'brute';
export type Phase = 'ready' | 'running' | 'won' | 'lost';
export type UnitState = 'idle' | 'walk' | 'run' | 'attacking' | 'captured' | 'recovering';
export interface CombatStats {
  hp: number; maxHp: number; attackDamage: number; attackInterval: number; infectsOnKill: boolean;
  mana: number; maxMana: number;
}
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
export interface Unit extends Point, CombatStats {
  id: number; kind: UnitKind; state: UnitState; facing: number;
  direction: Direction;
  alerted: boolean; path: Point[]; targetId: number | null;
  grabbedBy: number | null; attackElapsed: number; nextDecision: number;
  stamina: number; maxStamina: number; staminaCooldown: number;
}
/** Persistent battlefield remains; separate from live units and ready for a future resurrection system. */
export interface Remains extends Point {
  id: number; sourceUnitId: number; sourceKind: UnitKind; createdAt: number;
  revivable: true; state: 'available';
}
export type GameEvent = Point & { id: number } & (
  { type: 'placed' | 'alert' | 'converted' | 'won' | 'lost' } |
  { type: 'hit'; sourceId: number; damage: number; remainingHp: number; direction: Direction } |
  { type: 'died'; sourceId: number; friendly: boolean }
);
export interface Rules {
  initialZombies: number; initialSkeletons: number; initialBrutes: number; farmerCount: number; farmwomanCount: number;
  deploymentMinRow: number; detectionRadius: number;
  humanWalkSpeed: number; humanRunSpeed: number; zombieRunSpeed: number; skeletonRunSpeed: number;
  zombieAttackDamage: number; zombieMaxHp: number; humanMaxHp: number; zombieAttackInterval: number;
  skeletonMaxHp: number; skeletonAttackDamage: number; skeletonAttackInterval: number;
  bruteAttackDamage: number; bruteRunDuration: number; bruteRecoveryTime: number;
  soldierCount: number; soldierMaxHp: number; soldierAttackDamage: number;
  soldierAttackSpeedMultiplier: number; soldierRunSpeed: number; soldierPositions?: Point[];
  contactRadius: number; seed: number; humanPositions?: Point[];
  conversionFollowChance: number;
  unitStats?: Record<UnitKind, UnitProfile>;
}
export const DEFAULT_RULES: Rules = {
  initialZombies: 2, initialSkeletons: 0, initialBrutes: 0, farmerCount: 5, farmwomanCount: 5,
  deploymentMinRow: 20, detectionRadius: 4,
  humanWalkSpeed: 0.8 * 1.5, humanRunSpeed: 2.2 * 1.5, zombieRunSpeed: 2.5 * 1.5, skeletonRunSpeed: 2.5 * 1.5,
  // Two delayed hits at 0.425s and 0.85s preserve the original contact-to-infection duration.
  zombieAttackDamage: 5, zombieMaxHp: 10, humanMaxHp: 10, zombieAttackInterval: 0.85 / 2,
  skeletonMaxHp: 5, skeletonAttackDamage: 10, skeletonAttackInterval: 0.425,
  bruteAttackDamage: 15, bruteRunDuration: 5, bruteRecoveryTime: 1.5,
  soldierCount: 0, soldierMaxHp: 15, soldierAttackDamage: 5,
  soldierAttackSpeedMultiplier: 1.2, soldierRunSpeed: 3.3,
  contactRadius: 0.6, seed: 20261120,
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
/** Supercover grid traversal: a straight chase may not cross water, walls or a blocked corner. */
export function canTravelStraight(blocked: boolean[][], start: Point, goal: Point): boolean {
  if (!isWalkable(blocked, start.x, start.y) || !isWalkable(blocked, goal.x, goal.y)) return false;
  let x = Math.floor(start.x), y = Math.floor(start.y);
  const gx = Math.floor(goal.x), gy = Math.floor(goal.y), dx = goal.x - start.x, dy = goal.y - start.y;
  const sx = Math.sign(dx), sy = Math.sign(dy), tx = dx ? 1 / Math.abs(dx) : Infinity, ty = dy ? 1 / Math.abs(dy) : Infinity;
  let nextX = dx ? ((sx > 0 ? x + 1 : x) - start.x) / dx : Infinity;
  let nextY = dy ? ((sy > 0 ? y + 1 : y) - start.y) / dy : Infinity;
  let stepsLeft = Math.abs(gx - x) + Math.abs(gy - y) + 1;
  while ((x !== gx || y !== gy) && stepsLeft-- > 0) {
    // A target may lie exactly on a grid boundary; never step past its final row/column.
    if (x === gx) nextX = Infinity;
    if (y === gy) nextY = Infinity;
    if (Math.abs(nextX - nextY) < 1e-9) {
      if (!canStep(blocked, x, y, sx, sy)) return false;
      x += sx; y += sy; nextX += tx; nextY += ty;
    } else if (nextX < nextY) {
      x += sx; nextX += tx; if (!isWalkable(blocked, x, y)) return false;
    } else {
      y += sy; nextY += ty; if (!isWalkable(blocked, x, y)) return false;
    }
  }
  return x === gx && y === gy;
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
  units: Unit[] = []; remains: Remains[] = []; phase: Phase = 'ready'; paused = false; elapsed = 0;
  remainingZombies = 0; remainingSkeletons = 0; remainingBrutes = 0; converted = 0; deadHumans = 0; deadFriendlies = 0; totalHumans = 0;
  private clock = 0; private accumulator = 0; private nextId = 1; private randomState = 1;
  private events: GameEvent[] = [];
  private escapePlans = new Map<number, { goal: Point; until: number; trail: Point[] }>();
  private openness: number[][];
  constructor(level: LevelData, rules: Partial<Rules> = {}) {
    this.level = level; this.rules = { ...DEFAULT_RULES, ...rules };
    if (this.rules.unitStats) this.rules.unitStats = parseUnitConfig({ version: 1, units: this.rules.unitStats }).units;
    if (this.rules.conversionFollowChance < 0 || this.rules.conversionFollowChance > 1 || !Number.isFinite(this.rules.conversionFollowChance)) {
      throw Error('转化后的跟随概率必须在 0 到 1 之间');
    }
    for (const key of ['zombieAttackDamage', 'zombieMaxHp', 'humanMaxHp', 'zombieAttackInterval',
      'skeletonMaxHp', 'skeletonAttackDamage', 'skeletonAttackInterval', 'bruteAttackDamage', 'bruteRunDuration', 'bruteRecoveryTime',
      'soldierMaxHp', 'soldierAttackDamage', 'soldierAttackSpeedMultiplier'] as const) {
      if (!Number.isFinite(this.rules[key]) || this.rules[key] <= 0) throw Error('战斗数值必须为正数：' + key);
    }
    if (!Number.isInteger(this.rules.soldierCount) || this.rules.soldierCount < 0 ||
      !Number.isFinite(this.rules.soldierRunSpeed) || this.rules.soldierRunSpeed < 0) throw Error('士兵数量与移速必须有效');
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
    this.remains = [];
    this.units = []; this.phase = 'ready'; this.paused = false; this.elapsed = 0;
    this.clock = 0; this.accumulator = 0; this.converted = 0; this.deadHumans = 0; this.nextId = 1;
    this.deadFriendlies = 0;
    this.rules.seed = seed >>> 0;
    this.remainingZombies = this.rules.initialZombies; this.randomState = this.rules.seed; this.events = [];
    this.remainingSkeletons = this.rules.initialSkeletons;
    this.remainingBrutes = this.rules.initialBrutes;
    this.escapePlans.clear();
    const civilians = this.rules.farmerCount + this.rules.farmwomanCount;
    this.totalHumans = civilians + this.rules.soldierCount;
    const randomPositions = !this.rules.humanPositions || (this.rules.soldierCount > 0 && !this.rules.soldierPositions) ? this.chooseSpawns() : [];
    const humanPositions = this.rules.humanPositions ?? randomPositions.slice(0, civilians);
    const soldierPositions = this.rules.soldierPositions ?? randomPositions.slice(civilians);
    if (humanPositions.length !== civilians || soldierPositions.length !== this.rules.soldierCount) throw Error('NPC 出生点数量与配置不一致');
    const positions = [...humanPositions, ...soldierPositions];
    positions.forEach((p, i) => {
      if (!isWalkable(this.level.blocked, p.x, p.y)) throw Error('NPC 出生点不可通行：' + i);
      const kind = i >= civilians ? 'soldier' : i < this.rules.farmerCount ? 'farmer' : 'farmwoman';
      this.units.push(this.makeUnit(kind, p.x, p.y));
    });
  }
  get zombieCount(): number { return this.units.filter(u => u.kind === 'zombie').length; }
  get skeletonCount(): number { return this.units.filter(u => u.kind === 'skeleton').length; }
  get bruteCount(): number { return this.units.filter(u => u.kind === 'brute').length; }
  get friendlyCount(): number { return this.zombieCount + this.skeletonCount + this.bruteCount; }
  get soldierCount(): number { return this.units.filter(unit => unit.kind === 'soldier').length; }
  get finished(): boolean { return this.phase === 'won' || this.phase === 'lost'; }
  get remainingSummons(): number { return this.remainingZombies + this.remainingSkeletons + this.remainingBrutes; }
  stock(kind: SummonKind): number { return kind === 'zombie' ? this.remainingZombies : kind === 'brute' ? this.remainingBrutes : this.remainingSkeletons; }
  get humanCount(): number { return this.totalHumans - this.converted - this.deadHumans; }
  drainEvents(): GameEvent[] { const output = this.events; this.events = []; return output; }
  placementError(x: number, y: number, kind: SummonKind = 'zombie'): string | null {
    if (this.finished) return '本关已结束';
    if (this.paused) return '请先继续游戏';
    if (!isWalkable(this.level.blocked, x, y)) return this.level.props?.length ? '湖泊、建筑、围栏和树干不能放置' : '湖泊和树干不能放置';
    if (y < this.rules.deploymentMinRow) return '请放在下方绿色区域';
    if (this.stock(kind) <= 0) return kind === 'zombie' ? '僵尸召唤次数已用完' : kind === 'brute' ? '大块头僵尸召唤次数已用完' : '骷髅兵召唤次数已用完';
    if (this.units.some(u => distance(u, center({ x, y })) < 0.65)) return '这里有人，请选择旁边的空地';
    return null;
  }
  deploy(x: number, y: number, kind: SummonKind = 'zombie'): { ok: boolean; reason: string | null } {
    const reason = this.placementError(x, y, kind);
    if (reason) return { ok: false, reason };
    const p = center({ x, y }), unit = this.makeUnit(kind, p.x, p.y);
    this.units.push(unit);
    if (kind === 'zombie') this.remainingZombies--; else if (kind === 'brute') this.remainingBrutes--; else this.remainingSkeletons--;
    this.phase = 'running';
    this.events.push({ type: 'placed', ...p, id: unit.id });
    return { ok: true, reason: null };
  }
  togglePause(): void { if (!this.finished) this.paused = !this.paused; }
  advance(seconds: number): void {
    if (this.finished || this.paused || !Number.isFinite(seconds) || seconds <= 0) return;
    this.accumulator += Math.min(seconds, 0.25);
    const step = 1 / 30;
    while (this.accumulator + 1e-9 >= step) {
      this.tick(step); this.accumulator -= step;
      if (this.finished) break;
    }
  }
  private makeUnit(kind: UnitKind, x: number, y: number): Unit {
    return { id: this.nextId++, kind, x, y, state: 'idle', facing: 1, direction: 2, alerted: false,
      path: [], targetId: null, grabbedBy: null, attackElapsed: 0, nextDecision: 0,
      stamina: kind === 'brute' ? this.rules.bruteRunDuration : 0,
      maxStamina: kind === 'brute' ? this.rules.bruteRunDuration : 0, staminaCooldown: 0, ...this.combatStats(kind) };
  }
  private combatStats(kind: UnitKind): CombatStats {
    const profile = this.rules.unitStats?.[kind];
    if (profile) return { hp: profile.maxHp, maxHp: profile.maxHp, attackDamage: profile.attackDamage,
      attackInterval: profile.attacksPerSecond > 0 ? 1 / profile.attacksPerSecond : 0,
      mana: profile.maxMana, maxMana: profile.maxMana, infectsOnKill: kind === 'zombie' || kind === 'brute' };
    const mana = { mana: 0, maxMana: 0 };
    if (kind === 'brute') return { ...mana, hp: this.rules.zombieMaxHp * 3, maxHp: this.rules.zombieMaxHp * 3,
      attackDamage: this.rules.bruteAttackDamage, attackInterval: this.rules.zombieAttackInterval, infectsOnKill: true };
    if (kind === 'soldier') return { ...mana, hp: this.rules.soldierMaxHp, maxHp: this.rules.soldierMaxHp,
      attackDamage: this.rules.soldierAttackDamage,
      attackInterval: this.rules.zombieAttackInterval / this.rules.soldierAttackSpeedMultiplier, infectsOnKill: false };
    if (kind === 'skeleton') return { ...mana, hp: this.rules.skeletonMaxHp, maxHp: this.rules.skeletonMaxHp,
      attackDamage: this.rules.skeletonAttackDamage, attackInterval: this.rules.skeletonAttackInterval, infectsOnKill: false };
    const zombie = kind === 'zombie', maxHp = zombie ? this.rules.zombieMaxHp : this.rules.humanMaxHp;
    return { ...mana, hp: maxHp, maxHp, attackDamage: zombie ? this.rules.zombieAttackDamage : 0,
      attackInterval: zombie ? this.rules.zombieAttackInterval : 0, infectsOnKill: zombie };
  }
  private random(): number {
    this.randomState = (Math.imul(this.randomState, 1664525) + 1013904223) >>> 0;
    return this.randomState / 4294967296;
  }
  private chooseSpawns(): Point[] {
    const pool: Point[] = [];
    for (let y = 1; y < this.level.height - 1; y++) for (let x = 1; x < this.level.width - 1; x++) {
      const point = { x: x + .5, y: y + .5 };
      if (isWalkable(this.level.blocked, x, y) && !this.rules.soldierPositions?.some(soldier => distance(soldier, point) < .65)) pool.push(point);
    }
    const origin = pool.find(p => p.y >= this.rules.deploymentMinRow);
    if (!origin) throw Error('地图没有可放置区域');
    // One flood fill instead of one A* per tile: large farm maps stay cheap to start.
    const visited = new Set<string>(), queue = [origin]; visited.add(origin.x + ',' + origin.y);
    for (let i = 0; i < queue.length; i++) {
      const p = queue[i];
      for (const [dx, dy] of NEIGHBOURS) {
        const x = p.x + dx, y = p.y + dy, key = x + ',' + y;
        if (!visited.has(key) && canStep(this.level.blocked, p.x, p.y, dx, dy)) {
          visited.add(key); queue.push({ x, y });
        }
      }
    }
    const area = this.level.spawnArea;
    const reachable = pool.filter(p => visited.has(p.x + ',' + p.y) && (!area ||
      p.x >= area.minX && p.x <= area.maxX + 1 && p.y >= area.minY && p.y <= area.maxY + 1));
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
    for (const unit of this.units) if (unit.kind === 'brute' && unit.staminaCooldown > 0) {
      unit.staminaCooldown = Math.max(0, unit.staminaCooldown - dt);
      if (unit.staminaCooldown < 1e-9) { unit.staminaCooldown = 0; unit.stamina = unit.maxStamina; }
    }
    const humans = this.units.filter(u => !isFriendly(u)), zombies = this.units.filter(isFriendly);
    for (const human of humans) {
      if (human.kind === 'soldier') this.updateSoldier(human, dt);
      else this.updateHuman(human, zombies, dt);
    }
    for (const zombie of zombies) this.updateFriendly(zombie, dt);
    // Contacts are assigned before attacks; a target has only one captor, preserving the
    // original capture behaviour and preventing a crowd from skipping the second hit.
    const conversions: { newborn: Unit; captor: Unit | undefined }[] = [];
    for (const human of humans) {
      if (human.kind === 'soldier') continue;
      if (human.grabbedBy === null) continue;
      const captor = this.units.find(u => u.id === human.grabbedBy);
      if (!captor || captor.hp <= 0 || captor.targetId !== human.id || captor.attackDamage <= 0 ||
        !Number.isFinite(captor.attackInterval) || captor.attackInterval <= 0 || distance(captor, human) > this.rules.contactRadius + 1e-6) {
        human.grabbedBy = null; human.state = 'idle'; human.nextDecision = 0;
        if (captor) captor.attackElapsed = 0;
        continue;
      }
      captor.attackElapsed += dt;
      while (captor.attackElapsed + 1e-9 >= captor.attackInterval && !isFriendly(human) && human.hp > 0) {
        // Keep overshoot: rounding each cooldown separately would change attack speed.
        captor.attackElapsed -= captor.attackInterval;
        const outcome = this.resolveHit(captor, human);
        if (outcome === 'converted') conversions.push({ newborn: human, captor });
        if (outcome !== 'damaged') { this.releaseTarget(captor); break; }
      }
    }
    // Armed opponents trade blows without the villagers' exclusive capture lock.
    // Every fighter owns its cooldown, so several undead can surround a soldier.
    const fighters = this.units.filter(unit => unit.state === 'attacking' &&
      (unit.kind === 'soldier' || this.units.find(target => target.id === unit.targetId)?.kind === 'soldier'));
    for (const fighter of fighters) {
      if (fighter.hp <= 0 || !this.units.includes(fighter)) continue;
      const target = this.units.find(unit => unit.id === fighter.targetId && unit.hp > 0 && isFriendly(unit) !== isFriendly(fighter));
      if (!target || distance(fighter, target) > this.rules.contactRadius + 1e-6) {
        this.releaseTarget(fighter); continue;
      }
      fighter.attackElapsed += dt;
      while (fighter.attackElapsed + 1e-9 >= fighter.attackInterval && target.hp > 0 && isFriendly(target) !== isFriendly(fighter)) {
        fighter.attackElapsed -= fighter.attackInterval;
        const outcome = this.resolveHit(fighter, target);
        if (outcome === 'converted') conversions.push({ newborn: target, captor: fighter });
        if (outcome !== 'damaged') { this.releaseTarget(fighter); break; }
      }
    }
    // All conversions finish first, so nobody chooses another newly converted unit.
    for (const { newborn, captor } of conversions) {
      if (captor) this.acquireNearestTarget(captor);
      this.assignConvertedTarget(newborn, captor?.targetId ?? null);
    }
    if (this.totalHumans > 0 && this.humanCount === 0) {
      this.phase = 'won'; this.events.push({ type: 'won', x: 0, y: 0, id: 0 });
    } else if (this.phase === 'running' && this.friendlyCount === 0 && this.remainingSummons === 0) {
      this.phase = 'lost'; this.events.push({ type: 'lost', x: 0, y: 0, id: 0 });
    }
  }
  /** The lethal hit's source decides the outcome; previous infectious hits do not mark a victim. */
  private resolveHit(attacker: Unit, target: Unit): 'damaged' | 'converted' | 'died' {
    const damage = Math.min(target.hp, attacker.attackDamage);
    target.hp = Math.max(0, target.hp - damage);
    this.events.push({ type: 'hit', id: target.id, x: target.x, y: target.y,
      sourceId: attacker.id, damage, remainingHp: target.hp, direction: attacker.direction });
    if (target.hp > 0) return 'damaged';
    this.escapePlans.delete(target.id);
    if (attacker.infectsOnKill && !isFriendly(target)) {
      target.kind = 'zombie'; target.state = 'idle'; target.grabbedBy = null; target.attackElapsed = 0;
      target.path = []; target.targetId = null; target.nextDecision = 0; target.alerted = false;
      Object.assign(target, this.combatStats('zombie')); // Converted units start with a full zombie profile.
      this.converted++;
      this.events.push({ type: 'converted', x: target.x, y: target.y, id: target.id });
      return 'converted';
    }
    // Noninfectious lethal hits leave persistent remains for either faction.
    this.remains.push({ id: target.id, sourceUnitId: target.id, sourceKind: target.kind,
      x: target.x, y: target.y, createdAt: this.elapsed, revivable: true, state: 'available' });
    if (isFriendly(target)) this.deadFriendlies++; else this.deadHumans++;
    this.units = this.units.filter(unit => unit.id !== target.id);
    for (const unit of this.units) {
      if (unit.grabbedBy === target.id) { unit.grabbedBy = null; unit.state = 'idle'; unit.nextDecision = 0; }
      if (unit.targetId === target.id) this.releaseTarget(unit);
    }
    this.events.push({ type: 'died', x: target.x, y: target.y, id: target.id, sourceId: attacker.id, friendly: isFriendly(target) });
    return 'died';
  }
  private releaseTarget(unit: Unit): void {
    unit.targetId = null; unit.attackElapsed = 0; unit.nextDecision = 0; unit.state = 'idle'; unit.path = [];
  }
  private updateHuman(human: Unit, zombies: Unit[], dt: number): void {
    if (human.grabbedBy !== null) { human.state = 'captured'; human.path = []; return; }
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
    this.move(human, this.movementSpeed(human, human.alerted, human.alerted ? this.rules.humanRunSpeed : this.rules.humanWalkSpeed), dt, human.alerted);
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
    return this.units.filter(u => !isFriendly(u) && u.grabbedBy === null)
      .sort((a, b) => distance(a, zombie) - distance(b, zombie) || a.id - b.id);
  }
  private assignTarget(zombie: Unit, target: Unit): boolean {
    if (!this.setRoute(zombie, target)) return false;
    zombie.targetId = target.id; zombie.nextDecision = this.clock + 0.35;
    return true;
  }
  private acquireNearestTarget(zombie: Unit): Unit | undefined {
    this.releaseTarget(zombie);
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
  private updateFriendly(zombie: Unit, dt: number): void {
    if (zombie.hp <= 0 || zombie.attackDamage <= 0) { this.releaseTarget(zombie); return; }
    if (zombie.kind === 'brute' && zombie.staminaCooldown > 0) { zombie.state = 'recovering'; zombie.attackElapsed = 0; return; }
    let target = this.units.find(u => u.id === zombie.targetId && !isFriendly(u) && (u.grabbedBy === null || u.grabbedBy === zombie.id));
    if (target?.grabbedBy === zombie.id) { zombie.state = 'attacking'; return; }
    if (!target) target = this.acquireNearestTarget(zombie);
    else if (this.clock >= zombie.nextDecision || !zombie.path.length) {
      zombie.nextDecision = this.clock + 0.35;
      // Refresh the path, not the choice. Otherwise the 50/50 split lasts only 0.35s.
      if (!this.setRoute(zombie, target)) target = this.acquireNearestTarget(zombie);
    }
    if (!target) { zombie.state = 'idle'; zombie.path = []; return; }
    if (distance(zombie, target) <= this.rules.contactRadius) {
      if (target.kind === 'soldier') { this.beginMelee(zombie, target); return; }
      target.grabbedBy = zombie.id; target.state = 'captured'; target.path = [];
      zombie.state = 'attacking'; zombie.attackElapsed = 0; zombie.path = [];
      zombie.direction = directionForVector(target.x - zombie.x, target.y - zombie.y, zombie.direction);
      return;
    }
    if (!zombie.path.length) this.setRoute(zombie, target);
    zombie.attackElapsed = 0;
    // Undead always run, including approaching a villager who has not noticed them.
    const speed = this.movementSpeed(zombie, true, zombie.kind === 'skeleton' ? this.rules.skeletonRunSpeed : this.rules.zombieRunSpeed);
    const moved = this.move(zombie, speed, zombie.kind === 'brute' ? Math.min(dt, zombie.stamina) : dt, true);
    if (zombie.kind === 'brute' && speed > 0) {
      zombie.stamina = Math.max(0, zombie.stamina - moved / speed);
      if (zombie.stamina < 1e-9) {
        zombie.stamina = 0; zombie.staminaCooldown = this.rules.bruteRecoveryTime; zombie.state = 'recovering';
      }
    }
  }
  private beginMelee(unit: Unit, target: Unit): void {
    if (unit.state !== 'attacking') unit.attackElapsed = 0;
    unit.state = 'attacking'; unit.path = [];
    unit.direction = directionForVector(target.x - unit.x, target.y - unit.y, unit.direction);
  }
  private updateSoldier(soldier: Unit, dt: number): void {
    let target = this.units.find(unit => unit.id === soldier.targetId && isFriendly(unit) && unit.hp > 0);
    if (!target) {
      this.releaseTarget(soldier);
      const candidates = this.units.filter(unit => isFriendly(unit) && unit.hp > 0 && distance(unit, soldier) <= this.rules.detectionRadius)
        .sort((a, b) => distance(a, soldier) - distance(b, soldier) || a.id - b.id);
      target = candidates.find(unit => this.assignTarget(soldier, unit));
    }
    if (!target) return;
    if (!soldier.alerted) {
      soldier.alerted = true;
      this.events.push({ type: 'alert', x: soldier.x, y: soldier.y, id: soldier.id });
    }
    if (distance(soldier, target) <= this.rules.contactRadius) { this.beginMelee(soldier, target); return; }
    soldier.attackElapsed = 0;
    if (this.clock >= soldier.nextDecision || !soldier.path.length) {
      soldier.nextDecision = this.clock + .35;
      if (!this.setRoute(soldier, target)) { this.releaseTarget(soldier); return; }
    }
    this.move(soldier, this.movementSpeed(soldier, true, this.rules.soldierRunSpeed), dt, true);
  }
  private movementSpeed(unit: Unit, running: boolean, fallback: number): number {
    const profile = this.rules.unitStats?.[unit.kind];
    return (running ? profile?.runSpeed : profile?.walkSpeed) ?? fallback;
  }
  private setRoute(unit: Unit, destination: Point): boolean {
    if (!isWalkable(this.level.blocked, destination.x, destination.y)) return false;
    // Chase the moving target directly whenever the whole segment is clear. Recentring
    // on a grid cell here would waste the speed advantage at every route refresh.
    if (canTravelStraight(this.level.blocked, unit, destination)) {
      unit.path = [{ x: destination.x, y: destination.y }]; return true;
    }
    // Finish the current segment before turning; do not repeatedly pull back to a cell centre.
    const anchor = unit.path[0] ?? center(unit), path = findPath(this.level.blocked, anchor, destination);
    if (!sameCell(anchor, destination) && !path.length) return false;
    unit.path = distance(unit, anchor) > 0.001 ? [{ x: anchor.x, y: anchor.y }, ...path] : path;
    const last = unit.path[unit.path.length - 1] ?? unit;
    if (distance(last, destination) > 0.001) unit.path.push({ x: destination.x, y: destination.y });
    return true;
  }
  private move(unit: Unit, speed: number, dt: number, running: boolean): number {
    let remaining = speed * dt, travelled = 0;
    unit.state = unit.path.length ? (running ? 'run' : 'walk') : 'idle';
    while (remaining > 0 && unit.path.length) {
      const next = unit.path[0], dx = next.x - unit.x, dy = next.y - unit.y, d = Math.hypot(dx, dy);
      if (Math.abs(dx) > 0.001) unit.facing = dx >= 0 ? 1 : -1;
      if (d < 0.0001) { unit.path.shift(); continue; }
      unit.direction = directionForVector(dx, dy, unit.direction);
      const ratio = Math.min(1, remaining / d), x = unit.x + dx * ratio, y = unit.y + dy * ratio;
      if (!isWalkable(this.level.blocked, x, y)) { unit.path = []; unit.nextDecision = 0; return travelled; }
      travelled += Math.min(remaining, d);
      unit.x = x; unit.y = y;
      // A partial segment consumes the entire budget. Repeated floating-point subtraction
      // can leave a subnormal remainder and loop forever without changing the position.
      if (ratio < 1) remaining = 0;
      else { remaining = Math.max(0, remaining - d); unit.path.shift(); }
    }
    return travelled;
  }
}
