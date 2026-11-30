import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createApiClient,
  loadDotenvSafely,
  McpToolError,
  requireEnvVar,
  type ApiClient,
} from '@chrischall/mcp-utils';

// Load .env for local dev; silently skipped inside the .mcpb bundle. Never
// overrides a value the host already set.
const __dirname = dirname(fileURLToPath(import.meta.url));
await loadDotenvSafely({ path: join(__dirname, '..', '.env'), override: false });

export const BASE_URL = 'https://api.calendly.com';
export const TOKEN_ENV = 'CALENDLY_API_TOKEN';
const SERVICE = 'Calendly';
const TOKEN_PAGE = 'https://calendly.com/integrations/api_webhooks';

/** The signed-in user, as `GET /users/me` returns it (fields this server reads). */
export interface CalendlyUser {
  uri: string;
  name?: string;
  email?: string;
  slug?: string;
  scheduling_url?: string;
  timezone?: string;
  current_organization?: string;
  [key: string]: unknown;
}

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface CalendlyClientOptions {
  /** Test seam. Defaults to a receiver-safe wrapper around the global fetch. */
  fetchImpl?: FetchLike;
  /** Overrides CALENDLY_API_TOKEN (tests). `null` = behave as if unset. */
  token?: string | null;
  timeoutMs?: number;
}

/**
 * Calendly API v2 over a Personal Access Token (or an OAuth access token —
 * both are plain bearer tokens). Every request goes straight to
 * api.calendly.com from Node; no browser is involved.
 *
 * Deferred-config: a missing token is NOT thrown at construction, so the server
 * still boots and answers tools/list; the error surfaces on the first call.
 */
export class CalendlyClient {
  private readonly token: string | null;
  private readonly configError: McpToolError | null;
  private readonly api: ApiClient;
  private mePromise: Promise<CalendlyUser> | null = null;

  constructor(opts: CalendlyClientOptions = {}) {
    let token: string | null = null;
    if (opts.token !== undefined) {
      token = opts.token;
    } else {
      try {
        token = requireEnvVar(TOKEN_ENV);
      } catch {
        token = null;
      }
    }
    this.token = token;
    this.configError = token
      ? null
      : new McpToolError(`${TOKEN_ENV} is not set`, {
          kind: 'no_credential',
          hint: `Create a Personal Access Token at ${TOKEN_PAGE} (Integrations → API & Webhooks → Personal access tokens) and set ${TOKEN_ENV} in your MCP host env or .env.`,
        });

    // A bare `fetch` stored on an object is invoked with that object as `this`,
    // which older undici rejects ("Illegal invocation") — wrap it.
    const fetchImpl: FetchLike = opts.fetchImpl ?? ((input, init) => fetch(input, init));
    this.api = createApiClient({
      baseUrl: BASE_URL,
      serviceName: SERVICE,
      getToken: () => this.requireToken(),
      timeout: opts.timeoutMs ?? 30_000,
      retry: { count: 1, delayMs: 1000, honorRetryAfter: true },
      fetchImpl: fetchImpl as typeof fetch,
      redirect: 'same-origin',
      onUnauthorized: () =>
        new McpToolError(`Calendly rejected the token in ${TOKEN_ENV} (401 Unauthorized)`, {
          status: 401,
          kind: 'credential_rejected',
          hint: `The token is invalid, revoked or expired. Create a new one at ${TOKEN_PAGE} and update ${TOKEN_ENV}.`,
        }),
      onRateLimited: () =>
        new McpToolError('Calendly rate-limited this request (429)', {
          status: 429,
          kind: 'http',
          hint: 'Wait a minute and retry; avoid fanning out many calls at once.',
        }),
      writeOutcomeHint:
        'Calendly did not confirm the write. Re-read the meeting (calendly_get_event / calendly_get_invitee) before retrying — it may already have happened.',
    });
  }

  /** Whether a token was configured (never the value). */
  hasToken(): boolean {
    return this.token !== null;
  }

  private requireToken(): string {
    if (this.configError) throw this.configError;
    return this.token!;
  }

  /** GET a JSON resource. */
  get<T = unknown>(path: string, query?: Record<string, unknown>): Promise<T> {
    return this.api.fetchJson<T>('GET', path, query ? { query, expect: 'object' } : { expect: 'object' });
  }

  /** POST a JSON body; returns the parsed response (undefined on 204). */
  post<T = unknown>(path: string, body: unknown): Promise<T> {
    return this.api.fetchJson<T>('POST', path, { body });
  }

  /** DELETE a resource. */
  async delete(path: string): Promise<void> {
    await this.api.fetchJson('DELETE', path);
  }

  /**
   * The token's user (`GET /users/me`), fetched once per process and shared by
   * every tool that needs the caller's user or organization URI. A failed
   * lookup is not cached, so a fixed token works on the next call.
   */
  me(): Promise<CalendlyUser> {
    if (!this.mePromise) {
      this.mePromise = this.get<{ resource: CalendlyUser }>('/users/me').then(
        (r) => {
          if (!r?.resource?.uri) throw new McpToolError('Calendly /users/me returned no user', { kind: 'unknown' });
          return r.resource;
        },
        (err: unknown) => {
          this.mePromise = null;
          throw err;
        },
      );
    }
    return this.mePromise;
  }
}
