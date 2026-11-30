import { z } from 'zod';
import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import {
  confirmTokenParam,
  McpToolError,
  minifiedResult,
  resolveUserTimeZone,
  toolAnnotations,
  untrustedEnvelope,
  UNTRUSTED_DESCRIPTION_SUFFIX,
} from '@chrischall/mcp-utils';
import type { CalendlyClient } from '../client.js';
import {
  BRIEF_VIEWS,
  compactEvent,
  compactInvitee,
  compactPage,
  compactResource,
  INVITEE_NOTE,
  respondUntrusted,
  viewArg,
} from '../view.js';

import { briefEventLine, MEETING_ALIASES, workMeta } from './hints.js';
import { IsoInstant, pageParams, ResourceId, scopeParam, scopeQuery, toUuid, uuidOf } from './shared.js';
import { gateWrite, sendWrite, WRITE_SUFFIX } from './write.js';

const READ = toolAnnotations({ readOnly: true, openWorld: true });
const EVENT_NOTE =
  'compact: uuid, name, status, start/end, event_type uuid, location (type, place, join_url), invitee counts, hosts, guests, meeting notes, cancellation; "full": Calendly\'s payload.';
const INVITEE_VIEW_NOTE =
  'compact: uuid, name, email, status, timezone, questions & answers, guests, no_show (with its uuid), rescheduled, cancellation; "full": Calendly\'s payload incl. cancel/reschedule URLs and tracking.';

type Rec = Record<string, unknown>;

/** The brief rung of the canonical read: one line per meeting, in the untrusted envelope. */
async function briefEvents(client: CalendlyClient, data: unknown): Promise<CallToolResult> {
  const d = (data ?? {}) as { collection?: Rec[]; pagination?: { next_page_token?: string | null } };
  const me = await client.me();
  const tz = resolveUserTimeZone() ?? (typeof me.timezone === 'string' ? me.timezone : undefined);
  const lines = (Array.isArray(d.collection) ? d.collection : []).map((e) => briefEventLine(e ?? {}, tz));
  if (lines.length === 0) lines.push('-- none');
  if (d.pagination?.next_page_token) lines.push('-- more');
  return minifiedResult(untrustedEnvelope(lines, { note: INVITEE_NOTE }));
}

export function registerEventTools(server: McpServer, client: CalendlyClient): void {
  server.registerTool(
    'calendly_list_events',
    {
      description:
        'List your scheduled Calendly meetings (what is on your calendar via Calendly). With no time range it lists UPCOMING meetings, soonest first; pass min_start_time / max_start_time for any window (past included). Filter by status or by an invitee\'s email.' +
        UNTRUSTED_DESCRIPTION_SUFFIX,
      annotations: READ,
      _meta: workMeta('whats-on', {
        canonical: true,
        when: { start: 'min_start_time', end: 'max_start_time' },
        aliases: MEETING_ALIASES,
      }),
      inputSchema: z.object({
        min_start_time: IsoInstant.optional().describe('Meetings starting at or after this (ISO-8601 with zone). Defaults to now when neither bound is given.'),
        max_start_time: IsoInstant.optional().describe('Meetings starting before this (ISO-8601 with zone)'),
        status: z.enum(['active', 'canceled']).optional().describe('Only scheduled (active) or only canceled meetings'),
        invitee_email: z.string().trim().email().optional().describe('Only meetings this person booked'),
        sort: z.enum(['start_time:asc', 'start_time:desc']).optional().describe('Default start_time:asc'),
        scope: scopeParam,
        ...pageParams,
        view: z
          .enum(BRIEF_VIEWS)
          .optional()
          .describe(
            'Response shape. ' +
              EVENT_NOTE +
              ' "brief": one line per meeting, "HH:MM name — YYYY-MM-DD — scheduled|canceled", in your time zone, with "-- none" / "-- more".',
          ),
      }),
    },
    async ({ min_start_time, max_start_time, status, invitee_email, sort, scope, count, page_token, view }) => {
      const query = {
        ...(await scopeQuery(client, scope)),
        min_start_time: min_start_time ?? (max_start_time ? undefined : new Date().toISOString()),
        max_start_time,
        status,
        invitee_email,
        sort: sort ?? 'start_time:asc',
        count,
        page_token,
      };
      const data = await client.get('/scheduled_events', query);
      if (view === 'brief') return briefEvents(client, data);
      return respondUntrusted(view, data, compactPage(compactEvent), 'GET /scheduled_events');
    },
  );

  server.registerTool(
    'calendly_get_event',
    {
      description: 'Get one scheduled Calendly meeting by uuid: time, location / video link, hosts, guests, notes and whether it was canceled.' + UNTRUSTED_DESCRIPTION_SUFFIX,
      annotations: READ,
      _meta: workMeta('lookup', { aliases: ['meeting details', 'zoom link', 'meeting link'] }),
      inputSchema: z.object({ event: ResourceId, view: viewArg(EVENT_NOTE) }),
    },
    async ({ event, view }) => {
      const id = toUuid(event, 'event');
      const data = await client.get(`/scheduled_events/${id}`);
      return respondUntrusted(view, data, compactResource(compactEvent), 'GET /scheduled_events/{uuid}');
    },
  );

  server.registerTool(
    'calendly_list_invitees',
    {
      description:
        'Who booked a Calendly meeting: each invitee\'s name, email, time zone, answers to your booking questions, and no-show / cancellation state.' +
        UNTRUSTED_DESCRIPTION_SUFFIX,
      annotations: READ,
      _meta: workMeta('lookup', { aliases: ['who booked', 'attendees', 'invitees', 'booking answers'] }),
      inputSchema: z.object({
        event: ResourceId,
        status: z.enum(['active', 'canceled']).optional(),
        email: z.string().trim().email().optional().describe('Only the invitee with this email'),
        sort: z.enum(['created_at:asc', 'created_at:desc']).optional(),
        ...pageParams,
        view: viewArg(INVITEE_VIEW_NOTE),
      }),
    },
    async ({ event, status, email, sort, count, page_token, view }) => {
      const id = toUuid(event, 'event');
      const data = await client.get(`/scheduled_events/${id}/invitees`, { status, email, sort, count, page_token });
      return respondUntrusted(view, data, compactPage(compactInvitee), 'GET /scheduled_events/{uuid}/invitees');
    },
  );

  server.registerTool(
    'calendly_get_invitee',
    {
      description: 'Get one invitee of a Calendly meeting by event uuid + invitee uuid.' + UNTRUSTED_DESCRIPTION_SUFFIX,
      annotations: READ,
      _meta: workMeta('lookup', { aliases: ['invitee', 'attendee'] }),
      inputSchema: z.object({ event: ResourceId, invitee: ResourceId, view: viewArg(INVITEE_VIEW_NOTE) }),
    },
    async ({ event, invitee, view }) => {
      const ev = toUuid(event, 'event');
      const inv = toUuid(invitee, 'invitee');
      const data = await client.get(`/scheduled_events/${ev}/invitees/${inv}`);
      return respondUntrusted(view, data, compactResource(compactInvitee), 'GET /scheduled_events/{uuid}/invitees/{uuid}');
    },
  );

  server.registerTool(
    'calendly_cancel_event',
    {
      description:
        'Cancel a scheduled Calendly meeting. Calendly emails every invitee (with your reason) and frees the slot. Cannot be undone — the invitees would have to book again.' +
        WRITE_SUFFIX,
      annotations: toolAnnotations({ readOnly: false, destructive: true, idempotent: false, openWorld: true }),
      _meta: workMeta('change', { aliases: ['cancel meeting', 'cancel call', 'cancel appointment'] }),
      inputSchema: z.object({
        event: ResourceId,
        reason: z.string().trim().max(10_000).optional().describe('Shown to the invitees in the cancellation email'),
        confirmToken: confirmTokenParam,
      }),
    },
    async ({ event, reason, confirmToken }, ctx) => {
      const id = toUuid(event, 'event');
      const current = compactEvent((await client.get<{ resource: Rec }>(`/scheduled_events/${id}`)).resource);
      if (current.status === 'canceled') {
        return minifiedResult({ canceled: true, already: true, event: id, note: 'This meeting was already canceled; nothing was sent.' });
      }
      const body = reason ? { reason } : {};
      const gate = await gateWrite(ctx, client, {
        tool: 'calendly_cancel_event',
        action: 'scheduled_events.cancel',
        summary: `Cancel "${String(current.name)}" at ${String(current.start_time)} and email its invitee(s)`,
        target: id,
        request: { method: 'POST', path: `/scheduled_events/${id}/cancellation`, body },
        preview: { meeting: { name: current.name, start_time: current.start_time, invitees: current.invitees }, reason: reason ?? null },
        args: { event: id, reason },
        confirmToken,
      });
      if (gate) return gate;
      const sent = await sendWrite(() => client.post(`/scheduled_events/${id}/cancellation`, body), `calendly_get_event (event ${id})`);
      if (!sent.ok) return sent.result;
      // A 2xx is not proof: re-read and report what Calendly now says.
      const after = compactEvent((await client.get<{ resource: Rec }>(`/scheduled_events/${id}`)).resource);
      return minifiedResult({ canceled: after.status === 'canceled', event: id, status: after.status, cancellation: after.cancellation });
    },
  );

  server.registerTool(
    'calendly_mark_no_show',
    {
      description:
        'Mark an invitee of a Calendly meeting that has already started as a no-show (Calendly refuses it before the start time). Nobody is notified, and calendly_unmark_no_show reverses it.' + WRITE_SUFFIX,
      annotations: toolAnnotations({ readOnly: false, destructive: false, idempotent: false, openWorld: true }),
      _meta: workMeta('change', { aliases: ['no show', 'did not show up', 'missed meeting'] }),
      inputSchema: z.object({ event: ResourceId, invitee: ResourceId, confirmToken: confirmTokenParam }),
    },
    async ({ event, invitee, confirmToken }, ctx) => {
      const ev = toUuid(event, 'event');
      const inv = toUuid(invitee, 'invitee');
      const current = compactInvitee((await client.get<{ resource: Rec }>(`/scheduled_events/${ev}/invitees/${inv}`)).resource);
      if (current.no_show) {
        return minifiedResult({ marked: true, already: true, invitee: inv, no_show: current.no_show });
      }
      // Calendly answers 400 "Event is not started yet" for a meeting still in
      // the future (observed live) — say so before minting a token for it.
      const meeting = compactEvent((await client.get<{ resource: Rec }>(`/scheduled_events/${ev}`)).resource);
      const starts = typeof meeting.start_time === 'string' ? Date.parse(meeting.start_time) : NaN;
      if (starts > Date.now()) {
        throw new McpToolError(`This meeting has not started yet (it starts ${String(meeting.start_time)})`, {
          hint: 'Calendly only accepts a no-show mark once the meeting has started. Try again after the start time.',
        });
      }
      const body = { invitee: `https://api.calendly.com/scheduled_events/${ev}/invitees/${inv}` };
      const gate = await gateWrite(ctx, client, {
        tool: 'calendly_mark_no_show',
        action: 'invitee_no_shows.create',
        summary: `Mark ${String(current.name ?? current.email ?? inv)} as a no-show`,
        target: inv,
        request: { method: 'POST', path: '/invitee_no_shows', body },
        args: { event: ev, invitee: inv },
        confirmToken,
      });
      if (gate) return gate;
      const sent = await sendWrite(() => client.post<{ resource?: Rec }>('/invitee_no_shows', body), `calendly_get_invitee (invitee ${inv})`);
      if (!sent.ok) return sent.result;
      const after = compactInvitee((await client.get<{ resource: Rec }>(`/scheduled_events/${ev}/invitees/${inv}`)).resource);
      return minifiedResult({ marked: Boolean(after.no_show), invitee: inv, no_show: after.no_show ?? { uuid: uuidOf(sent.value?.resource?.uri) } });
    },
  );

  server.registerTool(
    'calendly_unmark_no_show',
    {
      description: 'Undo a no-show mark on a Calendly invitee (reverses calendly_mark_no_show). Nobody is notified.' + WRITE_SUFFIX,
      annotations: toolAnnotations({ readOnly: false, destructive: false, idempotent: true, openWorld: true }),
      _meta: workMeta('change', { aliases: ['undo no show', 'not a no show'] }),
      inputSchema: z.object({ event: ResourceId, invitee: ResourceId, confirmToken: confirmTokenParam }),
    },
    async ({ event, invitee, confirmToken }, ctx) => {
      const ev = toUuid(event, 'event');
      const inv = toUuid(invitee, 'invitee');
      const current = compactInvitee((await client.get<{ resource: Rec }>(`/scheduled_events/${ev}/invitees/${inv}`)).resource);
      const noShow = current.no_show as { uuid?: string } | undefined;
      if (!noShow?.uuid) return minifiedResult({ unmarked: true, already: true, invitee: inv });
      const path = `/invitee_no_shows/${toUuid(noShow.uuid, 'no-show')}`;
      const gate = await gateWrite(ctx, client, {
        tool: 'calendly_unmark_no_show',
        action: 'invitee_no_shows.delete',
        summary: `Remove the no-show mark from ${String(current.name ?? current.email ?? inv)}`,
        target: inv,
        request: { method: 'DELETE', path },
        args: { event: ev, invitee: inv },
        confirmToken,
      });
      if (gate) return gate;
      const sent = await sendWrite(() => client.delete(path), `calendly_get_invitee (invitee ${inv})`);
      if (!sent.ok) return sent.result;
      const after = compactInvitee((await client.get<{ resource: Rec }>(`/scheduled_events/${ev}/invitees/${inv}`)).resource);
      return minifiedResult({ unmarked: !after.no_show, invitee: inv });
    },
  );
}
