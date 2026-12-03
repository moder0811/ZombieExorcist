import type Phaser from 'phaser';

const width = 512;
const height = 768;
const releaseFrame = 5;

const poses = [
  { key: 'bride', bellX: 66, bellY: 330, eyeX: 254, eyeY: 94, armY: 261 },
  { key: 'bride-unveiled', bellX: 46, bellY: 185, eyeX: 218, eyeY: 88, armY: 145 },
];

const keys = [
  { shoulder: 0, forearm: 0, cloth: 0, eye: 0 },
  { shoulder: -3, forearm: -9, cloth: 2, eye: 1.5 },
  { shoulder: -8, forearm: -25, cloth: -2, eye: 2 },
  { shoulder: -14, forearm: -43, cloth: -10, eye: 1 },
  { shoulder: -21, forearm: -58, cloth: -19, eye: -1 },
  { shoulder: -22, forearm: -64, cloth: -38, eye: -2 },
  { shoulder: -14, forearm: -43, cloth: -45, eye: -0.7 },
  { shoulder: -8, forearm: -18, cloth: -26, eye: 0 },
  { shoulder: -3, forearm: 5, cloth: -9, eye: 0 },
  { shoulder: 0, forearm: 3, cloth: 5, eye: 0 },
];

export function bellCastFrame(relativeMs: number): number {
  if (relativeMs <= -720 || relativeMs >= 440) return 0;
  if (relativeMs < 0) return Math.min(releaseFrame, 1 + Math.floor((relativeMs + 720) / 150));
  return Math.min(9, releaseFrame + Math.floor(relativeMs / 88));
}

function falloff(value: number) {
  const v = Math.max(0, Math.min(1, value));
  return v * v * (3 - 2 * v);
}

function displacement(pose: (typeof poses)[number], frame: number, x: number, y: number) {
  const key = keys[frame];
  const shoulder = falloff((217 - x) / 91);
  const forearm = falloff((142 - x) / 78);
  const upper = falloff((y - (pose.armY - 87)) / 54);
  const lower = falloff((pose.bellY + 101 - y) / 62);
  const lag = falloff((y - pose.bellY - 2) / 55);
  const arm = (key.shoulder * shoulder + (key.forearm - key.shoulder) * forearm) * upper * lower;
  const sleeve = key.cloth * shoulder * upper * lower;
  const eyeDistance = ((x - pose.eyeX) / 22) ** 2 + ((y - pose.eyeY) / 13) ** 2;
  const eye = key.eye * Math.max(0, 1 - eyeDistance) ** 2;
  return arm * (1 - lag) + sleeve * lag + eye;
}

export function bellCastAnchor(unveiled: boolean, frame: number) {
  const pose = poses[unveiled ? 1 : 0];
  return { x: pose.bellX, y: pose.bellY + displacement(pose, frame, pose.bellX, pose.bellY) };
}

export function bakeBellCast(textures: Phaser.Textures.TextureManager) {
  for (const pose of poses) {
    const source = textures.get(pose.key).getSourceImage();
    if (!(source instanceof HTMLImageElement)) throw new Error('Bride casting pose requires a source image.');
    const base = document.createElement('canvas');
    base.width = width;
    base.height = height;
    const context = base.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Cannot prepare casting animation.');
    context.drawImage(source, 0, 0, width, height);
    const original = context.getImageData(0, 0, width, height);
    for (let frame = 1; frame < keys.length; frame++) {
      const output = new ImageData(new Uint8ClampedArray(original.data), width, height);
      for (let x = 0; x < pose.eyeX + 22; x++) {
        for (let y = 60; y < pose.bellY + 108; y++) {
          let sourceY = y;
          for (let step = 0; step < 5; step++) sourceY = y - displacement(pose, frame, x, sourceY);
          if (Math.abs(sourceY - y) < 0.02) continue;
          const row = Math.floor(sourceY);
          const mix = sourceY - row;
          const from = (row * width + x) * 4;
          const to = (y * width + x) * 4;
          for (let c = 0; c < 4; c++) {
            output.data[to + c] = original.data[from + c] * (1 - mix) + original.data[from + width * 4 + c] * mix;
          }
        }
      }
      const texture = textures.createCanvas(pose.key + '-cast-' + frame, width, height);
      if (!texture) throw new Error('Cannot allocate casting texture.');
      texture.getContext().putImageData(output, 0, 0);
      texture.refresh();
    }
  }
}