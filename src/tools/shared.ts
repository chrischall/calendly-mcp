import { z } from 'zod';
import { McpToolError } from '@chrischall/mcp-utils';
import { BASE_URL, type CalendlyClient } from '../client.js';

const UUID_CHARS = /^[A-Za-z0-9-]{1,64}$/;

/**
 * A Calendly resource id. Calendly identifies everything by a full URI
 * (`https://api.calendly.com/scheduled_events/<uuid>`); tools accept either
 * that URI or the bare uuid at its end, and return bare uuids.
 */
export const ResourceId = z
  .string()
  .trim()
  .min(1)
  .describe('The uuid, or the full api.calendly.com URI ending in it');

/**
 * Reduce a uuid-or-URI to the bare uuid, refusing anything that would change
 * the request path (a slash, `..`, a query) or that points off api.calendly.com.
 */
export function toUuid(value: string, kind: string): string {
  const v = value.trim();
  let id = v;
  if (/^https?:\/\//i.test(v)) {
    let url: URL;
    try {
      url = new URL(v);
    } catch {
      throw new McpToolError(`Not a valid ${kind} URI: ${v}`);
    }
    if (url.origin !== BASE_URL) {
      throw new McpToolError(`A ${kind} URI must be on ${BASE_URL}`);
    }
    id = url.pathname.split('/').filter(Boolean).pop() ?? '';
  }
  if (!UUID_CHARS.test(id) || /^-|\.\./.test(id)) {
    throw new McpToolError(`Not a valid ${kind} id: ${v}`);
  }
  return id;
}

/** The bare uuid at the end of a Calendly URI, or undefined. */
export function uuidOf(uri: unknown): string | undefined {
  if (typeof uri !== 'string' || uri === '') return undefined;
  return uri.split('/').filter(Boolean).pop();
}

/** ISO-8601 timestamp with a zone (Calendly rejects zone-less times). */
export const IsoInstant = z
  .string()
  .trim()
  .refine((s) => /T\d{2}:\d{2}/.test(s) && /(Z|[+-]\d{2}:?\d{2})$/.test(s) && !Number.isNaN(Date.parse(s)), {
    message: 'must be an ISO-8601 timestamp with a zone, e.g. 2026-12-01T09:00:00Z or 2026-12-01T09:00:00-05:00',
  });

export const pageParams = {
  count: z.number().int().min(1).max(100).optional().describe('Items per page, 1-100 (Calendly default 20)'),
  page_token: z.string().trim().min(1).optional().describe('next_page_token from a previous call'),
};

export const scopeParam = z
  .enum(['me', 'organization'])
  .optional()
  .describe('"me" (default): your own; "organization": everyone in your Calendly organization (needs an admin or owner role)');

/** `{user: <uri>}` or `{organization: <uri>}` for the token's user. */
export async function scopeQuery(client: CalendlyClient, scope: 'me' | 'organization' | undefined) {
  const me = await client.me();
  if (scope === 'organization') {
    if (!me.current_organization) {
      throw new McpToolError('This Calendly user has no organization');
    }
    return { organization: me.current_organization };
  }
  return { user: me.uri };
}

/** Calendly caps availability windows at 7 days and needs start < end. */
export function assertWindow(start: string, end: string, maxDays = 7): void {
  const s = Date.parse(start);
  const e = Date.parse(end);
  if (!(e > s)) throw new McpToolError('end_time must be after start_time');
  if (e - s > maxDays * 86_400_000) {
    throw new McpToolError(`Calendly allows at most ${maxDays} days per request — split the range`, {
      
    });
  }
}
