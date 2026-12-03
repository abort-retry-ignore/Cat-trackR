# Cat TrackR — Agent Guide

> **Start here.** This is the single document an agent should read to understand the entire Cat TrackR project — its architecture, data flow, API surface, deployment model, and known quirks. Reading this file provides enough context to make changes without exploring the codebase first.

---

## What This Is

**Cat TrackR** is a self-hosted dashboard for monitoring and controlling a Sure Petcare cat flap. It runs as a single Docker container, serves a React PWA frontend, and exposes both an internal API for the dashboard and an external API for agents and automations.

Primary access is via whatever domain or IP you expose the container on.

Important runtime note:
- this app is intended to be run through its Docker container, not by launching pieces directly on the host
- the real runtime is `node server.js` inside the container
- `npm run dev` only starts the Vite frontend dev server and does not provide the full Sure-backed app behavior by itself

Local direct access:

```text
http://127.0.0.1:3005
```

The app shows:
- the cat's current inside/outside state
- flap lock state based on API-returned data
- manual flap mode controls
- solar-based curfew scheduling
- paginated Sure event history
- flap battery voltage and derived battery percentage

---

## Repository Layout

```text
./
├── AGENT_GUIDE.md              # This file — full project context for agents
├── agent_skill.md              # External agent API usage guide
├── server.js                   # Unified Express + Vite backend daemon
├── lib/
│   └── surepet-api.cjs         # Direct Sure Petcare HTTPS client
├── src/
│   ├── App.tsx                 # Main React app (single component)
│   └── index.css               # Styling and responsive layout
├── docker-compose.yml.example  # Template — copy to docker-compose.yml and fill in credentials
├── Dockerfile                  # Container image
├── .dockerignore               # Keeps image lean (excludes node_modules, data, .git)
├── .github/
│   └── workflows/
│       └── docker-publish.yml  # GitHub Actions: build & push image to GHCR with latest, sha, and release tags
├── scripts/
│   ├── rebuild-docker.sh       # Rebuild/redeploy helper
│   └── generate-pwa-assets.mjs # Regenerate icons and splash screens
├── public/
│   ├── manifest.json           # PWA manifest
│   ├── openapi.json            # External agent API spec (OpenAPI 3.1)
│   ├── sw.js                   # Service worker
│   ├── apple-splash/           # iPhone/iPad startup images
│   └── icon-*.png              # Generated app icons
├── assets/
│   └── cat-emoji.svg           # Source icon artwork for generated PWA assets
├── data/
│   ├── settings.json           # Persisted smart solar curfew settings
│   └── manual-history.json     # Runtime-generated manual inside/outside entries
└── vite.config.ts              # Vite config
```

Note: `docker-compose.yml` is **gitignored** because it contains credentials. Only the `.example` template is committed.

---

## Architecture

### Single Docker Container

One service: **`frontend`** (port `3005`)
- image published to GHCR via GitHub Actions on every push to `main`
- tags include `latest`, `sha-<shortsha>`, and `vX.Y.Z` when a matching git tag is pushed
- can also be built locally from the `Dockerfile`
- runs `node server.js`
- publishes Docker port mapping `3005:3005`
- stores smart-curfew settings via a bind mount: `./data:/app/data`
- talks directly to the official Sure Petcare cloud API
- enforces app login when `APP_LOGIN_USERNAME` and `APP_LOGIN_PASSWORD` are set

Operational expectation:
- when validating real app behavior, use the containerized app via `docker compose`
- if the host port is changed, that should be done by Docker port mapping, not by changing the app's internal server port

### server.js

`server.js` runs Express with Vite in middleware mode and does these jobs:

1. serves the React SPA
2. serves the login page and cookie-based auth gate
3. exposes app-specific API routes under `/api/*`
4. exposes external agent routes under `/api/ext/*`
5. serves PWA assets and version metadata
6. talks directly to Sure Petcare via [`lib/surepet-api.cjs`](./lib/surepet-api.cjs)
7. runs the daily solar-curfew scheduler

This is the actual application runtime. In normal operation, it runs inside the container.

### Date And Time Rules

This project now has an explicit separation between time data handling and time presentation.

Rules:
- backend storage, API payloads, and scheduling logic should stay in UTC unless a route explicitly accepts local household clock times as input
- the selected timezone is for interpretation and display only
- curfew values sent to Sure are still converted back to UTC clock values before write
- local day grouping for history is computed once from the effective timezone and should not be reinterpreted again in the UI
- frontend date/time presentation helpers live in [`src/time.ts`](./src/time.ts)

Implementation guidance:
- use shared helpers for timezone resolution and UTC/local clock conversion rather than open-coding `Intl.DateTimeFormat` calls throughout the app
- keep data transforms separate from presentation formatting; avoid mixing local-day derivation, UTC conversion, and UI rendering in the same component block
- when displaying a day key like `YYYY-MM-DD`, treat it as an already-resolved local calendar day label, not as a timestamp to convert again

### App Authentication

If these env vars are present:
- `APP_LOGIN_USERNAME`
- `APP_LOGIN_PASSWORD`

the dashboard requires login.

Current behavior:
- protected browser requests redirect to `/login`
- unauthenticated API requests return `401`
- login sets an HTTP-only signed cookie named `cattrackr_session`
- logout is `POST /auth/logout`
- failed logins are limited to 5 per client IP per 15 minutes; a successful login clears the count
- the post-login `redirect` must be a same-site path, anything else falls back to `/`

### PWA

The app is now installable as a PWA.

Current pieces:
- [`public/manifest.json`](./public/manifest.json)
- [`public/sw.js`](./public/sw.js)
- generated cat-emoji icons
- generated Android-compatible maskable icons
- generated Apple startup images under [`public/apple-splash`](./public/apple-splash)
- service worker registration and deploy-version checking in [`src/main.tsx`](./src/main.tsx)

Important:
- full PWA behavior requires a secure origin (HTTPS)
- plain LAN HTTP can still serve the app, but service worker registration will not activate there
- Android install/launch uses the manifest, `theme_color`, `background_color`, and maskable icons; it does not require separate Android splash image files

### External Agent API

There is now a dedicated external API for agents and automations:

- base URL: `https://<your-domain>/api/ext`
- OpenAPI: [`public/openapi.json`](./public/openapi.json)
- agent usage guide: [`agent_skill.md`](./agent_skill.md)

Authentication:
- Bearer token from `APP_EXTERNAL_API_KEY`
- example header: `Authorization: Bearer <your-api-key>`

Current external routes:
- `GET /api/ext/status`
- `GET /api/ext/history`
- `GET /api/ext/solar-settings`
- `PUT /api/ext/solar-settings`
- `GET /api/ext/solar-preview`
- `POST /api/ext/flap/locking`
- `POST /api/ext/flap/curfew`
- `POST /api/ext/pet/location`

Design note:
- agents should prefer `/api/ext/status` over stitching together multiple internal routes
- `/api/ext/flap/curfew` accepts local household times like `18:05` and `06:00`
- manual lock mode still overrides curfew
- external API callers should treat returned timestamps as UTC/ISO timestamps unless a field is explicitly labeled as local time

### Direct Sure Petcare Client

[`lib/surepet-api.cjs`](./lib/surepet-api.cjs) is a minimal Node client derived from the working `iobroker.sureflap` adapter behavior.

It:
- logs into `app-api.production.surehub.io`
- caches the bearer token in memory
- fetches households, pets, devices, and pet reports
- fetches paginated household timeline history
- updates flap lock mode
- updates flap curfew
- updates pet location

This means the app no longer depends on the third-party `surehub-api` Docker image.

---

## API Surface Used By The Frontend

Routes served by `server.js`:

- `GET /login`
- `POST /auth/login`
- `POST /auth/logout`
- `GET /api/version`
- `GET /api/bootstrap`
- `GET /api/smart-settings`
- `POST /api/smart-settings`
- `GET /api/solar-preview`
- `GET /api/history`
- `GET /api/pet-logs`
- `GET /api/pets/`
- `GET /api/households/`
- `GET /api/devices/`
- `GET /api/devices/:deviceId`
- `GET /api/devices/:deviceId/state`
- `PATCH /api/devices/:deviceId/state`
- `PATCH /api/pets/:petId/state`
- `GET /api/ext/status`
- `GET /api/ext/history`
- `GET /api/ext/solar-settings`
- `PUT /api/ext/solar-settings`
- `GET /api/ext/solar-preview`
- `POST /api/ext/flap/locking`
- `POST /api/ext/flap/curfew`
- `POST /api/ext/pet/location`

There is no longer a generic catch-all proxy to another local API service.

Unknown `/api/*` routes now return `404`.

---

## Current Data Model Quirks

### Device list vs flap state

The current direct Sure flap control payload behaves like **UTC-style clock times** for curfew values.

The app currently treats them as:
- `/api/devices/` -> raw Sure values in `control.curfew`
- `/api/devices/{id}/state` -> the same times normalized to `HH:MM:SS`

The frontend converts those UTC-style values to local time for display.

Important:
- Sure timeline config snapshots may still appear to contain local-time strings
- do not assume every Sure endpoint uses the same time representation

### Lock modes

```text
0 = standard mode / no manual override
1 = keep in
2 = keep out
3 = fully locked
4 = legacy Sure value normalized to 0
```

The UI only exposes:
- `0` Standard (Respect Curfew)
- `1` Manual Lock (Permanent Lock)

### Pet position

```text
1 = inside
2 = outside
```

`PATCH /api/pets/{petId}/state` returns `204 No Content` on success.

Manual position changes are also appended to:

- [`data/manual-history.json`](./data/manual-history.json)

Those entries are merged into history page 1 so manual marks appear in the `History` card as `Manual entry`.

### Battery

The direct Sure device payload for the flap includes:
- `status.battery` as voltage, for example `5.913`

`server.js` derives:
- `status.battery_percentage`

Default thresholds:
- SureFlap: full `6.1`, empty `5.1`
- SureFeed: full `6.2`, empty `5.2`
- Felaqua: full `6.2`, empty `5.2`

The UI currently shows flap battery percentage if present, otherwise `Unavailable`.

---

## Smart Solar Curfew

Settings are persisted at:

- host path: [`data/settings.json`](./data/settings.json)
- container path: `/app/data/settings.json`

Structure:

```json
{
  "enabled": true,
  "address": "Your address, City, Country",
  "lockOffset": 0,
  "unlockOffset": 0
}
```

When enabled:
- saving settings immediately runs `runDailySchedule()`
- the scheduler also runs every day at `2:00 AM`
  - it geocodes the configured address with Nominatim
  - if geocoding fails it retries with a broader location string
- it fetches sunrise/sunset for the household timezone date
- it applies configured offsets
- it forces the flap into standard mode (`locking: 0`)
- it writes the local curfew to Sure Petcare

Important:
- solar curfew clears any lingering manual lock override by design
- this is required so the morning unlock actually takes effect
- setting manual curfew from the UI disables solar mode first

---

## History Events

The main event feed shown in the UI now comes from the Sure household timeline:

- `GET /api/history?page=1&pageSize=10`

Current mapped event types:
- `type 0` pet movement through the flap
- `type 6` flap mode / curfew changes
- `type 20` flap state snapshots from Sure
- local `manual-position` entries for manual inside/outside marks

Paging follows Sure's timeline pages. Each page also includes the manual entries that fall between its oldest Sure event and the previous page's oldest Sure event, so a page can hold more than `pageSize` events. `hasMore` is true while Sure returns full pages.

Important limitation:
- Sure does not explicitly expose a "looked through flap" event
- the app labels ambiguous flap movement events without a usable direction as `Looked through flap`
- that wording is an inference, not a guaranteed upstream event meaning

`GET /api/pet-logs` still exists, but it is now legacy/secondary data from the 7-day aggregate pet report rather than the primary feed rendered in the app.

---

## Frontend Notes

[`src/App.tsx`](./src/App.tsx) is still a single-component React app.

Important current behavior:
- the top lock badge is based on the last flap state returned by the API, not optimistic UI state
- it shows `Flap Locked` in red or `Flap Unlocked` in green
- detail text explains why, such as `API: Manual Lock active. Curfew will not unlock the flap.`
- startup data comes from `GET /api/bootstrap`
- if bootstrap fails (e.g. Sure Petcare unreachable), the UI shows a "Connection Error" card with a Retry button
- cached history page 1 is returned in bootstrap when available and is refreshed separately after bootstrap
- the `History` card is paginated with `Newer` / `Older` controls
- solar address lookup failures show a specific flash message to the user
- flap mode labels shown in the UI are:
  - `Standard (Respect Curfew)`
  - `Manual Lock (Permanent Lock)`

### Mobile

[`src/index.css`](./src/index.css) includes responsive layout rules for:
- `max-width: 720px`
- `max-width: 480px`

The hero card, badges, metadata grid, and timeline are tuned to stack correctly on mobile screens.

---

## Caching

`server.js` uses short-lived in-memory caching for:
- pets
- devices
- households
- flap state
- paginated history pages
- pet logs

This keeps repeated refreshes fast while still reloading after mutations.

Token login is also deduplicated so parallel requests do not trigger repeated logins while the first auth request is still in flight.

### Client cache busting

The PWA now checks `GET /api/version` on load.

If the deploy version changes:
- the client asks the service worker to clear caches
- local browser caches are cleared
- the page reloads

This exists specifically to avoid stale JS bundles after a rebuild/deploy.

---

## Deployment

### Container image

Every push to `main` triggers a GitHub Actions workflow (`.github/workflows/docker-publish.yml`) that builds and pushes the image to:

```text
ghcr.io/abort-retry-ignore/cat-trackr:latest
ghcr.io/abort-retry-ignore/cat-trackr:sha-<shortsha>
ghcr.io/abort-retry-ignore/cat-trackr:vX.Y.Z
```

Notes:
- `latest` is the rolling tag for the newest build from `main`
- `sha-<shortsha>` is an immutable commit-based tag for pinning a specific build
- `vX.Y.Z` is published only when a matching git tag is pushed
- the image is public and can be pulled without authentication

### First-time setup

`docker-compose.yml` is **not committed** (it contains credentials). Copy the example and fill in your values:

```bash
cp docker-compose.yml.example docker-compose.yml
# edit docker-compose.yml with your credentials
```

The example uses `image: ghcr.io/abort-retry-ignore/cat-trackr:latest` so no local build is needed. Portainer CE can pull and deploy it directly. Users who want a fixed version can pin to a `sha-*` or `vX.Y.Z` tag instead of `latest`.

### Rebuild / redeploy (local build)

Use:

```bash
cd /path/to/cat-trackr
bash scripts/rebuild-docker.sh
```

Current script behavior:

```bash
docker compose up --build -d --remove-orphans
```

This is important because it also removes old services that are no longer in `docker-compose.yml`.

Current container networking:

```yaml
ports:
  - "3005:3005"
```

The app always listens on internal port `3005`, and Docker publishes that same port on the host.

### Check logs

```bash
docker compose logs -f frontend
```

### Check live API

```bash
curl -s http://127.0.0.1:3005/api/devices/
curl -s http://127.0.0.1:3005/api/pet-logs
# replace <deviceId> with your actual flap device ID from /api/devices/
curl -s http://127.0.0.1:3005/api/devices/<deviceId>/state
```

### Check external agent API

```bash
curl -s http://127.0.0.1:3005/openapi.json
curl -s -H 'Authorization: Bearer <your-api-key>' http://127.0.0.1:3005/api/ext/status
curl -s -H 'Authorization: Bearer <your-api-key>' 'http://127.0.0.1:3005/api/ext/history?page=1&pageSize=5'
```

---

## Environment Variables

Current runtime env for `frontend`:

| Variable | Purpose |
|---|---|
| `SUREHUB_EMAIL` | Sure Petcare account email |
| `SUREHUB_PASSWORD` | Sure Petcare account password |
| `SUREHUB_HOST` | Sure Petcare API host, currently `app-api.production.surehub.io` |
| `APP_LOGIN_USERNAME` | dashboard login username |
| `APP_LOGIN_PASSWORD` | dashboard login password |
| `APP_EXTERNAL_API_KEY` | Bearer token for `/api/ext/*` |
| `APP_SESSION_SECRET` | optional override for cookie signing secret |
| `TRUST_PROXY` | optional Express `trust proxy` value; set it behind a reverse proxy (usually `1`) so `req.ip`, and with it the login rate limit, uses the real client address |

---

## Legacy Notes

The project originally used a third-party `surehub-api` Docker wrapper. That architecture is gone. The current runtime talks directly to Sure Petcare from [`lib/surepet-api.cjs`](./lib/surepet-api.cjs).
