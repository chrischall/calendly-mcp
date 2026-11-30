import type { CallToolResult, ServerContext } from '@modelcontextprotocol/server';
import {
  CONFIRM_FLOW_SENTENCE,
  CONFIRM_INJECTION_RULE,
  confirmWrite,
  minifiedResult,
  writeOrUnknown,
  type ConfirmWriteRequest,
} from '@chrischall/mcp-utils';
import type { CalendlyClient } from '../client.js';

/** Appended to every write's description. */
export const WRITE_SUFFIX = ` ${CONFIRM_FLOW_SENTENCE} ${CONFIRM_INJECTION_RULE}`;

/**
 * Gate one write: preview + token (or an elicitation prompt), bound to the
 * token's Calendly user, the exact request and the arguments. `undefined`
 * means the user confirmed — go ahead.
 */
export async function gateWrite(
  ctx: ServerContext,
  client: CalendlyClient,
  opts: {
    tool: string;
    action: string;
    summary: string;
    target: string;
    request: ConfirmWriteRequest;
    preview?: Record<string, unknown>;
    args: Record<string, unknown>;
    confirmToken: string | undefined;
  },
): Promise<CallToolResult | undefined> {
  const me = await client.me();
  const gate = await confirmWrite(ctx, { ...opts, account: me.uri });
  return gate as CallToolResult | undefined;
}

/**
 * Send a write whose token is already spent. A timeout / 5xx after the request
 * left becomes a non-error `status: "unknown"` result naming the read that
 * settles it, so the model checks instead of sending it twice.
 */
export async function sendWrite<T>(
  run: () => Promise<T>,
  checkWith: string,
): Promise<{ ok: true; value: T } | { ok: false; result: CallToolResult }> {
  const out = await writeOrUnknown(run, (_err, reason) =>
    minifiedResult({
      status: 'unknown',
      warning: `Calendly did not confirm this write (${reason}), so it may already have happened. Check with ${checkWith} before retrying; do not resend blindly.`,
    }),
  );
  return out.ok ? { ok: true, value: out.value } : { ok: false, result: out.result };
}
