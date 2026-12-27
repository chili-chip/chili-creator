import { beforeEach, describe, expect, it } from 'vitest';
import { createFakePlatform, type FakePlatform } from './fake-platform';
import { createFeedbackService, FEEDBACK_LIMITS } from './feedback';
import { ApiError, createTransport } from './transport';

let platform: FakePlatform;

function service() {
  const transport = createTransport({
    baseUrl: 'https://api.test/api',
    tokens: { getToken: async () => 'good-token' },
    fetch: platform.fetch,
  });
  return createFeedbackService(transport);
}

beforeEach(() => {
  platform = createFakePlatform();
});

describe('feedback (chili-platform#241)', () => {
  it('posts the form with its context and answers the new issue', async () => {
    const issue = await service().send({
      kind: 'bug',
      title: 'Exits do not save',
      message: 'Gone after reload.',
      context: { engine: 'bitsy', app_version: '0.18.0' },
    });
    expect(platform.requests.at(-1)).toMatchObject({
      method: 'POST',
      path: '/feedback/',
      body: { kind: 'bug', title: 'Exits do not save', message: 'Gone after reload.', context: { engine: 'bitsy', app_version: '0.18.0' } },
    });
    expect(issue).toEqual({ number: 1, url: 'https://github.com/chili-chip/chili-creator/issues/1' });
    expect(platform.feedback).toHaveLength(1);
  });

  it('uses the platform limits', () => {
    expect(FEEDBACK_LIMITS).toEqual({ title: 120, message: 5000 });
  });

  it('turns the hourly limit into a rate-limited error', async () => {
    const send = () => service().send({ kind: 'idea', title: 'More colours', message: 'Please.' });
    for (let i = 0; i < 5; i++) await send();
    await expect(send()).rejects.toMatchObject({ kind: 'rate-limited' } satisfies Partial<ApiError>);
  });

  it('answers 503 while the platform has no GitHub token', async () => {
    platform.setFeedbackEnabled(false);
    await expect(service().send({ kind: 'other', title: 'Hi', message: 'Hello' })).rejects.toMatchObject({
      kind: 'server',
      status: 503,
    });
  });
});
