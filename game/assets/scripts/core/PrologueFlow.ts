/** Event-driven prologue guidance. Dialogue never advances on a timer. */
export type GuideStage = 'stone' | 'chaos' | 'promise' | 'select' | 'place-first' | 'place-second' | 'observe' | 'spread' | 'complete';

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
};

export class PrologueFlow {
  stage: GuideStage = 'stone';
  private sawInfection = false;
  private sawAlert = false;

  get text(): string {
    if (this.stage === 'observe' && this.sawAlert) return '村民发现了僵尸，正在逃跑。\n别担心，僵尸会自动追上他们。';
    return DIALOGUE[this.stage];
  }
  get hasDialogue(): boolean { return this.stage === 'stone' || this.stage === 'chaos' || this.stage === 'promise'; }
  get canDeploy(): boolean { return !this.hasDialogue && this.stage !== 'select' && this.stage !== 'complete'; }
  get actionText(): string { return this.stage === 'promise' ? '记住约定 · 开始召唤' : '听她说下去 →'; }

  advance(): void {
    if (this.stage === 'stone') this.stage = 'chaos';
    else if (this.stage === 'chaos') this.stage = 'promise';
    else if (this.stage === 'promise') this.stage = 'select';
  }
  selectZombie(): void { if (this.stage === 'select') this.stage = 'place-first'; }
  deployed(remaining: number): void {
    if (!this.canDeploy) return;
    if (remaining > 0) this.stage = 'place-second';
    else this.stage = this.sawInfection ? 'spread' : 'observe';
  }
  alerted(): void { this.sawAlert = true; }
  converted(): void {
    this.sawInfection = true;
    if (this.stage === 'observe') this.stage = 'spread';
  }
  won(): void { this.stage = 'complete'; }
  restart(): void {
    this.stage = 'select'; this.sawInfection = false; this.sawAlert = false;
  }
}
