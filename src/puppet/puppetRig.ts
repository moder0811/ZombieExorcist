// 紙紮花娘 Live 網格變形骨架：比照 liveBrideRig.ts 使用 setOrtho + hideCCW=false + ignoreDirtyCache=true，確保網格在任何螢幕比例都穩定顯示。
// 動態效果：
// 1. 呼吸起伏與裙襬微擺（持續自然律動）。
// 2. 施法前搖舉臂與袖口甩動（castIntensity 0→1 時雙袖向上揚起）。
// 3. 受擊軟彈震盪與後仰（recoilAgeMs 觸發阻尼彈簧）。
// 4. 斷線失衡傾斜（tiltRad 隨剩餘紫絲數量動態偏移）。

import Phaser from 'phaser';

export interface RigState {
  now: number;
  centerX: number;
  centerY: number;
  tiltRad: number;
  castIntensity: number;
  recoilAgeMs: number;
  staggered: boolean;
  scale: number;
}

const RIG_SIZES: Record<string, { w: number; h: number }> = {
  'maiden-p1': { w: 573, h: 768 },
  'maiden-p2': { w: 515, h: 768 },
};

export class PuppetLiveRig {
  private mesh!: Phaser.GameObjects.Mesh;
  private fallback?: Phaser.GameObjects.Image;
  private bound: { vertex: Phaser.Geom.Mesh.Vertex; u: number; v: number; bx: number; by: number }[] = [];
  private currentKey = '';
  private texW = 573;
  private texH = 768;

  constructor(private readonly scene: Phaser.Scene, textureKey: string, x: number, y: number, scale: number) {
    if (scene.game.renderer.type === Phaser.WEBGL) {
      this.rebuildMesh(textureKey, x, y, scale);
    } else {
      this.fallback = scene.add.image(x, y, textureKey).setScale(scale).setDepth(1.5);
    }
  }

  private rebuildMesh(textureKey: string, x: number, y: number, scale: number) {
    if (this.mesh) this.mesh.destroy();
    this.currentKey = textureKey;
    const dim = RIG_SIZES[textureKey] ?? { w: 573, h: 768 };
    this.texW = dim.w;
    this.texH = dim.h;

    const cols = 14;
    const rows = 18;
    const points: number[] = [];
    const uv: number[] = [];
    const indices: number[] = [];

    for (let r = 0; r <= rows; r++) {
      const v = r / rows;
      const py = v * this.texH;
      for (let c = 0; c <= cols; c++) {
        const u = c / cols;
        const px = u * this.texW;
        points.push(px - this.texW / 2, this.texH / 2 - py);
        uv.push(u, v);
      }
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = r * (cols + 1) + c;
        const b = a + (cols + 1);
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }

    this.mesh = this.scene.add.mesh(x, y, textureKey).setSize(this.texW, this.texH).setScale(scale).setDepth(1.5);
    this.mesh.hideCCW = false;
    this.mesh.setOrtho(this.texW, this.texH);
    this.mesh.addVertices(points, uv, indices);
    this.mesh.ignoreDirtyCache = true;

    this.bound = this.mesh.vertices.map((vertex) => ({
      vertex,
      u: vertex.u,
      v: vertex.v,
      bx: vertex.x,
      by: vertex.y,
    }));
  }

  public setTexture(key: string) {
    if (this.fallback) {
      this.fallback.setTexture(key);
      return;
    }
    if (key === this.currentKey) return;
    this.rebuildMesh(key, this.mesh.x, this.mesh.y, this.mesh.scaleX);
  }

  public setTint(color?: number) {
    if (this.fallback) return;
    if (color === undefined) this.mesh.clearTint();
    else this.mesh.setTint(color);
  }

  public setAlpha(alpha: number) {
    if (this.fallback) this.fallback.setAlpha(alpha);
    else this.mesh.setAlpha(alpha);
  }

  public update(state: RigState) {
    const recoil = state.recoilAgeMs < 220 ? Math.max(0, 1 - state.recoilAgeMs / 220) ** 2 : 0;
    const x = state.centerX + recoil * 15;
    const y = state.centerY - recoil * 10;
    const tilt = state.tiltRad + recoil * 0.09;
    if (this.fallback) {
      this.fallback.setPosition(x, y - state.castIntensity * 8).setRotation(tilt).setScale(state.scale);
      return;
    }
    this.mesh.setPosition(x, y);
    this.mesh.setRotation(tilt);
    this.mesh.setScale(state.scale);

    const t = state.now / 1000;
    const breath = Math.sin(t * 2.6);
    const sway = Math.sin(t * 1.45);

    const recoilSec = state.recoilAgeMs / 1000;
    const jiggle =
      state.recoilAgeMs >= 0 && state.recoilAgeMs < 520
        ? Math.sin(recoilSec * 24) * Math.exp(-recoilSec * 5.2) * 18
        : 0;

    for (const item of this.bound) {
      const dxCenter = item.u - 0.5;
      const distEdge = Math.min(1, Math.abs(dxCenter) * 2);

      const chestFactor = Math.exp(-((item.v - 0.36) ** 2) / 0.03);
      const sleeveFactor = Math.max(0, (distEdge - 0.32) / 0.68) * Math.exp(-((item.v - 0.42) ** 2) / 0.06);
      const skirtFactor = Math.max(0, (item.v - 0.52) / 0.48);

      let ox = item.bx;
      let oy = item.by;

      // 呼吸擴張＋受擊胸口軟彈（注意正交座標 y 朝上，所以往下掉是減、往上抬是加）
      oy -= chestFactor * (breath * 5 + jiggle);
      ox += dxCenter * chestFactor * (breath * 8 + Math.abs(jiggle) * 0.6);

      // 施法抬袖／雙臂展開
      oy += sleeveFactor * state.castIntensity * 54;
      ox += Math.sign(dxCenter) * sleeveFactor * state.castIntensity * 22;

      // 失衡垂頭
      if (state.staggered && item.v < 0.3) {
        oy -= (0.3 - item.v) * 42;
      }

      // 飄帶與裙襬擺動
      ox += skirtFactor * sway * 12 + skirtFactor * Math.sin(t * 3.1 + item.u * 4) * 5;

      item.vertex.x = ox;
      item.vertex.y = oy;
    }
  }
}
