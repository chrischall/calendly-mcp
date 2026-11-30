#!/usr/bin/env node
import { runMcp } from '@chrischall/mcp-utils';
import { VERSION } from './version.js';
import { CalendlyClient } from './client.js';
import { registerUserTools } from './tools/users.js';
import { registerEventTypeTools } from './tools/event-types.js';
import { registerEventTools } from './tools/events.js';
import { registerHealthcheckTools } from './tools/health.js';

// Built once, outside the registrars: runMcp builds a server instance per
// served connection, and the cached /users/me lookup should be shared. A
// missing token does not throw here — the server still boots and lists tools.
const client = new CalendlyClient();

await runMcp({
  name: 'calendly-mcp',
  version: VERSION,
  banner: '[calendly-mcp] This project was developed and is maintained by AI (Claude). Use at your own discretion.',
  deps: client,
  tools: [registerUserTools, registerEventTypeTools, registerEventTools, registerHealthcheckTools],
});
