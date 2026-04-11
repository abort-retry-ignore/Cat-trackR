# Cat TrackR Agent Skill

Use this when an agent needs to query or control a Sure Petcare cat flap from outside the web UI. This document covers authentication, endpoints, and data model notes for the external API.

## Authentication

The external API uses a Bearer token set via the `APP_EXTERNAL_API_KEY` environment variable.

Example header:

```text
Authorization: Bearer <your-api-key>
```

Base URL:

```text
https://<your-domain>/api/ext
```

OpenAPI spec:

```text
https://<your-domain>/openapi.json
```

## Recommended workflow

1. Call `GET /status` first — it returns everything an agent typically needs in one request.
2. Read `flap.currentlyLocked`, `flap.lockingMode`, and the local curfew times.
3. If changing lock mode, use `POST /flap/locking`.
4. If changing curfew, use `POST /flap/curfew` with local household times.
5. If manually marking the cat inside or outside, use `POST /pet/location`.
6. If you need recent events, use `GET /history`.

## Important data model notes

- `lockingMode` values:
  - `0` = `standard` (respects curfew)
  - `1` = `keep_in` (manual lock — overrides curfew)
  - `2` = `keep_out`
  - `3` = `locked_both`
- `flap.currentlyLocked` is the best high-level indicator for agents.
- Curfew writes through `/flap/curfew` use **local household times** like `18:05` and `06:00`.
- Those local curfew inputs are converted by Cat TrackR into UTC when talking to Sure.
- The underlying Sure API behaves inconsistently across endpoints; always prefer the external API over calling raw app internals.
- Manual lock mode overrides curfew — setting mode `1` prevents curfew from unlocking the flap.
- Solar mode is an automatic way to calculate and apply ordinary curfew times based on sunrise/sunset.
- History/event timestamps should be treated as timestamps; display timezone is a presentation concern, not a storage change.

## Error handling

- `401` — missing or invalid Bearer token.
- `404` — flap or pet not found (check your Sure Petcare account has devices registered).
- `400` — invalid request body (e.g. bad time format, invalid mode value).
- `502` — Cat TrackR could not reach the Sure Petcare servers. Check network and credentials.

## Key endpoints

### Get combined status

```http
GET /status
Authorization: Bearer <key>
```

Important fields in the response:
- `pet.name`
- `pet.whereLabel` (`"Inside"` or `"Outside"`)
- `pet.since`
- `flap.online`
- `flap.batteryPercentage`
- `flap.lockingLabel`
- `flap.currentlyLocked`
- `flap.curfew.lockTimeLocal`
- `flap.curfew.unlockTimeLocal`
- `solar.enabled`
- `solar.preview.sunrise`
- `solar.preview.sunset`

### Set lock mode

```http
POST /flap/locking
Authorization: Bearer <key>
Content-Type: application/json

{
  "mode": 1
}
```

Common values:
- `0` standard mode (respects curfew)
- `1` keep in / manual lock (overrides curfew)

### Set manual curfew

```http
POST /flap/curfew
Authorization: Bearer <key>
Content-Type: application/json

{
  "enabled": true,
  "lockTimeLocal": "18:05",
  "unlockTimeLocal": "06:00"
}
```

Disable curfew:

```http
POST /flap/curfew
Authorization: Bearer <key>
Content-Type: application/json

{
  "enabled": false
}
```

### Mark cat inside or outside

```http
POST /pet/location
Authorization: Bearer <key>
Content-Type: application/json

{
  "position": 1
}
```

Values:
- `1` inside
- `2` outside

### Read history

```http
GET /history?page=1&pageSize=10
Authorization: Bearer <key>
```

This includes:
- Sure flap movement events
- lock/curfew changes
- manual inside/outside entries

### Read or update solar settings

```http
GET /solar-settings
Authorization: Bearer <key>
```

```http
PUT /solar-settings
Authorization: Bearer <key>
Content-Type: application/json

{
  "enabled": true,
  "address": "123 Main Street, City, Country",
  "lockOffset": 0,
  "unlockOffset": -41
}
```

Preview without saving:

```http
GET /solar-preview?address=123%20Main%20Street%2C%20City%2C%20Country&lockOffset=0&unlockOffset=-41
Authorization: Bearer <key>
```
