// 紙紮花娘 Live 網格變形骨架：把靜態立繪切成 14×18 個三角形網格，每幀即時變形頂點座標。
// 動態效果：
// 1. 呼吸起伏與裙襬微擺（持續自然律動，不再像木頭貼圖）。
// 2. 施法前搖舉臂與袖口甩動（castProgress 0→1 時雙袖向上揚起、肩膀微抬）。
// 3. 受擊軟彈震盪與後仰（hitRecoil 觸發阻尼彈簧，胸口與衣袖產生自然彈性）。
// 4. 斷線失衡傾斜（tiltRad 隨剩餘紅絲數量動態偏移）。

import Phaser from 'phaser';

export interface RigState {
  now: number;
  centerX: number;
  centerY: number;
  tiltRad: number;
  castIntensity: number; // 0..1 施法抬手強度
  recoilAgeMs: number;   // 距離最近一次受擊的毫秒數
  staggered: boolean;    // 是否處於全斷線失衡狀態
  scale: number;
}

export class PuppetLiveRig {
  private readonly mesh: Phaser.GameObjects.Mesh;
  private readonly baseVerts: { vx: number; vy: number; u: number; v: number }[] = [];

  constructor(scene: Phaser.Scene, textureKey: string, x: number, y: number, scale: number) {
    this.mesh = scene.add.mesh(x, y, textureKey).setScale(scale).setDepth(1.5);
    Phaser.Geom.Mesh.GenerateGridVerts({
      mesh: this.mesh,
      texture: textureKey,
      widthSegments: 14,
      heightSegments: 18,
      isOrtho: false,
    });
    for (const vert of this.mesh.vertices) {
      this.baseVerts.push({ vx: vert.x, vy: vert.y, u: vert.u, v: vert.v });
    }
  }

  public setTexture(key: string) {
    this.mesh.setTexture(key);
  }

  public setDepth(d: number) {
    this.mesh.setDepth(d);
    return this;
  }

  public setTint(color?: number) {
    if (color === undefined) this.mesh.clearTint();
    else this.mesh.setTint(color);
  }

  public setVisible(v: boolean) {
    this.mesh.setVisible(v);
  }

  public update(state: RigState) {
    this.mesh.setPosition(state.centerX, state.centerY);
    this.mesh.setRotation(state.tiltRad);
    this.mesh.setScale(state.scale);

    const t = state.now / 1000;
    const breath = Math.sin(t * 2.6);
    const sway = Math.sin(t * 1.45);

    // 受擊阻尼彈簧（500ms 內快速回彈）
    const recoilSec = state.recoilAgeMs / 1000;
    const jiggle =
      state.recoilAgeMs >= 0 && state.recoilAgeMs < 520
        ? Math.sin(recoilSec * 24) * Math.exp(-recoilSec * 5.2) * 0.045
        : 0;

    const verts = this.mesh.vertices;
    for (let i = 0; i < verts.length; i++) {
      const b = this.baseVerts[i];
      // UV 座標 0..1：u=0.5 為中線，v=0 為頭頂、v=1 為腳底
      const dxCenter = b.u - 0.5;
      const distEdge = Math.min(1, Math.abs(dxCenter) * 2);

      // 1. 胸口與上半身呼吸起伏（v 在 0.25~0.55 之間最明顯）
      const chestFactor = Math.exp(-((b.v - 0.36) ** 2) / 0.03);
      // 2. 左右雙袖施法揚起（靠近左右邊緣且在中上半身）
      const sleeveFactor = Math.max(0, (distEdge - 0.32) / 0.68) * Math.exp(-((b.v - 0.42) ** 2) / 0.06);
      // 3. 裙襬與飄帶隨風微擺（越往下擺動越大）
      const skirtFactor = Math.max(0, (b.v - 0.52) / 0.48);

      let ox = b.vx;
      let oy = b.vy;

      // 呼吸擴張＋受擊胸口軟彈
      oy += chestFactor * (breath * 0.012 + jiggle);
      ox += dxCenter * chestFactor * (breath * 0.014 + Math.abs(jiggle) * 0.6);

      // 施法抬袖／雙臂展開
      oy -= sleeveFactor * state.castIntensity * 0.14;
      ox += Math.sign(dxCenter) * sleeveFactor * state.castIntensity * 0.06;

      // 失衡垂頭效果（v < 0.28 頭部微垂）
      if (state.staggered && b.v < 0.3) {
        oy += (0.3 - b.v) * 0.09;
      }

      // 飄帶與裙襬擺動
      ox += skirtFactor * sway * 0.028 + skirtFactor * Math.sin(t * 3.1 + b.u * 4) * 0.012;

      verts[i].x = ox;
      verts[i].y = oy;
    }
  }
}
