import { expect, test } from "@playwright/test";
import { installOrganizationApi } from "./fixtures/apiMocks";
import { selectEventEditorSection } from "./support/eventEditor";

for (const theme of ["light", "dark"] as const) {
  test(`event section draft markers remain distinct from selection in ${theme} theme`, async ({
    page,
  }, testInfo) => {
    const api = await installOrganizationApi(page, { role: "administrator", strict: true });
    await page.addInitScript((value) => {
      window.localStorage.setItem(`choir-theme:${window.location.hostname}`, value);
    }, theme);
    await page.goto("/admin/events");
    await page.getByRole("button", { name: "Edit", exact: true }).first().click();
    const dialog = page.getByRole("dialog", { name: "Edit event", exact: true });
    const title = dialog.getByRole("textbox", { name: /Title/ });
    const original = await title.inputValue();
    await title.fill(`${original} edited`);
    await selectEventEditorSection(dialog, "schedule");
    if (testInfo.project.name.includes("mobile")) {
      await expect(
        dialog.locator('#event-editor-section-select option[value="basics"]'),
      ).toContainText("Unsaved changes");
      await expect(
        dialog.locator('#event-editor-section-select option[value="schedule"]'),
      ).not.toContainText("Unsaved changes");
    } else {
      await expect(dialog.getByRole("tab", { name: /Basics/ })).toHaveAccessibleDescription(
        "Unsaved",
      );
      await expect(dialog.getByRole("tab", { name: /Schedule & venue/ })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(dialog.getByRole("tab", { name: /Schedule & venue/ })).not.toHaveAttribute(
        "aria-describedby",
      );
    }
    await page.screenshot({ path: testInfo.outputPath(`event-unsaved-sections-${theme}.png`) });
    await selectEventEditorSection(dialog, "basics");
    await title.fill(original);
    await expect(dialog.getByText("Unsaved", { exact: true })).toHaveCount(0);
    await selectEventEditorSection(dialog, "public");
    await dialog.locator("#events-page-graphic").setInputFiles({
      name: "poster.png",
      mimeType: "image/png",
      buffer: Buffer.from("graphic fixture"),
    });
    await expect(
      dialog.locator('#event-editor-section-select option[value="public"]'),
    ).toContainText("Unsaved changes");
    await dialog.getByRole("button", { name: "Remove selected image", exact: true }).click();
    await expect(
      dialog.locator('#event-editor-section-select option[value="public"]'),
    ).not.toContainText("Unsaved changes");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    api.assertNoUnexpectedRequests();
  });
}

test("pastes a graphic only at its picker and preserves file validation", async ({ page }) => {
  const api = await installOrganizationApi(page, { role: "administrator", strict: true });
  await page.goto("/admin/events");
  await page.getByRole("button", { name: "Edit", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Edit event", exact: true });
  await selectEventEditorSection(dialog, "public");
  const paste = dialog.getByRole("button", { name: "Paste image" });
  const input = dialog.locator("#events-page-graphic");
  const details = dialog.locator("#events-page-public-details");
  const allowed = await details.evaluate((element) => {
    const data = new DataTransfer();
    data.setData("text/plain", "Rehearsal");
    data.items.add(new File(["image"], "unrelated.png", { type: "image/png" }));
    return element.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  });
  expect(allowed).toBe(true);
  await expect(dialog.getByText("unrelated.png")).toHaveCount(0);
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, "read", {
      configurable: true,
      value: () => Promise.reject(new DOMException("Blocked", "NotAllowedError")),
    });
  });
  await paste.click();
  await expect(dialog.getByRole("alert")).toContainText("Ctrl+V");
  await expect(paste).toBeFocused();
  await paste.evaluate((element) => {
    const data = new DataTransfer();
    data.items.add(new File(["image"], "poster.gif", { type: "image/gif" }));
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
  });
  await expect(dialog.getByRole("alert")).toContainText("Copy a supported image");
  await input.evaluate((element) => {
    const data = new DataTransfer();
    data.items.add(
      new File([new Uint8Array(5 * 1024 * 1024 + 1)], "large.png", { type: "image/png" }),
    );
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
  });
  await expect(dialog.getByRole("alert")).toContainText("must not exceed");
  await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    const png = new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Missing clipboard fixture"));
      });
    });
    Object.defineProperty(navigator.clipboard, "read", {
      value: () => Promise.resolve([new ClipboardItem({ "image/png": png })]),
    });
  });
  await paste.click();
  await expect(dialog.getByText("clipboard.png")).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Remove selected image" }).click();
  await expect(dialog.getByText("clipboard.png")).toHaveCount(0);
  api.assertNoUnexpectedRequests();
});
