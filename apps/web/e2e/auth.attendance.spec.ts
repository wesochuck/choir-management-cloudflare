import { expect, test, type Page } from "@playwright/test";
import { installOrganizationApi } from "./fixtures/apiMocks";
import { buildAttendanceRow, buildOrganizationEvent } from "./fixtures/builders";

test("keeps the attendance heading close to its manager and removes the explainer paragraph", async ({
  page,
}) => {
  const api = await installOrganizationApi(page, { role: "administrator", strict: true });

  await page.goto("/admin/attendance");
  const attendancePage = page.getByRole("main");
  await expect(attendancePage.getByRole("heading", { name: "Attendance" })).toBeVisible();

  // 1. Explainer paragraph is absent entirely
  await expect(page.getByText(/Tap a name to cycle/i)).not.toBeVisible();
  await expect(page.getByText(/Changes save immediately/i)).not.toBeVisible();

  // 2. No empty paragraph or leftover subtitle element in page heading
  await expect(attendancePage.locator(".page-heading p")).toHaveCount(0);

  // 3. Page heading and attendance manager remain closely spaced (<= 16px)
  const [headingBox, managerBox] = await Promise.all([
    attendancePage.locator(".page-heading").boundingBox(),
    attendancePage.locator(".attendance-manager").boundingBox(),
  ]);
  expect(headingBox).not.toBeNull();
  expect(managerBox).not.toBeNull();
  if (headingBox && managerBox) {
    expect(managerBox.y - (headingBox.y + headingBox.height)).toBeLessThanOrEqual(16);
  }
  api.assertNoUnexpectedRequests();
});

async function expectCompactDesktopControls(page: Page) {
  const sync = await page.locator(".attendance-manager__sync").boundingBox();
  const toolbar = await page.locator(".attendance-manager__toolbar").boundingBox();
  const roster = await page.locator(".attendance-list").boundingBox();
  const cash = await page.getByRole("button", { name: "Record cash dues" }).boundingBox();
  if (!sync || !toolbar || !roster || !cash) throw new Error("Missing attendance controls");
  expect(Math.abs(sync.y + sync.height / 2 - (cash.y + cash.height / 2))).toBeLessThan(3);
  expect(roster.y - toolbar.y - toolbar.height).toBeLessThanOrEqual(16);
}

test("keeps the list compact before check-in and does not obscure rows across undo bar states", async ({
  page,
}, testInfo) => {
  const api = await installOrganizationApi(page, { role: "administrator", strict: true });

  await page.goto("/admin/attendance");
  const attendancePage = page.getByRole("main");
  await expect(attendancePage.getByRole("heading", { name: "Attendance" })).toBeVisible();

  // Switch to All filter so performer remains visible when status changes
  await page.getByRole("button", { name: /^All/ }).click();

  const firstRow = page.locator(".attendance-row").first();
  await expect(firstRow).toBeVisible();

  await expect(page.locator(".attendance-progress")).toHaveCount(0);

  const undoSlot = page.locator(".attendance-undo-slot");
  const isMobile = testInfo.project.name === "mobile-chromium";
  if (isMobile) {
    await expect(undoSlot).not.toBeVisible();
  } else {
    await expect(undoSlot).toBeVisible();
    const slotBox = await undoSlot.boundingBox();
    expect(slotBox).toBeDefined();
    expect(slotBox?.height).toBeCloseTo(48, 1);
    await expectCompactDesktopControls(page);
    await page.setViewportSize({ width: 1617, height: 1054 });
    await expectCompactDesktopControls(page);
  }

  // Measure relative distance from sticky controls to first row
  const getRowOffsetFromHeader = async () =>
    firstRow.evaluate((el) => {
      const header = document.querySelector(".attendance-manager__sticky-header");
      return el.getBoundingClientRect().top - (header?.getBoundingClientRect().bottom ?? 0);
    });

  const initialOffset = await getRowOffsetFromHeader();
  const initialTop = (await firstRow.boundingBox())?.y;

  // Tap row to change status
  const toggleButton = firstRow.locator(".attendance-row__toggle");
  await toggleButton.click();

  const undoButton = undoSlot.getByRole("button", { name: /^Undo/ });
  await expect(undoButton).toBeVisible();

  // Desktop reuses the sync row so the roster does not shift.
  if (!isMobile) expect((await firstRow.boundingBox())?.y).toBe(initialTop);
  const activeOffset = await getRowOffsetFromHeader();
  expect(activeOffset).toBeCloseTo(initialOffset, 1);

  // 2. Verify Undo does not obscure the row
  const [activeSlotBox, activeRowBox] = await Promise.all([
    undoSlot.boundingBox(),
    firstRow.boundingBox(),
  ]);
  expect(activeSlotBox).toBeDefined();
  expect(activeRowBox).toBeDefined();
  if (activeSlotBox && activeRowBox) {
    expect(activeSlotBox.y + activeSlotBox.height).toBeLessThanOrEqual(activeRowBox.y + 1);
  }
  if (isMobile && activeSlotBox) {
    const stickyHeaderBox = await page.locator(".attendance-manager__sticky-header").boundingBox();
    expect(stickyHeaderBox).not.toBeNull();
    expect(activeSlotBox.y + activeSlotBox.height).toBeCloseTo(
      (stickyHeaderBox?.y ?? 0) + (stickyHeaderBox?.height ?? 0),
      1,
    );
  }

  // 3. Verify no horizontal overflow in undo bar or page
  const slotOverflows = await undoSlot.evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(slotOverflows).toBe(false);

  const pageOverflows = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(pageOverflows).toBe(false);

  // 4. Click Undo and verify restoration
  await undoButton.click();
  await expect(undoSlot).toHaveClass(/attendance-undo-slot--empty/);

  // The gap between controls and roster stays consistent after undo.
  const restoredOffset = await getRowOffsetFromHeader();
  expect(restoredOffset).toBeCloseTo(initialOffset, 1);

  api.assertNoUnexpectedRequests();
});

test("allows undoing a performer who disappeared from the default Unmarked filter", async ({
  page,
}) => {
  const api = await installOrganizationApi(page, { role: "administrator", strict: true });

  await page.goto("/admin/attendance");
  const attendancePage = page.getByRole("main");
  await expect(attendancePage.getByRole("heading", { name: "Attendance" })).toBeVisible();

  // Default filter is Pending (Unmarked)
  const firstRow = page.locator(".attendance-row").first();
  await expect(firstRow).toBeVisible();

  // Mark the performer
  await firstRow.locator(".attendance-row__toggle").click();

  // Performer disappears from Unmarked list
  await expect(page.getByText(/No (performers|singers) match this filter\./i)).toBeVisible();

  // Undo bar remains visible at top
  const undoSlot = page.locator(".attendance-undo-slot");
  const undoButton = undoSlot.getByRole("button", { name: /^Undo/ });
  await expect(undoButton).toBeVisible();

  // Clicking Undo restores the performer back to the Unmarked list
  await undoButton.click();
  await expect(firstRow).toBeVisible();
  await expect(undoButton).not.toBeVisible();

  api.assertNoUnexpectedRequests();
});

test("keeps a long selected event to one truncated line at 320, 375, 390, 430, and 1280 px without horizontal overflow", async ({
  page,
}, testInfo) => {
  const api = await installOrganizationApi(page, { role: "administrator", strict: true });

  const longEventTitle =
    "2026 Christmas & New Year Holiday Masterworks Mega Gala Concert Rehearsal with Combined Symphony and Special Guest Soloists";
  const longLocation = "Sanctuary Main Hall, North Campus Education Wing Room 101, Building B";
  const now = Date.now();
  const longEvent = buildOrganizationEvent({
    id: "11111111-1111-4111-8111-111111111101",
    location: longLocation,
    startsAt: new Date(now + 2 * 24 * 60 * 60 * 1000).toISOString(),
    title: longEventTitle,
    venueId: null,
  });
  const secondLongEvent = buildOrganizationEvent({
    id: "11111111-1111-4111-8111-111111111102",
    location: longLocation,
    startsAt: new Date(now + 3 * 24 * 60 * 60 * 1000).toISOString(),
    title:
      "2026 Christmas & New Year Holiday Masterworks Mega Gala Concert Rehearsal - Evening Dress Call",
    venueId: null,
  });
  api.events.set([longEvent, secondLongEvent]);

  await page.goto("/admin/attendance");
  const attendancePage = page.getByRole("main");
  await expect(attendancePage.getByRole("heading", { name: "Attendance" })).toBeVisible();

  const select = attendancePage.locator(".attendance-manager__event-select");
  await expect(select).toBeVisible();

  // Test across all required mobile & desktop breakpoints
  const widths = [320, 375, 390, 430, 1280];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });

    const selectBox = await select.boundingBox();
    expect(selectBox).not.toBeNull();
    // Native control height remains one line (<= 56px; standard select min-height is 3.25rem = 52px)
    expect(selectBox?.height).toBeLessThanOrEqual(56);

    // CSS properties strictly enforce single line truncation
    const styles = await select.evaluate((el) => {
      const computed = window.getComputedStyle(el);
      return {
        textOverflow: computed.textOverflow,
        whiteSpace: computed.whiteSpace,
      };
    });
    expect(styles.textOverflow).toBe("ellipsis");

    // No horizontal page overflow
    const hasHorizontalPageOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(hasHorizontalPageOverflow).toBe(false);

    // Select does not overflow its container
    const selectContainer = attendancePage.locator(".attendance-manager__event-field");
    const [selectWidth, containerWidth] = await Promise.all([
      select.evaluate((el) => el.getBoundingClientRect().width),
      selectContainer.evaluate((el) => el.getBoundingClientRect().width),
    ]);
    expect(selectWidth).toBeLessThanOrEqual(containerWidth + 1);
  }

  // Verify full event text is accessible in title attribute and option titles
  const selectTitle = await select.getAttribute("title");
  expect(selectTitle).toContain(longEventTitle);
  expect(selectTitle).toContain(longLocation);

  const options = select.locator("option");
  await expect(options).toHaveCount(2);
  const firstOptionTitle = await options.nth(0).getAttribute("title");
  const secondOptionTitle = await options.nth(1).getAttribute("title");
  expect(firstOptionTitle).toContain(longEventTitle);
  expect(secondOptionTitle).toContain("Evening Dress Call");

  // Verify event switching works
  await select.selectOption(secondLongEvent.id);
  await expect(select).toHaveValue(secondLongEvent.id);
  const updatedTitle = await select.getAttribute("title");
  expect(updatedTitle).toContain("Evening Dress Call");

  // Capture screenshots at 1280px (desktop) and 390px (mobile) in light and dark mode for visual evidence
  if (testInfo.project.name === "chromium") {
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const theme of ["light", "dark"] as const) {
      await page.evaluate((t) => {
        document.documentElement.setAttribute("data-theme", t);
        document.querySelector(".signed-in-shell")?.setAttribute("data-theme", t);
      }, theme);
      await page.screenshot({
        path: testInfo.outputPath(`attendance-desktop-${theme}.png`),
        fullPage: false,
      });
    }
  }

  await page.setViewportSize({ width: 390, height: 844 });
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((t) => {
      document.documentElement.setAttribute("data-theme", t);
      document.querySelector(".signed-in-shell")?.setAttribute("data-theme", t);
    }, theme);
    await page.screenshot({
      path: testInfo.outputPath(`attendance-mobile-${theme}.png`),
      fullPage: false,
    });
  }

  api.assertNoUnexpectedRequests();
});

for (const theme of ["light", "dark"] as const) {
  test(`compact mobile attendance keeps two sticky control rows in ${theme}`, async ({
    page,
  }, info) => {
    const api = await installOrganizationApi(page, { role: "administrator", strict: true });
    api.attendanceRows.set(
      new Map(
        Array.from({ length: 30 }, (_, index) => {
          const row = buildAttendanceRow({
            profileId: `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
            displayName: `Singer ${String(index + 1).padStart(2, "0")}`,
          });
          return [row.profileId, row];
        }),
      ),
    );
    await page.addInitScript((mode) => {
      localStorage.setItem(`choir-theme:${location.hostname}`, mode);
    }, theme);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/attendance");
    const header = page.locator(".attendance-manager__sticky-header");
    const event = page.getByLabel("Event", { exact: true });
    const search = page.getByRole("searchbox");
    const filters = page.getByRole("group", { name: "Attendance filter" });
    const bulk = page.getByRole("button", { name: "Mark remaining attendance", exact: true });
    await expect(page.locator(".attendance-row")).toHaveCount(30);
    for (const width of [320, 375, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      const managerBox = await page.locator(".attendance-manager").boundingBox();
      expect(managerBox?.x).toBe(0);
      expect(managerBox?.width).toBe(width);
      const geometry = await header.evaluate((node) => ({
        height: node.getBoundingClientRect().height,
        overflow: document.documentElement.scrollWidth > innerWidth,
      }));
      expect(geometry.height).toBeLessThanOrEqual(132);
      expect(geometry.overflow).toBe(false);
      const [eventBox, bulkBox, searchBox, filterBox] = await Promise.all([
        event.boundingBox(),
        bulk.boundingBox(),
        search.boundingBox(),
        filters.boundingBox(),
      ]);
      expect(eventBox?.y).toBe(bulkBox?.y);
      expect(searchBox?.y).toBe(filterBox?.y);
      expect(bulkBox?.height).toBeGreaterThanOrEqual(44);
      expect(searchBox?.width).toBeGreaterThanOrEqual(100);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await search.fill("Singer 01");
    await expect(page.locator(".attendance-row")).toHaveCount(1);
    await page.locator(".attendance-row__toggle").click();
    await expect(page.locator(".attendance-row")).toHaveCount(0);
    await search.clear();
    await expect(page.locator(".attendance-row")).toHaveCount(29);
    const undoSlot = header.locator(".attendance-undo-slot");
    await expect(undoSlot).toBeVisible();
    await page.evaluate(() => {
      window.scrollTo(0, 500);
    });
    await expect.poll(async () => (await header.boundingBox())?.y).toBe(0);
    await expect(undoSlot.getByRole("button", { name: /^Undo/ })).toBeInViewport();
    await undoSlot.getByRole("button", { name: /^Undo/ }).click();
    await expect(undoSlot).toHaveClass(/attendance-undo-slot--empty/);
    await expect(page.locator(".attendance-row")).toHaveCount(30);
    await bulk.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.screenshot({ path: info.outputPath(`compact-attendance-${theme}.png`) });
    await page.evaluate(() => {
      window.scrollTo(0, 500);
    });
    await expect.poll(async () => (await header.boundingBox())?.y).toBe(0);
    await expect(event).toBeInViewport();
    await expect(search).toBeInViewport();
    await page.screenshot({ path: info.outputPath(`sticky-attendance-${theme}.png`) });
    api.assertNoUnexpectedRequests();
  });
}

test("marks a performer absent directly from Unmarked via reveal handle and bulk marks remaining absent", async ({
  page,
}) => {
  const api = await installOrganizationApi(page, { role: "administrator", strict: true });
  api.attendanceRows.set(
    new Map([
      [
        "10000000-0000-4000-8000-000000000001",
        buildAttendanceRow({
          attendance: "Pending",
          displayName: "Elena Vance",
          profileId: "10000000-0000-4000-8000-000000000001",
          voicePart: "Soprano",
        }),
      ],
      [
        "10000000-0000-4000-8000-000000000002",
        buildAttendanceRow({
          attendance: "Pending",
          displayName: "Noah Alvarez",
          profileId: "10000000-0000-4000-8000-000000000002",
          voicePart: "Bass",
        }),
      ],
    ]),
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/attendance");

  // Reveal Elena's Absent action via the accessible handle and confirm
  await page.getByRole("button", { name: "Reveal absent option for Elena Vance" }).click();
  await page.getByRole("button", { name: "Mark Elena Vance absent" }).click();

  await expect(page.locator(".attendance-row")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^Undo/ })).toBeVisible();

  // Undo restores Elena to Unmarked
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect(page.locator(".attendance-row")).toHaveCount(2);

  // Check Elena in as Present, leaving only Noah unmarked
  await page.getByRole("button", { name: /Elena Vance: Tap to check in/ }).click();
  await expect(page.locator(".attendance-row")).toHaveCount(1);

  // Bulk mark remaining unmarked performers absent (only Noah, leaving Elena Present)
  await page.getByRole("button", { name: "Mark remaining attendance", exact: true }).click();
  await page.getByRole("button", { name: "Mark remaining absent", exact: true }).click();

  await expect(page.locator(".attendance-row")).toHaveCount(0);
  await page.getByRole("button", { name: /^Present 1/ }).click();
  await expect(page.locator(".attendance-row")).toHaveCount(1);
  await page.getByRole("button", { name: /^Absent 1/ }).click();
  await expect(page.locator(".attendance-row")).toHaveCount(1);

  api.assertNoUnexpectedRequests();
});
