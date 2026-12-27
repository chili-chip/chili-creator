import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createFakePlatform } from '../chili-api/fake-platform';
import { renderCreator } from '../test/creator';
import pkg from '../../../package.json';

describe('Feedback', () => {
  it('opens from the footer and sends a GitHub issue with the editor and version', async () => {
    const user = userEvent.setup();
    const { platform } = renderCreator();
    await screen.findByRole('heading', { name: 'Your games' });
    await user.click(screen.getByRole('button', { name: 'Feedback' }));
    const form = screen.getByRole('dialog', { name: 'Send feedback' });
    const send = within(form).getByRole('button', { name: 'Send' });
    expect(send).toBeDisabled();
    await user.click(within(form).getByRole('radio', { name: 'Idea' }));
    await user.type(within(form).getByLabelText('Title'), 'More colours');
    await user.type(within(form).getByLabelText('Message'), 'Let me use 16 colours.');
    expect(within(form).getByText(/posted publicly on GitHub/)).toBeInTheDocument();
    await user.click(send);
    expect(await within(form).findByRole('link', { name: /issue #1/ })).toHaveAttribute(
      'href',
      'https://github.com/chili-chip/chili-creator/issues/1',
    );
    expect(platform.feedback[0]).toEqual({
      kind: 'idea',
      title: 'More colours',
      message: 'Let me use 16 colours.',
      context: { engine: 'bitsy', app_version: pkg.version },
    });
  });

  it('keeps what was written and says why when sending fails', async () => {
    const user = userEvent.setup();
    const platform = createFakePlatform();
    renderCreator({ platform });
    await screen.findByRole('heading', { name: 'Your games' });
    await user.click(screen.getByRole('button', { name: 'Feedback' }));
    const form = screen.getByRole('dialog', { name: 'Send feedback' });
    await user.type(within(form).getByLabelText('Title'), 'Crash');
    await user.type(within(form).getByLabelText('Message'), 'It broke.');
    platform.setFeedbackEnabled(false);
    await user.click(within(form).getByRole('button', { name: 'Send' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('Feedback is not set up.');
    expect(within(form).getByLabelText('Title')).toHaveValue('Crash');
  });

  it('asks signed-out people to sign in and links to GitHub issues', async () => {
    const user = userEvent.setup();
    renderCreator({ signedIn: false });
    await screen.findByText('Not signed in');
    await user.click(screen.getByRole('button', { name: 'Feedback' }));
    const form = screen.getByRole('dialog', { name: 'Send feedback' });
    expect(within(form).getByText(/Sign in to Chili Platform/)).toBeInTheDocument();
    expect(within(form).getByRole('link', { name: /GitHub/ })).toHaveAttribute(
      'href',
      'https://github.com/chili-chip/chili-creator/issues/new',
    );
    expect(within(form).queryByLabelText('Message')).not.toBeInTheDocument();
  });

  it('opens from the command palette and closes with Escape', async () => {
    const user = userEvent.setup();
    renderCreator();
    await screen.findByRole('heading', { name: 'Your games' });
    await user.keyboard('{Control>}k{/Control}');
    await user.click(await screen.findByRole('option', { name: 'Help: Send feedback' }));
    const form = screen.getByRole('dialog', { name: 'Send feedback' });
    await user.keyboard('{Escape}');
    expect(form).not.toBeInTheDocument();
  });
});
