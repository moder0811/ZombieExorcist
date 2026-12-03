import type Phaser from 'phaser';

const amplitude = 3;
const durationMs = 560;

export function brideMotionFrame(elapsedMs: number, strength: number): number {
  if (elapsedMs <= 0 || elapsedMs >= durationMs) return 0;
  const seconds = elapsedMs / 1000;
  const damped = Math.sin(seconds * 21) * Math.exp(-seconds * 4.5);
  return Math.round(amplitude * 1.5 * clampStrength(strength) * damped);
}

function clampStrength(strength: number) {
  return Math.max(-1, Math.min(1, strength));
}

export function motionInfluence(x: number, y: number, cx: number, cy: number, rx: number, ry: number) {
  const distance = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
  return Math.max(0, 1 - distance) ** 2;
}

const poses = [
  { key: 'bride', centerX: 281, centerY: 202, radiusX: 73, radiusY: 59 },
  { key: 'bride-unveiled', centerX: 285, centerY: 188, radiusX: 63, radiusY: 51 },
];

export function bakeBrideMotion(textures: Phaser.Textures.TextureManager) {
  const width = 512;
  const height = 768;
  for (const pose of poses) {
    const source = textures.get(pose.key).getSourceImage();
    const base = document.createElement('canvas');
    base.width = width;
    base.height = height;
    const context = base.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Unable to prepare the bride animation canvas.');
    if (!(source instanceof HTMLImageElement)) throw new Error('Bride pose must be loaded from an image.');
    context.drawImage(source, 0, 0, width, height);
    const original = context.getImageData(0, 0, width, height);

    for (const frame of [-3, -2, -1, 1, 2, 3]) {
      const texture = textures.createCanvas(pose.key + '-motion-' + frame, width, height);
      if (!texture) throw new Error('Unable to allocate a bride motion texture.');
      const result = new ImageData(new Uint8ClampedArray(original.data), width, height);
      for (let x = pose.centerX - pose.radiusX; x <= pose.centerX + pose.radiusX; x++) {
        for (let y = pose.centerY - pose.radiusY; y <= pose.centerY + pose.radiusY; y++) {
          const weight = motionInfluence(x, y, pose.centerX, pose.centerY, pose.radiusX, pose.radiusY);
          if (weight === 0) continue;
          const sourceY = y - frame * weight * 2;
          const row = Math.floor(sourceY);
          const fraction = sourceY - row;
          const lower = (row * width + x) * 4;
          const target = (y * width + x) * 4;
          for (let channel = 0; channel < 4; channel++) {
            result.data[target + channel] = original.data[lower + channel] * (1 - fraction)
              + original.data[lower + width * 4 + channel] * fraction;
          }
        }
      }
      texture.getContext().putImageData(result, 0, 0);
      texture.refresh();
    }
  }
}