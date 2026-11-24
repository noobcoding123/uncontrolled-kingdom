import { Unit, UnitKind, Point, Simulation, SummonKind, isWalkable, canTravelStraight } from './Simulation';
export const UNIT_INFO: Record<UnitKind, { name: string; faction: string; description: string }> = {
  zombie: { name: '基础僵尸', faction: '我方 · 感染单位', description: '近战抓击。由它完成致命一击时，\n敌人会转化为新的僵尸。' },
  brute: { name: '大块头僵尸', faction: '我方 · 重装感染单位', description: '生命为普通僵尸3倍，击杀会感染。\n奔跑5秒后停下喘息1.5秒，再继续追击。' },
  skeleton: { name: '骷髅兵', faction: '我方 · 攻击单位', description: '短剑近战，伤害高、生命低。\n击杀不会感染，阵亡者留下骸骨。' },
  soldier: { name: '普通王国士兵', faction: '敌方 · 防守单位', description: '剑盾近战，会主动追击和反击。\n适合集结部队后共同进攻。' },
  farmer: { name: '农夫', faction: '中立村民', description: '没有攻击能力。发现亡灵后会逃跑，可以被感染或击杀。' },
  farmwoman: { name: '农妇', faction: '中立村民', description: '没有攻击能力。发现亡灵后会逃跑，可以被感染或击杀。' },
};
export function attackSpeed(unit: Pick<Unit, 'attackDamage' | 'attackInterval'>): string {
  return unit.attackDamage > 0 && unit.attackInterval > 0 ? (1 / unit.attackInterval).toFixed(2) : '0.00';
}
/** Hit the visible torso, not a whole map cell. Ties prefer the foreground unit. */
export function unitAtPoint(units: Unit[], point: Point): Unit | null {
  return units.filter(u => Math.abs(u.x - point.x) <= .65 && point.y >= u.y - 1.65 && point.y <= u.y + .2)
    .sort((a, b) => Math.hypot(a.x - point.x, a.y - .65 - point.y) - Math.hypot(b.x - point.x, b.y - .65 - point.y) || b.y - a.y)[0] ?? null;
}
/** Nearby free cells allow a stationary finger to summon a cluster without overlapping units. */
export function continuousPlacement(model: Simulation, anchor: Point, kind: SummonKind): Point | null {
  if (!isWalkable(model.level.blocked, anchor.x, anchor.y) || anchor.y < model.rules.deploymentMinRow) return null;
  const cells: (Point & { distance: number })[] = [];
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const x = Math.floor(anchor.x) + dx + .5, y = Math.floor(anchor.y) + dy + .5;
    const distance = Math.hypot(x - anchor.x, y - anchor.y);
    if (distance <= 2.25 && !model.placementError(x, y, kind) && canTravelStraight(model.level.blocked, anchor, { x, y })) cells.push({ x, y, distance });
  }
  cells.sort((a, b) => a.distance - b.distance || a.y - b.y || a.x - b.x);
  return cells[0] ?? null;
}
