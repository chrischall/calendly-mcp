import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { toolAnnotations } from '@chrischall/mcp-utils';
import type { CalendlyClient } from '../client.js';
import { respond, viewArg } from '../view.js';
import { workMeta } from './hints.js';
import { assertWindow, IsoInstant, uuidOf } from './shared.js';

const READ = toolAnnotations({ readOnly: true, openWorld: true });

type Rec = Record<string, unknown>;

function compactMe(data: unknown) {
  const r = (data as { resource?: Rec }).resource;
  if (!r) throw new Error('no resource');
  return {
    uuid: uuidOf(r.uri),
    name: r.name,
    email: r.email,
    slug: r.slug,
    scheduling_url: r.scheduling_url,
    timezone: r.timezone,
    organization: uuidOf(r.current_organization),
  };
}

function compactSchedules(data: unknown) {
  const c = (data as { collection?: Rec[] }).collection;
  if (!Array.isArray(c)) throw new Error('no collection');
  return {
    items: c.map((s) => ({
      uuid: uuidOf(s.uri),
      name: s.name,
      default: s.default,
      timezone: s.timezone,
      rules: Array.isArray(s.rules)
        ? (s.rules as Rec[]).map((r) => ({
            ...(r.type === 'date' ? { date: r.date } : { wday: r.wday }),
            intervals: Array.isArray(r.intervals)
              ? (r.intervals as Rec[]).map((i) => `${i.from}-${i.to}`)
              : [],
          }))
        : [],
    })),
  };
}

function compactBusy(data: unknown) {
  const c = (data as { collection?: Rec[] }).collection;
  if (!Array.isArray(c)) throw new Error('no collection');
  return {
    items: c.map((b) => ({
      type: b.type,
      start_time: b.start_time,
      end_time: b.end_time,
      ...(b.event && typeof b.event === 'object' ? { event: uuidOf((b.event as Rec).uri) } : {}),
    })),
  };
}

export function registerUserTools(server: McpServer, client: CalendlyClient): void {
  server.registerTool(
    'calendly_get_me',
    {
      description:
        'Who this Calendly connection is signed in as: name, email, public scheduling page URL, time zone and organization.',
      annotations: READ,
      _meta: workMeta('lookup', { aliases: ['my calendly link', 'my booking page', 'calendly account'] }),
      inputSchema: z.object({ view: viewArg('compact: name, email, slug, scheduling_url, timezone, organization; "full": Calendly\'s payload.') }),
    },
    async ({ view }) => {
      const data = { resource: await client.me() };
      return respond(view, data, compactMe, 'GET /users/me');
    },
  );

  server.registerTool(
    'calendly_list_availability_schedules',
    {
      description:
        'Your Calendly availability schedules — the weekly working hours (and date overrides) that decide when people can book you.',
      annotations: READ,
      _meta: workMeta('lookup', { aliases: ['working hours', 'availability', 'office hours'] }),
      inputSchema: z.object({
        view: viewArg('compact: each schedule\'s name, default flag, time zone and rules as "HH:MM-HH:MM" intervals per weekday/date; "full": Calendly\'s payload.'),
      }),
    },
    async ({ view }) => {
      const me = await client.me();
      const data = await client.get('/user_availability_schedules', { user: me.uri });
      return respond(view, data, compactSchedules, 'GET /user_availability_schedules');
    },
  );

  server.registerTool(
    'calendly_get_busy_times',
    {
      description:
        'When you are busy between two times (at most 7 days apart): Calendly meetings plus busy blocks from calendars connected to Calendly. Use it to find gaps in your day.',
      annotations: READ,
      _meta: workMeta('lookup', { aliases: ['am i free', 'busy times', 'free time', 'my schedule'] }),
      inputSchema: z.object({
        start_time: IsoInstant.describe('Window start, ISO-8601 with zone'),
        end_time: IsoInstant.describe('Window end, ISO-8601 with zone (≤ 7 days after start)'),
        view: viewArg('compact: type (calendly|external), start/end and the Calendly event uuid; "full": Calendly\'s payload incl. buffered times.'),
      }),
    },
    async ({ start_time, end_time, view }) => {
      assertWindow(start_time, end_time);
      const me = await client.me();
      const data = await client.get('/user_busy_times', { user: me.uri, start_time, end_time });
      return respond(view, data, compactBusy, 'GET /user_busy_times');
    },
  );
}

