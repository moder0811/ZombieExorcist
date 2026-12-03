// 把滑鼠與觸控按鍵合併成「擲符／格擋」兩個姿勢，並記下開始格擋的時間點供精準格擋判定。

/** 按鍵位元：1 = 擲符（左鍵），2 = 格擋（右鍵）。與 MouseEvent.buttons 的位元定義相同。 */
export class PlayerInput {
  mouseButtons = 0;
  touchButtons = 0;
  /** 正在擲符。兩鍵同按時以格擋優先，由呼叫端判斷 `held && !warding`。 */
  held = false;
  /** 正在格擋。 */
  warding = false;
  /** 開始格擋時的遊戲時間（受子彈時間影響），用於劍的動作。 */
  guardStart = -1000;
  /** 開始格擋時的真實時間（不受子彈時間影響），用於精準格擋判定（guardContact.ts 的 perfectGuardMs）。 */
  guardPressedAt = -1000;

  /** 重設為開戰狀態。 */
  reset() {
    this.mouseButtons = this.touchButtons = 0;
    this.held = this.warding = false;
    this.guardStart = this.guardPressedAt = -1000;
  }

  /**
   * 依目前的滑鼠與觸控按鍵更新姿勢。`fighting` 為 false 時一律放開，避免暫停或結算後殘留按鍵。
   * 只有在「從沒格擋變成格擋」的那一刻記錄時間，持續按住不會刷新。
   */
  sync(fighting: boolean, timeMs: number, realMs: number) {
    const buttons = this.mouseButtons | this.touchButtons;
    this.held = fighting && (buttons & 1) !== 0;
    const guarding = fighting && (buttons & 2) !== 0;
    if (guarding && !this.warding) {
      this.guardStart = timeMs;
      this.guardPressedAt = realMs;
    }
    this.warding = guarding;
  }
}
