import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
test("rotate, pause, zoom and reset a product-specific preview", async ({
  page,
}) => {
  await page.goto("/products/chicago");
  await page.getByRole("button", { name: "3D preview" }).click();
  await expect(page.locator("canvas")).toBeVisible();
  await expect(page.getByLabel("Start 360° rotation")).toHaveCount(0);
  await page.goto("/products/studio");
  await page.getByRole("button", { name: "3D model" }).click();
  const canvas = page.locator("canvas");
  await expect(canvas).toBeVisible();
  await expect
    .poll(() =>
      canvas.evaluate((c: HTMLCanvasElement) => c.width / c.clientWidth),
    )
    .toBeGreaterThan(1.8);
  await page.getByLabel("Start 360° rotation").click();
  await expect(page.getByLabel("Pause rotation")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByLabel("Pause rotation").click();
  await page.getByLabel("Zoom in").click();
  await page.getByLabel("Reset camera").click();
  await page.getByRole("button", { name: "Photos" }).click();
  await expect(canvas).toHaveCount(0);
});
test("campaign, mobile sizing, catalogue, wishlist and guest checkout", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Air Jordan", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Next release").click();
  await expect(
    page.getByRole("heading", { name: "Air Max", exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(390);
  await page.goto("/shop");
  await page.getByLabel("Brand", { exact: true }).selectOption("Jordan");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.locator("article")).toHaveCount(2);
  await page.getByText("Air Jordan 1 Retro High OG", { exact: true }).click();
  await page
    .locator(".product")
    .getByRole("button", { name: "Add to wishlist" })
    .click();
  await expect(
    page.getByRole("button", { name: "Remove from wishlist" }),
  ).toBeVisible();
  await page.locator(".sizes button").filter({ hasText: /^8$/ }).click();
  await page.getByText("Add to bag").click();
  await page.getByRole("link", { name: "Checkout" }).click();
  for (const [name, value] of Object.entries({
    name: "Demo User",
    email: "demo@example.com",
    phone: "9999999999",
    address: "Test street",
    city: "Pune",
    pin: "411001",
  }))
    await page.locator("main input[name=" + name + "]").fill(value);
  await page.getByText("Place order").click();
  await expect(page.getByText("Order confirmed")).toBeVisible();
  await page.getByText("View orders").click();
  await expect(page.getByText(/Payment unpaid/)).toBeVisible();
  await page.goto("/wishlist");
  await expect(page.locator("article")).toHaveCount(1);
  expect(errors).toEqual([]);
});
test("reject unauthorised access, invalid stock, prices and signatures", async ({
  request,
}) => {
  const post = (action: string, data: object) =>
    request.post("/api/" + action, { data });
  expect((await post("admin-product", {})).status()).toBe(403);
  expect((await post("add", { id: "chicago", size: 9, qty: 1 })).status()).toBe(
    400,
  );
  expect(
    (await post("add", { id: "chicago", size: 6, qty: 1, price: 1 })).ok(),
  ).toBeTruthy();
  expect(
    (
      await post("checkout", {
        name: "Demo",
        email: "demo@example.com",
        phone: "9999999999",
        address: "Test street",
        city: "Pune",
        pin: "411001",
        method: "cod",
        total: 1,
      })
    ).status(),
  ).toBe(400);
  expect((await post("payments/webhook", {})).status()).toBe(401);
});
test("3D lettering, design persistence, customized checkout and account", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/products/studio?customize=1");
  await page.getByRole("button", { name: "On 3D model" }).click();
  await page.getByPlaceholder("Up to 10 characters").fill("STRIDE");
  await expect(page.locator("canvas")).toBeVisible();
  await page.getByText("Save design").click();
  await expect(
    page.getByText("Saved to your account on this device."),
  ).toBeVisible();
  await page.goto("/customize?design=0");
  await expect(page.getByPlaceholder("Up to 10 characters")).toHaveValue(
    "STRIDE",
  );
  await expect(
    page.getByRole("button", { name: "On 3D model" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.locator(".sizes button").first().click();
  await page.getByText("Add to bag").click();
  await expect(page.locator("dialog")).toContainText("Custom STRIDE");
  const r = await page.request.post("/api/checkout", {
    data: {
      name: "Demo",
      email: "demo@example.com",
      phone: "9999999999",
      address: "Test street",
      city: "Pune",
      pin: "411001",
      method: "cod",
      total: 7745,
    },
  });
  expect(r.ok()).toBeTruthy();
  await page.goto("/account/orders");
  await expect(page.locator("code")).toContainText("STRIDE");
  expect(errors).toEqual([]);
});
test("every product can be personalised on its photo", async ({ page }) => {
  await page.goto("/products/samba");
  await page.getByRole("button", { name: /Customise this pair/ }).click();
  await page.getByPlaceholder("Up to 10 characters").fill("TEJA");
  await expect(page.locator(".print svg")).toBeVisible();
  await page.locator(".sizes button:enabled").first().click();
  await page.getByText("Add to bag").click();
  await expect(page.locator("dialog")).toContainText("Custom TEJA");
  await page.goto("/customize");
  await expect(page).toHaveURL(/\/shop$/);
});
test("admin creates product, publishes campaign and approves GLB", async ({
  page,
  browser,
  baseURL,
}) => {
  const email = "manager@example.com";
  const created = await page.request.post("/api/register", {
    data: { name: "Manager", email, password: "test-only-12345" },
  });
  expect(created.ok()).toBeTruthy();
  execFileSync(process.execPath, ["scripts/admin.mjs", email], {
    env: { ...process.env, STRIDE_DATA: process.env.STRIDE_TEST_DATA },
  });
  const product = {
    name: "Test pair",
    id: "test",
    brand: "Stride",
    category: "Court",
    color: "White",
    description: "A test pair",
    price: 999,
    original: 0,
    fresh: true,
    published: true,
    image: "/force.webp",
    stock: Array(9).fill(1),
  };
  expect(
    (await page.request.post("/api/admin-product", { data: product })).ok(),
  ).toBeTruthy();
  expect(
    (
      await page.request.post("/api/admin-campaigns", {
        data: { slides: [{ id: "test", title: "Test pair", hue: 90 }] },
      })
    ).ok(),
  ).toBeTruthy();
  await page.goto("/");
  await expect(page.locator("h1")).toHaveText("TEST PAIR");
  // The big title follows the product; typing one overrides it.
  await page.goto("/admin/campaigns");
  await expect(page.getByLabel("Campaign title")).toHaveValue("Test pair");
  await page.getByLabel("Campaign title").fill("Drop day");
  await page.getByText("Use product name").click();
  await expect(page.getByLabel("Campaign title")).toHaveValue("Test pair");
  await page.goto("/admin/studio");
  await page.getByText("Use your own photos or model").click();
  await page.getByLabel("Product", { exact: true }).selectOption("test");
  await page.locator("input[type=file]").setInputFiles("public/studio.glb");
  const pending = page.waitForResponse((res) =>
    res.url().endsWith("/api/assets"),
  );
  const fetched = page.waitForResponse((res) =>
    res.url().includes("/api/assets/"),
  );
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  const result = await pending;
  expect(result.status()).toBe(200);
  // The new upload opens straight into its review preview.
  const id = (await fetched).url().split("/").pop();
  const dialog = page.getByRole("dialog", { name: "Test pair" });
  await expect(dialog).toContainText("private until you approve it");
  const guest = await browser.newContext({ baseURL });
  expect((await guest.request.get("/api/assets/" + id)).status()).toBe(404);
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(
    page.locator(".modelTile", { hasText: "Test pair" }),
  ).toContainText("3D ready");
  expect((await guest.request.get("/api/assets/" + id)).status()).toBe(200);
  await guest.close();
});
