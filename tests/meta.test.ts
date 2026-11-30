import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { harness } from './helpers.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const json = (p: string) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));

type Listed = {
  name: string;
  description?: string;
  annotations?: Record<string, unknown>;
  inputSchema: { properties?: Record<string, { enum?: unknown[] }> };
  _meta?: { mint?: Record<string, unknown> };
};

async function served(): Promise<Listed[]> {
  const t = await harness();
  const { tools } = await t.h.client.listTools();
  await t.close();
  return tools as Listed[];
}

/** Every tool and its intent — this table is the roster assertion. */
const EXPECTED: Record<string, string> = {
  calendly_get_me: 'lookup',
  calendly_list_availability_schedules: 'lookup',
  calendly_get_busy_times: 'lookup',
  calendly_list_event_types: 'lookup',
  calendly_get_event_type: 'lookup',
  calendly_get_available_times: 'lookup',
  calendly_create_scheduling_link: 'change',
  calendly_list_events: 'whats-on',
  calendly_get_event: 'lookup',
  calendly_list_invitees: 'lookup',
  calendly_get_invitee: 'lookup',
  calendly_cancel_event: 'change',
  calendly_mark_no_show: 'change',
  calendly_unmark_no_show: 'change',
};
const KEYS = ['domain', 'intent', 'canonical', 'subject', 'when', 'aliases'];

describe('roster', () => {
  it('serves exactly the expected tools plus the healthcheck', async () => {
    expect((await served()).map((t) => t.name).sort()).toEqual([...Object.keys(EXPECTED), 'calendly_healthcheck'].sort());
  });

  it('manifest.json lists exactly the served tools, each with a description', async () => {
    const manifest = json('manifest.json').tools as Array<{ name: string; description: string }>;
    expect(manifest.map((t) => t.name).sort()).toEqual((await served()).map((t) => t.name).sort());
    for (const t of manifest) expect(t.description.trim(), t.name).not.toBe('');
  });
});

describe('annotations', () => {
  it('every tool declares readOnlyHint and openWorldHint; every write declares a boolean destructiveHint', async () => {
    for (const t of await served()) {
      expect(typeof t.annotations?.readOnlyHint, t.name).toBe('boolean');
      expect(t.annotations?.openWorldHint, t.name).toBe(true);
      if (t.annotations?.readOnlyHint === false) expect(typeof t.annotations?.destructiveHint, t.name).toBe('boolean');
      else expect(t.annotations?.destructiveHint, t.name).not.toBe(true);
    }
  });

  it('only cancel is destructive (it emails invitees and has no inverse)', async () => {
    const destructive = (await served()).filter((t) => t.annotations?.readOnlyHint === false && t.annotations?.destructiveHint === true).map((t) => t.name);
    expect(destructive).toEqual(['calendly_cancel_event']);
  });

  it('every write takes a confirmToken and no write takes a boolean confirm', async () => {
    for (const t of await served()) {
      const props = t.inputSchema.properties ?? {};
      expect(props, t.name).not.toHaveProperty('confirm');
      if (t.annotations?.readOnlyHint === false) expect(props, t.name).toHaveProperty('confirmToken');
    }
  });
});

describe('_meta.mint context-group hints', () => {
  it('every tool but the healthcheck is hinted per the contract', async () => {
    for (const t of await served()) {
      const m = t._meta?.mint;
      if (t.name === 'calendly_healthcheck') {
        expect(m).toBeUndefined();
        continue;
      }
      expect(m, t.name).toBeDefined();
      expect(Object.keys(m!).every((k) => KEYS.includes(k)), t.name).toBe(true);
      expect(m!.domain, t.name).toBe('work');
      expect(m!.intent, t.name).toBe(EXPECTED[t.name]);
      expect(m, t.name).not.toHaveProperty('subject');
      if (m!.canonical) {
        expect(t.annotations?.readOnlyHint, t.name).toBe(true);
        expect(['whats-new', 'whats-due', 'whats-on']).toContain(m!.intent);
        expect(t.inputSchema.properties?.view?.enum).toContain('brief');
      }
      if (m!.when) {
        const w = m!.when as { start: string; end: string };
        expect(t.inputSchema.properties, t.name).toHaveProperty(w.start);
        expect(t.inputSchema.properties, t.name).toHaveProperty(w.end);
      }
      const aliases = (m!.aliases ?? []) as string[];
      expect(aliases.length, t.name).toBeLessThanOrEqual(8);
      for (const a of aliases) {
        expect(a, t.name).toBe(a.toLowerCase());
        expect(a.length, t.name).toBeLessThanOrEqual(40);
      }
    }
  });

  it('exactly one canonical read: list_events for whats-on, ranged by min/max_start_time', async () => {
    const canonical = (await served()).filter((t) => t._meta?.mint?.canonical);
    expect(canonical.map((t) => [t.name, t._meta!.mint!.intent])).toEqual([['calendly_list_events', 'whats-on']]);
    expect(canonical[0]._meta!.mint!.when).toEqual({ start: 'min_start_time', end: 'max_start_time' });
  });

  it('only the canonical read offers brief', async () => {
    for (const t of await served()) {
      if (t.name === 'calendly_list_events') continue;
      expect(t.inputSchema.properties?.view?.enum ?? [], t.name).not.toContain('brief');
    }
  });
});

describe('packaging', () => {
  const pkg = json('package.json');
  it('publishes under the scope, publicly, with provenance-compatible repository', () => {
    expect(pkg.name).toBe('@chrischall/calendly-mcp');
    expect(pkg.publishConfig.access).toBe('public');
    expect(pkg.repository.url).toBe('git+https://github.com/chrischall/calendly-mcp.git');
  });
  it('ships skills and mint.yaml in the npm tarball', () => {
    expect(pkg.files).toEqual(expect.arrayContaining(['dist', 'skills', 'mint.yaml', 'server.json', '.claude-plugin', '.mcp.json']));
  });
  it('server.json description fits the registry limit', () => {
    expect(json('server.json').description.length).toBeLessThanOrEqual(100);
  });
});
