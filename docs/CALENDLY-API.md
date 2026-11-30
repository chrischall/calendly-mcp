# Calendly API v2 — what this server sends

Base `https://api.calendly.com`, header `Authorization: Bearer <PAT>`. Errors: JSON `{title, message}`
(e.g. `401 {"title":"Unauthenticated","message":"The access token is invalid"}`,
`404 {"title":"Resource Not Found",…}`). Lists return `{collection, pagination:{count, next_page,
next_page_token, previous_page, previous_page_token}}`; single reads return `{resource}`.

## Verified live (2026-11-30, a real account; key sets recorded, no values)

| Call | Response keys |
|---|---|
| `GET /users/me` | avatar_url, created_at, current_organization, email, locale, name, resource_type, scheduling_url, slug, time_notation, timezone, updated_at, uri |
| `GET /event_types?user=` | item: active, admin_managed, after_buffer, before_buffer, booking_method, color, created_at, custom_questions[answer_choices, enabled, include_other, name, position, required, type], deleted_at, description_html, description_plain, duration, duration_options, internal_note, is_paid, kind, locale, locations[kind…], name, pooling_type, position, profile{name, owner, type}, scheduling_url, secret, slug, start_time_increment, type, updated_at, uri |
| `GET /user_availability_schedules?user=` | default, name, rules[type, wday\|date, intervals[from, to]], timezone, uri, user |
| `GET /user_busy_times?user=&start_time=&end_time=` | type (`external` seen), start_time, end_time (+ event for `calendly`) |
| `GET /event_type_available_times?event_type=<URI>&start_time=&end_time=` | invitees_remaining, scheduling_url, start_time, status |
| `GET /scheduled_events?organization=` | 200 (user is an org member) |
| bad token | 401 → `credential_rejected` |

## Writes and meeting reads — live end-to-end test (2026-11-30)

A single-use link was created with the tool, booked once in a browser, read back, and canceled with
the tool. Observed:

- `POST /scheduling_links` `{max_event_count: 1, owner: <event type URI>, owner_type: "EventType"}` →
  `{resource:{booking_url, owner, owner_type}}`; the link took exactly one booking.
- `GET /scheduled_events?user=&min_start_time=&sort=start_time:asc` item keys: calendar_event,
  created_at, end_time, event_guests, event_memberships[buffered_end_time, buffered_start_time, user,
  user_email, user_name], event_type, invitees_counter{active, limit, total}, location{join_url, status,
  type}, meeting_notes_html, meeting_notes_plain, name, start_time, status, updated_at, uri.
  `GET /scheduled_events/{uuid}` → `{resource}` of the same shape.
- `GET /scheduled_events/{uuid}/invitees` item keys: cancel_url, created_at, email, event, first_name,
  invitee_scheduled_by, last_name, name, new_invitee, no_show (null), old_invitee, payment,
  questions_and_answers[answer, position, question], reconfirmation, reschedule_url, rescheduled,
  routing_form_submission, scheduling_method, status, text_reminder_number, timezone, tracking,
  updated_at, uri. (No guests key on the invitee.)
- `POST /scheduled_events/{uuid}/cancellation` `{reason}` → success; the re-read shows
  `status: "canceled"` and `cancellation{canceled_by, canceler_type: "host", reason, created_at}`.
- `POST /invitee_no_shows` `{invitee: <invitee URI>}` on a meeting not yet started →
  `400 {"title":"Invalid Argument","details":[{"parameter":"base","message":"Event is not started yet"}]}`
  — the body was accepted as well-formed; the tool now refuses future meetings itself, before a token.

## Still from the published reference only

- `POST /invitee_no_shows` success → 201 `{resource:{uri, invitee, created_at}}`, and
  `DELETE /invitee_no_shows/{uuid}` → 204 (needs a meeting that has already started).

Each write re-reads the resource afterwards and reports what Calendly then says, so a silently ignored
write shows up as `canceled: false` / `marked: false` rather than a false success.
