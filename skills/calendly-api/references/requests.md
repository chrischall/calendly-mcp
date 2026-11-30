# Calendly API v2 — read recipes (verified live 2026-11-30)

Assumes `cal()` and `ME` from SKILL.md. `NOW=$(date -u +%Y-%m-%dT%H:%M:%SZ)`.

## Me
```sh
cal /users/me | jq '.resource | {name, email, scheduling_url, timezone, org: .current_organization}'
```

## Upcoming meetings (soonest first)
```sh
cal "/scheduled_events?user=$ME&min_start_time=$NOW&sort=start_time:asc&status=active&count=50" \
 | jq -r '.collection[] | [.start_time, .name, (.location.join_url // .location.location // .location.type), (.uri|split("/")|last)] | @tsv'
```

## Who booked one meeting (EV = uuid from above)
```sh
cal "/scheduled_events/$EV/invitees" \
 | jq '.collection[] | {name, email, status, timezone, no_show: (.no_show != null), qa: [.questions_and_answers[] | {question, answer}]}'
```

## Event types and booking links
```sh
cal "/event_types?user=$ME&active=true" | jq -r '.collection[] | [.name, .duration, .scheduling_url, (.uri|split("/")|last)] | @tsv'
```

## Open slots on an event type (≤ 7 days, start in the future)
```sh
ET=https://api.calendly.com/event_types/<uuid>
END=$(date -u -v+6d +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d '+6 days' +%Y-%m-%dT%H:%M:%SZ)
START=$(date -u -v+1H +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d '+1 hour' +%Y-%m-%dT%H:%M:%SZ)
cal "/event_type_available_times?event_type=$ET&start_time=$START&end_time=$END" \
 | jq -r '.collection[] | select(.status=="available") | [.start_time, .scheduling_url] | @tsv'
```

## Busy times (Calendly + connected calendars, ≤ 7 days)
```sh
cal "/user_busy_times?user=$ME&start_time=$START&end_time=$END" | jq -r '.collection[] | [.type, .start_time, .end_time] | @tsv'
```

## Working hours
```sh
cal "/user_availability_schedules?user=$ME" \
 | jq -r '.collection[] | .name as $n | .rules[] | [$n, (.wday // .date), ([.intervals[] | "\(.from)-\(.to)"] | join(" "))] | @tsv'
```
