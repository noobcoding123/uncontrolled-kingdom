import { UNIT_KINDS, ConfiguredUnitKind } from './UnitConfig';
export type LevelId = 0 | 1;
export const CAMPAIGN_STORAGE_KEY = 'uncontrolled-kingdom.campaign.v1';
export const LEVELS = [
  { id: 0 as LevelId, scene: 'Tutorial', title: '序章', subtitle: '湖畔村落', description: '召唤僵尸，让第一场混乱开始。' },
  { id: 1 as LevelId, scene: 'Farm', title: '第一章 · 第一节', subtitle: '微风小镇外农场', description: '获得骷髅兵的力量，席卷小镇外的农场。' },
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
        for (const id of data.completed) if (id === 0 || id === 1) this.completed.add(id);
        if (this.completed.has(1)) this.completed.add(0);
        const units = 'units' in data && Array.isArray(data.units) ? data.units : [];
        for (const kind of units) if (UNIT_KINDS.includes(kind)) this.unlockedUnits.add(kind);
        if (this.completed.has(1)) { this.unlockedUnits.add('skeleton'); this.unlockedUnits.add('soldier'); }
      }
    } catch { /* A corrupt local save starts with the prologue available. */ }
  }
  isComplete(id: LevelId): boolean { return this.completed.has(id); }
  unlockUnit(kind: ConfiguredUnitKind): void { this.unlockedUnits.add(kind); }
  isUnitUnlocked(kind: ConfiguredUnitKind): boolean { return this.unlockedUnits.has(kind); }
  canEnter(id: LevelId): boolean { return id === 0 || this.completed.has(0); }
  complete(id: LevelId): void {
    // Completing a later chapter also repairs a missing prerequisite from an older save.
    this.completed.add(0); if (id === 1) this.completed.add(1);
  }
  serialize(): string { return JSON.stringify({ version: 1, completed: [...this.completed].sort(), units: [...this.unlockedUnits].sort() }); }
}
