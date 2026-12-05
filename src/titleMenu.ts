import './titleMenu.css';
import { isGameMuted, saveGameMuted } from './gamePreferences';

document.querySelectorAll<HTMLButtonElement>('[data-dialog]').forEach((button) => {
  button.addEventListener('click', () => {
    document.getElementById(button.dataset.dialog ?? '')?.closest('dialog')?.showModal();
  });
});

const sound = document.querySelector<HTMLInputElement>('#sound');
if (sound) {
  sound.checked = !isGameMuted();
  sound.addEventListener('change', () => saveGameMuted(!sound.checked));
}

const title = document.querySelector<HTMLElement>('.title-menu');
const visual = document.querySelector<HTMLButtonElement>('#title-visual');
const visualLabel = visual?.querySelector('span');
const visualKey = 'zombie-exorcist:title-visual';
if (title && visual && visualLabel) {
  const applyVisual = (neon: boolean) => {
    title.classList.toggle('is-neon', neon);
    visual.setAttribute('aria-pressed', String(neon));
    visualLabel.textContent = neon ? '霓虹海報' : '經典喜堂';
  };

  try {
    applyVisual(localStorage.getItem(visualKey) === 'neon');
  } catch {
    applyVisual(false);
  }
  visual.addEventListener('click', () => {
    const neon = !title.classList.contains('is-neon');
    applyVisual(neon);
    try {
      localStorage.setItem(visualKey, neon ? 'neon' : 'classic');
    } catch {
      // 停用瀏覽器儲存時，仍可在本頁切換。
    }
  });
}
