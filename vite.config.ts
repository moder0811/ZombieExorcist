// Vite 設定。
// 2026-12-04：加入第二個入口 survivor.html（陰界倖存戰原型的獨立測試房，見 docs/24、docs/25）。
// 比喻：同一棟房子開第二扇門——共用同一套程式碼與素材，但從 survivor.html 進來只會載入測試房，不會碰到鬼新娘戰。
// 自學關鍵字：Vite multi-page app、build.rollupOptions.input。
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// [舊代碼備查 2026-12-04] export default defineConfig({ base: './' });
// 舊版只有 index.html 一個入口；開發伺服器本來就能開 survivor.html，但正式建置要明列入口才會輸出到 dist。
export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        bride: resolve(__dirname, 'bride.html'),
        survivor: resolve(__dirname, 'survivor.html'),
        puppet: resolve(__dirname, 'puppet.html'),
        yuki: resolve(__dirname, 'yuki.html'),
      },
    },
  },
});
