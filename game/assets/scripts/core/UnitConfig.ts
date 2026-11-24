export const UNIT_KINDS = ['zombie', 'skeleton', 'brute', 'soldier', 'farmer', 'farmwoman'] as const;
export type ConfiguredUnitKind = typeof UNIT_KINDS[number];
export interface UnitProfile {
  maxHp: number; attackDamage: number; attacksPerSecond: number; maxMana: number;
  walkSpeed: number; runSpeed: number;
}
export interface UnitConfig { version: 1; units: Record<ConfiguredUnitKind, UnitProfile> }

/** Shared by the game loader and the local editor. */
export function parseUnitConfig(value: unknown): UnitConfig {
  const config = value as UnitConfig;
  if (!config || config.version !== 1 || !config.units) throw Error('单位配置版本不正确');
  const units = {} as UnitConfig['units'];
  for (const kind of UNIT_KINDS) {
    const profile = config.units[kind] ?? (kind === 'brute' && config.units.zombie ? {
      ...config.units.zombie, maxHp: config.units.zombie.maxHp * 3, attackDamage: 15, walkSpeed: 0,
    } : undefined);
    if (!profile || typeof profile !== 'object') throw Error('缺少单位配置：' + kind);
    const fields = ['maxHp', 'attackDamage', 'attacksPerSecond', 'maxMana', 'walkSpeed', 'runSpeed'] as const;
    for (const field of fields) {
      const number = profile[field];
      if (!Number.isFinite(number) || number < 0 || number > 100000) throw Error(`${kind} 的 ${field} 数值无效`);
    }
    if (!Number.isInteger(profile.maxHp) || profile.maxHp < 1 || !Number.isInteger(profile.attackDamage) ||
      !Number.isInteger(profile.maxMana)) throw Error(kind + ' 的生命、攻击、法力必须为整数，生命至少为 1');
    if (profile.attacksPerSecond > 30 || profile.walkSpeed > 30 || profile.runSpeed > 30) throw Error(kind + ' 的攻速或移速超过编辑范围');
    const civilian = kind === 'farmer' || kind === 'farmwoman';
    if (civilian && (profile.attackDamage !== 0 || profile.attacksPerSecond !== 0)) throw Error('村民的攻击力和攻速应为 0');
    if (!civilian && (profile.attackDamage < 1 || profile.attacksPerSecond < .1)) throw Error(kind + ' 的攻击力至少为 1，攻速至少为 0.1');
    units[kind] = { maxHp: profile.maxHp, attackDamage: profile.attackDamage,
      attacksPerSecond: profile.attacksPerSecond, maxMana: profile.maxMana,
      walkSpeed: profile.walkSpeed, runSpeed: profile.runSpeed };
  }
  // These two attributes intentionally follow the basic zombie's edited values.
  units.brute.maxHp = units.zombie.maxHp * 3;
  units.brute.runSpeed = units.zombie.runSpeed;
  units.brute.walkSpeed = 0;
  return { version: 1, units };
}
