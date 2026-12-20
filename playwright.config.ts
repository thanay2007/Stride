import { defineConfig } from "@playwright/test";
import { randomUUID } from "node:crypto";
const baseURL = "http://127.0.0.1:3217";
process.env.STRIDE_TEST_DATA ||= ".data/tests/" + randomUUID();
export default defineConfig({
  testDir: "tests",
  workers: 1,
  timeout: 45000,
  use: {
    baseURL,
    channel: process.env.CI ? undefined : "chrome",
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3217",
    url: baseURL,
    env: { STRIDE_DATA: process.env.STRIDE_TEST_DATA },
    timeout: 60000,
  },
});
