/**
 * `_meta.mint` context-group hints (mcp-host contract; restated, not imported).
 * Calendly is the account owner's work calendar, so every tool is `work`. One
 * person per token — nothing listable to offer as a `subject`. The canonical
 * read is `calendly_list_events` (what's on), ranged by min/max_start_time.
 */
export type MintIntent =
  | 'whats-new' | 'whats-due' | 'whats-on' | 'lookup' | 'turn-on-off' | 'send' | 'change' | 'other';

export interface MintHint {
  domain: 'work';
  intent: MintIntent;
  canonical?: true;
  subject?: string;
  when?: { start: string; end: string };
  aliases?: string[];
}

export function workMeta(intent: MintIntent, extra: Omit<MintHint, 'domain' | 'intent'> = {}): { mint: MintHint } {
  return { mint: { domain: 'work', intent, ...extra } };
}

export const MEETING_ALIASES = ['calendly', 'meetings', 'my meetings', 'appointments', 'bookings', 'who booked', 'calls today'];

const BRIEF_MAX = 120;

interface BriefEvent {
  name?: unknown;
  status?: unknown;
  start_time?: unknown;
  invitees_counter?: { active?: unknown } | null;
}

/** `HH:MM <name> — YYYY-MM-DD — <scheduled|canceled>`, ≤120 chars, in `timeZone`. */
export function briefEventLine(ev: BriefEvent, timeZone: string | undefined): string {
  const start = typeof ev.start_time === 'string' ? new Date(ev.start_time) : undefined;
  const valid = start && !Number.isNaN(start.getTime());
  let date = 'no date';
  let time = '';
  if (valid) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(start);
    const p = (t: string) => parts.find((x) => x.type === t)?.value ?? '';
    date = `${p('year')}-${p('month')}-${p('day')}`;
    time = `${p('hour')}:${p('minute')} `;
  }
  const name = typeof ev.name === 'string' && ev.name.trim() ? ev.name.trim() : 'meeting';
  const active = ev.invitees_counter && typeof ev.invitees_counter.active === 'number' ? ev.invitees_counter.active : undefined;
  let title = `${time}${name}${active !== undefined && active > 1 ? ` (${active} invitees)` : ''}`;
  if (title.startsWith('-- ') || title.startsWith('\\')) title = `\\${title}`;
  const status = ev.status === 'canceled' ? 'canceled' : ev.status === 'active' ? 'scheduled' : String(ev.status ?? 'unknown');
  const tail = ` — ${date} — ${status}`;
  const room = BRIEF_MAX - tail.length;
  const shown = title.length > room ? `${title.slice(0, Math.max(room - 1, 0))}…` : title;
  return `${shown}${tail}`;
}
