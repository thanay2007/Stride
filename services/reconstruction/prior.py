"""Generative shape prior for pipeline v3, sized for a 6 GB laptop GPU.

Runs Hunyuan3D-2mv (turbo, fp16, FlashVDM decoder) on four real turntable photos
(front, left, back, right) and writes one mesh per view set. Only the shape model is
used: Hunyuan3D-Paint needs 16 GB or more, and STRIDE textures the mesh from the real
StockX photos instead (spin.bake), which is more faithful anyway.

It runs in its own environment (.venv-gpu, made by Setup-3D-GPU.cmd) so the store's
worker never loads PyTorch. Called by worker.py as:

    python prior.py <job folder>      # reads prior.json, writes prior_<i>.glb

Environment
    STRIDE_SHAPE_MODEL      default tencent/Hunyuan3D-2mv (or tencent/Hunyuan3D-2mini)
    STRIDE_SHAPE_SUBFOLDER  default hunyuan3d-dit-v2-mv-turbo
    STRIDE_SHAPE_OCTREE     marching-cubes grid, default 256 (380 if you have 8 GB+)
    HY3DGEN_MODELS          where weights are cached (default ~/.cache/hy3dgen)
"""
import json
import os
import sys
import time
from pathlib import Path


def load(torch):
    from hy3dgen.shapegen import Hunyuan3DDiTFlowMatchingPipeline
    model = os.getenv("STRIDE_SHAPE_MODEL", "tencent/Hunyuan3D-2mv")
    sub = os.getenv("STRIDE_SHAPE_SUBFOLDER",
                    "hunyuan3d-dit-v2-mini-turbo" if model.endswith("mini") else "hunyuan3d-dit-v2-mv-turbo")
    device = "cuda" if torch.cuda.is_available() else "cpu"
    pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(
        model, subfolder=sub, variant="fp16", use_safetensors=True, device=device,
        dtype=torch.float16 if device == "cuda" else torch.float32)
    pipe.enable_flashvdm(mc_algo="mc")
    return pipe, model, device


def main(job: Path):
    import torch
    from PIL import Image
    spec = json.loads((job / "prior.json").read_text())
    started = time.monotonic()
    pipe, model, device = load(torch)
    if device == "cuda":
        gb = torch.cuda.get_device_properties(0).total_memory / 2**30
        print(f"GPU {torch.cuda.get_device_name(0)} · {gb:.1f} GB", flush=True)
    octree = int(os.getenv("STRIDE_SHAPE_OCTREE", "256"))
    chunks = 8000
    single = model.endswith("mini")
    for i, views in enumerate(spec["sets"]):
        if single and i:
            break  # one side photo is all a single-image model takes
        images = {k: Image.open(job / v).convert("RGBA") for k, v in views.items()}
        image = images["left"] if single else images
        for attempt in range(3):
            try:
                mesh = pipe(image=image, num_inference_steps=5, octree_resolution=octree,
                            num_chunks=chunks, generator=torch.manual_seed(12345),
                            output_type="trimesh")[0]
                break
            except torch.cuda.OutOfMemoryError:
                # Free memory and retry smaller, then with the weights offloaded to RAM.
                torch.cuda.empty_cache()
                octree, chunks = max(196, octree - 64), max(2000, chunks // 2)
                if attempt == 1:
                    pipe.enable_model_cpu_offload()
                print(f"Out of GPU memory; retrying at octree {octree}.", flush=True)
        else:
            raise RuntimeError("The GPU ran out of memory three times.")
        mesh.export(job / f"prior_{i}.glb")
        if device == "cuda":
            torch.cuda.empty_cache()
        print(f"Shape {i + 1}: {len(mesh.faces)} triangles", flush=True)
    print(f"Done in {time.monotonic() - started:.0f}s", flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
