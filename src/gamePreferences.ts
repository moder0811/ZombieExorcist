const soundKey = 'zombie-exorcist:muted';

export function isGameMuted(): boolean {
  try {
    return localStorage.getItem(soundKey) === 'true';
  } catch {
    return false;
  }
}

export function saveGameMuted(muted: boolean): void {
  try {
    localStorage.setItem(soundKey, String(muted));
  } catch {
    // 遊戲可在停用瀏覽器儲存的情況下照常遊玩。
  }
}
