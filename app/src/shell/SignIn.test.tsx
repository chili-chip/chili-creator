import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryStore } from '../chili-api';
import { createFakePlatform } from '../chili-api/fake-platform';
import { renderCreator } from '../test/creator';

/** The platform page around the creator: it answers token requests and records the rest. */
function page(access: string | null) {
  const messages: { type: string; [key: string]: unknown }[] = [];
  const target = {
    postMessage: vi.fn((message: { type: string; id?: string }) => {
      messages.push(message);
      if (message.type !== 'chili-auth-request') return;
      const answer = { type: 'chili-auth', v: 2, id: message.id, ...(access ? { access } : { signedOut: true }) };
      queueMicrotask(() => window.dispatchEvent(new MessageEvent('message', { origin: 'http://localhost', data: answer })));
    }),
  };
  return { messages, parent: target as unknown as Window };
}

const navigations = (messages: { type: string }[]) => messages.filter((m) => m.type === 'chili-navigate');

afterEach(() => localStorage.clear());

describe('a guest inside the platform (chili-platform-frontend#136)', () => {
  it('is asked to sign in from Save to account, with the game kept first', async () => {
    const user = userEvent.setup();
    const { parent, messages } = page(null);
    const localStore = createMemoryStore();
    const { creator } = renderCreator({ signedIn: false, parent, localStore });
    await user.click(await screen.findByRole('button', { name: 'New game' }));
    const title = await screen.findByRole('textbox', { name: 'Game title' });
    await user.clear(title);
    await user.type(title, 'Mine');
    await user.click(screen.getByRole('button', { name: 'Save to account' }));
    const dialog = screen.getByRole('dialog', { name: 'Sign in' });
    expect(navigations(messages)).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Sign in' }));
    await waitFor(() =>
      expect(navigations(messages)).toEqual([{ type: 'chili-navigate', to: '/login?next=%2Fcreator%2Fnew', v: 2 }]),
    );
    expect(creator.projects.hasUnsavedWork()).toBe(false);
    expect(creator.projects.getState().list.projects[0]!.title).toBe('Mine');
  });

  it('can create an account from the header, or stay', async () => {
    const user = userEvent.setup();
    const { parent, messages } = page(null);
    renderCreator({ signedIn: false, parent });
    const header = await screen.findByRole('banner');
    await user.click(await within(header).findByRole('button', { name: 'Sign in' }));
    await user.click(screen.getByRole('button', { name: 'Keep working' }));
    expect(screen.queryByRole('dialog', { name: 'Sign in' })).not.toBeInTheDocument();
    await user.click(within(header).getByRole('button', { name: 'Sign in' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Sign in' })).not.toBeInTheDocument();
    expect(navigations(messages)).toEqual([]);
    await user.click(within(header).getByRole('button', { name: 'Sign in' }));
    await user.click(screen.getByRole('button', { name: 'Create an account' }));
    await waitFor(() =>
      expect(navigations(messages)).toEqual([{ type: 'chili-navigate', to: '/register?next=%2Fcreator%2Fnew', v: 2 }]),
    );
  });

  it('is asked to sign in from Projects and Release', async () => {
    const user = userEvent.setup();
    const { parent } = page(null);
    const { creator } = renderCreator({ signedIn: false, parent });
    await screen.findByText(/saved in this browser only/);
    await creator.projects.create('Cave');
    await creator.projects.close();
    await user.click(await screen.findByRole('button', { name: 'Release Cave' }));
    expect(screen.getByRole('dialog', { name: 'Sign in' })).toHaveTextContent(/release/i);
    await user.click(screen.getByRole('button', { name: 'Keep working' }));
    await user.click(screen.getByRole('button', { name: 'Save Cave to your account' }));
    expect(screen.getByRole('dialog', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('says the game is saved in this browser, not on an account', async () => {
    const user = userEvent.setup();
    const { parent } = page(null);
    renderCreator({ signedIn: false, parent });
    await user.click(await screen.findByRole('button', { name: 'New game' }));
    expect(await screen.findByRole('status', { name: 'Save state' })).toHaveTextContent('Saved in this browser');
  });

  it('has nowhere to sign in when the creator runs alone', async () => {
    renderCreator({ signedIn: false });
    await screen.findByText(/saved in this browser only/);
    expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
  });
});

describe('after sign-in', () => {
  async function withGuestGame(platform = createFakePlatform()) {
    const localStore = createMemoryStore();
    const guest = renderCreator({ signedIn: false, localStore });
    await screen.findByText(/saved in this browser only/);
    await guest.creator.projects.create('Cave');
    guest.unmount();
    renderCreator({ platform, localStore, parent: page('good-token').parent });
    return platform;
  }

  it('the guest game is open again and one press saves it to the account', async () => {
    const user = userEvent.setup();
    const platform = await withGuestGame();
    expect(await screen.findByRole('textbox', { name: 'Game title' })).toHaveValue('Cave');
    await user.click(screen.getByRole('button', { name: 'Save to account' }));
    await waitFor(() => expect(platform.games).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save to account' })).not.toBeInTheDocument());
    expect(screen.getByRole('status', { name: 'Save state' })).toHaveTextContent(/^Saved$/);
  });

  it('Projects lists it under On this device, and shows why it could not be saved', async () => {
    const user = userEvent.setup();
    const platform = createFakePlatform();
    platform.setEmailVerified(false);
    await withGuestGame(platform);
    await screen.findByRole('textbox', { name: 'Game title' });
    await user.click(within(screen.getByRole('navigation', { name: 'Tools' })).getByRole('button', { name: 'Projects' }));
    const list = await screen.findByRole('list', { name: 'On this device' });
    await user.click(within(list).getByRole('button', { name: /^Save .* to your account$/ }));
    expect(await within(list).findByRole('alert')).toHaveTextContent('Verify your email');
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
  });
});
