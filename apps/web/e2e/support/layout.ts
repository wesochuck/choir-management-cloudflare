import type { Page } from "@playwright/test";

// Wait for responsive media queries, resize observers and the next paint before
// sampling dimensions. Fonts must be ready for meaningful text measurements.
export async function waitForLayout(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          resolve();
        }),
      );
    });
  });
}
