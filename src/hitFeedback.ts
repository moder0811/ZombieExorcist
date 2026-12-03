import type Phaser from 'phaser';

// [舊代碼備查 2026-12-03] 舊表沒有 pop 欄位，所有數字出現時都放大 0.18 倍再縮回。
// 改為依重要性分級：打到弱點與自己扣血時跳得更大，一般命中維持原樣，玩家不用看字也能感覺輕重。
// pop：出現瞬間額外放大的比例。
const painter = {
  boss: { color: '#ffdda2', fontSize: '26px', prefix: '', pop: 0.18 },
  core: { color: '#abffdf', fontSize: '33px', prefix: '魂印 ', pop: 0.55 },
  veil: { color: '#ffb1cf', fontSize: '22px', prefix: '蓋頭 ', pop: 0.25 },
  ward: { color: '#8cefd8', fontSize: '27px', prefix: '護身 −', pop: 0.18 },
  player: { color: '#ff8a78', fontSize: '31px', prefix: '氣血 −', pop: 0.45 },
  // 2026-12-03 新增（ME-02 H1）：回血數字，用氣血條的綠色，讓玩家一眼分出「扣血」與「回血」。
  heal: { color: '#9fe0b0', fontSize: '29px', prefix: '氣血 +', pop: 0.35 },
};

type HitKind = keyof typeof painter;
type Label = { node: Phaser.GameObjects.Text; at: number; x: number; y: number; pop: number };
type Scenery = { x: number; y: number; at: number; angle: number };

export class HitFeedback {
  private readonly particles: Phaser.GameObjects.Graphics;
  private readonly labels: Label[] = [];
  private debris: Scenery[] = [];
  private cursor = 0;

  constructor(scene: Phaser.Scene) {
    this.particles = scene.add.graphics().setDepth(2);
    for (let i = 0; i < 12; i++) {
      const node = scene.add.text(0, 0, '', {
        fontFamily: 'Microsoft JhengHei, sans-serif', fontStyle: 'bold', stroke: '#241310', strokeThickness: 4,
      }).setDepth(3).setOrigin(0.5).setVisible(false);
      this.labels.push({ node, at: -1000, x: 0, y: 0, pop: 0.18 });
    }
  }

  reset() {
    this.hide();
    this.debris = [];
    this.cursor = 0;
    for (const label of this.labels) label.at = -1000;
  }

  hide() {
    this.particles.clear();
    for (const label of this.labels) label.node.setVisible(false);
  }

  number(x: number, y: number, amount: number, kind: HitKind, now: number) {
    const lane = this.cursor++ % this.labels.length;
    const label = this.labels[lane];
    const style = painter[kind];
    const offset = kind === 'player' ? 0 : [-28, 14, 39][lane % 3];
    label.x = Math.max(78, Math.min(1202, x + offset));
    label.y = Math.max(118, y - 21);
    label.at = now;
    label.pop = style.pop;
    label.node.setText(style.prefix + Number(amount.toFixed(1))).setFontSize(style.fontSize).setColor(style.color);
  }

  scenery(x: number, y: number, at: number) {
    const angle = at * 0.017 + x * 0.12;
    this.debris.push({ x, y, at, angle });
  }

  draw(now: number) {
    for (const label of this.labels) {
      const age = Math.max(0, (now - label.at) / 590);
      label.node.setVisible(age < 1);
      if (age < 1) {
        label.node.setPosition(label.x, label.y - 44 * age)
          .setAlpha(Math.min(1, (1 - age) * 3))
          // [舊代碼備查 2026-12-03] .setScale(1 + 0.18 * Math.max(0, 1 - 5 * age));
          .setScale(1 + label.pop * Math.max(0, 1 - 5 * age));
      }
    }
    const layer = this.particles.clear();
    this.debris = this.debris.filter(({ at }) => now - at < 470);
    for (const { x, y, at, angle } of this.debris) {
      const life = Math.max(0, (now - at) / 470);
      const alpha = 1 - life;
      layer.fillStyle(0xb14d34, alpha * 0.22).fillCircle(x, y, 8 + life * 21);
      layer.lineStyle(2, 0xe2a351, alpha * 0.79).strokeCircle(x, y, 5 + life * 29);
      for (let i = 0; i < 7; i++) {
        const direction = angle + i * Math.PI * 2 / 7;
        const distance = (12 + i * 3) * (1 + life * 1.9);
        const px = x + Math.cos(direction) * distance;
        const py = y + Math.sin(direction) * distance + life ** 2 * 23;
        const spin = direction + life * 2.8;
        const dx = Math.cos(spin) * (3.5 - life * 2);
        const dy = Math.sin(spin) * (3.5 - life * 2);
        layer.fillStyle(i % 3 === 0 ? 0xde6b44 : 0xffdc8c, alpha);
        layer.fillTriangle(px + dx, py + dy, px - dx, py - dy, px - dy * 0.75, py + dx * 0.75);
      }
    }
  }
}