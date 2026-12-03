import express from 'express'
import cors from 'cors'
import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { fileURLToPath } from 'url'
import { createRequire } from 'module'
import cron from 'node-cron'
import axios from 'axios'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const SurepetApi = require('./lib/surepet-api.cjs')
const app = express()

// Behind a reverse proxy, set TRUST_PROXY (usually the number of proxy hops, e.g. `1`) so
// req.ip is the real client address. Unset, req.ip is the socket address and client-supplied
// X-Forwarded-For headers are ignored.
function parseTrustProxy(value) {
  const trimmed = String(value).trim()
  if (trimmed === 'true') return true
  if (trimmed === 'false') return false
  if (/^\d+$/.test(trimmed)) return Number(trimmed)
  return trimmed
}

if (process.env.TRUST_PROXY) {
  app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY))
}

app.use(cors())
app.use(express.json())
app.use(express.urlencoded({ extended: false }))

const SETTINGS_FILE = path.resolve(__dirname, 'data', 'settings.json')
const MANUAL_HISTORY_FILE = path.resolve(__dirname, 'data', 'manual-history.json')
const APP_LOGIN_USERNAME = process.env.APP_LOGIN_USERNAME || ''
const APP_LOGIN_PASSWORD = process.env.APP_LOGIN_PASSWORD || ''
const APP_EXTERNAL_API_KEY = process.env.APP_EXTERNAL_API_KEY || ''
const SESSION_COOKIE_NAME = 'cattrackr_session'
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60

if (!process.env.APP_SESSION_SECRET) {
  console.warn('[WARN] APP_SESSION_SECRET is not set. Generating a random session secret at startup.')
  console.warn('[WARN] Set APP_SESSION_SECRET in your environment to maintain stable secrets across restarts.')
}
const SESSION_SECRET = process.env.APP_SESSION_SECRET
  || crypto.randomBytes(32).toString('hex')

const loginAttempts = new Map()
const LOGIN_MAX_ATTEMPTS = 5
const LOGIN_WINDOW_MS = 15 * 60 * 1000

function getLoginAttempts(ip) {
  const now = Date.now()
  const entry = loginAttempts.get(ip)
  if (!entry) return { count: 0, timestamps: [] }
  const recent = entry.timestamps.filter(ts => now - ts < LOGIN_WINDOW_MS)
  if (recent.length === 0) {
    loginAttempts.delete(ip)
    return { count: 0, timestamps: [] }
  }
  return { count: recent.length, timestamps: recent }
}

function recordFailedLogin(ip) {
  const entry = loginAttempts.get(ip) || { timestamps: [] }
  entry.timestamps.push(Date.now())
  loginAttempts.set(ip, entry)
}

function clearFailedLogins(ip) {
  loginAttempts.delete(ip)
}

function getClientIp(req) {
  // req.ip only honours X-Forwarded-For when TRUST_PROXY is configured, so clients
  // cannot dodge the login limit by sending their own forwarding headers.
  return req.ip || req.socket?.remoteAddress || 'unknown'
}

setInterval(() => {
  const now = Date.now()
  for (const [ip, entry] of loginAttempts.entries()) {
    const recent = entry.timestamps.filter(ts => now - ts < LOGIN_WINDOW_MS)
    if (recent.length === 0) {
      loginAttempts.delete(ip)
    } else {
      entry.timestamps = recent
    }
  }
}, LOGIN_WINDOW_MS).unref()

const APPLE_SPLASH_SCREENS = [
  { width: 1320, height: 2868, media: 'screen and (device-width: 440px) and (device-height: 956px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)' },
  { width: 2868, height: 1320, media: 'screen and (device-width: 440px) and (device-height: 956px) and (-webkit-device-pixel-ratio: 3) and (orientation: landscape)' },
  { width: 1290, height: 2796, media: 'screen and (device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)' },
  { width: 2796, height: 1290, media: 'screen and (device-width: 430px) and (device-height: 932px) and (-webkit-device-pixel-ratio: 3) and (orientation: landscape)' },
  { width: 1179, height: 2556, media: 'screen and (device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)' },
  { width: 2556, height: 1179, media: 'screen and (device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3) and (orientation: landscape)' },
  { width: 1170, height: 2532, media: 'screen and (device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)' },
  { width: 2532, height: 1170, media: 'screen and (device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3) and (orientation: landscape)' },
  { width: 1125, height: 2436, media: 'screen and (device-width: 375px) and (device-height: 812px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)' },
  { width: 2436, height: 1125, media: 'screen and (device-width: 375px) and (device-height: 812px) and (-webkit-device-pixel-ratio: 3) and (orientation: landscape)' },
  { width: 1242, height: 2688, media: 'screen and (device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)' },
  { width: 2688, height: 1242, media: 'screen and (device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 3) and (orientation: landscape)' },
  { width: 828, height: 1792, media: 'screen and (device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)' },
  { width: 1792, height: 828, media: 'screen and (device-width: 414px) and (device-height: 896px) and (-webkit-device-pixel-ratio: 2) and (orientation: landscape)' },
  { width: 1536, height: 2048, media: 'screen and (device-width: 768px) and (device-height: 1024px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)' },
  { width: 2048, height: 1536, media: 'screen and (device-width: 768px) and (device-height: 1024px) and (-webkit-device-pixel-ratio: 2) and (orientation: landscape)' },
  { width: 1668, height: 2388, media: 'screen and (device-width: 834px) and (device-height: 1194px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)' },
  { width: 2388, height: 1668, media: 'screen and (device-width: 834px) and (device-height: 1194px) and (-webkit-device-pixel-ratio: 2) and (orientation: landscape)' },
  { width: 1640, height: 2360, media: 'screen and (device-width: 820px) and (device-height: 1180px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)' },
  { width: 2360, height: 1640, media: 'screen and (device-width: 820px) and (device-height: 1180px) and (-webkit-device-pixel-ratio: 2) and (orientation: landscape)' },
  { width: 2048, height: 2732, media: 'screen and (device-width: 1024px) and (device-height: 1366px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)' },
  { width: 2732, height: 2048, media: 'screen and (device-width: 1024px) and (device-height: 1366px) and (-webkit-device-pixel-ratio: 2) and (orientation: landscape)' }
]
const DEPLOY_VERSION = new Date().toISOString()

if (!fs.existsSync(path.dirname(SETTINGS_FILE))) {
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true })
}

const DEFAULT_SETTINGS = {
  enabled: false,
  address: "",
  lockOffset: 0,
  unlockOffset: 0,
  timeZoneOverride: "",
  solarPreview: null
}

function isAppAuthEnabled() {
  return Boolean(APP_LOGIN_USERNAME && APP_LOGIN_PASSWORD)
}

function isExternalApiEnabled() {
  return Boolean(APP_EXTERNAL_API_KEY)
}

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const REDIRECT_BASE = 'http://cattrackr.invalid'

// Only same-origin paths may be used as post-login redirects. Anything else (absolute URLs,
// protocol-relative `//host`, `/\host`, which browsers read as `//host`) falls back to `/`.
// Login and auth routes are excluded so a crafted link cannot cause a redirect loop.
function sanitizeRedirectPath(value) {
  if (typeof value !== 'string' || !value.startsWith('/')) return '/'

  try {
    const url = new URL(value, REDIRECT_BASE)
    if (url.origin !== REDIRECT_BASE) return '/'
    if (url.pathname === '/login' || url.pathname.startsWith('/auth/')) return '/'
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return '/'
  }
}

function buildAppleSplashMarkup() {
  return APPLE_SPLASH_SCREENS.map((screen) => (
    `<link rel="apple-touch-startup-image" href="/apple-splash/${screen.width}x${screen.height}.png" media="${screen.media}">`
  )).join('\n')
}

function parseCookies(header = '') {
  return header.split(';').reduce((cookies, part) => {
    const [name, ...rest] = part.trim().split('=')
    if (!name) return cookies
    cookies[name] = decodeURIComponent(rest.join('='))
    return cookies
  }, {})
}

function createSessionSignature(payload) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url')
}

function safeEqualStrings(left, right) {
  const leftBuffer = Buffer.from(String(left))
  const rightBuffer = Buffer.from(String(right))
  if (leftBuffer.length !== rightBuffer.length) return false
  return crypto.timingSafeEqual(leftBuffer, rightBuffer)
}

function createSessionToken(username) {
  const payload = Buffer.from(JSON.stringify({
    u: username,
    exp: Date.now() + SESSION_TTL_SECONDS * 1000
  })).toString('base64url')
  const signature = createSessionSignature(payload)
  return `${payload}.${signature}`
}

function verifySessionToken(token) {
  if (!token) return null
  const [payload, signature] = String(token).split('.')
  if (!payload || !signature) return null

  const expected = createSessionSignature(payload)
  const expectedBuffer = Buffer.from(expected)
  const actualBuffer = Buffer.from(signature)
  if (
    expectedBuffer.length !== actualBuffer.length ||
    !crypto.timingSafeEqual(expectedBuffer, actualBuffer)
  ) {
    return null
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'))
    if (parsed.exp < Date.now()) return null
    if (parsed.u !== APP_LOGIN_USERNAME) return null
    return parsed
  } catch {
    return null
  }
}

function buildSessionCookie(token, maxAgeSeconds = SESSION_TTL_SECONDS) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`
  ]

  return parts.join('; ')
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', buildSessionCookie('', 0))
}

function getAuthenticatedUser(req) {
  if (!isAppAuthEnabled()) {
    return { username: 'anonymous' }
  }

  const cookies = parseCookies(req.headers.cookie)
  const session = verifySessionToken(cookies[SESSION_COOKIE_NAME])
  return session ? { username: session.u } : null
}

function getBearerToken(req) {
  const authHeader = req.headers.authorization || ''
  const match = authHeader.match(/^Bearer\s+(.+)$/i)
  return match ? match[1].trim() : null
}

function hasExternalApiAccess(req) {
  const sessionUser = getAuthenticatedUser(req)
  if (sessionUser) {
    return { type: 'session', username: sessionUser.username }
  }

  if (!isExternalApiEnabled()) {
    return null
  }

  const token = getBearerToken(req)
  if (!token || !safeEqualStrings(token, APP_EXTERNAL_API_KEY)) {
    return null
  }

  return { type: 'api-key', username: 'external-agent' }
}

function requireExternalApiAccess(req, res, next) {
  const access = hasExternalApiAccess(req)
  if (!access) {
    res.status(401).json({ error: 'External API authentication required' })
    return
  }

  req.extAuth = access
  next()
}

function isPublicPath(pathname = '') {
  return pathname === '/login'
    || pathname === '/auth/login'
    || pathname === '/auth/logout'
    || pathname === '/manifest.json'
    || pathname === '/openapi.json'
    || pathname === '/sw.js'
    || pathname === '/favicon.svg'
    || pathname === '/apple-touch-icon.png'
    || pathname === '/icon-192.png'
    || pathname === '/icon-512.png'
    || pathname === '/maskable-icon-192.png'
    || pathname === '/maskable-icon-512.png'
    || pathname === '/icons.svg'
    || pathname.startsWith('/apple-splash/')
    || pathname.startsWith('/api/ext/')
}

function renderLoginPage(errorMessage = '', redirectTo = '/') {
  const safeRedirect = escapeHtml(redirectTo || '/')
  const safeError = escapeHtml(errorMessage)

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="theme-color" content="#0a0a0f" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="Cat TrackR" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <link rel="manifest" href="/manifest.json" />
    ${buildAppleSplashMarkup()}
    <title>Cat TrackR Login</title>
    <style>
      :root, [data-theme="dark"] {
        color-scheme: dark;
        --bg: #0a0a0f;
        --panel: rgba(17, 24, 39, 0.82);
        --panel-border: rgba(255,255,255,0.1);
        --text: #f8fafc;
        --muted: #a1a1aa;
        --accent: #f59e0b;
        --accent-strong: #f97316;
        --danger: #f87171;
        --input-bg: rgba(5, 10, 20, 0.8);
        --input-border: rgba(255,255,255,0.12);
        --input-focus-border: rgba(245, 158, 11, 0.55);
        --input-focus-glow: rgba(245, 158, 11, 0.16);
        --badge-glow: rgba(249, 115, 22, 0.18);
        --shadow-card: 0 24px 80px rgba(0, 0, 0, 0.45);
        --gradient-body: radial-gradient(circle at top, rgba(245, 158, 11, 0.2), transparent 32%),
                         radial-gradient(circle at bottom, rgba(59, 130, 246, 0.12), transparent 30%);
      }
      [data-theme="light"] {
        color-scheme: light;
        --bg: #f0f2f5;
        --panel: rgba(255, 255, 255, 0.78);
        --panel-border: rgba(0,0,0,0.1);
        --text: #1a1a2e;
        --muted: #6b7280;
        --accent: #d97706;
        --accent-strong: #b45309;
        --danger: #dc2626;
        --input-bg: rgba(255, 255, 255, 0.9);
        --input-border: rgba(0,0,0,0.12);
        --input-focus-border: rgba(217, 119, 6, 0.55);
        --input-focus-glow: rgba(217, 119, 6, 0.16);
        --badge-glow: rgba(217, 119, 6, 0.15);
        --shadow-card: 0 24px 80px rgba(0, 0, 0, 0.12);
        --gradient-body: radial-gradient(circle at top, rgba(245, 158, 11, 0.1), transparent 32%),
                         radial-gradient(circle at bottom, rgba(168, 85, 247, 0.08), transparent 30%);
      }
      * { box-sizing: border-box; }
      html, body {
        min-height: 100%;
        margin: 0;
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", sans-serif;
        background: var(--gradient-body), var(--bg);
        color: var(--text);
        transition: background 200ms ease, color 200ms ease;
      }
      body {
        display: flex;
        align-items: center;
        justify-content: center;
        padding: calc(24px + env(safe-area-inset-top, 0px)) 24px 24px;
      }
      .login-shell {
        width: min(100%, 420px);
        padding: 28px 24px;
        border-radius: 24px;
        background: var(--panel);
        border: 1px solid var(--panel-border);
        backdrop-filter: blur(22px);
        -webkit-backdrop-filter: blur(22px);
        box-shadow: var(--shadow-card);
        transition: background 200ms ease, border-color 200ms ease, box-shadow 200ms ease;
        position: relative;
      }
      .theme-toggle-login {
        position: absolute;
        top: 16px;
        right: 16px;
        width: 36px;
        height: 36px;
        border-radius: 50%;
        border: 1px solid var(--panel-border);
        background: rgba(255,255,255,0.06);
        color: var(--text);
        font-size: 1.1rem;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all 200ms ease;
      }
      [data-theme="light"] .theme-toggle-login {
        background: rgba(0,0,0,0.04);
      }
      .theme-toggle-login:hover {
        background: rgba(255,255,255,0.12);
      }
      [data-theme="light"] .theme-toggle-login:hover {
        background: rgba(0,0,0,0.08);
      }
      .login-badge {
        width: 88px;
        height: 88px;
        margin: 0 auto 18px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 28px;
        background: linear-gradient(160deg, rgba(251, 191, 36, 0.28), rgba(249, 115, 22, 0.3));
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.16), 0 18px 40px var(--badge-glow);
        font-size: 48px;
      }
      h1 {
        margin: 0;
        font-size: 2.25rem;
        text-align: center;
      }
      p {
        margin: 12px 0 0;
        text-align: center;
        color: var(--muted);
        line-height: 1.5;
        font-size: 1.05rem;
      }
      form {
        margin-top: 32px;
        display: grid;
        gap: 16px;
      }
      label {
        display: grid;
        gap: 10px;
        font-size: 1rem;
        color: var(--muted);
        font-weight: 500;
      }
      input {
        width: 100%;
        padding: 15px 17px;
        border-radius: 14px;
        border: 1px solid var(--input-border);
        background: var(--input-bg);
        color: var(--text);
        font-size: 1.1rem;
        transition: all 200ms ease;
      }
      input:focus {
        outline: none;
        border-color: var(--input-focus-border);
        box-shadow: 0 0 0 3px var(--input-focus-glow);
      }
      button[type="submit"] {
        margin-top: 8px;
        padding: 16px 20px;
        border: 0;
        border-radius: 14px;
        background: linear-gradient(135deg, var(--accent), var(--accent-strong));
        color: #111827;
        font-weight: 800;
        font-size: 1.1rem;
        cursor: pointer;
      }
      .error {
        min-height: 1.3em;
        text-align: center;
        color: var(--danger);
        font-size: 1rem;
      }
      .hint {
        margin-top: 20px;
        font-size: 0.92rem;
      }
      @media (max-width: 520px) {
        body { padding: calc(16px + env(safe-area-inset-top, 0px)) 16px 16px; }
        .login-shell { padding: 24px 18px; border-radius: 20px; }
        h1 { font-size: 1.9rem; }
        input { font-size: 1rem; }
        button[type="submit"] { font-size: 1rem; padding: 14px 18px; }
      }
    </style>
  </head>
  <body>
    <main class="login-shell">
      <button class="theme-toggle-login" id="themeToggle" aria-label="Toggle theme">◑</button>
      <div class="login-badge">🐈</div>
      <h1>Cat TrackR</h1>
      <p>Sign in to view your cat, the flap, and the current curfew state.</p>
      <form method="post" action="/auth/login">
        <input type="hidden" name="redirect" value="${safeRedirect}" />
        <label>
          Username
          <input name="username" type="text" autocomplete="username" required />
        </label>
        <label>
          Password
          <input name="password" type="password" autocomplete="current-password" required />
        </label>
        <div class="error">${safeError}</div>
        <button type="submit">Sign In</button>
      </form>
      <p class="hint">Credentials come from the server compose configuration.</p>
    </main>
    <script>
      (function() {
        var stored = localStorage.getItem('cattrackr-theme');
        var theme = (stored === 'light' || stored === 'dark') ? stored : 'light';
        document.documentElement.setAttribute('data-theme', theme);
        document.getElementById('themeToggle').textContent = theme === 'dark' ? '◐' : '◑';
        document.getElementById('themeToggle').addEventListener('click', function() {
          theme = theme === 'dark' ? 'light' : 'dark';
          document.documentElement.setAttribute('data-theme', theme);
          localStorage.setItem('cattrackr-theme', theme);
          this.textContent = theme === 'dark' ? '◐' : '◑';
        });
      })();
    </script>
  </body>
</html>`
}

function findFlap(devices = []) {
  return devices.find(d => [3, 6, 9, 10].includes(d.product_id))
}

const DEVICE_TYPE_FEEDER = 4
const DEVICE_TYPE_WATER_DISPENSER = 21
const BATTERY_THRESHOLDS = {
  sureflap: { full: 6.1, empty: 5.1 },
  surefeed: { full: 6.2, empty: 5.2 },
  felaqua: { full: 6.2, empty: 5.2 }
}

const surepet = new SurepetApi({
  api_host: process.env.SUREHUB_HOST || 'app-api.production.surehub.io',
  username: process.env.SUREHUB_EMAIL,
  password: process.env.SUREHUB_PASSWORD
}, {
  debug: (...args) => console.debug('[Surepet]', ...args),
  silly: () => {},
  info: (...args) => console.log('[Surepet]', ...args),
  warn: (...args) => console.warn('[Surepet]', ...args)
})

const authState = {
  token: null,
  fetchedAt: 0,
  promise: null
}

function formatDateInTimeZone(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date)

  const year = parts.find(part => part.type === 'year')?.value
  const month = parts.find(part => part.type === 'month')?.value
  const day = parts.find(part => part.type === 'day')?.value

  return `${year}-${month}-${day}`
}

function formatTimeInTimeZone(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date)

  const hour = parts.find(part => part.type === 'hour')?.value ?? '00'
  const minute = parts.find(part => part.type === 'minute')?.value ?? '00'

  return `${hour}:${minute}`
}

function getTimeZoneOffsetMinutes(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    timeZoneName: 'shortOffset',
    hour: '2-digit'
  }).formatToParts(date)
  const offsetLabel = parts.find(part => part.type === 'timeZoneName')?.value || 'GMT'
  const match = offsetLabel.match(/^GMT([+-])(\d{1,2})(?::?(\d{2}))?$/)

  if (!match) return 0

  const sign = match[1] === '-' ? -1 : 1
  const hours = Number(match[2])
  const minutes = Number(match[3] || 0)

  return sign * (hours * 60 + minutes)
}

function isValidTimeZone(timeZone) {
  if (!timeZone) return false

  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date())
    return true
  } catch {
    return false
  }
}

function normalizeTimeZoneOverride(timeZone) {
  const value = String(timeZone || '').trim()
  return isValidTimeZone(value) ? value : ''
}

function convertUtcTimeToLocalTime(utcTimeStr, timeZone) {
  if (!utcTimeStr) return ''
  const [hours, minutes] = utcTimeStr.split(':')
  const date = new Date()
  date.setUTCHours(Number(hours), Number(minutes), 0, 0)
  return formatTimeInTimeZone(date, timeZone)
}

function convertLocalTimeToUtcTime(localTimeStr, timeZone) {
  if (!localTimeStr) return ''
  const [hours, minutes] = localTimeStr.split(':')
  const localDate = formatDateInTimeZone(new Date(), timeZone)
  const utcGuess = new Date(`${localDate}T${hours.padStart(2, '0')}:${minutes.padStart(2, '0')}:00Z`)
  const offsetMinutes = getTimeZoneOffsetMinutes(utcGuess, timeZone)
  const utcDate = new Date(utcGuess.getTime() - offsetMinutes * 60_000)

  return `${utcDate.getUTCHours().toString().padStart(2, '0')}:${utcDate.getUTCMinutes().toString().padStart(2, '0')}:00`
}

function normalizeLockingMode(mode) {
  return mode === 4 ? 0 : (mode ?? 0)
}

function calculateBatteryPercentage(productId, batteryVoltage) {
  const thresholds = productId === DEVICE_TYPE_FEEDER
    ? BATTERY_THRESHOLDS.surefeed
    : productId === DEVICE_TYPE_WATER_DISPENSER
      ? BATTERY_THRESHOLDS.felaqua
      : BATTERY_THRESHOLDS.sureflap

  if (batteryVoltage <= thresholds.empty) return 0
  if (batteryVoltage >= thresholds.full) return 100

  return Math.round(((batteryVoltage - thresholds.empty) / (thresholds.full - thresholds.empty)) * 100)
}

function enrichDevice(device) {
  const next = structuredClone(device)

  if (next?.status?.battery) {
    next.status.battery_percentage = calculateBatteryPercentage(next.product_id, next.status.battery)
  }
  if (next?.status?.locking?.mode !== undefined) {
    next.status.locking.mode = normalizeLockingMode(next.status.locking.mode)
  }

  return next
}

async function getAuthToken(forceRefresh = false) {
  const ageMs = Date.now() - authState.fetchedAt
  if (!forceRefresh && authState.token && ageMs < 12 * 60 * 60 * 1000) {
    return authState.token
  }
  if (!forceRefresh && authState.promise) {
    return authState.promise
  }

  authState.promise = surepet.doLoginAndGetAuthToken()
    .then(token => {
      authState.token = token
      authState.fetchedAt = Date.now()
      return token
    })
    .finally(() => {
      authState.promise = null
    })

  return authState.promise
}

async function withSurepetAuth(run, forceRefresh = false) {
  try {
    const token = await getAuthToken(forceRefresh)
    return await run(token)
  } catch (error) {
    if (!forceRefresh && String(error.message || error).includes('401')) {
      authState.token = null
      return withSurepetAuth(run, true)
    }
    throw error
  }
}

const cache = new Map()
const inFlight = new Map()

function getCached(key) {
  const entry = cache.get(key)
  if (!entry) return null
  if (Date.now() > entry.expiresAt) {
    cache.delete(key)
    return null
  }
  return entry.value
}

function setCached(key, value, ttlMs) {
  cache.set(key, {
    value,
    expiresAt: Date.now() + ttlMs
  })
  return value
}

async function withCache(key, ttlMs, loader) {
  const cached = getCached(key)
  if (cached !== null) return cached

  const pending = inFlight.get(key)
  if (pending) return pending

  const work = (async () => {
    try {
      const value = await loader()
      return setCached(key, value, ttlMs)
    } finally {
      inFlight.delete(key)
    }
  })()

  inFlight.set(key, work)
  return work
}

function clearApiCaches() {
  for (const key of cache.keys()) {
    if (
      key === 'pets' ||
      key === 'devices' ||
      key === 'households' ||
      key === 'pet-logs' ||
      key === 'daily-summary' ||
      key.startsWith('flap-state:') ||
      key.startsWith('history:') ||
      key.startsWith('remote-history:')
    ) {
      cache.delete(key)
    }
  }
}

function ensureDataFile(filePath, fallbackValue) {
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify(fallbackValue, null, 2))
  }
}

function getAddressCandidates(address) {
  return [
    address,
    address.replace(/\bNZL\b/gi, 'New Zealand')
  ].filter((value, index, array) => value && array.indexOf(value) === index)
}

function getSolarPreviewCacheKey(address, lockOffset = 0, unlockOffset = 0, timeZone = '') {
  return `solar-preview:${String(address).trim().toLowerCase()}:${Number(lockOffset) || 0}:${Number(unlockOffset) || 0}:${String(timeZone).trim().toLowerCase()}`
}

async function resolveAddress(address) {
  const cacheKey = `solar-geocode:${String(address).trim().toLowerCase()}`

  const cached = getCached(cacheKey)
  if (cached) {
    return cached
  }

  const addressCandidates = getAddressCandidates(address)

  for (const candidate of addressCandidates) {
    console.log(`[Solar] Resolving coordinates for: ${candidate}`)
    const geoUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(candidate)}&format=json&limit=1`
    const geoRes = await axios.get(geoUrl, { headers: { 'User-Agent': 'CatTrackR/1.0' } })
    if (geoRes.data?.length) {
      return setCached(cacheKey, geoRes.data[0], 7 * 24 * 60 * 60 * 1000)
    }
  }

  return null
}

async function getSolarPreview(address, lockOffset = 0, unlockOffset = 0, timeZoneOverride = '') {
  if (!address) {
    throw new Error('Address is required')
  }

  const timeZone = normalizeTimeZoneOverride(timeZoneOverride) || await getHouseholdTimeZone()
  const cacheKey = getSolarPreviewCacheKey(address, lockOffset, unlockOffset, timeZone)
  const cached = getCached(cacheKey)
  if (cached) {
    return cached
  }

  const location = await resolveAddress(address)
  if (!location) {
    throw new Error('Could not geocode address')
  }

  const lat = location.lat
  const lon = location.lon
  const localDate = formatDateInTimeZone(new Date(), timeZone)
  const sunUrl = `https://api.sunrise-sunset.org/json?lat=${lat}&lng=${lon}&date=${localDate}&formatted=0`
  const sunRes = await axios.get(sunUrl)
  const { sunrise, sunset } = sunRes.data.results

  const sunriseDate = new Date(sunrise)
  const sunsetDate = new Date(sunset)
  const localSunrise = formatTimeInTimeZone(sunriseDate, timeZone)
  const localSunset = formatTimeInTimeZone(sunsetDate, timeZone)

  sunriseDate.setMinutes(sunriseDate.getMinutes() + Number(unlockOffset))
  sunsetDate.setMinutes(sunsetDate.getMinutes() + Number(lockOffset))

  return setCached(cacheKey, {
    address: location.display_name || address,
    coordinates: { lat, lon },
    date: localDate,
    timeZone,
    sunrise: localSunrise,
    sunset: localSunset,
    adjustedUnlock: formatTimeInTimeZone(sunriseDate, timeZone),
    adjustedLock: formatTimeInTimeZone(sunsetDate, timeZone),
    adjustedUnlockUtc: convertLocalTimeToUtcTime(formatTimeInTimeZone(sunriseDate, timeZone), timeZone),
    adjustedLockUtc: convertLocalTimeToUtcTime(formatTimeInTimeZone(sunsetDate, timeZone), timeZone)
  }, 24 * 60 * 60 * 1000)
}

async function getPets() {
  return withCache('pets', 30_000, async () => {
    return withSurepetAuth(token => surepet.getPets(token))
  })
}

async function getDevices() {
  return withCache('devices', 30_000, async () => {
    return withSurepetAuth(async token => {
      const households = await getHouseholds()
      const deviceLists = await Promise.all(households.map(household => surepet.getDevicesForHousehold(token, household.id)))
      return deviceLists.flat().map(enrichDevice)
    })
  })
}

async function getHouseholds() {
  return withCache('households', 30_000, async () => {
    return withSurepetAuth(token => surepet.getHouseholds(token))
  })
}

async function getHouseholdTimeZone() {
  const settings = getSettings()
  if (settings.timeZoneOverride && isValidTimeZone(settings.timeZoneOverride)) return settings.timeZoneOverride
  const households = await getHouseholds()
  return households[0]?.timezone?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

async function getFlapState(flapId) {
  return withCache(`flap-state:${flapId}`, 15_000, async () => {
    const devices = await getDevices()
    const device = devices.find(item => item.id === flapId)

    if (!device) return null

    const curfew = Array.isArray(device.control?.curfew)
      ? device.control.curfew
      : device.control?.curfew ? [device.control.curfew] : []

    return {
      curfew: curfew.map(entry => ({
        enabled: !!entry.enabled,
        lock_time: entry.lock_time ? `${entry.lock_time.slice(0, 5)}:00` : '',
        unlock_time: entry.unlock_time ? `${entry.unlock_time.slice(0, 5)}:00` : ''
      })),
      fast_polling: device.control?.fast_polling ?? false,
      locking: normalizeLockingMode(device.status?.locking?.mode ?? device.control?.locking)
    }
  })
}

function getLockingLabel(mode) {
  switch (normalizeLockingMode(mode)) {
    case 1: return 'keep_in'
    case 2: return 'keep_out'
    case 3: return 'locked_both'
    default: return 'standard'
  }
}

function isCurfewLockedNow(lockTime, unlockTime, timeZone) {
  if (!lockTime || !unlockTime) return false

  const nowLocal = formatTimeInTimeZone(new Date(), timeZone)
  if (lockTime < unlockTime) {
    return nowLocal >= lockTime && nowLocal < unlockTime
  }

  return nowLocal >= lockTime || nowLocal < unlockTime
}

async function getExternalStatus() {
  const [pets, devices, households] = await Promise.all([
    getPets(),
    getDevices(),
    getHouseholds()
  ])

  const pet = pets[0] || null
  const household = households[0] || null
  const flap = findFlap(devices) || null
  const smartSettings = getSettings()
  const solarPreview = smartSettings.solarPreview || null
  const settings = getSettings()
  const timeZone = settings.timeZoneOverride || household?.timezone?.timezone || 'UTC'
  const flapState = flap ? await getFlapState(flap.id) : null
  const curfew = flapState?.curfew?.[0] || null
  const lockTimeUtc = curfew?.lock_time || ''
  const unlockTimeUtc = curfew?.unlock_time || ''
  const lockTimeLocal = lockTimeUtc ? convertUtcTimeToLocalTime(lockTimeUtc, timeZone) : ''
  const unlockTimeLocal = unlockTimeUtc ? convertUtcTimeToLocalTime(unlockTimeUtc, timeZone) : ''
  const manualMode = normalizeLockingMode(flapState?.locking ?? 0)
  const currentlyLocked = manualMode !== 0
    ? true
    : Boolean(curfew?.enabled && isCurfewLockedNow(lockTimeLocal, unlockTimeLocal, timeZone))

  return {
    generatedAt: new Date().toISOString(),
    household: household ? {
      id: household.id,
      name: household.name,
      timezone: household.timezone?.timezone || null
    } : null,
    pet: pet ? {
      id: pet.id,
      name: pet.name,
      where: pet.position?.where || pet.status?.activity?.where || null,
      whereLabel: (pet.position?.where || pet.status?.activity?.where) === 2 ? 'outside' : 'inside',
      since: pet.position?.since || pet.status?.activity?.since || null
    } : null,
    flap: flap ? {
      id: flap.id,
      name: flap.name,
      online: Boolean(flap.status?.online),
      batteryVoltage: flap.status?.battery ?? null,
      batteryPercentage: flap.status?.battery_percentage ?? null,
      lockingMode: manualMode,
      lockingLabel: getLockingLabel(manualMode),
      currentlyLocked,
      curfew: {
        enabled: Boolean(curfew?.enabled),
        lockTimeUtc,
        unlockTimeUtc,
        lockTimeLocal,
        unlockTimeLocal
      }
    } : null,
    solar: {
      enabled: Boolean(smartSettings.enabled),
      address: smartSettings.address || '',
      lockOffset: Number(smartSettings.lockOffset || 0),
      unlockOffset: Number(smartSettings.unlockOffset || 0),
      preview: solarPreview
    }
  }
}

async function getPetLogs() {
  return withCache('pet-logs', 60_000, async () => {
    const [pets, households] = await Promise.all([getPets(), getHouseholds()])
    const hId = households[0]?.id
    const pId = pets[0]?.id

    if (!hId || !pId) return []

    const report = await withSurepetAuth(token => surepet.getReportForPet(token, hId, pId))
    return report.movement?.datapoints || []
  })
}

function getManualHistory() {
  ensureDataFile(MANUAL_HISTORY_FILE, [])

  try {
    const value = JSON.parse(fs.readFileSync(MANUAL_HISTORY_FILE, 'utf-8'))
    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}

function appendManualHistoryEntry(entry) {
  const items = getManualHistory()
  items.unshift(entry)
  fs.writeFileSync(MANUAL_HISTORY_FILE, JSON.stringify(items.slice(0, 200), null, 2))
}

function parseEventData(value) {
  if (!value || value === 'null') return null
  if (typeof value === 'object') return value

  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

function mapMovementDirection(direction) {
  if (direction === 1) {
    return {
      title: 'Came back inside',
      detail: '',
      tone: 'safe'
    }
  }

  if (direction === 2) {
    return {
      title: 'Went outside',
      detail: '',
      tone: 'alert'
    }
  }

  return {
    title: 'Looked through flap',
    detail: 'Flap detected cat close by.',
    tone: 'info'
  }
}

function toZonedDate(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(date)

  const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]))
  return new Date(`${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}:${values.second}Z`)
}

function getLocalDayKey(date, timeZone) {
  return formatDateInTimeZone(date, timeZone)
}

function getUtcRangeForLocalDay(dayKey, timeZone) {
  const [year, month, day] = dayKey.split('-').map(Number)
  const middayUtc = new Date(Date.UTC(year, month - 1, day, 12, 0, 0))
  const offsetMinutes = getTimeZoneOffsetMinutes(middayUtc, timeZone)
  const startUtc = new Date(Date.UTC(year, month - 1, day, 0, 0, 0) - offsetMinutes * 60 * 1000)
  const endUtc = new Date(startUtc.getTime() + 24 * 60 * 60 * 1000)
  return { startUtc, endUtc }
}

function formatDurationSummary(ms) {
  const totalMinutes = Math.max(0, Math.round(ms / 60000))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60

  if (hours === 0) return `${minutes}m`
  if (minutes === 0) return `${hours}h`
  return `${hours}h ${minutes}m`
}

function formatLocalTimeForSummary(date, timeZone) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(date)
}

function findOutsideLogForReturnEvent(event, petLogs) {
  const eventTime = new Date(event.created_at).getTime()
  if (!Number.isFinite(eventTime)) return null

  return petLogs.find(log => {
    if (!log || log.active) return false
    const logEnd = new Date(log.to).getTime()
    if (!Number.isFinite(logEnd)) return false
    return Math.abs(logEnd - eventTime) <= 2000
  }) || null
}

function findOutsideLogForExitEvent(event, petLogs) {
  const eventTime = new Date(event.created_at).getTime()
  if (!Number.isFinite(eventTime)) return null

  return petLogs.find(log => {
    if (!log || log.active) return false
    const logStart = new Date(log.from).getTime()
    if (!Number.isFinite(logStart)) return false
    return Math.abs(logStart - eventTime) <= 2000
  }) || null
}

function getInsideDurationBeforeOutsideLog(outsideLog, petLogs) {
  if (!outsideLog) return null

  const outsideStart = new Date(outsideLog.from).getTime()
  if (!Number.isFinite(outsideStart)) return null

  const previousOutsideLog = petLogs
    .filter(log => {
      if (!log || log.active || log === outsideLog) return false
      const logEnd = new Date(log.to).getTime()
      return Number.isFinite(logEnd) && logEnd <= outsideStart
    })
    .sort((a, b) => new Date(b.to).getTime() - new Date(a.to).getTime())[0]

  if (!previousOutsideLog) return null

  const previousOutsideEnd = new Date(previousOutsideLog.to).getTime()
  if (!Number.isFinite(previousOutsideEnd) || previousOutsideEnd >= outsideStart) return null

  return outsideStart - previousOutsideEnd
}

const INFERRED_MOVEMENT_MATCH_WINDOW_MS = 10 * 60 * 1000

function findNearestUnusedMovementEvent(events, targetTime, direction, usedEventIds = new Set()) {
  const targetMs = new Date(targetTime).getTime()
  if (!Number.isFinite(targetMs)) return null

  let nearestEvent = null
  let nearestDistance = Number.POSITIVE_INFINITY

  for (const event of events) {
    if (event?.type !== 0) continue
    if (event.movements?.[0]?.direction !== direction) continue
    if (usedEventIds.has(event.id)) continue

    const eventMs = new Date(event.created_at).getTime()
    if (!Number.isFinite(eventMs)) continue

    const distance = Math.abs(eventMs - targetMs)
    if (distance > INFERRED_MOVEMENT_MATCH_WINDOW_MS) continue

    if (distance < nearestDistance) {
      nearestEvent = event
      nearestDistance = distance
    }
  }

  return nearestEvent
}

function buildInferredHistoryItems(events, petLogs = []) {
  const inferred = []
  const usedExitEventIds = new Set()
  const usedReturnEventIds = new Set()
  const petName = events.find(event => event.pets?.[0]?.name)?.pets?.[0]?.name || 'Cat'

  const completedLogs = petLogs
    .filter(log => log && !log.active)
    .sort((a, b) => new Date(a.from).getTime() - new Date(b.from).getTime())

  for (const log of completedLogs) {
    const hasExitEvent = findNearestUnusedMovementEvent(events, log.from, 2, usedExitEventIds)
    const hasReturnEvent = findNearestUnusedMovementEvent(events, log.to, 1, usedReturnEventIds)

    if (hasExitEvent) usedExitEventIds.add(hasExitEvent.id)
    if (hasReturnEvent) usedReturnEventIds.add(hasReturnEvent.id)

    if (hasReturnEvent && !hasExitEvent) {
      inferred.push({
        id: `other-way-out-${hasReturnEvent.id}`,
        type: -1,
        createdAt: hasReturnEvent.created_at,
        tone: 'alert',
        title: `${petName} went outside another way.`,
        detail: `${petName} returned through the flap, but there was no matching flap exit event for this outside period.`,
        meta: 'Inferred from pet logs',
        insertAfterEventId: hasReturnEvent.id
      })
    }

    if (hasExitEvent && !hasReturnEvent) {
      inferred.push({
        id: `other-way-in-${hasExitEvent.id}`,
        type: -2,
        createdAt: hasExitEvent.created_at,
        tone: 'alert',
        title: `${petName} came inside another way.`,
        detail: `${petName} left through the flap, but there was no matching flap return event for this outside period.`,
        meta: 'Inferred from pet logs',
        insertAfterEventId: hasExitEvent.id
      })
    }
  }

  return inferred
}

function accumulateOutsideSegment(days, start, end, timeZone) {
  if (!(start instanceof Date) || !(end instanceof Date) || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return
  if (end <= start) return

  for (const day of days.values()) {
    const { startUtc, endUtc } = getUtcRangeForLocalDay(day.date, timeZone)
    const overlapStart = Math.max(start.getTime(), startUtc.getTime())
    const overlapEnd = Math.min(end.getTime(), endUtc.getTime())
    const durationMs = Math.max(0, overlapEnd - overlapStart)
    if (durationMs > 0) {
      day.outsideMs += durationMs
    }
  }
}

async function getDailySummary(limit = 7) {
  return withCache('daily-summary', 30_000, async () => {
    const timeZone = await getHouseholdTimeZone()

    const now = new Date()
    const days = new Map()

    for (let index = limit - 1; index >= 0; index -= 1) {
      const date = new Date(now.getTime() - index * 24 * 60 * 60 * 1000)
      const dayKey = getLocalDayKey(date, timeZone)
      days.set(dayKey, { date: dayKey, insideMs: 0, outsideMs: 0, periods: [] })
    }

    const earliestDayKey = Array.from(days.keys())[0]
    const earliestDayStart = getUtcRangeForLocalDay(earliestDayKey, timeZone).startUtc

    const logs = (await getPetLogs())
      .filter(log => {
        const from = new Date(log.from)
        const to = new Date(log.to)
        return Number.isFinite(from.getTime()) && Number.isFinite(to.getTime()) && to > earliestDayStart
      })

    for (const log of logs) {
      const start = new Date(log.from)
      const end = new Date(log.to)
      const clampedStart = start < earliestDayStart ? earliestDayStart : start
      const clampedEnd = end > now ? now : end
      accumulateOutsideSegment(days, clampedStart, clampedEnd, timeZone)
    }

    for (const day of days.values()) {
      const { startUtc, endUtc } = getUtcRangeForLocalDay(day.date, timeZone)
      const totalWindowMs = Math.max(0, Math.min(now.getTime(), endUtc.getTime()) - startUtc.getTime())
      day.insideMs = Math.max(0, totalWindowMs - day.outsideMs)

      const outsidePeriods = logs
        .map(log => {
          const start = new Date(log.from)
          const end = new Date(log.to)
          const overlapStart = Math.max(start.getTime(), startUtc.getTime())
          const overlapEnd = Math.min(end.getTime(), Math.min(endUtc.getTime(), now.getTime()))
          if (overlapEnd <= overlapStart) return null

          return {
            state: 'Outside',
            startMs: overlapStart,
            endMs: overlapEnd,
            start: formatLocalTimeForSummary(new Date(overlapStart), timeZone),
            end: formatLocalTimeForSummary(new Date(overlapEnd), timeZone),
            durationMs: overlapEnd - overlapStart,
            duration: formatDurationSummary(overlapEnd - overlapStart)
          }
        })
        .filter(Boolean)
        .sort((a, b) => a.start.localeCompare(b.start))

      const periods = []
      let cursor = startUtc.getTime()
      for (const period of outsidePeriods) {
        if (period.startMs > cursor) {
          periods.push({
            state: 'Inside',
            start: formatLocalTimeForSummary(new Date(cursor), timeZone),
            end: period.start,
            durationMs: period.startMs - cursor,
            duration: formatDurationSummary(period.startMs - cursor)
          })
        }
        periods.push({
          state: period.state,
          start: period.start,
          end: period.end,
          durationMs: period.durationMs,
          duration: period.duration
        })
        cursor = Math.max(cursor, period.endMs)
      }

      const dayWindowEnd = Math.min(endUtc.getTime(), now.getTime())
      if (dayWindowEnd > cursor) {
        periods.push({
          state: 'Inside',
          start: formatLocalTimeForSummary(new Date(cursor), timeZone),
          end: formatLocalTimeForSummary(new Date(dayWindowEnd), timeZone),
          durationMs: dayWindowEnd - cursor,
          duration: formatDurationSummary(dayWindowEnd - cursor)
        })
      }

      day.periods = periods.filter(period => period.durationMs > 0)
    }

    const items = Array.from(days.values())
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .map(day => ({
        ...day,
        inside: formatDurationSummary(day.insideMs),
        outside: formatDurationSummary(day.outsideMs)
      }))

    return {
      days: items,
      today: items[0] || null,
      timeZone
    }
  })
}

function mapHistoryEvent(event, petLogs = []) {
  if (event.type === 'manual-position') {
    return {
      id: event.id,
      type: event.type,
      createdAt: event.created_at,
      tone: event.position === 1 ? 'safe' : 'alert',
      title: event.position === 1 ? 'Manual mark: Inside' : 'Manual mark: Outside',
      detail: event.position === 1
        ? 'Pet location was manually set to inside from the dashboard.'
        : 'Pet location was manually set to outside from the dashboard.',
      meta: 'Manual entry'
    }
  }

  const data = parseEventData(event.data)
  const petName = event.pets?.[0]?.name
  const deviceName = event.devices?.find(device => [3, 6, 9, 10].includes(device.product_id))?.name
  const actorName = event.users?.[0]?.name

  if (event.type === 0) {
    const movement = mapMovementDirection(event.movements?.[0]?.direction)
    const outsideLog = event.movements?.[0]?.direction === 1
      ? findOutsideLogForReturnEvent(event, petLogs)
      : event.movements?.[0]?.direction === 2
        ? findOutsideLogForExitEvent(event, petLogs)
        : null
    const durationDetail = event.movements?.[0]?.direction === 1 && outsideLog?.duration
      ? `Outside for ${formatDurationSummary(Number(outsideLog.duration) * 1000)}.`
      : event.movements?.[0]?.direction === 2
        ? (() => {
            const insideDurationMs = getInsideDurationBeforeOutsideLog(outsideLog, petLogs)
            return insideDurationMs ? `Inside for ${formatDurationSummary(insideDurationMs)}.` : ''
          })()
        : ''
    return {
      id: event.id,
      type: event.type,
      createdAt: event.created_at,
      tone: movement.tone,
      title: petName ? `${petName}: ${movement.title}` : movement.title,
      detail: [movement.detail, durationDetail, deviceName ? `Flap: ${deviceName}.` : ''].filter(Boolean).join(' '),
      meta: petName ? `Pet movement` : 'Movement'
    }
  }

  if (event.type === 6) {
    const mode = normalizeLockingMode(data?.mode)
    const lastMode = normalizeLockingMode(data?.last_mode)
    const curfew = Array.isArray(data?.curfew) ? data.curfew[0] : data?.curfew
    const curfewLabel = curfew?.enabled
      ? `Curfew ${curfew.lock_time || '--:--'} to ${curfew.unlock_time || '--:--'}`
      : 'Curfew disabled'

    let title = 'Flap settings updated'
    if (mode === 1 && lastMode !== 1) title = 'Manual lock enabled'
    if (mode === 0 && lastMode === 1) title = 'Standard mode restored'
    if (mode === 0 && lastMode === 0) title = 'Curfew updated'

    return {
      id: event.id,
      type: event.type,
      createdAt: event.created_at,
      tone: mode === 1 ? 'alert' : 'info',
      title,
      detail: `${curfewLabel}. ${mode === 1 ? 'Curfew will not unlock the flap while manual lock is active.' : 'Flap is in standard mode and can follow curfew.'}`,
      meta: 'Flap configuration sync'
    }
  }

  if (event.type === 20) {
    return {
      id: event.id,
      type: event.type,
      createdAt: event.created_at,
      tone: data?.locked ? 'alert' : 'safe',
      title: data?.locked ? 'Flap reported locked state' : 'Flap reported unlocked state',
      detail: `Device snapshot from Sure: ${data?.time ? `time ${data.time}` : 'current state'}${deviceName ? ` on ${deviceName}` : ''}.`,
      meta: 'Flap status snapshot'
    }
  }

  return {
    id: event.id,
    type: event.type,
    createdAt: event.created_at,
    tone: 'info',
    title: `Sure event type ${event.type}`,
    detail: deviceName ? `Reported by ${deviceName}.` : 'Reported by Sure.',
    meta: 'Unclassified event'
  }
}

function buildHistoryItems(events, petLogs = []) {
  const items = []
  const inferredItems = buildInferredHistoryItems(events, petLogs)

  for (const event of events) {
    items.push(mapHistoryEvent(event, petLogs))

    for (const inferred of inferredItems.filter(item => item.insertAfterEventId === event.id)) {
      const { insertAfterEventId, ...historyItem } = inferred
      items.push(historyItem)
    }
  }

  return items
}

function getEventTimeMs(event) {
  const ms = new Date(event?.created_at).getTime()
  return Number.isFinite(ms) ? ms : null
}

function getOldestEventTimeMs(events) {
  let oldest = Number.POSITIVE_INFINITY
  for (const event of events) {
    const ms = getEventTimeMs(event)
    if (ms !== null && ms < oldest) oldest = ms
  }
  return oldest
}

async function getRemoteHistoryPage(householdId, page, pageSize) {
  return withCache(`remote-history:${householdId}:${page}:${pageSize}`, 30_000, async () => {
    const response = await withSurepetAuth(token => surepet.getHistoryForHousehold(token, householdId, page, pageSize))
    return Array.isArray(response) ? response : []
  })
}

// Pages follow Sure's own timeline pages. Each page also carries the manual entries that fall in
// its time window: from the oldest Sure event on this page (inclusive) up to the oldest Sure event
// on the previous page (exclusive). The last Sure page takes every older manual entry. The windows
// do not overlap, so every manual entry appears on exactly one page and no Sure event is dropped.
// A page can therefore hold more than pageSize events.
async function getHistory(page = 1, pageSize = 10) {
  const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1
  const safePageSize = Math.min(25, Math.max(5, Math.floor(pageSize) || 10))
  const cacheKey = `history:${safePage}:${safePageSize}`

  return withCache(cacheKey, 30_000, async () => {
    const households = await getHouseholds()
    const householdId = households[0]?.id

    if (!householdId) {
      return { events: [], page: safePage, pageSize: safePageSize, dailySummary: null, hasMore: false }
    }

    const [remoteItems, previousRemoteItems, petLogs] = await Promise.all([
      getRemoteHistoryPage(householdId, safePage, safePageSize),
      safePage > 1 ? getRemoteHistoryPage(householdId, safePage - 1, safePageSize) : Promise.resolve(null),
      getPetLogs()
    ])

    if (previousRemoteItems && previousRemoteItems.length < safePageSize) {
      // The previous page was already the last one and took every older manual entry.
      return { events: [], page: safePage, pageSize: safePageSize, dailySummary: null, hasMore: false }
    }

    const remoteHasMore = remoteItems.length === safePageSize
    const windowEnd = previousRemoteItems ? getOldestEventTimeMs(previousRemoteItems) : Number.POSITIVE_INFINITY
    const windowStart = remoteHasMore ? getOldestEventTimeMs(remoteItems) : Number.NEGATIVE_INFINITY
    const manualItems = getManualHistory().filter(item => {
      const ms = getEventTimeMs(item)
      return ms !== null && ms >= windowStart && ms < windowEnd
    })

    const items = [...manualItems, ...remoteItems]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())

    const dailySummary = safePage === 1 ? await getDailySummary() : null

    return {
      events: buildHistoryItems(items, petLogs),
      page: safePage,
      pageSize: safePageSize,
      dailySummary,
      hasMore: remoteHasMore
    }
  })
}

function refreshHistoryInBackground(page = 1, pageSize = 10) {
  void getHistory(page, pageSize).catch(error => {
    console.error('[History] Background refresh failed', error.message)
  })
}

function refreshPetLogsInBackground() {
  void getPetLogs().catch(error => {
    console.error('[Logs] Background refresh failed', error.message)
  })
}

function getSettings() {
  if (!fs.existsSync(SETTINGS_FILE)) return DEFAULT_SETTINGS
  try {
    const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8'))
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      timeZoneOverride: normalizeTimeZoneOverride(parsed.timeZoneOverride)
    }
  }
  catch(e) { return DEFAULT_SETTINGS }
}

function saveSettings(data) {
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(data, null, 2))
}

// --- Custom routes handled by this server ---

app.get('/login', (req, res) => {
  if (!isAppAuthEnabled()) {
    res.redirect('/')
    return
  }

  const user = getAuthenticatedUser(req)
  const redirectTo = sanitizeRedirectPath(req.query.redirect)
  if (user) {
    res.redirect(redirectTo)
    return
  }

  const errorMessage = typeof req.query.error === 'string' ? req.query.error : ''
  res.status(200).type('html').send(renderLoginPage(errorMessage, redirectTo))
})

app.post('/auth/login', (req, res) => {
  if (!isAppAuthEnabled()) {
    res.redirect('/')
    return
  }

  const body = req.body ?? {}
  const redirectTo = sanitizeRedirectPath(body.redirect || req.query.redirect)
  const clientIp = getClientIp(req)
  const attempts = getLoginAttempts(clientIp)

  if (attempts.count >= LOGIN_MAX_ATTEMPTS) {
    const retryAfterMs = LOGIN_WINDOW_MS - (Date.now() - attempts.timestamps[0])
    const retryAfterSec = Math.ceil(retryAfterMs / 1000)
    res.setHeader('Retry-After', String(retryAfterSec))
    res.status(429).type('html').send(renderLoginPage(`Too many login attempts. Try again in ${retryAfterSec}s.`, redirectTo))
    return
  }

  const username = String(body.username || '')
  const password = String(body.password || '')

  // Compare both fields every time so the response time does not reveal which one was wrong.
  const usernameMatches = safeEqualStrings(username, APP_LOGIN_USERNAME)
  const passwordMatches = safeEqualStrings(password, APP_LOGIN_PASSWORD)
  if (!usernameMatches || !passwordMatches) {
    recordFailedLogin(clientIp)
    const updated = getLoginAttempts(clientIp)
    const remaining = LOGIN_MAX_ATTEMPTS - updated.count
    const errorSuffix = remaining > 0 ? ` ${remaining} attempt${remaining !== 1 ? 's' : ''} remaining.` : ''
    res.status(401).type('html').send(renderLoginPage('Incorrect username or password.' + errorSuffix, redirectTo))
    return
  }

  clearFailedLogins(clientIp)
  res.setHeader('Set-Cookie', buildSessionCookie(createSessionToken(username)))
  res.redirect(redirectTo)
})

app.post('/auth/logout', (req, res) => {
  clearSessionCookie(res)

  if (req.headers.accept?.includes('application/json')) {
    res.status(204).end()
    return
  }

  res.redirect('/login')
})

app.get('/api/version', (req, res) => {
  res.json({ deployVersion: DEPLOY_VERSION })
})

app.use((req, res, next) => {
  if (!isAppAuthEnabled() || isPublicPath(req.path)) {
    next()
    return
  }

  const user = getAuthenticatedUser(req)
  if (user) {
    req.authUser = user
    next()
    return
  }

  if (req.path.startsWith('/api/')) {
    res.status(401).json({ error: 'Authentication required' })
    return
  }

  const redirectTo = req.originalUrl && req.originalUrl !== '/login'
    ? `?redirect=${encodeURIComponent(req.originalUrl)}`
    : ''

  res.redirect(`/login${redirectTo}`)
})

app.get('/api/smart-settings', (req, res) => {
  res.json(getSettings())
})

app.post('/api/smart-settings', async (req, res) => {
  const next = {
    ...DEFAULT_SETTINGS,
    ...req.body,
    timeZoneOverride: normalizeTimeZoneOverride(req.body.timeZoneOverride)
  }
  saveSettings(next)
  res.json({ success: true })
  if (next.enabled) {
    await runDailySchedule()
  }
})

app.get('/api/solar-preview', async (req, res) => {
  try {
    const preview = await getSolarPreview(
      String(req.query.address || ''),
      Number(req.query.lockOffset || 0),
      Number(req.query.unlockOffset || 0),
      req.query.timeZoneOverride
    )
    res.json(preview)
  } catch (error) {
    res.status(400).json({ error: 'Solar preview failed', detail: error.message })
  }
})

app.get('/api/pet-logs', async (req, res) => {
  try {
    res.json(await getPetLogs())
  } catch (error) {
    console.error("[Logs] Failed fetching reports", error.message)
    res.json([])
  }
})

app.get('/api/history', async (req, res) => {
  const page = Number(req.query.page || 1)
  const pageSize = Number(req.query.pageSize || 10)

  try {
    res.json(await getHistory(page, pageSize))
  } catch (error) {
    console.error('[History] Failed fetching history', error.message)
    res.status(502).json({ error: 'History fetch failed', detail: error.message })
  }
})

app.get('/api/pets/', async (req, res) => {
  try {
    res.json(await getPets())
  } catch (error) {
    console.error('[Pets] Failed fetching pets', error.message)
    res.status(502).json({ error: 'Pets fetch failed', detail: error.message })
  }
})

app.get('/api/households/', async (req, res) => {
  try {
    res.json(await getHouseholds())
  } catch (error) {
    console.error('[Households] Failed fetching households', error.message)
    res.status(502).json({ error: 'Households fetch failed', detail: error.message })
  }
})

app.get('/api/devices/', async (req, res) => {
  try {
    res.json(await getDevices())
  } catch (error) {
    console.error('[Devices] Failed fetching devices', error.message)
    res.status(502).json({ error: 'Devices fetch failed', detail: error.message })
  }
})

app.get('/api/devices/:deviceId', async (req, res) => {
  try {
    const devices = await getDevices()
    const deviceId = Number(req.params.deviceId)
    const device = devices.find(item => item.id === deviceId)

    if (!device) {
      res.status(404).json({ error: 'Device not found' })
      return
    }

    res.json(device)
  } catch (error) {
    console.error('[Device] Failed fetching device', error.message)
    res.status(502).json({ error: 'Device fetch failed', detail: error.message })
  }
})

app.get('/api/devices/:deviceId/state', async (req, res) => {
  try {
    const state = await getFlapState(Number(req.params.deviceId))
    if (!state) {
      res.status(404).json({ error: 'Device state not found' })
      return
    }
    res.json(state)
  } catch (error) {
    console.error('[DeviceState] Failed fetching device state', error.message)
    res.status(502).json({ error: 'Device state fetch failed', detail: error.message })
  }
})

app.patch('/api/devices/:deviceId/state', async (req, res) => {
  const deviceId = Number(req.params.deviceId)
  try {
    await withSurepetAuth(async token => {
      const writes = []

      if (req.body.locking !== undefined) {
        writes.push(surepet.setLockModeForFlap(token, deviceId, Number(req.body.locking)))
      }

      if (req.body.curfew) {
        const sureCurfew = (Array.isArray(req.body.curfew) ? req.body.curfew : [req.body.curfew]).map(entry => ({
          enabled: !!entry.enabled,
          lock_time: String(entry.lock_time || '').slice(0, 5),
          unlock_time: String(entry.unlock_time || '').slice(0, 5)
        }))
        writes.push(surepet.setCurfewForFlap(token, deviceId, sureCurfew))
      }

      await Promise.all(writes)
    })

    clearApiCaches()
    cache.delete(`flap-state:${deviceId}`)
    const state = await getFlapState(deviceId)
    res.json(state || { success: true })
  } catch (error) {
    console.error('[DeviceState] Failed updating device state', error.message)
    res.status(502).json({ error: 'Device state update failed', detail: error.message })
  }
})

app.patch('/api/pets/:petId/state', async (req, res) => {
  const petId = Number(req.params.petId)
  const position = Number(req.body.position)
  try {
    await withSurepetAuth(token => surepet.setLocationForPet(token, petId, position))
    appendManualHistoryEntry({
      id: `manual-position-${Date.now()}`,
      type: 'manual-position',
      pet_id: petId,
      position,
      created_at: new Date().toISOString()
    })
    clearApiCaches()
    res.status(204).end()
  } catch (error) {
    console.error('[PetState] Failed updating pet state', error.message)
    res.status(502).json({ error: 'Pet state update failed', detail: error.message })
  }
})

app.get('/api/bootstrap', async (req, res) => {
  try {
    const [pets, devices, households] = await Promise.all([
      getPets(),
      getDevices(),
      getHouseholds()
    ])
    const smartSettings = getSettings()
    const cachedSolarPreview = smartSettings.solarPreview || null

    const flap = findFlap(devices)
    const statePromise = flap
      ? getFlapState(flap.id)
      : Promise.resolve(null)

    const cachedLogs = getCached('pet-logs') || []
    const cachedHistoryEntry = getCached('history:1:10') || null
    const cachedHistory = cachedHistoryEntry?.events || []
    const cachedDailySummary = cachedHistoryEntry?.dailySummary || getCached('daily-summary') || null
    refreshPetLogsInBackground()
    refreshHistoryInBackground(1, 10)

    const [stateRes] = await Promise.allSettled([statePromise])

    const state = stateRes.status === 'fulfilled' ? stateRes.value : null

    if (stateRes.status === 'rejected') {
      console.error('[Bootstrap] Failed fetching flap state', stateRes.reason?.message || stateRes.reason)
    }

    res.json({
      pets,
      devices,
      households,
      smartSettings,
      solarPreview: cachedSolarPreview,
      state,
      logs: cachedLogs,
      history: cachedHistory,
      dailySummary: cachedDailySummary
    })
  } catch (error) {
    console.error('[Bootstrap] Failed fetching initial data', error.message)
    res.status(502).json({ error: 'Bootstrap failed', detail: error.message })
  }
})

app.get('/api/ext/status', requireExternalApiAccess, async (req, res) => {
  try {
    res.json(await getExternalStatus())
  } catch (error) {
    console.error('[ExtStatus] Failed building status payload', error.message)
    res.status(502).json({ error: 'External status fetch failed', detail: error.message })
  }
})

app.get('/api/ext/history', requireExternalApiAccess, async (req, res) => {
  const page = Number(req.query.page || 1)
  const pageSize = Number(req.query.pageSize || 10)

  try {
    res.json(await getHistory(page, pageSize))
  } catch (error) {
    console.error('[ExtHistory] Failed fetching history', error.message)
    res.status(502).json({ error: 'External history fetch failed', detail: error.message })
  }
})

app.get('/api/ext/solar-settings', requireExternalApiAccess, (req, res) => {
  res.json(getSettings())
})

app.put('/api/ext/solar-settings', requireExternalApiAccess, async (req, res) => {
  const current = getSettings()
  const next = {
    ...current,
    enabled: req.body.enabled ?? current.enabled,
    address: req.body.address ?? current.address,
    lockOffset: Number(req.body.lockOffset ?? current.lockOffset ?? 0),
    unlockOffset: Number(req.body.unlockOffset ?? current.unlockOffset ?? 0),
    timeZoneOverride: normalizeTimeZoneOverride(req.body.timeZoneOverride ?? current.timeZoneOverride),
    solarPreview: req.body.solarPreview ?? current.solarPreview ?? null
  }

  saveSettings(next)
  if (next.enabled) {
    await runDailySchedule()
  }
  res.json(next)
})

app.get('/api/ext/solar-preview', requireExternalApiAccess, async (req, res) => {
  try {
    const preview = await getSolarPreview(
      String(req.query.address || ''),
      Number(req.query.lockOffset || 0),
      Number(req.query.unlockOffset || 0),
      req.query.timeZoneOverride
    )
    res.json(preview)
  } catch (error) {
    res.status(400).json({ error: 'External solar preview failed', detail: error.message })
  }
})

app.post('/api/ext/flap/locking', requireExternalApiAccess, async (req, res) => {
  const devices = await getDevices()
  const flap = findFlap(devices)
  if (!flap) {
    res.status(404).json({ error: 'Flap not found' })
    return
  }

  const mode = Number(req.body.mode)
  if (![0, 1, 2, 3].includes(mode)) {
    res.status(400).json({ error: 'mode must be one of 0, 1, 2, 3' })
    return
  }

  try {
    await withSurepetAuth(token => surepet.setLockModeForFlap(token, flap.id, mode))
    clearApiCaches()
    cache.delete(`flap-state:${flap.id}`)
    res.json(await getExternalStatus())
  } catch (error) {
    console.error('[ExtFlapLocking] Failed updating flap mode', error.message)
    res.status(502).json({ error: 'External flap mode update failed', detail: error.message })
  }
})

app.post('/api/ext/flap/curfew', requireExternalApiAccess, async (req, res) => {
  const devices = await getDevices()
  const flap = findFlap(devices)
  const timeZone = await getHouseholdTimeZone()

  if (!flap) {
    res.status(404).json({ error: 'Flap not found' })
    return
  }

  const enabled = Boolean(req.body.enabled)
  const lockTimeLocal = String(req.body.lockTimeLocal || '')
  const unlockTimeLocal = String(req.body.unlockTimeLocal || '')

  if (enabled && (!/^\d{2}:\d{2}$/.test(lockTimeLocal) || !/^\d{2}:\d{2}$/.test(unlockTimeLocal))) {
    res.status(400).json({ error: 'lockTimeLocal and unlockTimeLocal must be HH:MM when enabled=true' })
    return
  }

  try {
    const lockTimeUtc = enabled ? convertLocalTimeToUtcTime(lockTimeLocal, timeZone).slice(0, 5) : ''
    const unlockTimeUtc = enabled ? convertLocalTimeToUtcTime(unlockTimeLocal, timeZone).slice(0, 5) : ''

    await withSurepetAuth(async token => {
      await surepet.setCurfewForFlap(token, flap.id, [{
        enabled,
        lock_time: lockTimeUtc,
        unlock_time: unlockTimeUtc
      }])
    })

    clearApiCaches()
    cache.delete(`flap-state:${flap.id}`)
    res.json(await getExternalStatus())
  } catch (error) {
    console.error('[ExtFlapCurfew] Failed updating flap curfew', error.message)
    res.status(502).json({ error: 'External flap curfew update failed', detail: error.message })
  }
})

app.post('/api/ext/pet/location', requireExternalApiAccess, async (req, res) => {
  const pets = await getPets()
  const pet = pets[0]
  const position = Number(req.body.position)

  if (!pet) {
    res.status(404).json({ error: 'Pet not found' })
    return
  }

  if (![1, 2].includes(position)) {
    res.status(400).json({ error: 'position must be 1 (inside) or 2 (outside)' })
    return
  }

  try {
    await withSurepetAuth(token => surepet.setLocationForPet(token, pet.id, position))
    appendManualHistoryEntry({
      id: `manual-position-${Date.now()}`,
      type: 'manual-position',
      pet_id: pet.id,
      position,
      created_at: new Date().toISOString()
    })
    clearApiCaches()
    res.json(await getExternalStatus())
  } catch (error) {
    console.error('[ExtPetLocation] Failed updating pet location', error.message)
    res.status(502).json({ error: 'External pet location update failed', detail: error.message })
  }
})

app.all('/api/{*path}', async (req, res) => {
  res.status(404).json({ error: 'Unknown API route' })
})

async function runDailySchedule() {
  const settings = getSettings()
  if (!settings.enabled || !settings.address) return

  try {
    const preview = await getSolarPreview(settings.address, settings.lockOffset, settings.unlockOffset)
    const lockStr = preview.adjustedLockUtc
    const unlockStr = preview.adjustedUnlockUtc

    const devices = await getDevices()
    const flap = findFlap(devices)

    if (flap) {
      await withSurepetAuth(async token => {
        await surepet.setLockModeForFlap(token, flap.id, 0)
        await surepet.setCurfewForFlap(token, flap.id, [{
          enabled: true,
          lock_time: lockStr.slice(0, 5),
          unlock_time: unlockStr.slice(0, 5)
        }])
      })
      clearApiCaches()
      cache.delete(`flap-state:${flap.id}`)
      console.log(`[SmartCurfew] Local solar times for ${preview.date}: sunrise=${preview.sunrise}, sunset=${preview.sunset}`)
      console.log(`[SmartCurfew] Applied curfew in standard mode: lock=${preview.adjustedLock} local (${lockStr} UTC), unlock=${preview.adjustedUnlock} local (${unlockStr} UTC)`)
    }

  } catch (error) {
    console.error("[SmartCurfew] Error running schedule", error.message)
  }
}

async function bootstrap() {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist')
    app.use(express.static(distDir))
    app.use((req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/auth/')) {
        next()
        return
      }
      res.sendFile(path.join(distDir, 'index.html'))
    })
  } else {
    const { createServer: createViteServer } = await import('vite')
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    })

    app.use(vite.middlewares)
  }

  const PORT = 3005
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Unified Server running on port ${PORT}`)
  })

  cron.schedule('0 2 * * *', () => {
    console.log("[SmartCurfew] Running daily solar schedule task...")
    runDailySchedule()
  })

  runDailySchedule()
}

bootstrap()
