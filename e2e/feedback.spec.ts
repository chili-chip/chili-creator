import { expect, test } from '@playwright/test';
import { createFakePlatform } from '../app/src/chili-api/fake-platform';
import { openInFakePlatform, servePlatform } from './fake-platform';

test('a signed-in maker sends feedback and gets the GitHub issue link (#100)', async ({ page }) => {
  const platform = await servePlatform(page, createFakePlatform({ token: 'host-token' }));
  const creator = await openInFakePlatform(page, ['host-token']);
  await expect(creator.getByText('Kacper')).toBeVisible();
  await creator.getByRole('button', { name: 'Feedback' }).click();
  const form = creator.getByRole('dialog', { name: 'Send feedback' });
  await form.getByRole('radio', { name: 'Bug' }).click();
  await form.getByLabel('Title').fill('Exits do not save');
  await form.getByLabel('Message').fill('I drew an exit and it was gone after reload.');
  await form.getByRole('button', { name: 'Send' }).click();
  await expect(form.getByRole('link', { name: /issue #1/ })).toHaveAttribute(
    'href',
    'https://github.com/chili-chip/chili-creator/issues/1',
  );
  expect(platform.feedback).toEqual([
    {
      kind: 'bug',
      title: 'Exits do not save',
      message: 'I drew an exit and it was gone after reload.',
      context: { engine: 'bitsy', app_version: expect.stringMatching(/^\d+\.\d+\.\d+/) },
    },
  ]);
});

test('signed out, the feedback form points to GitHub', async ({ page }) => {
  await page.goto('/index.html?engine=bitsy');
  await expect(page.getByRole('banner').getByText('Not signed in')).toBeVisible();
  await page.getByRole('button', { name: 'Feedback' }).click();
  const form = page.getByRole('dialog', { name: 'Send feedback' });
  await expect(form.getByRole('link', { name: /GitHub/ })).toHaveAttribute(
    'href',
    'https://github.com/chili-chip/chili-creator/issues/new',
  );
});
