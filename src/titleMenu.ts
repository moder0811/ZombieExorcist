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
