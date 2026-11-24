import { UNIT_KINDS, ConfiguredUnitKind } from './UnitConfig';
export type LevelId = 0 | 1 | 2;
export const CAMPAIGN_STORAGE_KEY = 'uncontrolled-kingdom.campaign.v1';
export const LEVELS = [
  { id: 0 as LevelId, scene: 'Tutorial', title: '序章', subtitle: '湖畔村落', description: '召唤僵尸，让第一场混乱开始。' },
  { id: 1 as LevelId, scene: 'Farm', title: '第一章 · 第一节', subtitle: '微风小镇外农场', description: '获得骷髅兵的力量，席卷小镇外的农场。' },
  { id: 2 as LevelId, scene: 'Town', title: '第一章 · 第二节', subtitle: '微风小镇', description: '召唤大块头僵尸，突破十名士兵的镇内防线。' },
];

/** Small, versioned save. Invalid storage never blocks the prologue. */
export class CampaignProgress {
  private completed = new Set<LevelId>();
  private unlockedUnits = new Set<ConfiguredUnitKind>(['zombie', 'farmer', 'farmwoman']);
  constructor(saved: string | null = null) {
    try {
      const data: unknown = saved ? JSON.parse(saved) : null;
      if (data && typeof data === 'object' && 'version' in data && data.version === 1 &&
          'completed' in data && Array.isArray(data.completed)) {
        for (const id of data.completed) if (id === 0 || id === 1 || id === 2) this.completed.add(id);
        if (this.completed.has(2)) this.completed.add(1);
        if (this.completed.has(1)) this.completed.add(0);
        const units = 'units' in data && Array.isArray(data.units) ? data.units : [];
        for (const kind of units) if (UNIT_KINDS.includes(kind)) this.unlockedUnits.add(kind);
        if (this.completed.has(1)) { this.unlockedUnits.add('skeleton'); this.unlockedUnits.add('soldier'); }
        if (this.completed.has(2)) this.unlockedUnits.add('brute');
      }
    } catch { /* A corrupt local save starts with the prologue available. */ }
  }
  isComplete(id: LevelId): boolean { return this.completed.has(id); }
  unlockUnit(kind: ConfiguredUnitKind): void { this.unlockedUnits.add(kind); }
  isUnitUnlocked(kind: ConfiguredUnitKind): boolean { return this.unlockedUnits.has(kind); }
  canEnter(id: LevelId): boolean { return id === 0 || this.completed.has((id - 1) as LevelId); }
  complete(id: LevelId): void {
    // Completing a later chapter also repairs a missing prerequisite from an older save.
    for (let prerequisite = 0; prerequisite <= id; prerequisite++) this.completed.add(prerequisite as LevelId);
  }
  serialize(): string { return JSON.stringify({ version: 1, completed: Array.from(this.completed).sort(), units: Array.from(this.unlockedUnits).sort() }); }
}
