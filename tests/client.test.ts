import { describe, it, expect } from 'vitest';
import { CalendlyClient } from '../src/client.js';
import { toUuid } from '../src/tools/shared.js';
import { fakeFetch, route } from './helpers.js';

describe('CalendlyClient', () => {
  it('boots without a token and fails the first call with an actionable no_credential error', async () => {
    const f = fakeFetch([]);
    const c = new CalendlyClient({ token: null, fetchImpl: f.impl });
    expect(c.hasToken()).toBe(false);
    await expect(c.get('/users/me')).rejects.toMatchObject({ kind: 'no_credential', hint: expect.stringMatching(/api_webhooks/) });
    expect(f.calls).toHaveLength(0);
  });

  it('sends the token as a bearer header', async () => {
    const f = fakeFetch([route('GET', '/event_types', { collection: [], pagination: {} })]);
    const c = new CalendlyClient({ token: 'tok-123', fetchImpl: f.impl });
    await c.get('/event_types', { user: 'u', active: undefined });
    expect(f.calls[0].auth).toBe('Bearer tok-123');
    expect(f.calls[0].url.searchParams.get('user')).toBe('u');
    expect(f.calls[0].url.searchParams.has('active')).toBe(false);
  });

  it('maps 401 to credential_rejected without echoing the token', async () => {
    const f = fakeFetch([route('GET', '/event_types', { title: 'Unauthenticated', message: 'The access token is invalid' }, 401)]);
    const c = new CalendlyClient({ token: 'secret-tok', fetchImpl: f.impl });
    const err = (await c.get('/event_types').then(
      () => {
        throw new Error('expected a rejection');
      },
      (e: unknown) => e,
    )) as Error & { kind?: string; status?: number };
    expect(err).toMatchObject({ status: 401, kind: 'credential_rejected' });
    expect(String(err.message)).not.toContain('secret-tok');
  });

  it('caches /users/me, and does not cache a failure', async () => {
    let n = 0;
    const impl = async () => {
      n++;
      return n === 1
        ? new Response('{"title":"x"}', { status: 500 })
        : new Response(JSON.stringify({ resource: { uri: 'https://api.calendly.com/users/U' } }), { status: 200 });
    };
    const c = new CalendlyClient({ token: 't', fetchImpl: impl });
    await expect(c.me()).rejects.toBeTruthy();
    await expect(c.me()).resolves.toMatchObject({ uri: 'https://api.calendly.com/users/U' });
    await c.me();
    expect(n).toBe(2);
  });
});

describe('toUuid', () => {
  it('accepts a bare uuid or an api.calendly.com URI', () => {
    expect(toUuid('abc-123', 'event')).toBe('abc-123');
    expect(toUuid('https://api.calendly.com/scheduled_events/abc-123', 'event')).toBe('abc-123');
  });
  it.each(['../users/me', 'a/b', 'x?y=1', 'https://evil.example/scheduled_events/abc', '-x', ''])('refuses %j', (v) => {
    expect(() => toUuid(v, 'event')).toThrow();
  });
});
