import path from "node:path";
import { test, expect } from "@playwright/test";

const SAMPLE_VIDEO = path.join(__dirname, "fixtures", "sample.mp4");

test.describe("QuickCut Editor E2E", () => {
  test("serves COOP/COEP headers and self-hosted FFmpeg WASM assets", async ({
    page,
    request,
  }) => {
    await page.goto("/");

    const isolated = await page.evaluate(() => window.crossOriginIsolated);
    expect(isolated).toBe(true);

    const coreRes = await request.get("/ffmpeg/core/ffmpeg-core.js");
    expect(coreRes.status()).toBe(200);
    expect(coreRes.headers()["cross-origin-resource-policy"]).toBe(
      "same-origin"
    );

    const mtRes = await request.get("/ffmpeg/core-mt/ffmpeg-core.worker.js");
    expect(mtRes.status()).toBe(200);
  });

  test("uploads video, cuts, undoes/redoes (Ctrl+Z / Ctrl+Y), adds caption, auto-saves draft, and exports via ffmpeg.wasm", async ({
    page,
  }) => {
    await page.goto("/");

    // 1. Upload sample MP4
    const fileInput = page.locator("#file-input");
    await fileInput.setInputFiles(SAMPLE_VIDEO);

    // Wait for video metadata & timeline toolbar to render
    await expect(page.getByRole("button", { name: "Cut", exact: true })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText("sample.mp4")).toBeVisible();

    // 2. Apply a precision cut at 1.000s
    const startInput = page.locator(
      'input[title="Start or Cut time (MM:SS.mmm or seconds)"]'
    );
    await startInput.fill("1.0");
    await page.getByRole("button", { name: "Apply" }).click();

    // Expect 2 segments & Seg 1 / Seg 2 buttons to appear
    await expect(page.getByRole("button", { name: /Seg 1:/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Seg 2:/ })).toBeVisible();

    // 3. Test Undo (Ctrl+Z) and Redo (Ctrl+Y)
    // Click neutral header text so focus leaves the input field
    await page.getByText("QuickCut").click();
    await page.keyboard.press("Control+z");
    await expect(page.getByRole("button", { name: /Seg 1:/ })).toHaveCount(0);

    await page.keyboard.press("Control+y");
    await expect(page.getByRole("button", { name: /Seg 1:/ })).toBeVisible();

    // 4. Add a caption in the Effects tab
    await page.getByRole("button", { name: "Effects" }).click();
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const captionInput = page.locator('input[placeholder="Caption text..."]');
    await expect(captionInput).toBeVisible();
    await captionInput.fill("Hello E2E");

    // Verify caption bar renders on the timeline
    await expect(page.getByText("Hello E2E").first()).toBeVisible();

    // 5. Wait for debounced IndexedDB auto-save (600ms) and reload to test Restore Draft
    await page.waitForTimeout(1000);
    await page.reload();

    await expect(page.getByText(/Unsaved draft found:/)).toBeVisible({
      timeout: 10_000,
    });
    await page.getByRole("button", { name: "Restore Draft" }).click();

    // Restored project should still have the video, cut segments, and caption
    await expect(page.getByRole("button", { name: /Seg 1:/ })).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByText("Hello E2E").first()).toBeVisible();

    // 6. Export trimmed video with real ffmpeg.wasm and verify download
    const downloadPromise = page.waitForEvent("download", { timeout: 90_000 });
    await page.getByRole("button", { name: "Export" }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/\.mp4$/);
    const downloadedPath = await download.path();
    expect(downloadedPath).toBeTruthy();
  });
});
