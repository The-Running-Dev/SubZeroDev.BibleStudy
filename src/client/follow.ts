// Keeps the verse being read on screen, and moves to a new passage, without pulling the page from under its reader.

// How long after the reader scrolls by hand before the page moves by itself again.
const handsOffMs = 4_000;
let handledAt = -Infinity;
for (const name of ['wheel', 'touchmove'] as const) {
  window.addEventListener(name, () => (handledAt = performance.now()), { passive: true });
}

// Someone writing a question or a note keeps their place.
const writing = () => document.activeElement?.tagName === 'TEXTAREA';

// What a bar stuck to the top of the screen covers.
function coveredTop(): number {
  const bar = document.querySelector<HTMLElement>('[data-sticky]');
  return bar && getComputedStyle(bar).position === 'sticky' ? bar.offsetHeight : 0;
}

export function followVerse(verse: number): void {
  if (writing() || performance.now() - handledAt < handsOffMs) return;
  const element = document.getElementById(`v-${verse}`);
  if (!element) return;
  const { top, bottom } = element.getBoundingClientRect();
  if (top < coveredTop() || bottom > window.innerHeight) element.scrollIntoView({ block: 'center' });
}

// A new passage starts at its first chosen verse, or at the top.
export function showPassage(verse: number | null): void {
  if (writing()) return;
  const element = verse === null ? null : document.getElementById(`v-${verse}`);
  if (element) element.scrollIntoView({ block: 'center' });
  else window.scrollTo({ top: 0 });
}
