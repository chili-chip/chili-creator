import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderCreator } from '../test/creator';

/** jsdom has no Fullscreen API: this stands in for a browser that has one. */
function fakeFullscreen() {
  let element: Element | null = null;
  const change = () => document.dispatchEvent(new Event('fullscreenchange'));
  const request = vi.fn(async function (this: Element) {
    element = this;
    change();
  });
  const exit = vi.fn(async () => {
    element = null;
    change();
  });
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => true });
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => element });
  Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exit });
  Object.defineProperty(document.documentElement, 'requestFullscreen', { configurable: true, value: request });
  return {
    request,
    exit,
    /** The person pressed Esc: the browser leaves full screen on its own. */
    escape: () => {
      element = null;
      change();
    },
  };
}

afterEach(() => {
  for (const key of ['fullscreenEnabled', 'fullscreenElement', 'exitFullscreen'] as const) delete (document as unknown as Record<string, unknown>)[key];
  delete (document.documentElement as unknown as Record<string, unknown>).requestFullscreen;
});

describe('Full screen', () => {
  it('has no full screen button where the browser cannot go full screen', async () => {
    renderCreator();
    await screen.findByText('Kacper');
    expect(within(screen.getByRole('banner')).queryByRole('button', { name: /full screen/i })).toBeNull();
  });

  it('puts the whole creator in full screen from the top bar and back', async () => {
    const fullscreen = fakeFullscreen();
    const user = userEvent.setup();
    renderCreator();
    const banner = screen.getByRole('banner');
    await user.click(within(banner).getByRole('button', { name: 'Full screen' }));
    expect(fullscreen.request).toHaveBeenCalledTimes(1);
    expect(fullscreen.request.mock.contexts[0]).toBe(document.documentElement);
    await user.click(await within(banner).findByRole('button', { name: 'Exit full screen' }));
    expect(fullscreen.exit).toHaveBeenCalledTimes(1);
    expect(await within(banner).findByRole('button', { name: 'Full screen' })).toBeInTheDocument();
  });

  it('follows the browser when Esc leaves full screen', async () => {
    const fullscreen = fakeFullscreen();
    const user = userEvent.setup();
    renderCreator();
    const banner = screen.getByRole('banner');
    await user.click(within(banner).getByRole('button', { name: 'Full screen' }));
    await within(banner).findByRole('button', { name: 'Exit full screen' });
    act(() => fullscreen.escape());
    expect(within(banner).getByRole('button', { name: 'Full screen' })).toBeInTheDocument();
  });

  it('toggles full screen from the command palette', async () => {
    const fullscreen = fakeFullscreen();
    const user = userEvent.setup();
    renderCreator();
    await user.keyboard('{Control>}k{/Control}');
    await user.click(await screen.findByRole('option', { name: /Toggle full screen/ }));
    expect(fullscreen.request).toHaveBeenCalledTimes(1);
  });

  it('has no full screen command where the browser cannot go full screen', async () => {
    const user = userEvent.setup();
    renderCreator();
    await user.keyboard('{Control>}k{/Control}');
    await screen.findByRole('dialog', { name: 'Commands' });
    expect(screen.queryByRole('option', { name: /full screen/i })).toBeNull();
  });
});
