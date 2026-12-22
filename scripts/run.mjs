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
import {
  connect,
  createServer,
  getDefaultAutoSelectFamilyAttemptTimeout,
  setDefaultAutoSelectFamilyAttemptTimeout,
} from "node:net";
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
const nodeFlags = [];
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
      command(process.execPath, [...nodeFlags, "scripts/migrate.mjs"]);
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
/** Can this network open a TCP connection to the database's Postgres port? */
function reachable(url) {
  let host, port;
  try {
    ({ hostname: host, port } = new URL(url));
  } catch {
    return Promise.resolve(true);
  }
  return new Promise((done) => {
    const socket = connect({ host, port: Number(port) || 5432 });
    const finish = (ok) => {
      socket.destroy();
      done(ok);
    };
    socket.setTimeout(5000, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}
process.once("SIGINT", () => stop());
process.once("SIGTERM", () => stop());
try {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  if (existsSync(".env")) process.loadEnvFile(".env");
  if (windows && process.env.DATABASE_URL) {
    // The default 250 ms can cut off viable addresses on the way to Neon.
    const timeout = Math.max(1250, getDefaultAutoSelectFamilyAttemptTimeout());
    setDefaultAutoSelectFamilyAttemptTimeout(timeout);
    nodeFlags.push(`--network-family-autoselection-attempt-timeout=${timeout}`);
  }
  // Some Wi-Fi networks block port 5432. Fall back to Postgres over a WebSocket
  // on port 443 for the store, the migrations and the 3D worker.
  if (
    process.env.DATABASE_URL &&
    !process.env.STRIDE_DB_WEBSOCKET &&
    !smoke &&
    !(await reachable(process.env.DATABASE_URL))
  ) {
    process.env.STRIDE_DB_WEBSOCKET = "1";
    console.log(
      "Port 5432 did not respond. Trying the database over port 443.",
    );
  }
  prepare();
  if (process.argv.includes("--gpu")) {
    command(process.execPath, ["scripts/setup-gpu.mjs"]);
    process.env.STRIDE_3D_ENGINE = "gpu";
  }
  if (smoke) process.env.STRIDE_DATA = resolve(".data/launcher-check");
  mkdirSync(process.env.STRIDE_DATA || ".data", { recursive: true });
  const port = await freePort();
  const url = "http://127.0.0.1:" + port;
  launch("Store and API", process.execPath, [
    ...nodeFlags,
    next,
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    String(port),
  ]);
  let ready = false;
  const readyDeadline = Date.now() + 60000;
  while (!stopping && Date.now() < readyDeadline) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(16000) });
      // A streamed Next.js error can still return a 200 with STRIDE in the title.
      if (r.ok && (await r.text()).includes('aria-label="Stride home"')) {
        ready = true;
        break;
      }
    } catch {}
    await wait(500);
  }
  if (!ready)
    throw Error(
      "The storefront could not render. Check the database connection and server messages above.",
    );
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
