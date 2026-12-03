// 手機版面：橫拿時遊戲畫面塞滿整個螢幕，直拿時提示玩家轉成橫向。桌機不受影響。
// 2026-12-03 新增。原本手機不論直橫都維持 16:9 加黑邊，直拿時遊戲只佔螢幕約四分之一。
// 自學關鍵字：Phaser Scale Manager（FIT / ENVELOP）、Fullscreen API、Screen Orientation API、matchMedia。
import Phaser from 'phaser';

/** 遊戲畫面需要的最小寬高比。比 16:9 還寬的手機橫向才滿版，平板（4:3）維持原樣以免左右被裁掉太多。 */
const fillMinAspect = 1.7;

const rotateHint = document.getElementById('rotate-hint');
const rotateDismiss = document.getElementById('rotate-dismiss');
const fullscreenButton = document.getElementById('fullscreen') as HTMLButtonElement | null;

/** 玩家選了「繼續直向遊玩」後，這次開啟期間不再跳轉向提示。 */
let portraitAccepted = false;

/** 目前是否為觸控操作模式（由 touchControls.ts 在 body 上切換 screen-controls）。 */
const isTouchMode = () => document.body.classList.contains('screen-controls');

/** 這個瀏覽器能不能讓整頁進入全螢幕。iPhone 的 Safari 不支援，按鈕就不顯示。 */
const canFullscreen = () => !!document.documentElement.requestFullscreen && document.fullscreenEnabled;

/**
 * 依螢幕方向與操作模式套用版面：
 * - 觸控＋橫向且夠寬：body 加 fill-screen，舞台鋪滿螢幕，Phaser 改用 ENVELOP。
 *   ENVELOP 的意思是「放大到把容器填滿，多出來的裁掉」；FIT 則是「整張放進去，不夠的地方留黑邊」。
 *   手機比 16:9 寬，所以裁掉的是畫面上下各一小條，新娘與攻擊路線都在中間，不受影響。
 * - 觸控＋直向：顯示轉向提示，戰鬥中順便暫停（由 main.ts 接 'layout:portrait' 事件）。
 * - 其他（桌機、平板）：維持 FIT 加黑邊。
 */
function apply(game: Phaser.Game) {
  const touch = isTouchMode();
  const landscape = innerWidth > innerHeight;
  const fill = touch && landscape && innerWidth / innerHeight >= fillMinAspect;
  document.body.classList.toggle('fill-screen', fill);

  const mode = fill ? Phaser.Scale.ENVELOP : Phaser.Scale.FIT;
  if (game.scale.scaleMode !== mode) {
    game.scale.scaleMode = mode;
    // Phaser 只在 boot 時把模式套到 displaySize（決定畫布顯示大小的那個尺寸物件），
    // 執行中切換模式必須自己同步，否則 refresh() 仍照舊模式計算（實測：只改 scaleMode 時畫布維持 FIT）。
    game.scale.displaySize.setAspectMode(mode);
  }
  // 舞台大小是 CSS 改的，視窗本身沒有 resize，Phaser 不會自己重算，所以手動 refresh。
  game.scale.refresh();

  const showHint = touch && !landscape && !portraitAccepted;
  if (rotateHint) rotateHint.hidden = !showHint;
  if (showHint) window.dispatchEvent(new Event('layout:portrait'));
  if (fullscreenButton) fullscreenButton.hidden = !touch || !canFullscreen();
}

/**
 * 進入全螢幕並嘗試鎖定橫向。只能在玩家點擊之類的手勢裡呼叫，瀏覽器才會允許。
 * 鎖定橫向只有 Android Chrome 等少數瀏覽器支援，失敗就安靜略過，玩家仍可自己轉手機。
 */
export async function enterFullscreenLandscape() {
  if (!isTouchMode() || !canFullscreen()) return;
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    // screen.orientation.lock 在 TypeScript 內建型別裡不一定有宣告，所以轉型後呼叫。
    const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    await orientation.lock?.('landscape');
  } catch {
    // 使用者拒絕、瀏覽器不支援或不在手勢中：維持現狀即可，不影響遊戲。
  }
}

/** 滿版時畫面上方被裁掉的比例。其餘從下方裁。 */
const topCropShare = 0.65;

/**
 * 滿版時調整裁切位置：ENVELOP 預設上下各裁一半，玩家的手和劍在畫面最下緣，會被裁到只剩一角。
 * 新娘頭頂上方有空間（而且被血條蓋著），所以改成上方多裁一些，讓手和劍多露出來。
 * 改了畫布位置後要呼叫 updateBounds()，Phaser 才會用新的位置換算觸控座標（五行陣畫線靠它）。
 */
function biasCrop(game: Phaser.Game) {
  if (!document.body.classList.contains('fill-screen')) return;
  const canvas = game.canvas;
  const parent = canvas.parentElement;
  if (!parent) return;
  const overflow = canvas.getBoundingClientRect().height - parent.getBoundingClientRect().height;
  if (overflow <= 0) return;
  canvas.style.marginTop = -Math.round(overflow * topCropShare) + 'px';
  game.scale.updateBounds();
}

/** 掛上版面監聽：轉向、視窗大小改變、切換觸控模式時都重新套用。 */
export function setupLayout(game: Phaser.Game) {
  const update = () => {
    apply(game);
    biasCrop(game);
  };
  // Phaser 自己因視窗大小改變重算時，會把 margin 改回置中，所以它每次 resize 後也要再調一次。
  game.scale.on(Phaser.Scale.Events.RESIZE, () => biasCrop(game));
  window.addEventListener('resize', update);
  window.addEventListener('orientationchange', update);
  document.addEventListener('fullscreenchange', update);
  // 觸控模式由 body 的 class 決定，用 MutationObserver 監看 class 變化，就不必改 touchControls.ts。
  new MutationObserver(update).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  rotateDismiss?.addEventListener('click', () => {
    portraitAccepted = true;
    update();
  });
  fullscreenButton?.addEventListener('click', () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void enterFullscreenLandscape();
    fullscreenButton.blur();
  });
  // Phaser 的 Scale Manager 在遊戲 boot 後才完整就緒，等第一個 ready 事件再套用一次。
  game.events.once(Phaser.Core.Events.READY, update);
  update();
}
