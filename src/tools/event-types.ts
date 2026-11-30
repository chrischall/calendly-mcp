import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { confirmTokenParam, minifiedResult, toolAnnotations } from '@chrischall/mcp-utils';
import type { CalendlyClient } from '../client.js';
import { compactEventType, compactPage, compactResource, respond, viewArg } from '../view.js';
import { workMeta } from './hints.js';
import { assertWindow, IsoInstant, pageParams, ResourceId, scopeParam, scopeQuery, toUuid } from './shared.js';
import { gateWrite, sendWrite, WRITE_SUFFIX } from './write.js';

const READ = toolAnnotations({ readOnly: true, openWorld: true });
const ET_NOTE =
  'compact: uuid, name, slug, active, duration(s), kind/type, secret, scheduling_url, owner, description, locations, enabled custom questions; "full": Calendly\'s payload.';

type Rec = Record<string, unknown>;

export function registerEventTypeTools(server: McpServer, client: CalendlyClient): void {
  server.registerTool(
    'calendly_list_event_types',
    {
      description:
        'List your Calendly event types (the kinds of meeting people can book — e.g. "30 Minute Meeting"), with their booking links, durations and locations.',
      annotations: READ,
      _meta: workMeta('lookup', { aliases: ['meeting types', 'booking links', 'event types'] }),
      inputSchema: z.object({
        scope: scopeParam,
        active: z.boolean().optional().describe('Only active (true) or only inactive (false) event types'),
        sort: z.enum(['name:asc', 'name:desc', 'position:asc', 'position:desc', 'created_at:asc', 'created_at:desc']).optional(),
        ...pageParams,
        view: viewArg(ET_NOTE),
      }),
    },
    async ({ scope, active, sort, count, page_token, view }) => {
      const query = { ...(await scopeQuery(client, scope)), active, sort, count, page_token };
      const data = await client.get('/event_types', query);
      return respond(view, data, compactPage(compactEventType), 'GET /event_types');
    },
  );

  server.registerTool(
    'calendly_get_event_type',
    {
      description: 'Get one Calendly event type by uuid: its booking link, duration, locations and booking questions.',
      annotations: READ,
      _meta: workMeta('lookup', { aliases: ['event type', 'meeting type'] }),
      inputSchema: z.object({ event_type: ResourceId, view: viewArg(ET_NOTE) }),
    },
    async ({ event_type, view }) => {
      const id = toUuid(event_type, 'event type');
      const data = await client.get(`/event_types/${id}`);
      return respond(view, data, compactResource(compactEventType), 'GET /event_types/{uuid}');
    },
  );

  server.registerTool(
    'calendly_get_available_times',
    {
      description:
        'Open slots someone could book on one of your event types between two times (at most 7 days apart, start in the future). Each slot has its own booking URL.',
      annotations: READ,
      _meta: workMeta('lookup', { aliases: ['open slots', 'when can they book', 'availability', 'free slots'] }),
      inputSchema: z.object({
        event_type: ResourceId,
        start_time: IsoInstant.describe('Window start, ISO-8601 with zone, in the future'),
        end_time: IsoInstant.describe('Window end, ISO-8601 with zone (≤ 7 days after start)'),
        view: viewArg('compact: start_time, invitees_remaining and the slot\'s booking URL; "full": Calendly\'s payload.'),
      }),
    },
    async ({ event_type, start_time, end_time, view }) => {
      assertWindow(start_time, end_time);
      const id = toUuid(event_type, 'event type');
      const data = await client.get('/event_type_available_times', {
        event_type: `https://api.calendly.com/event_types/${id}`,
        start_time,
        end_time,
      });
      return respond(
        view,
        data,
        (d) => {
          const c = (d as { collection?: Rec[] }).collection;
          if (!Array.isArray(c)) throw new Error('no collection');
          return {
            items: c
              .filter((s) => s.status === undefined || s.status === 'available')
              .map((s) => ({ start_time: s.start_time, invitees_remaining: s.invitees_remaining, booking_url: s.scheduling_url })),
          };
        },
        'GET /event_type_available_times',
      );
    },
  );

  server.registerTool(
    'calendly_create_scheduling_link',
    {
      description:
        'Create a single-use booking link for one of your event types — good for one person, then it expires. Nobody is notified; hand the link to whoever should book.' +
        WRITE_SUFFIX,
      annotations: toolAnnotations({ readOnly: false, destructive: false, idempotent: false, openWorld: true }),
      _meta: workMeta('change', { aliases: ['one-time link', 'single use link', 'booking link'] }),
      inputSchema: z.object({ event_type: ResourceId, confirmToken: confirmTokenParam }),
    },
    async ({ event_type, confirmToken }, ctx) => {
      const id = toUuid(event_type, 'event type');
      const owner = `https://api.calendly.com/event_types/${id}`;
      const body = { max_event_count: 1, owner, owner_type: 'EventType' };
      // A fresh read so the preview names the meeting type, and a bad id fails
      // before a token is minted.
      const et = (await client.get<{ resource: Rec }>(`/event_types/${id}`)).resource;
      const gate = await gateWrite(ctx, client, {
        tool: 'calendly_create_scheduling_link',
        action: 'scheduling_links.create',
        summary: `Create a single-use booking link for "${String(et?.name ?? id)}"`,
        target: id,
        request: { method: 'POST', path: '/scheduling_links', body },
        args: { event_type: id },
        confirmToken,
      });
      if (gate) return gate;
      const sent = await sendWrite(
        () => client.post<{ resource?: Rec }>('/scheduling_links', body),
        'calendly_get_event_type (single-use links are not listable — a lost one is simply unused)',
      );
      if (!sent.ok) return sent.result;
      const r = sent.value?.resource ?? {};
      return minifiedResult({ created: true, booking_url: r.booking_url, event_type: id, max_event_count: 1 });
    },
  );
}
