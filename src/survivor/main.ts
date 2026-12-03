// 陰界倖存戰測試房的進入點（survivor.html 專用，和鬼新娘戰的 src/main.ts 完全分開）。
import Phaser from 'phaser';
import { room } from './survivorRules';
import { SurvivorScene } from './SurvivorScene';

new Phaser.Game({
  type: Phaser.AUTO, parent: 'survivor', width: room.width, height: room.height,
  backgroundColor: '#0c1213', scene: SurvivorScene,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  input: { activePointers: 3 },
});
