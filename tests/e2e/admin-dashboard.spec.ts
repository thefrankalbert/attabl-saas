import { test, expect } from '@playwright/test';

/**
 * Admin dashboard responsive regression tests.
 * Runs against the 3 canonical viewports for ATTABL:
 *   - mobile          375x812  (iPhone SE)
 *   - tablet-land     1194x834 (iPad Pro 11" landscape - primary usage)
 *   - desktop         1440x900 (standard desktop)
 *
 * These tests require an authenticated owner or manager session (level L1: can read
 * orders and money), otherwise the KPI count and the orders list differ.
 * These tests require an authenticated session. They run in CI after
 * ALLOW_DEV_AUTH_BYPASS=true is set (see .env.example).
 *
 * What is checked (targets are data-testid attributes on the real elements):
 *   1. No horizontal overflow at any viewport
 *   2. The 4 KPI cards are rendered (dashboard-kpis)
 *   3. The revenue chart is rendered (dashboard-revenue-chart)
 *   4. The orders list is rendered (dashboard-orders)
 *   5. On mobile: the orders list stacks below the chart
 * The desktop arrangement of the blocks (orders next to the top dishes, chart next
 * to the category donut) depends on the member's rights, so it is not asserted.
 */

const ADMIN_URL = '/sites/blutable/admin';

const VIEWPORTS = [
  { name: 'mobile', width: 375, height: 812 },
  { name: 'tablet-land', width: 1194, height: 834 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

async function assertNoHorizontalOverflow(page: import('@playwright/test').Page) {
  const count = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    let n = 0;
    document.querySelectorAll('*').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.right > vw + 2) n++;
    });
    return n;
  });
  expect(count, 'Elements overflowing viewport horizontally').toBe(0);
}

for (const vp of VIEWPORTS) {
  test.describe(`Dashboard @ ${vp.name} (${vp.width}x${vp.height})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(ADMIN_URL, { waitUntil: 'domcontentloaded' });
      // Wait for the dashboard content to hydrate
      await page.waitForSelector('[data-testid="dashboard-kpis"]', { timeout: 10000 });
    });

    test('no horizontal overflow', async ({ page }) => {
      await assertNoHorizontalOverflow(page);
    });

    test('4 KPI cards render', async ({ page }) => {
      const kpis = page.getByTestId('dashboard-kpis');
      await expect(kpis).toBeVisible();
      await expect(kpis.locator('> *')).toHaveCount(4);
    });

    test('revenue chart is visible', async ({ page }) => {
      const chart = page.getByTestId('dashboard-revenue-chart');
      await expect(chart).toBeVisible();
      await expect(chart.locator('svg').first()).toBeVisible();
    });

    test('orders list is visible', async ({ page }) => {
      await expect(page.getByTestId('dashboard-orders')).toBeVisible();
    });

    if (vp.name === 'mobile') {
      test('single-column stacked layout', async ({ page }) => {
        const chartBox = await page.getByTestId('dashboard-revenue-chart').boundingBox();
        const ordersBox = await page.getByTestId('dashboard-orders').boundingBox();

        expect(chartBox).not.toBeNull();
        expect(ordersBox).not.toBeNull();

        if (chartBox && ordersBox) {
          // In single-col: the orders list is BELOW the chart.
          expect(ordersBox.y).toBeGreaterThan(chartBox.y + chartBox.height);
        }
      });
    }
  });
}
