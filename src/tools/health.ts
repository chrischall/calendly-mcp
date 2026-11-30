import type { McpServer } from '@modelcontextprotocol/server';
import { registerCredentialHealthcheckTool } from '@chrischall/mcp-utils/healthcheck';
import { TOKEN_ENV, type CalendlyClient } from '../client.js';

/** `calendly_healthcheck`: is the token set, and does api.calendly.com accept it? */
export function registerHealthcheckTools(server: McpServer, client: CalendlyClient): void {
  registerCredentialHealthcheckTool({
    server,
    prefix: 'calendly',
    hostLabel: 'api.calendly.com',
    probePath: '/users/me',
    // Same resolution the client uses: the token is read once at construction,
    // so "set" means the client has one. Never returns the value.
    resolveCredential: async () => ({ source: client.hasToken() ? TOKEN_ENV : null }),
    probeFn: () => client.get('/users/me'),
  });
}
