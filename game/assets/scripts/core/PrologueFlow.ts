/** Event-driven prologue guidance. Dialogue never advances on a timer. */
import { SummonKind } from './Simulation';
export type GuideStage = 'stone' | 'chaos' | 'promise' | 'select' | 'place-first' | 'place-second' | 'observe' | 'spread' | 'complete'
  | 'farm-arrival' | 'farm-power' | 'farm-gift' | 'farm-warning' | 'farm-place' | 'farm-observe' | 'farm-complete'
  | 'town-arrival' | 'town-brute' | 'town-place' | 'town-observe' | 'town-complete';

const DIALOGUE: Record<GuideStage, string> = {
  stone: '我是希望女神，被封印在这里。\n取来国库的勇者之石，我就送你回家。',
  chaos: '你进不了国库……也许，可以先制造混乱。\n我只能借给你一点召唤的力量。',
  promise: '等我恢复力量，我向你保证：\n被感染、被杀的人都能回来。',
  select: '先点击下方发光的僵尸头像。\n你可以召唤两只，让它们替你行动。',
  'place-first': '很好。点击地图下方的绿色空地，\n放下第一只僵尸。',
  'place-second': '第一只已开始行动。\n再选一块绿色空地，放下第二只。',
  observe: '两只都已召唤。不用再点村民，\n僵尸会自动追赶并感染他们。',
  spread: '看，感染者也加入了你的队伍。\n让感染继续扩散到整个村落。',
  complete: '第一场混乱已经开始了。\n别忘了，我们还需要勇者之石。',
  'farm-arrival': '这里是离我们最近的微风小镇。\n眼前这片农场，就在小镇外。',
  'farm-power': '制造更多混乱，我就能恢复更多实力。\n这样，我们离勇者之石也能更近一步。',
  'farm-gift': '我把召唤骷髅兵的力量借给你。\n5点生命、10点伤害；击杀不会感染。',
  'farm-warning': '什么人？经过这里必须出示证件',
  'farm-place': '点击绿色空地召唤。红点是王国士兵。\n集结部队进攻，他们会主动反击。',
  'farm-observe': '召唤已用完，等他们制造更多混乱。\n拖动画面或小地图，查看农场各处。',
  'farm-complete': '农场的混乱让我恢复了一些实力。\n继续前进，微风小镇就在前方。',
  'town-arrival': '这里就是微风小镇。\n80名村民住在镇里，10名士兵把守着街道。',
  'town-brute': '我把召唤大块头僵尸的力量交给你。\n奔跑5秒后，它需要停下喘息1.5秒。',
  'town-place': '大块头负责突破，普通僵尸扩散感染。\n用好街口和广场，集中兵力对付守军。',
  'town-observe': '队伍已经出发。点击单位可查看生命和耐力，\n拖动画面或小地图，观察镇内的战斗。',
  'town-complete': '微风小镇也陷入了混乱。\n我们离勇者之石又近了一步。',
};

export class PrologueFlow {
  stage: GuideStage = 'stone';
  private sawInfection = false;
  private sawAlert = false;
  private sawKill = false;
  constructor(readonly mode: 'tutorial' | 'farm' | 'town' = 'tutorial', private readonly skeletonStats?: { maxHp: number; attackDamage: number },
    private readonly bruteStats?: { maxHp: number; attackDamage: number }) {
    if (mode === 'farm') this.stage = 'farm-arrival';
    if (mode === 'town') this.stage = 'town-arrival';
  }

  get text(): string {
    if (this.mode === 'town' && this.stage === 'select') return '本关：2只僵尸、4只骷髅兵、1只大块头。\n先点击下方头像选择兵种。';
    if (this.stage === 'town-brute' && this.bruteStats) return `大块头有${this.bruteStats.maxHp}点生命、${this.bruteStats.attackDamage}点攻击。\n奔跑5秒后喘息1.5秒，击杀也会感染。`;
    if (this.stage === 'farm-gift' && this.skeletonStats) return `我把召唤骷髅兵的力量借给你。\n${this.skeletonStats.maxHp}点生命、${this.skeletonStats.attackDamage}点伤害；击杀不会感染。`;
    if (this.mode === 'farm' && this.stage === 'select') return '第二格已解锁骷髅兵。\n两种兵各能召唤3只，点击头像选择。';
    if (this.stage === 'farm-observe' && this.sawKill) return '骷髅兵会直接杀死村民，不会产生新单位。\n让两种兵一起制造更多混乱。';
    if (this.stage === 'observe' && this.sawAlert) return '村民发现了僵尸，正在逃跑。\n别担心，僵尸会自动追上他们。';
    return DIALOGUE[this.stage];
  }
  get hasDialogue(): boolean { return ['stone','chaos','promise','farm-arrival','farm-power','farm-gift','farm-warning','town-arrival','town-brute'].includes(this.stage); }
  get speaker(): 'goddess' | 'soldier' { return this.stage === 'farm-warning' ? 'soldier' : 'goddess'; }
  get speakerName(): string { return this.speaker === 'soldier' ? '王国士兵' : '希望女神'; }
  get canDeploy(): boolean { return !this.hasDialogue && !['select','complete','farm-complete','town-complete'].includes(this.stage); }
  get skeletonUnlocked(): boolean { return this.mode === 'town' || this.mode === 'farm' && !['farm-arrival','farm-power','farm-gift'].includes(this.stage); }
  get bruteUnlocked(): boolean { return this.mode === 'town' && !this.hasDialogue; }
  get highlightSummon(): SummonKind { return this.mode === 'town' ? 'brute' : this.mode === 'farm' ? 'skeleton' : 'zombie'; }
  get dialogueProgress(): string {
    if (this.mode === 'town') return `小镇提示 ${this.stage === 'town-arrival' ? 1 : 2} / 2`;
    if (this.stage === 'farm-warning') return '士兵盘问';
    const pages = this.mode === 'farm' ? ['farm-arrival','farm-power','farm-gift'] : ['stone','chaos','promise'];
    return `${this.mode === 'farm' ? '农场提示' : '约定'} ${pages.indexOf(this.stage) + 1} / 3`;
  }
  get actionText(): string { return this.stage === 'town-brute' ? '获得大块头 · 开始行动' : this.stage === 'farm-warning' ? '开始行动 →' : this.stage === 'farm-gift' ? '接受能力 →' : this.stage === 'promise' ? '记住约定 · 开始召唤' : '听她说下去 →'; }

  advance(): void {
    if (this.stage === 'stone') this.stage = 'chaos';
    else if (this.stage === 'chaos') this.stage = 'promise';
    else if (this.stage === 'promise') this.stage = 'select';
    else if (this.stage === 'farm-arrival') this.stage = 'farm-power';
    else if (this.stage === 'farm-power') this.stage = 'farm-gift';
    else if (this.stage === 'farm-gift') this.stage = 'farm-warning';
    else if (this.stage === 'farm-warning') this.stage = 'select';
    else if (this.stage === 'town-arrival') this.stage = 'town-brute';
    else if (this.stage === 'town-brute') this.stage = 'select';
  }
  selectZombie(): void { this.selectSummon('zombie'); }
  selectSummon(kind: SummonKind): void {
    if (this.hasDialogue || (kind === 'skeleton' && !this.skeletonUnlocked) || (kind === 'brute' && !this.bruteUnlocked)) return;
    if (this.stage === 'select') this.stage = this.mode === 'town' ? 'town-place' : this.mode === 'farm' ? 'farm-place' : 'place-first';
  }
  deployed(remaining: number): void {
    if (!this.canDeploy) return;
    if (this.mode === 'town') { this.stage = remaining > 0 ? 'town-place' : 'town-observe'; return; }
    if (this.mode === 'farm') { this.stage = remaining > 0 ? 'farm-place' : 'farm-observe'; return; }
    if (remaining > 0) this.stage = 'place-second';
    else this.stage = this.sawInfection ? 'spread' : 'observe';
  }
  alerted(): void { this.sawAlert = true; }
  converted(): void {
    this.sawInfection = true;
    if (this.stage === 'observe') this.stage = 'spread';
  }
  killed(): void { this.sawKill = true; }
  won(): void { this.stage = this.mode === 'town' ? 'town-complete' : this.mode === 'farm' ? 'farm-complete' : 'complete'; }
  restart(): void {
    this.stage = 'select'; this.sawInfection = false; this.sawAlert = false; this.sawKill = false;
  }
}
