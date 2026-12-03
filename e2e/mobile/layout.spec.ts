import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures";
import { mockApi, expectNoHorizontalScroll } from "../testkit/helpers";
import { bootstrap, historyPage } from "./data";

// Narrowest common phones (iPhone SE 1st gen, small Android) up to the big iPhones.
const WIDTHS = [320, 360, 375, 390, 430];

// The service worker would answer fetches itself, out of reach of the API mocks.
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await mockApi(page, {
    "GET /api/bootstrap": { json: bootstrap },
    "GET /api/history": { json: historyPage },
    "GET /api/solar-preview": { json: bootstrap.solarPreview },
    "GET /api/version": { json: { deployVersion: "e2e" } },
  });
});

/**
 * Elements that stick out past the screen edge or past the card they sit in. A card with
 * `overflow: hidden` clips such content instead of making the page scroll, so the page-scroll
 * check alone would miss it.
 */
async function findOverflowingElements(page: Page, viewportWidth: number) {
  return page.evaluate((width) => {
    const tolerance = 1;
    const describe = (element: Element) => {
      const classes = typeof element.className === "string" && element.className.trim()
        ? `.${element.className.trim().split(/\s+/).join(".")}`
        : "";
      const text = (element.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
      return `${element.tagName.toLowerCase()}${classes} "${text}"`;
    };

    const problems: string[] = [];
    for (const element of document.querySelectorAll(".dashboard *")) {
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;

      if (rect.right > width + tolerance || rect.left < -tolerance) {
        problems.push(`${describe(element)} spans ${Math.round(rect.left)}..${Math.round(rect.right)} on a ${width}px screen`);
        continue;
      }

      const card = element.closest(".card");
      if (card && card !== element) {
        const cardRect = card.getBoundingClientRect();
        if (rect.right > cardRect.right + tolerance || rect.left < cardRect.left - tolerance) {
          problems.push(`${describe(element)} sticks out of its card by ${Math.round(Math.max(rect.right - cardRect.right, cardRect.left - rect.left))}px`);
        }
      }
    }
    return problems;
  }, viewportWidth);
}

async function openDashboard(page: Page, width: number) {
  await page.setViewportSize({ width, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Edit Curfew" })).toBeVisible();
}

for (const width of WIDTHS) {
  test(`@smoke dashboard fits a ${width}px-wide phone with the curfew editor and a history day open`, async ({ page }) => {
    await openDashboard(page, width);

    await page.getByRole("button", { name: "Edit Curfew" }).click();
    await expect(page.locator("select.input-field")).toBeVisible();
    await page.locator(".history-summary-day").first().click();
    await expect(page.locator(".history-summary-detail")).toBeVisible();

    expect(await findOverflowingElements(page, width)).toEqual([]);
    await expectNoHorizontalScroll(page);
  });

  test(`dashboard fits a ${width}px-wide phone in manual curfew mode`, async ({ page }) => {
    await openDashboard(page, width);

    await page.getByRole("button", { name: "Edit Curfew" }).click();
    // Only switches the editor locally; nothing is saved without "Set Manual Times".
    await page.getByRole("button", { name: /Manual$/ }).click();
    await expect(page.locator('input[type="time"]').first()).toBeVisible();

    expect(await findOverflowingElements(page, width)).toEqual([]);
    await expectNoHorizontalScroll(page);
  });
}
