import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const windows = process.platform === "win32";
const smoke = process.argv.includes("--check");
const python = resolve(
  windows ? ".venv/Scripts/python.exe" : ".venv/bin/python",
);
const requirements = "services/reconstruction/requirements.txt";
const next = "node_modules/next/dist/bin/next";
const children = new Set();
let stopping = false;

function command(bin, args) {
  const child = spawnSync(bin, args, { stdio: "inherit", windowsHide: true });
  if (child.error || child.status !== 0)
    throw new Error(
      "Failed to run " +
        bin +
        " " +
        args.join(" ") +
        ". " +
        (child.error?.message || "Check the messages above."),
    );
}
function installed(bin) {
  return (
    spawnSync(bin, ["--version"], { stdio: "ignore", windowsHide: true })
      .status === 0
  );
}
function changed(path, stamp) {
  const digest = createHash("sha256").update(readFileSync(path)).digest("hex");
  return {
    needed: !existsSync(stamp) || readFileSync(stamp, "utf8") !== digest,
    mark: () => writeFileSync(stamp, digest),
  };
}
function newest(path) {
  const s = statSync(path);
  if (!s.isDirectory()) return s.mtimeMs;
  return Math.max(
    s.mtimeMs,
    ...readdirSync(path).map((child) => newest(path + "/" + child)),
  );
}
function prepare() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 16))
    throw Error("Install Node.js 22.16 or later.");
  const npm = changed("package-lock.json", "node_modules/.stride-lock");
  if (!existsSync(next) || npm.needed) {
    console.log("Checking storefront and API packages…");
    if (windows)
      command("cmd.exe", [
        "/d",
        "/c",
        "npm install --prefer-offline --no-audit --no-fund",
      ]);
    else
      command("npm", [
        "install",
        "--prefer-offline",
        "--no-audit",
        "--no-fund",
      ]);
    npm.mark();
  }
  const uv = installed("uv");
  if (!existsSync(python)) {
    if (uv) command("uv", ["venv", "--python", "3.12"]);
    else if (windows && installed("py"))
      command("py", ["-3.12", "-m", "venv", ".venv"]);
    else command(windows ? "python" : "python3", ["-m", "venv", ".venv"]);
  }
  const deps = changed(requirements, ".venv/.stride-lock");
  if (deps.needed) {
    console.log("Checking reconstruction dependencies…");
    if (uv)
      command("uv", ["pip", "install", "--python", python, "-r", requirements]);
    else command(python, ["-m", "pip", "install", "-r", requirements]);
    deps.mark();
  }
  // Apply new Postgres migrations (for example assets.pipeline) before starting.
  if (process.env.DATABASE_URL && !smoke) {
    try {
      command(process.execPath, ["scripts/migrate.mjs"]);
    } catch (e) {
      console.log("Database migrations did not run: " + e.message);
    }
  }
  const build = ".next/BUILD_ID";
  if (
    !existsSync(build) ||
    [
      "app",
      "lib",
      "next.config.mjs",
      "package-lock.json",
      "tsconfig.json",
    ].some((p) => newest(p) > statSync(build).mtimeMs)
  ) {
    console.log("Building STRIDE for this version…");
    command(process.execPath, [next, "build", "--webpack"]);
  }
}
async function freePort() {
  for (let port = 3000; port < 3020; port++) {
    const available = await new Promise((resolve) => {
      const server = createServer();
      server.once("error", () => resolve(false));
      server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
    });
    if (available) return port;
  }
  throw Error("Ports 3000–3019 are busy.");
}
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  process.exitCode = code;
}
function launch(name, bin, args, restarts = 0) {
  const child = spawn(bin, args, { stdio: "inherit", windowsHide: true });
  children.add(child);
  child.on("error", (err) => {
    console.error(name, err.message);
    stop(1);
  });
  child.on("exit", (code) => {
    children.delete(child);
    if (stopping) return;
    // A crashed 3D build must not take the shop down: restart the worker on its own.
    if (name === "Studio worker" && restarts < 50) {
      console.error(
        `${name} stopped (${code}). Restarting it in 5 seconds; the store keeps running.`,
      );
      setTimeout(
        () => !stopping && launch(name, bin, args, restarts + 1),
        5000,
      );
      return;
    }
    console.error(name + " stopped (" + code + ").");
    stop(1);
  });
}
process.once("SIGINT", () => stop());
process.once("SIGTERM", () => stop());
try {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  if (existsSync(".env")) process.loadEnvFile(".env");
  prepare();
  if (smoke) process.env.STRIDE_DATA = resolve(".data/launcher-check");
  mkdirSync(process.env.STRIDE_DATA || ".data", { recursive: true });
  const port = await freePort();
  const url = "http://127.0.0.1:" + port;
  launch("Store and API", process.execPath, [
    next,
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    String(port),
  ]);
  let ready = false;
  for (let i = 0; i < 90 && !stopping; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (r.ok && (await r.text()).includes("STRIDE")) {
        ready = true;
        break;
      }
    } catch {}
    await wait(500);
  }
  if (!ready) throw Error("Store did not become ready.");
  launch("Studio worker", python, ["-u", "services/reconstruction/worker.py"]);
  await wait(2400);
  if (!stopping) {
    console.log(
      "\nSTRIDE store, commerce API and reconstruction worker running at " +
        url +
        "\nPress Ctrl+C to stop both processes.",
    );
    if (smoke) stop();
    else if (windows && !process.argv.includes("--no-browser"))
      spawnSync("cmd.exe", ["/d", "/c", "start", "", url], {
        windowsHide: true,
      });
  }
} catch (e) {
  console.error(e.message);
  stop(1);
}
