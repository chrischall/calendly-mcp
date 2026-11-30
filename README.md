# calendly-mcp

MCP server for [Calendly](https://calendly.com): your scheduled meetings, who booked them, event types,
open slots, busy times and working hours — plus single-use booking links, cancellations and no-show
marks, each previewed and confirmed before anything is sent. Talks to the Calendly API v2 directly with
your Personal Access Token; no browser extension involved.

> This project was developed and is maintained by AI (Claude Code). Use at your own discretion.

## Install

```sh
npx -y @chrischall/calendly-mcp
```

or as a Claude Code plugin (`/plugin marketplace add chrischall/calendly-mcp`), or the `.mcpb` bundle from
the GitHub release.

### Token

Calendly → **Integrations → API & Webhooks → Personal access tokens → Generate new token**
([calendly.com/integrations/api_webhooks](https://calendly.com/integrations/api_webhooks)). Set it as
`CALENDLY_API_TOKEN` in your MCP host's env (or a local `.env`). The server starts without it; the first
tool call then tells you it's missing.

## Configuration

| Variable | Required | Meaning |
|---|---|---|
| `CALENDLY_API_TOKEN` | yes | Personal Access Token (or an OAuth access token) |
| `MCP_USER_TZ` | no | IANA zone for `view: "brief"` meeting lines; default is your Calendly profile's zone |
| `MCP_CONFIRM_MODE` | no | `ask-user` (default): the model must get your yes in chat before using a confirm token; `auto`; `refuse` (all writes off) |
| `MCP_CONFIRM_ELICITATION` | no | `off` skips the client-side confirmation prompt even where the client supports one |
| `MCP_CONFIRM_SECRET` | no | Stable key for confirm tokens across restarts (default: random per process) |

## Tools

| Tool | What it does |
|---|---|
| `calendly_list_events` | Scheduled meetings — upcoming by default, any window, filter by status / invitee email |
| `calendly_get_event` | One meeting: time, location / video link, hosts, guests, notes, cancellation |
| `calendly_list_invitees` / `calendly_get_invitee` | Who booked, their answers, no-show state |
| `calendly_list_event_types` / `calendly_get_event_type` | Your bookable meeting kinds and their links |
| `calendly_get_available_times` | Open slots on an event type (≤ 7 days) |
| `calendly_get_busy_times` | Busy blocks incl. connected calendars (≤ 7 days) |
| `calendly_list_availability_schedules` | Working hours |
| `calendly_get_me` | The signed-in user and booking page |
| `calendly_create_scheduling_link` ✋ | Single-use booking link (notifies nobody) |
| `calendly_cancel_event` ✋ | Cancel a meeting — **emails the invitees**, cannot be undone |
| `calendly_mark_no_show` / `calendly_unmark_no_show` ✋ | Reversible, silent |
| `calendly_healthcheck` | Is the token set and accepted? |

✋ = the first call returns a preview + `confirmToken` and sends nothing; only a repeat call with the token
writes. Reads default to a compact projection (`view: "compact"`); `"full"` returns Calendly's payload.
Text written by invitees is returned inside an untrusted-content envelope.

Organization-wide reads (`scope: "organization"`) need an admin or owner role.

## Shell skill

`skills/calendly-api` reads the same data with plain `curl` + `jq` — handy where the server isn't installed.

## Development

```sh
npm install && npm run build && npm test
```
