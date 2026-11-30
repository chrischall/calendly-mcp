import { describe, it, expect } from 'vitest';
import { harness, route, page, EVENT_TYPE, tokenOf, API } from '../helpers.js';

describe('event types', () => {
  it('lists compactly: uuid, owner, kinds, only enabled questions', async () => {
    const t = await harness([route('GET', '/event_types', page([EVENT_TYPE]))]);
    const r = await t.call('calendly_list_event_types', { active: true });
    expect(t.calls.at(-1)!.url.searchParams.get('active')).toBe('true');
    expect(r.json.items[0]).toEqual({
      uuid: 'ET-1',
      name: '30 Minute Meeting',
      slug: '30min',
      active: true,
      duration: 30,
      kind: 'solo',
      type: 'StandardEventType',
      secret: false,
      scheduling_url: 'https://calendly.com/test-host/30min',
      owner: 'Test Host',
      description: 'A quick chat',
      locations: [{ kind: 'zoom_conference' }],
      custom_questions: [{ name: 'Anything to prep?', type: 'text', required: false }],
      updated_at: '2026-02-01T00:00:00.000000Z',
    });
    await t.close();
  });

  it('falls back to the raw payload when the shape is not what the projection expects', async () => {
    const t = await harness([route('GET', '/event_types', { surprise: true })]);
    expect((await t.call('calendly_list_event_types')).json).toEqual({ surprise: true });
    await t.close();
  });

  it('available times: full event-type URI on the wire, 7-day cap enforced before any call', async () => {
    const t = await harness([
      route('GET', '/event_type_available_times', {
        collection: [{ status: 'available', invitees_remaining: 1, start_time: '2026-12-03T14:00:00Z', scheduling_url: 'https://calendly.com/x/30min/2026-12-03T14:00:00Z' }],
      }),
    ]);
    const ok = await t.call('calendly_get_available_times', { event_type: 'ET-1', start_time: '2026-12-01T00:00:00Z', end_time: '2026-12-05T00:00:00Z' });
    expect(t.calls.at(-1)!.url.searchParams.get('event_type')).toBe(`${API}/event_types/ET-1`);
    expect(ok.json.items).toEqual([{ start_time: '2026-12-03T14:00:00Z', invitees_remaining: 1, booking_url: 'https://calendly.com/x/30min/2026-12-03T14:00:00Z' }]);
    const n = t.calls.length;
    const tooLong = await t.call('calendly_get_available_times', { event_type: 'ET-1', start_time: '2026-12-01T00:00:00Z', end_time: '2026-12-09T00:00:00Z' });
    expect(tooLong.isError).toBe(true);
    expect(tooLong.text).toMatch(/7 days/);
    expect(t.calls.length).toBe(n);
    await t.close();
  });

  it('rejects a zone-less timestamp', async () => {
    const t = await harness([]);
    const r = await t.call('calendly_get_busy_times', { start_time: '2026-12-01T00:00:00', end_time: '2026-12-02T00:00:00Z' });
    expect(r.isError).toBe(true);
    await t.close();
  });

  it('single-use link: preview names the event type, token creates it', async () => {
    const t = await harness([
      route('GET', '/event_types/ET-1', { resource: EVENT_TYPE }),
      route('POST', '/scheduling_links', { resource: { booking_url: 'https://calendly.com/d/abc-123', owner: EVENT_TYPE.uri, owner_type: 'EventType' } }, 201),
    ]);
    const p = await t.call('calendly_create_scheduling_link', { event_type: 'ET-1' });
    expect(p.json.preview.action).toMatch(/30 Minute Meeting/);
    expect(t.calls.some((c) => c.method === 'POST')).toBe(false);
    const r = await t.call('calendly_create_scheduling_link', { event_type: 'ET-1', confirmToken: tokenOf(p.json) });
    expect(t.calls.find((c) => c.method === 'POST')!.body).toEqual({ max_event_count: 1, owner: `${API}/event_types/ET-1`, owner_type: 'EventType' });
    expect(r.json).toEqual({ created: true, booking_url: 'https://calendly.com/d/abc-123', event_type: 'ET-1', max_event_count: 1 });
    await t.close();
  });
});

describe('user tools', () => {
  it('get_me compacts the profile and drops the avatar', async () => {
    const t = await harness([]);
    const r = await t.call('calendly_get_me');
    expect(r.json).toEqual({
      uuid: 'USER-1',
      name: 'Test Host',
      email: 'host@example.com',
      slug: 'test-host',
      scheduling_url: 'https://calendly.com/test-host',
      timezone: 'America/New_York',
      organization: 'ORG-1',
    });
    await t.close();
  });

  it('availability schedules render intervals as HH:MM-HH:MM', async () => {
    const t = await harness([
      route('GET', '/user_availability_schedules', {
        collection: [{ uri: `${API}/user_availability_schedules/S1`, name: 'Working hours', default: true, timezone: 'America/New_York', user: 'u', rules: [{ type: 'wday', wday: 'monday', intervals: [{ from: '09:00', to: '17:00' }] }, { type: 'wday', wday: 'sunday', intervals: [] }] }],
      }),
    ]);
    const r = await t.call('calendly_list_availability_schedules');
    expect(r.json.items[0].rules).toEqual([{ wday: 'monday', intervals: ['09:00-17:00'] }, { wday: 'sunday', intervals: [] }]);
    await t.close();
  });
});

describe('calendly_healthcheck', () => {
  it('reports no credential without probing', async () => {
    const t = await harness([], null);
    const r = await t.call('calendly_healthcheck');
    expect(r.json.ok).toBe(false);
    expect(t.calls).toHaveLength(0);
    await t.close();
  });
  it('probes /users/me when a token is set', async () => {
    const t = await harness([]);
    const r = await t.call('calendly_healthcheck');
    expect(r.json.ok).toBe(true);
    expect(r.text).not.toContain('test-token');
    await t.close();
  });
});
