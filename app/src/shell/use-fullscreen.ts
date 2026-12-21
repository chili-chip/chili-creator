import { useSyncExternalStore } from 'react';

/** False where the browser has no full screen, for example iPhone Safari or a frame without allow="fullscreen". */
export function fullscreenSupported(): boolean {
  return document.fullscreenEnabled === true;
}

function isFullscreen(): boolean {
  return Boolean(document.fullscreenElement);
}

/** Puts the whole creator in full screen, or leaves it. */
export function toggleFullscreen(): void {
  const done = isFullscreen() ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  // The browser refuses without a click or key press; nothing to tell the person.
  done.catch(() => {});
}

function subscribe(onChange: () => void) {
  document.addEventListener('fullscreenchange', onChange);
  return () => document.removeEventListener('fullscreenchange', onChange);
}

/** Whether the creator is in full screen now. Esc in the browser counts too. */
export function useFullscreen(): boolean {
  return useSyncExternalStore(subscribe, isFullscreen, () => false);
}
