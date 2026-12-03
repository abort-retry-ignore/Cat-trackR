/**
 * Mock API responses shaped like the ones server.js returns, so the dashboard renders every
 * panel. Text lengths follow real data (event titles, durations, a full street address).
 */
const now = Date.now();
const hoursAgo = (hours: number) => new Date(now - hours * 3_600_000).toISOString();

const dayKey = (daysAgo: number) => new Date(now - daysAgo * 86_400_000).toISOString().slice(0, 10);

const solarPreview = {
  address: "12 Example Street, Ponsonby, Auckland 1011, New Zealand",
  date: dayKey(0),
  timeZone: "Pacific/Auckland",
  sunrise: "05:58",
  sunset: "20:21",
  adjustedUnlock: "05:48",
  adjustedLock: "20:36",
};

const period = (state: string, start: string, end: string, duration: string, durationMs: number) => ({
  state,
  start,
  end,
  duration,
  durationMs,
});

const summaryDay = (daysAgo: number) => ({
  date: dayKey(daysAgo),
  insideMs: 66_420_000,
  outsideMs: 19_980_000,
  inside: "18h 27m",
  outside: "5h 33m",
  periods: [
    period("Inside", "00:00", "06:12", "6h 12m", 22_320_000),
    period("Outside", "06:12", "09:47", "3h 35m", 12_900_000),
    period("Inside", "09:47", "17:03", "7h 16m", 26_160_000),
    period("Outside", "17:03", "18:58", "1h 55m", 6_900_000),
    period("Inside", "18:58", "23:59", "5h 1m", 18_060_000),
  ],
});

const dailySummary = {
  today: summaryDay(0),
  days: [0, 1, 2, 3, 4].map(summaryDay),
  timeZone: "Pacific/Auckland",
};

const history = [
  {
    id: 101,
    type: 0,
    createdAt: hoursAgo(1),
    tone: "safe",
    title: "Mittens: Came back inside",
    detail: "Outside for 1h 55m. Flap: Back Door Cat Flap.",
    meta: "Pet movement",
  },
  {
    id: 102,
    type: -1,
    createdAt: hoursAgo(3),
    tone: "info",
    title: "Mittens went outside another way.",
    detail: "Mittens returned through the flap, but there was no matching flap exit event for this outside period.",
    meta: "Inferred from pet logs",
  },
  {
    id: 103,
    type: 6,
    createdAt: hoursAgo(5),
    tone: "info",
    title: "Flap mode set to Standard",
    detail: "Curfew 20:36 to 05:48. Flap is in standard mode and can follow curfew.",
    meta: "Flap configuration sync",
  },
  {
    id: 104,
    type: 7,
    createdAt: hoursAgo(8),
    tone: "alert",
    title: "Flap reported locked state",
    detail: "Device snapshot from Sure: time 2026-11-27T20:36:00+00:00 on Back Door Cat Flap.",
    meta: "Flap status snapshot",
  },
];

export const bootstrap = {
  pets: [
    {
      id: 1,
      name: "Mittens",
      photo: null,
      position: { where: 1, since: hoursAgo(1) },
      date_of_birth: "2019-03-01T00:00:00+00:00",
      weight: "4500",
      gender: 0,
      spayed: 1,
    },
  ],
  devices: [
    { id: 10, product_id: 1, name: "Hub" },
    {
      id: 11,
      product_id: 6,
      name: "Back Door Cat Flap",
      status: { battery: 5.62, battery_percentage: 72 },
      control: { locking: 0 },
    },
  ],
  households: [
    {
      id: 1,
      name: "Home",
      timezone: { timezone: "Pacific/Auckland" },
      users: [
        { id: 1, user: { name: "Alex Example" } },
        { id: 2, user: { name: "Sam Example" } },
      ],
    },
  ],
  smartSettings: {
    enabled: true,
    address: solarPreview.address,
    lockOffset: 15,
    unlockOffset: -10,
    timeZoneOverride: "",
    solarPreview,
  },
  solarPreview,
  state: {
    locking: 0,
    curfew: { enabled: true, lock_time: "07:36:00", unlock_time: "16:48:00" },
  },
  logs: [],
  history,
  dailySummary,
};

export const historyPage = {
  events: history,
  page: 1,
  pageSize: 10,
  dailySummary,
  hasMore: true,
};
