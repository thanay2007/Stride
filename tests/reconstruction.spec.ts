import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
test("turntable upload to private reconstructed preview", async ({ page }) => {
  test.skip(
    !process.env.STRIDE_WORKER_TEST,
    "Requires the Python worker environment and synthetic dataset",
  );
  test.setTimeout(90000);
  const email = "studio@example.com",
    env = { ...process.env, STRIDE_DATA: process.env.STRIDE_TEST_DATA! };
  await page.request.post("/api/register", {
    data: { name: "Studio", email, password: "test-only-12345" },
  });
  execFileSync(process.execPath, ["scripts/admin.mjs", email], { env });
  await page.goto("/admin/studio");
  await page.getByLabel("Upload files").setInputFiles(
    readdirSync(".data/benchmark")
      .filter((f) => f.endsWith(".jpg"))
      .map((f) => join(".data/benchmark", f)),
  );
  await page.getByText("Submit asset").click();
  await expect(page.getByText(/Turntable · Queued/)).toBeVisible();
  execFileSync(
    process.env.STRIDE_WORKER_TEST!,
    [
      "-c",
      `from services.reconstruction.worker import process,Path,sqlite3,os
root=Path(os.environ["STRIDE_DATA"])
assert process(sqlite3.connect(root/"stride.db"),root)`,
    ],
    { env },
  );
  await page.reload();
  await page.getByText(/Turntable · Review/).click();
  await expect(page.locator("canvas")).toBeVisible();
  await page.waitForTimeout(1500);
  await page
    .locator(".preview")
    .screenshot({ path: "test-results/turntable.png" });
  await page.getByText("Reject", { exact: true }).click();
  await expect(page.getByText(/Turntable · Rejected/)).toBeVisible();
});
