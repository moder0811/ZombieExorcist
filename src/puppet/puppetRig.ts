// 紙紮花娘 Live 網格變形骨架：比照 liveBrideRig.ts 使用 setOrtho + hideCCW=false + ignoreDirtyCache=true，確保網格在任何螢幕比例都穩定顯示。
// 動態效果：
// 1. 呼吸起伏與裙襬微擺（持續自然律動）。
// 2. 施法前搖舉臂與袖口甩動（castIntensity 0→1 時雙袖向上揚起）。
// 3. 受擊與斷線由場景整體移動及旋轉紙偶，胸腹維持紙殼形狀。

import Phaser from 'phaser';
import { combatArt } from '../combatForeground';
import { puppetChestZones } from './puppetRules';
export const puppetFraming = { ...combatArt.boss, height: 420, width: 280, feetY: 564, sway: { 1: 38, 2: 63 } };

export interface RigState {
  now: number;
  centerX: number;
  centerY: number;
  tiltRad: number;
  castIntensity: number;
  staggered: boolean;
  phase: 1 | 2;
  jiggle?: { x: number; y: number };
  wrists?: readonly { x: number; y: number; dx: number; dy: number; radius?: number }[];
}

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
    const source = this.scene.textures.get(textureKey).getSourceImage();
    this.texW = source.width;
    this.texH = source.height;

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
    if (this.fallback) {
      this.fallback.setPosition(state.centerX, state.centerY).setRotation(state.tiltRad)
        .setDisplaySize(puppetFraming.width, puppetFraming.height);
      return;
    }
    this.mesh.setPosition(state.centerX, state.centerY);
    this.mesh.setRotation(state.tiltRad);
    this.mesh.setScale(puppetFraming.width / this.texW, puppetFraming.height / this.texH);

    const t = state.now / 1000;
    const sway = Math.sin(t * 1.45);
    const chest = puppetChestZones[2];
    const jx = Phaser.Math.Clamp(state.jiggle?.x ?? 0, -4, 4);
    const jy = Phaser.Math.Clamp(state.jiggle?.y ?? 0, -5, 5);

    for (const item of this.bound) {
      const dxCenter = item.u - 0.5;
      const distEdge = Math.min(1, Math.abs(dxCenter) * 2);

      const sleeveFactor = Math.max(0, (distEdge - 0.65) / 0.35) * Math.exp(-((item.v - 0.42) ** 2) / 0.06);
      const skirtFactor = Math.max(0, (item.v - 0.73) / 0.27);

      let ox = item.bx;
      let oy = item.by;

      // 保留胸衣與胸口輪廓，只把施法位移傳給外側的手臂與袖布。
      const torsoDistance = Math.hypot((item.u - chest.center.u) / 0.2, (item.v - 0.29) / 0.16);
      const armMask = Phaser.Math.SmoothStep(torsoDistance, 0.82, 1.25);
      oy += sleeveFactor * state.castIntensity * 54 * armMask;
      ox += Math.sign(dxCenter) * sleeveFactor * state.castIntensity * 22 * armMask;
      if (state.wrists) {
        const px = (item.u - 0.5) * puppetFraming.width;
        const py = (item.v - 0.5) * puppetFraming.height;
        let weightedX = 0;
        let weightedY = 0;
        let totalWeight = 0;
        for (const wrist of state.wrists) {
          const distance = Math.hypot(px - wrist.x, py - wrist.y);
          const weight = Math.max(0, 1 - distance / (wrist.radius ?? 78)) ** 2;
          weightedX += wrist.dx * weight;
          weightedY += wrist.dy * weight;
          totalWeight += weight;
        }
        const blend = armMask / Math.max(1, totalWeight);
        ox += weightedX * blend * this.texW / puppetFraming.width;
        oy -= weightedY * blend * this.texH / puppetFraming.height;
      }

      // 失衡垂頭
      if (state.staggered && item.v < 0.3) {
        oy -= (0.3 - item.v) * 42;
      }

      // 立繪本身定義胸型，網格只加入小幅受擊回彈。
      chest.sides.forEach((c, side) => {
        const du = item.u - c.u;
        const dv = item.v - c.v;
        const d2 = (du * du + dv * dv) / (chest.radius * chest.radius);
        if (d2 >= 1) return;
        const w = (1 - d2) ** 2 * (side === 0 ? 1 : 0.88);
        ox += jx * this.texW / 512 * w;
        oy -= jy * this.texH / 768 * w;
      });

      // 飄帶與裙襬擺動
      ox += skirtFactor * sway * 12 + skirtFactor * Math.sin(t * 3.1 + item.u * 4) * 5;

      item.vertex.x = ox;
      item.vertex.y = oy;
    }
  }
}
