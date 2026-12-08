// Microinterações: estouro de "curtir" no estilo do X, com vibração junto.
import { haptic, type HapticStyle } from './platform';

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Faz o ícone do botão estourar, com anel e faíscas na cor indicada. */
export function burst(el: Element | null | undefined, color = '#f91880', accent?: string, feel: HapticStyle = 'medium') {
  haptic(feel);
  if (!(el instanceof HTMLElement) || reduced()) return;
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
  el.querySelector(':scope > .burst')?.remove();
  const b = document.createElement('span');
  b.className = 'burst';
  b.setAttribute('aria-hidden', 'true');
  b.style.setProperty('--bc', color);
  if (accent) b.style.setProperty('--bc2', accent);
  for (let i = 0; i < 8; i++) {
    const dot = document.createElement('i');
    dot.style.setProperty('--a', `${i * 45 + 22}deg`);
    b.appendChild(dot);
  }
  el.appendChild(b);
  // Web Animations em vez de classe: o React reescreve o className do botão no mesmo clique.
  el.querySelector('svg')?.animate(
    [{ transform: 'scale(1)' }, { transform: 'scale(0.7)', offset: 0.18 }, { transform: 'scale(1.18)', offset: 0.55 }, { transform: 'scale(1)' }],
    { duration: 520, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
  );
  setTimeout(() => b.remove(), 720);
}
