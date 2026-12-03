import type Phaser from 'phaser';

type Point = { x: number; y: number };
type Angles = { shoulder: number; elbow: number; wrist: number; cloth: number; eye: number };

const artwork = [
  { key: 'bride', shoulder: { x: 195, y: 209 }, elbow: { x: 141, y: 244 }, wrist: { x: 89, y: 249 }, grip: { x: 62, y: 283 }, bell: { x: 66, y: 330 }, eye: { x: 254, y: 92 } },
  { key: 'bride-unveiled', shoulder: { x: 187, y: 173 }, elbow: { x: 122, y: 162 }, wrist: { x: 95, y: 134 }, grip: { x: 71, y: 149 }, bell: { x: 46, y: 185 }, eye: { x: 218, y: 88 } },
];

const timeline: { at: number; angles: Angles }[] = [
  { at: -720, angles: { shoulder: 0, elbow: 0, wrist: 0, cloth: 0, eye: 0 } },
  { at: -330, angles: { shoulder: 0.15, elbow: 0.28, wrist: -0.13, cloth: 0.02, eye: 1.3 } },
  { at: 0, angles: { shoulder: 0.22, elbow: 0.50, wrist: 0.12, cloth: 0.17, eye: -1.5 } },
  { at: 140, angles: { shoulder: 0.12, elbow: 0.28, wrist: -0.31, cloth: 0.24, eye: -1 } },
  { at: 340, angles: { shoulder: -0.03, elbow: -0.03, wrist: 0.13, cloth: 0.11, eye: 0 } },
  { at: 510, angles: { shoulder: 0, elbow: 0, wrist: 0, cloth: 0, eye: 0 } },
];

export const liveCastActive = (ms: number) => ms > timeline[0].at && ms < timeline[timeline.length - 1].at;

const smooth = (value: number) => {
  const v = Math.max(0, Math.min(1, value));
  return v * v * (3 - 2 * v);
};

export function castAngles(ms: number): Angles {
  if (!liveCastActive(ms)) return timeline[0].angles;
  const end = timeline.findIndex((pose) => ms < pose.at);
  const a = timeline[end - 1];
  const b = timeline[end];
  const t = smooth((ms - a.at) / (b.at - a.at));
  return {
    shoulder: a.angles.shoulder + (b.angles.shoulder - a.angles.shoulder) * t,
    elbow: a.angles.elbow + (b.angles.elbow - a.angles.elbow) * t,
    wrist: a.angles.wrist + (b.angles.wrist - a.angles.wrist) * t,
    cloth: a.angles.cloth + (b.angles.cloth - a.angles.cloth) * t,
    eye: a.angles.eye + (b.angles.eye - a.angles.eye) * t,
  };
}

function rotate(p: Point, around: Point, angle: number): Point {
  const x = p.x - around.x;
  const y = p.y - around.y;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: around.x + cos * x - sin * y, y: around.y + sin * x + cos * y };
}

function blend(a: Point, b: Point, weight: number): Point {
  return { x: a.x + (b.x - a.x) * weight, y: a.y + (b.y - a.y) * weight };
}

function skin(p: Point, pose: (typeof artwork)[number], angles: Angles, flinch = 0): Point {
  const shoulder = rotate(p, pose.shoulder, angles.shoulder);
  const forearm = rotate(rotate(p, pose.elbow, angles.elbow), pose.shoulder, angles.shoulder);
  const hand = rotate(rotate(rotate(p, pose.grip, angles.wrist), pose.elbow, angles.elbow), pose.shoulder, angles.shoulder);
  const cloth = rotate(p, pose.shoulder, angles.cloth);
  const arm = blend(shoulder, forearm, smooth((pose.elbow.x + 27 - p.x) / 60));
  const grip = blend(arm, hand, smooth((pose.wrist.x + 17 - p.x) / 40));
  const hanging = smooth((p.y - pose.bell.y - 6) / 45);
  const top = smooth((p.y - Math.min(pose.wrist.y, pose.elbow.y) + 31) / 28);
  const side = smooth((pose.shoulder.x + 19 - p.x) / 50);
  const bottom = smooth((pose.bell.y + 91 - p.y) / 48);
  const result = blend(p, blend(grip, cloth, hanging), top * side * bottom);
  // The metal shell shares one transform. Only pixels near its boundary blend with ribbons.
  const bellDistance = ((p.x - pose.bell.x) / 37) ** 2 + ((p.y - pose.bell.y) / 54) ** 2;
  const bellWeight = smooth((1.7 - bellDistance) / 0.52);
  const rigidBell = blend(result, hand, bellWeight);
  result.x = rigidBell.x;
  result.y = rigidBell.y;

  const eye = ((p.x - pose.eye.x) / 22) ** 2 + ((p.y - pose.eye.y) / 16) ** 2;
  const eyeWeight = Math.max(0, 1 - eye) ** 2;
  result.y += (angles.eye - (p.y - pose.eye.y) * flinch * 0.8) * eyeWeight;

  const veilWeight = smooth((p.x - 288) / 110) * smooth((388 - p.y) / 130);
  const veil = rotate(result, { x: 325, y: 226 }, flinch * -0.12);
  result.x += (veil.x - result.x) * veilWeight;
  result.y += (veil.y - result.y) * veilWeight;
  return result;
}

export function liveBellAnchor(unveiled: boolean, ms: number): Point {
  const pose = artwork[unveiled ? 1 : 0];
  return skin(pose.bell, pose, castAngles(ms));
}

export class LiveBrideRig {
  private readonly mesh: Phaser.GameObjects.Mesh;
  private readonly bound: { vertex: Phaser.Geom.Mesh.Vertex; point: Point }[];

  constructor(scene: Phaser.Scene, index: number) {
    const pose = artwork[index];
    const xs = [0, 24, 48, 72, 96, 120, 144, 168, 192, 216, 232, 244, 256, 268, 280, 304, 384, 448, 512];
    const ys = Array.from({ length: 33 }, (_, i) => i * 24);
    ys.push(84, 96, 108, 120);
    const rows = [...new Set(ys)].sort((a, b) => a - b);
    const points: number[] = [];
    const uv: number[] = [];
    const indices: number[] = [];
    for (const y of rows) {
      for (const x of xs) {
        points.push(x - 256, 768 - y);
        uv.push(x / 512, y / 768);
      }
    }
    for (let row = 0; row < rows.length - 1; row++) {
      for (let col = 0; col < xs.length - 1; col++) {
        const a = row * xs.length + col;
        const b = a + xs.length;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    this.mesh = scene.add.mesh(0, 0, pose.key).setSize(512, 768).setScale(0.64).setVisible(false);
    this.mesh.hideCCW = false;
    this.mesh.setOrtho(512, 768);
    this.mesh.addVertices(points, uv, indices);
    this.bound = this.mesh.vertices.map((vertex) => ({
      vertex, point: { x: vertex.x + 256, y: 768 - vertex.y },
    }));
    this.mesh.ignoreDirtyCache = true;
    this.pose = pose;
  }

  private readonly pose: (typeof artwork)[number];

  draw(sprite: Phaser.GameObjects.Image, elapsed: number, visible: boolean, strength = 1, flinch = 0) {
    this.mesh.setVisible(visible);
    if (!visible) return;
    this.mesh.setPosition(sprite.x, sprite.y).setRotation(sprite.rotation);
    const cast = castAngles(elapsed);
    const angles = {
      shoulder: cast.shoulder * strength, elbow: cast.elbow * strength, wrist: cast.wrist * strength,
      cloth: cast.cloth * strength, eye: cast.eye * strength,
    };
    for (const { vertex, point } of this.bound) {
      const moved = skin(point, this.pose, angles, flinch);
      vertex.x = moved.x - 256;
      vertex.y = 768 - moved.y;
    }

  }
}