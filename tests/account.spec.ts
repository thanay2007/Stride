import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

test("account recovery, saved address checkout, and order ownership", async ({
  page,
  browser,
  baseURL,
}) => {
  const email = "account@example.com";
  const password = "test-account-1234";
  expect(
    (
      await page.request.post("/api/register", {
        data: { name: "Casey", email, password },
      })
    ).ok(),
  ).toBeTruthy();
  await page.goto("/account/addresses");
  for (const [name, value] of Object.entries({
    name: "Casey",
    phone: "9999999999",
    address: "11 Test Street",
    city: "Pune",
    pin: "411001",
  })) {
    await page.locator("main input[name=" + name + "]").fill(value);
  }
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page.getByText(/11 Test Street, Pune/)).toBeVisible();
  expect(
    (
      await page.request.post("/api/add", {
        data: { id: "chicago", size: 5, qty: 1 },
      })
    ).ok(),
  ).toBeTruthy();
  await page.goto("/checkout");
  await expect(page.locator("input[name=address]")).toHaveValue(
    "11 Test Street",
  );
  await page.getByRole("button", { name: /Place order/ }).click();
  await page.getByRole("link", { name: "View orders" }).click();
  await page.getByRole("link", { name: "Order details" }).click();
  await expect(
    page.getByRole("heading", { name: "Order details" }),
  ).toBeVisible();
  const guest = await browser.newContext({ baseURL });
  expect((await guest.request.get(page.url())).status()).toBe(404);
  await guest.close();
  await page.getByRole("button", { name: "Cancel order", exact: true }).click();
  await page.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(page.getByText(/Cancelled/)).toBeVisible();

  await page.goto("/forgot-password");
  await page.getByLabel("Account email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText(/a link has been sent/)).toBeVisible();
  const outbox = join(process.env.STRIDE_TEST_DATA!, "outbox");
  let resetURL = "";
  await expect
    .poll(async () => {
      for (const filename of await readdir(outbox).catch(() => [])) {
        const message = await readFile(join(outbox, filename), "utf8");
        if (!message.includes("To: " + email)) continue;
        resetURL =
          message.match(
            /http:\/\/127\.0\.0\.1:\d+\/reset-password#[a-f0-9]{64}/,
          )?.[0] || resetURL;
      }
      return Boolean(resetURL);
    })
    .toBe(true);
  await page.goto(resetURL);
  await page.getByLabel("New password").fill("changed-account-1234");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText(/Your password has changed/)).toBeVisible();
  expect(
    (
      await page.request.post("/api/login", { data: { email, password } })
    ).status(),
  ).toBe(401);
  expect(
    (
      await page.request.post("/api/login", {
        data: { email, password: "changed-account-1234" },
      })
    ).ok(),
  ).toBeTruthy();
});

test("admin photos stay private until published and draft campaigns stay off the home page", async ({
  page,
  browser,
  baseURL,
}) => {
  const email = "photos@example.com";
  await page.request.post("/api/register", {
    data: { name: "Manager", email, password: "photos-account-1234" },
  });
  execFileSync(process.execPath, ["scripts/admin.mjs", email], {
    env: { ...process.env, STRIDE_DATA: process.env.STRIDE_TEST_DATA },
  });
  const response = await page.request.post("/api/photos", {
    headers: { Origin: baseURL!, "Content-Type": "image/webp" },
    data: await readFile("public/chicago.webp"),
  });
  expect(response.ok()).toBeTruthy();
  const { src } = await response.json();
  const guest = await browser.newContext({ baseURL });
  expect((await guest.request.get(src)).status()).toBe(404);
  const product = {
    id: "photo-pair",
    name: "Photo pair",
    brand: "Stride",
    category: "Court",
    color: "Red",
    description: "A pair with two photos.",
    price: 999,
    original: 0,
    fresh: false,
    published: true,
    image: src,
    gallery: ["/chicago.webp"],
    stock: Array(9).fill(1),
  };
  expect(
    (await page.request.post("/api/admin-product", { data: product })).ok(),
  ).toBeTruthy();
  expect((await guest.request.get(src)).status()).toBe(200);
  await guest.close();
  await page.goto("/products/photo-pair");
  await page.getByRole("button", { name: "Product photo 2" }).click();
  await expect(page.locator(".gallery img")).toHaveAttribute(
    "src",
    "/chicago.webp",
  );
  const slides = [
    { id: "photo-pair", title: "Draft release", hue: 180, custom: true },
  ];
  expect(
    (
      await page.request.post("/api/admin-campaigns", {
        data: { slides, draft: true },
      })
    ).ok(),
  ).toBeTruthy();
  await page.goto("/admin/campaigns");
  await expect(page.getByLabel("Campaign title")).toHaveValue("Draft release");
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Draft release" }),
  ).toHaveCount(0);
});
