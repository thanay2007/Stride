// npm run studio:local prepares Hunyuan3D-2mv before starting the local worker.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const windows = process.platform === "win32";
const venv = ".venv-gpu";
const python = resolve(venv, windows ? "Scripts/python.exe" : "bin/python");
const repo = "third_party/Hunyuan3D-2";
const ok = (bin, args) =>
  spawnSync(bin, args, { stdio: "ignore", windowsHide: true }).status === 0;
function run(bin, args, note) {
  if (note) console.log("\n== " + note);
  const r = spawnSync(bin, args, { stdio: "inherit", windowsHide: true });
  if (r.error || r.status !== 0)
    throw Error(
      `${note || bin} failed. Check the messages above, fix it and run again.`,
    );
}
const uv = ok("uv", ["--version"]);
const pip = (...args) =>
  uv
    ? run(
        "uv",
        ["pip", "install", "--python", python, ...args.slice(1)],
        args[0],
      )
    : run(python, ["-m", "pip", "install", ...args.slice(1)], args[0]);
try {
  if (!ok("nvidia-smi", ["-L"]))
    throw Error(
      "No NVIDIA GPU driver found (nvidia-smi). The CPU pipeline v2 keeps working without it.",
    );
  run(
    "nvidia-smi",
    [
      "--query-gpu=name,memory.total,memory.used,driver_version",
      "--format=csv",
    ],
    "GPU",
  );
  if (!existsSync(python)) {
    if (uv) run("uv", ["venv", venv, "--python", "3.12"], "Creating .venv-gpu");
    else if (windows && ok("py", ["-3.12", "--version"]))
      run("py", ["-3.12", "-m", "venv", venv], "Creating .venv-gpu");
    else
      run(
        windows ? "python" : "python3",
        ["-m", "venv", venv],
        "Creating .venv-gpu",
      );
  }
  if (
    !ok(python, [
      "-c",
      "import torch,sys; sys.exit(0 if torch.cuda.is_available() else 1)",
    ])
  )
    pip(
      "PyTorch 2.6 with CUDA 12.4 (about 2.5 GB)",
      "torch==2.6.0",
      "torchvision==0.21.0",
      "--index-url",
      "https://download.pytorch.org/whl/cu124",
    );
  pip(
    "Shape model dependencies",
    "-r",
    "services/reconstruction/requirements-gpu.txt",
  );
  if (!existsSync(repo + "/setup.py")) {
    mkdirSync("third_party", { recursive: true });
    run(
      "git",
      [
        "clone",
        "--depth",
        "1",
        "https://github.com/Tencent-Hunyuan/Hunyuan3D-2.git",
        repo,
      ],
      "Downloading Hunyuan3D-2 code",
    );
  }
  // Shape generation only: skip the demo app, texture painter and their dependencies.
  pip("Hunyuan3D-2 (hy3dgen)", "--no-deps", "-e", repo);
  run(
    python,
    [
      "-c",
      [
        "from huggingface_hub import snapshot_download as d",
        "d('tencent/Hunyuan3D-2mv', allow_patterns=['hunyuan3d-dit-v2-mv-turbo/*'])",
        "d('tencent/Hunyuan3D-2', allow_patterns=['hunyuan3d-vae-v2-0-turbo/*'])",
      ].join("; "),
    ],
    "Downloading Hunyuan3D-2mv turbo weights (about 5 GB, once)",
  );
  console.log("GPU weights ready. Starting the local store and Studio worker.");
} catch (e) {
  console.error("\n" + e.message);
  process.exitCode = 1;
}
