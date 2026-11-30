# calendly-mcp

Bearer/direct-API fleet MCP over the Calendly API v2 (`api.calendly.com`). No fetchproxy: Calendly's
signed-in web session cannot reach the public API (CORS + bearer-only), and a Personal Access Token works
on every plan checked.

- Request/response shapes and what was verified live: `docs/CALENDLY-API.md`. Update it when you add an
  endpoint; capture the real response first.
- `src/client.ts` — one `CalendlyClient`, deferred config error, `/users/me` cached per process (it
  supplies the `user=`/`organization=` URI every list needs).
- `src/view.ts` — compact projections; they must fall back via `projectOrRaw`, never return holes.
- Writes: `src/tools/write.ts` (`gateWrite` → `confirmWrite`, bound to the user's URI; `sendWrite` →
  `writeOrUnknown`). `registerWrite` is not used because it cannot carry `_meta.mint`.
- `calendly_cancel_event` is the only destructive tool (emails invitees, no inverse); `tests/meta.test.ts`
  pins that and the roster/manifest/hints. Adding a tool means updating its `EXPECTED` table and
  `manifest.json`.
