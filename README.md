# Cat TrackR

Cat TrackR is the SureFlap app I actually wanted.

It is a self-hosted dashboard for monitoring and controlling a Sure Petcare cat flap, with a fast web UI, proper phone support, solar-based curfews, and an external API for agents and automations.

Instead of poking at a sluggish vendor app and manually updating curfew times through the year, Cat TrackR talks directly to the Sure Petcare cloud API and lets the flap follow sunrise and sunset.

## Screenshots

<p align="center">
  <img src="./images/cat_trackr_desktop.png" alt="Cat TrackR desktop dashboard" width="100%" />
</p>

<p align="center">
  <img src="./images/cat_trackr_iphone1.jpeg" alt="Cat TrackR on iPhone" width="32%" />
  <img src="./images/cat_trackr_iphone2.jpeg" alt="Cat TrackR on iPhone" width="32%" />
</p>

## What It Does

- shows whether your cat is currently inside or outside
- shows flap lock state and battery level
- lets you switch between normal mode and manual locking
- keeps recent Sure event history
- calculates curfew times from sunrise and sunset
- updates those curfew times automatically as the season changes
- works well on desktop and mobile as a PWA
- exposes an external API for agents and automations

## Why It Exists

The SureFlap hardware is fine. The official app is the problem.

If you want a flap to lock at sensible times through the year, fixed clock times are a bad fit. Sunrise and sunset move. Birds do not care what time you configured last month. Cat TrackR fixes that by making solar curfews a first-class feature instead of an obvious thing the vendor forgot to build.

## Stack

- React frontend
- Express server
- Vite build pipeline
- single Docker container deployment
- direct Sure Petcare API integration

## Quick Start

### Docker Compose

Copy the example compose file and fill in your credentials:

```bash
cp docker-compose.yml.example docker-compose.yml
```

Then set:

- `SUREHUB_EMAIL`
- `SUREHUB_PASSWORD`
- `APP_LOGIN_USERNAME`
- `APP_LOGIN_PASSWORD`
- `APP_EXTERNAL_API_KEY`

Start it with:

```bash
docker compose up -d
```

The app will be available at:

```text
http://127.0.0.1:3005
```

## Mobile App and PWA Support

Cat TrackR is installable as a Progressive Web App.

That includes:

- a web manifest
- service worker
- generated icons
- Android-compatible maskable icons
- Apple splash screens

### Install on iPhone / iPad

1. Open Cat TrackR in Safari
2. Log in
3. Tap the Share button
4. Select `Add to Home Screen`

### Install on Android

1. Open Cat TrackR in Chrome
2. Log in
3. Open the browser menu
4. Select `Install app` or `Add to Home screen`

Android launch screens are driven by the web app manifest, theme color, background color, and maskable icons rather than separate splash image files.

For full PWA behavior, run it on HTTPS.

## Configuration

Core environment variables:

| Variable               | Purpose                           |
| ---------------------- | --------------------------------- |
| `SUREHUB_EMAIL`        | Sure Petcare account email        |
| `SUREHUB_PASSWORD`     | Sure Petcare account password     |
| `SUREHUB_HOST`         | Sure Petcare API host             |
| `APP_LOGIN_USERNAME`   | Optional dashboard login username |
| `APP_LOGIN_PASSWORD`   | Optional dashboard login password |
| `APP_EXTERNAL_API_KEY` | Bearer token for the external API |
| `TRUST_PROXY`          | Set behind a reverse proxy (usually `1`, the number of proxy hops) so login rate limiting sees real client IPs |

Runtime data is stored in `./data`.

## External API

Cat TrackR includes an agent-friendly API under:

```text
/api/ext
```

Useful routes include:

- `GET /api/ext/status`
- `GET /api/ext/history`
- `GET /api/ext/solar-settings`
- `PUT /api/ext/solar-settings`
- `GET /api/ext/solar-preview`
- `POST /api/ext/flap/locking`
- `POST /api/ext/flap/curfew`
- `POST /api/ext/pet/location`

OpenAPI spec:

```text
/openapi.json
```

More detail:

- [`agent_skill.md`](./agent_skill.md)
- [`AGENT_GUIDE.md`](./AGENT_GUIDE.md)

## Repo Layout

```text
.
├── server.js
├── lib/surepet-api.cjs
├── src/
├── public/
├── data/
├── docker-compose.yml.example
├── Dockerfile
├── AGENT_GUIDE.md
└── agent_skill.md
```

## Notes

- this project talks directly to Sure Petcare and no longer depends on the old third-party `surehub-api` container
- manual lock mode overrides curfew, which is usually what you want
- the external API is a better integration surface than scraping the UI or calling raw internal routes

## Documentation

- [`AGENT_GUIDE.md`](./AGENT_GUIDE.md): full architecture, routes, deployment model, quirks
- [`agent_skill.md`](./agent_skill.md): concise guide for external agents and automations

## Local Development

Install dependencies:

```bash
npm install
```

Run the frontend dev server:

```bash
npm run dev
```

Build the app:

```bash
npm run build
```

Note: the project runtime is driven by `server.js`, so full app behavior depends on the server-side integration and environment variables, not just the Vite frontend.

## License

This project is licensed under **Creative Commons Attribution-NonCommercial 4.0 International (CC BY-NC 4.0)**.

That means:

- you can use, modify, and share it
- you must provide attribution
- you may not use it for commercial purposes
