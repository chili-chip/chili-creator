import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { createFakePlatform } from '../app/src/chili-api/fake-platform';
import { openInFakePlatform, received, servePlatform } from './fake-platform';
import { litPixels, newBitsyGame } from './helpers';

// A guest makes a game, signs in, and saves it to the account (chili-platform-frontend#136).
test('a guest makes and plays a game, signs in, and saves it to the account', async ({ page }) => {
  const platform = await servePlatform(page, createFakePlatform({ token: 'host-token' }));
  let creator = await openInFakePlatform(page, []);
  await newBitsyGame(creator);
  const title = creator.getByRole('textbox', { name: 'Game title' });
  await title.fill('Made as a guest');
  await expect(creator.getByRole('status', { name: 'Save state' })).toContainText('Saved in this browser');

  // Everything in the top bar fits, on a phone too.
  const overflow = () => creator.locator('html').evaluate((html) => html.scrollWidth - html.clientWidth);
  expect(await overflow()).toBe(0);

  await creator.getByRole('navigation', { name: 'Tools' }).getByRole('button', { name: 'Play' }).click();
  await creator.getByRole('button', { name: 'Play game' }).click();
  const screen = creator.getByRole('application', { name: 'Game screen' });
  await expect.poll(() => litPixels(screen.locator('canvas')), { timeout: 10_000 }).toBeGreaterThan(1000);

  await creator.getByRole('button', { name: 'Save to account' }).click();
  const dialog = creator.getByRole('dialog', { name: 'Sign in' });
  await expect(dialog.getByRole('button', { name: 'Sign in' })).toBeFocused();
  const { violations } = await new AxeBuilder({ page }).include(['#creator', '[role="dialog"]']).analyze();
  expect(violations).toEqual([]);
  await dialog.getByRole('button', { name: 'Sign in' }).click();
  await expect
    .poll(() => received(page))
    .toContainEqual({ type: 'chili-navigate', to: '/login?next=%2Fcreator%2Fnew', v: 2 });
  expect(platform.games).toHaveLength(0);

  // Signed in, the page opens the creator again.
  await page.unrouteAll();
  await servePlatform(page, platform);
  creator = await openInFakePlatform(page, ['host-token']);
  await expect(creator.getByRole('textbox', { name: 'Game title' })).toHaveValue('Made as a guest');
  await creator.getByRole('button', { name: 'Save to account' }).click();
  await expect(creator.getByRole('button', { name: 'Save to account' })).toHaveCount(0);
  expect(await overflow()).toBe(0);
  expect(platform.games.map((game) => game.title)).toEqual(['Made as a guest']);
  await expect.poll(() => received(page)).toContainEqual({ type: 'chili-project', id: String(platform.games[0]!.id), v: 2 });
});
