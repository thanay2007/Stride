import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { baseDesign } from "../lib/model";

test("instant shoe preview, approval, stickers, discount and order snapshot", async ({
  page,
  baseURL,
  browser,
}) => {
  const email = "review@example.com";
  const post = (action: string, data: object) =>
    page.request.post("/api/" + action, { data });
  expect(
    (
      await post("register", {
        name: "Review",
        email,
        password: "phototest123",
      })
    ).ok(),
  ).toBeTruthy();
  execFileSync(process.execPath, ["scripts/admin.mjs", email], {
    env: { ...process.env, STRIDE_DATA: process.env.STRIDE_TEST_DATA },
  });
  const id = "preview-pair";
  expect(
    (
      await post("admin-product", {
        id,
        name: "Preview pair",
        brand: "Example",
        category: "Court",
        color: "Black",
        price: 1000,
        original: 0,
        image: "/chicago.webp",
        description: "Side profile",
        fresh: false,
        published: true,
        stock: Array(9).fill(2),
      })
    ).ok(),
  ).toBeTruthy();
  const upload = await page.request.post("/api/assets", {
    headers: { Origin: baseURL! },
    multipart: {
      product: id,
      files: {
        name: "side.webp",
        mimeType: "image/webp",
        buffer: await readFile("public/chicago.webp"),
      },
    },
  });
  expect(upload.ok(), await upload.text()).toBeTruthy();
  const asset = (await upload.json()).id;
  const version = "/api/assets/" + asset;
  const guest = await browser.newContext({ baseURL });
  expect((await guest.request.get(version)).status()).toBe(404);
  const bytes = await (await page.request.get(version)).body();
  expect(bytes.subarray(0, 4).toString()).toBe("glTF");
  expect(
    (await post("admin-asset", { id: asset, approve: true })).ok(),
  ).toBeTruthy();
  expect(
    (
      await post("admin-region", {
        id,
        version,
        region: {
          mesh: "Profile",
          point: [-0.68, -0.2, 0.29],
          normal: [0, 0, 1],
          width: 0.34,
        },
      })
    ).ok(),
  ).toBeTruthy();
  expect(
    (await post("admin-sale", { ids: [id], percent: 25 })).ok(),
  ).toBeTruthy();
  expect(
    (
      await post("admin-coupon", {
        code: "TEST10",
        percent: 10,
        minimum: 1200,
        active: true,
      })
    ).ok(),
  ).toBeTruthy();
  expect((await guest.request.get(version)).status()).toBe(200);
  await guest.close();
  await page.goto("/customize/" + id);
  await page.getByPlaceholder("Up to 10 characters").fill("KAI");
  await page.getByRole("button", { name: "Bolt", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Bolt", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByText("Save design").click();
  await expect(page.getByText(/Saved to your account/)).toBeVisible();
  await page.goto("/customize?design=0");
  await expect(
    page.getByRole("button", { name: "Bolt", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.locator(".sizes button").first().click();
  await page.getByText("Add to bag").click();
  await expect(page.locator("dialog")).toContainText("KAI + Bolt");
  const order = await post("checkout", {
    email,
    name: "Review",
    phone: "9999999999",
    address: "Test",
    city: "Pune",
    pin: "411001",
    coupon: "TEST10",
    method: "cod",
    express: true,
    total: 1549,
  });
  expect(order.ok(), await order.text()).toBeTruthy();
  await page.goto("/account/orders/" + (await order.json()).id);
  await expect(page.locator("code")).toContainText("Bolt");
  expect(
    (await post("admin-sale", { ids: [id], percent: 0 })).ok(),
  ).toBeTruthy();
  expect(
    (await post("save", { ...baseDesign, sticker: "Unknown" })).status(),
  ).toBe(400);
  expect(
    (
      await post("add", {
        id,
        qty: 1,
        size: 6,
        design: { ...baseDesign, product: id, version: "wrong" },
      })
    ).status(),
  ).toBe(400);
});
