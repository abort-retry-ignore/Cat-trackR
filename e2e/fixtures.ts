import { test as base, expect } from "@playwright/test";
import { withTestkit } from "./testkit/fixtures";

/**
 * All specs should import `test`/`expect` from this file, not from
 * `@playwright/test`, so the shared fixtures are available.
 *
 * Fixtures: pageErrors, consoleErrors, cleanup, runId, attachJson.
 * Options: failOnPageErrors, failOnConsoleErrors, ignorePageErrors,
 *          ignoreConsoleErrors.
 */
export const test = withTestkit(base);
export { expect };

// Stricter defaults, if the app is clean enough:
// test.use({ failOnConsoleErrors: true });
