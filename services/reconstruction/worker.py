"""Single-consumer Studio worker. Inputs and output remain in the private job directory."""
import os
import re
import shutil
import sqlite3
import subprocess
import time
from pathlib import Path

import cv2
import numpy as np
import trimesh
from PIL import Image
from scipy.ndimage import gaussian_filter
from skimage.measure import marching_cubes


def read_frames(folder):
    paths = sorted(folder.glob("*.jpg"))
    if not 4 <= len(paths) <= 80:
        raise ValueError("Supply 4–80 frames.")
    fingerprints = set()
    for path in paths:
        image = cv2.imread(str(path))
        if image is None or min(image.shape[:2]) < 480:
            raise ValueError(f"Replace invalid or low resolution frame {path.name}")
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        if cv2.Laplacian(gray, cv2.CV_64F).var() < 8 or gray.mean() < 20:
            raise ValueError(f"Check focus and lighting in {path.name}")
        fingerprint = (cv2.resize(gray, (32, 32)) // 16).tobytes()
        if fingerprint in fingerprints:
            raise ValueError(f"Repeated viewpoint at {path.name}")
        fingerprints.add(fingerprint)
        yield image


def segment(image):
    # Fixed studio background, calibrated from the four corners.
    border = np.vstack([image[:12], image[-12:]])
    bg = np.median(border, axis=(0, 1))
    if bg.min() > 232 and border.std() < 6:
        # Retail turntables (StockX) shoot on pure white, and white leather or
        # soles sit within a few levels of it. Remove only backdrop connected to
        # the border, so pale panels inside the outline are kept.
        near = (np.abs(image.astype(np.int16) - bg.astype(np.int16)).max(axis=2) < 7)
        near = near.astype(np.uint8)
        h, w = near.shape
        flood = np.zeros((h+2, w+2), np.uint8)
        backdrop = near.copy()
        for x, y in ((0, 0), (w-1, 0), (0, h-1), (w-1, h-1), (w//2, 0), (w//2, h-1)):
            if backdrop[y, x]:
                cv2.floodFill(backdrop, flood, (x, y), 2)
        mask = (backdrop != 2).astype(np.uint8)
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
    else:
        distance = np.linalg.norm(image.astype(np.float32) - bg, axis=2)
        mask = cv2.morphologyEx((distance > 36).astype(np.uint8), cv2.MORPH_CLOSE,
                                np.ones((5, 5), np.uint8))
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        raise ValueError("Foreground missing. Use a contrasting plain background.")
    largest = max(contours, key=cv2.contourArea)
    x, y, w, h = cv2.boundingRect(largest)
    if min(x, y, image.shape[1]-x-w, image.shape[0]-y-h) < 3 or w*h < mask.size*.025:
        raise ValueError("Centre the complete shoe with some margin on every side.")
    return cv2.drawContours(np.zeros_like(mask), [largest], -1, 1, -1)


LEVEL = {"elevation": 0.0, "offset": 0.0}


def image_coords(points, angle, shape, camera=LEVEL):
    """Orthographic turntable camera, optionally tilted down by `elevation` radians and
    with the spin axis `offset` pixels from the image centre."""
    h, w = shape[:2]
    e = camera["elevation"]
    u = points[:, 0]*np.cos(angle) + points[:, 2]*np.sin(angle)
    depth = -points[:, 0]*np.sin(angle) + points[:, 2]*np.cos(angle)
    v = points[:, 1]*np.cos(e) - depth*np.sin(e)
    return (u+1)*w/2 + camera["offset"], (1-v*w/h)*h/2


def project(points, angle, shape, camera=LEVEL):
    h, w = shape[:2]
    x, y = image_coords(points, angle, shape, camera)
    return np.rint(x).astype(int).clip(0, w-1), np.rint(y).astype(int).clip(0, h-1)


def view_direction(angle, camera=LEVEL):
    e = camera["elevation"]
    return np.array([-np.sin(angle)*np.cos(e), np.sin(e), np.cos(angle)*np.cos(e)])


def carve(masks, angles, camera, resolution, misses=1):
    """Visual hull: keep voxels inside (almost) every silhouette. Surviving points are
    tested view by view, so the cost falls quickly after the first few cameras."""
    h, w = masks[0].shape
    depth_y = round(resolution*h/w)
    dims = (resolution, depth_y, resolution)
    idx = np.indices(dims).reshape(3, -1).T.astype(np.int32)
    points = (idx - np.array(dims)/2 + .5)*2/resolution
    missed = np.zeros(len(points), np.uint8)
    for angle, mask in zip(angles, masks):
        x, y = image_coords(points, angle, mask.shape, camera)
        inside = (x >= 0) & (x < w) & (y >= 0) & (y < h)
        hit = np.zeros(len(points), bool)
        hit[inside] = mask[y[inside].astype(int), x[inside].astype(int)] > 0
        missed += ~hit
        keep = missed <= misses
        idx, points, missed = idx[keep], points[keep], missed[keep]
        if not len(points):
            break
    grid = np.zeros(dims, np.uint8)
    grid[idx[:, 0], idx[:, 1], idx[:, 2]] = 1
    return grid, points


def silhouette_agreement(points, masks, angles, camera, resolution):
    """Mean IoU between each photo's silhouette and the carved volume re-projected into it."""
    if not len(points):
        return 0.0
    h, w = masks[0].shape
    radius = max(1, round(w/resolution))
    scores = []
    for angle, mask in zip(angles, masks):
        x, y = project(points, angle, mask.shape, camera)
        shadow = np.zeros_like(mask)
        shadow[y, x] = 1
        shadow = cv2.dilate(shadow, np.ones((2*radius+1, 2*radius+1), np.uint8))
        union = (shadow | mask).sum()
        scores.append((shadow & mask).sum()/union if union else 0)
    return float(np.mean(scores))


def axis_offset(masks):
    """Opposite turntable views are mirror images about the spin axis, whatever the tilt."""
    n = len(masks)
    if n % 2:
        return 0.0
    w = masks[0].shape[1]
    centres = []
    for i in range(n//2):
        a, b = masks[i].any(axis=0).nonzero()[0], masks[i+n//2].any(axis=0).nonzero()[0]
        if len(a) and len(b):
            centres.append((a[-1] + b[0])/2)
            centres.append((a[0] + b[-1])/2)
    return float(np.median(centres) - (w-1)/2) if centres else 0.0


def calibrate(masks, angles, stage=None):
    """Recover the camera tilt and turning direction of a retail turntable by choosing
    the setup whose carved hull best explains every silhouette."""
    offset = axis_offset(masks)
    small = [cv2.resize(m, (256, round(256*m.shape[0]/m.shape[1])),
                        interpolation=cv2.INTER_NEAREST) for m in masks]
    step = max(1, len(masks)//18)
    sub, sub_angles = small[::step], angles[::step]
    scale = 256/masks[0].shape[1]
    best = (-1.0, None)
    def score(elevation, direction):
        camera = {"elevation": np.radians(elevation), "offset": offset*scale}
        _, pts = carve(sub, sub_angles*direction, camera, 80)
        return silhouette_agreement(pts, sub, sub_angles*direction, camera, 80)
    # Tilt is searched from above only: a camera below with the opposite spin
    # explains the same silhouettes but yields a mirror-image (other-foot) shoe.
    for direction in (1, -1):
        for elevation in range(0, 36, 3):
            s = score(elevation, direction)
            if s > best[0]:
                best = (s, (elevation, direction))
    _, (elevation, direction) = best
    # Refine the tilt on full-resolution silhouettes; the coarse grid underestimates it.
    full, full_angles = masks[::step], angles[::step]*direction
    best = (-1.0, (elevation, direction))
    for fine in np.arange(max(0, elevation-4), elevation+8.5, 1.0):
        camera = {"elevation": np.radians(fine), "offset": offset}
        _, pts = carve(full, full_angles, camera, 160)
        s = silhouette_agreement(pts, full, full_angles, camera, 160)
        if s > best[0]:
            best = (s, (fine, direction))
    agreement, (elevation, direction) = best
    if stage:
        stage("Reconstructing", f"Camera tilt {elevation:.0f}°, axis offset {offset:.0f}px, "
              f"silhouette agreement {agreement:.2f}.")
    return {"elevation": np.radians(elevation), "offset": offset}, direction, agreement


def texture_atlas(mesh, frames, masks, angles, camera=LEVEL, views=8):
    """Keep textile detail in a UV atlas, choosing the most frontal view per facet."""
    picks = np.rint(np.arange(views)*len(frames)/views).astype(int)
    theta = angles[picks]
    directions = np.stack([view_direction(t, camera) for t in theta])
    normals = mesh.vertex_normals
    choice = (normals[mesh.faces].mean(axis=1) @ directions.T).argmax(axis=1)
    # Duplicate only vertices on camera seams, preserving smooth normals.
    keys = mesh.faces*views + choice[:, None]
    unique, inverse = np.unique(keys.ravel(), return_inverse=True)
    idx, cam = divmod(unique, views)
    xyz = mesh.vertices[idx]
    h, w = frames[0].shape[:2]
    rows = -(-views//4)
    u, v = np.zeros(len(xyz)), np.zeros(len(xyz))
    for k in range(views):
        sel = cam == k
        x, y = image_coords(xyz[sel], theta[k], frames[0].shape, camera)
        u[sel], v[sel] = x/w, y/h
    uv = np.column_stack(((u.clip(.001, .999)+cam % 4)/4,
                          1-(v.clip(.001, .999)+cam//4)/rows))
    atlas = np.zeros((h*rows, w*4, 3), np.uint8)
    for slot, source in enumerate(picks):
        row, col = divmod(slot, 4)
        tile = frames[source].copy()
        tile[masks[source] == 0] = 0
        # Extend the border to avoid sampling the white backdrop at grazing angles.
        outside = 1-masks[source]
        # Retail jobs texture undersides from side views, so extend further.
        grow = 19 if views == 8 else 45
        rim = cv2.dilate(masks[source], np.ones((grow, grow), np.uint8))*outside
        tile = cv2.inpaint(tile, rim, 3, cv2.INPAINT_TELEA)
        atlas[row*h:(row+1)*h, col*w:(col+1)*w] = tile[:, :, ::-1]
    material = trimesh.visual.material.PBRMaterial(
        baseColorTexture=Image.fromarray(atlas), metallicFactor=0, roughnessFactor=.85)
    return trimesh.Trimesh(vertices=xyz, faces=inverse.reshape(-1, 3),
                           vertex_normals=normals[idx], process=False,
                           visual=trimesh.visual.TextureVisuals(uv=uv, material=material))


def turntable(folder, stage, resolution=224, retail=False):
    stage("Segmenting", "Estimating silhouettes against the backdrop.")
    frames, masks = [], []
    for frame in read_frames(folder):
        ratio = frame.shape[0]/frame.shape[1]
        if not .35 <= ratio <= 1.5:
            raise ValueError("Use a landscape or square frame around the shoe.")
        small = cv2.resize(frame, (1024, round(1024*ratio)), interpolation=cv2.INTER_LANCZOS4)
        if frames and frames[0].shape != small.shape:
            raise ValueError("Use the same framing and orientation for every view.")
        frames.append(small)
        masks.append(segment(small))
    angles = np.linspace(0, 2*np.pi, len(frames), endpoint=False)
    camera = LEVEL
    if retail and len(frames) >= 12:
        # Product turntables are shot slightly from above, with an unknown spin
        # direction and the axis rarely centred. Estimate all three from the photos.
        stage("Calibrating", "Estimating camera tilt, spin direction and axis.")
        camera, direction, _ = calibrate(masks, angles, stage)
        angles = angles*direction
    else:
        stage("Reconstructing", "Intersecting calibrated turntable silhouettes.")
    grid, _ = carve(masks, angles, camera, resolution, int(len(masks) >= 12))
    if not grid.any():
        raise ValueError("No common volume. Check turntable alignment and frame order.")
    dims = np.array(grid.shape)
    # Soften the voxel staircase before meshing so leather reads as a smooth surface.
    volume = gaussian_filter(np.pad(grid, 2).astype(np.float32), 1.1)
    verts, faces, _, _ = marching_cubes(volume, .5)
    verts -= 1
    verts = (verts - 1 - dims/2 + .5)*2/resolution
    mesh = trimesh.Trimesh(verts, faces)
    mesh = max(mesh.split(only_watertight=False), key=lambda m: len(m.faces))
    mesh.fix_normals()
    trimesh.smoothing.filter_taubin(mesh, iterations=20)
    views = 12 if retail else 8
    stage("Texturing", f"Projecting {views} views into a 4096-pixel texture atlas.")
    return texture_atlas(mesh, frames, masks, angles, camera, views)


def colmap(folder, stage):
    if not shutil.which("colmap"):
        raise RuntimeError("Install the COLMAP 3.9 CUDA CLI and put colmap on PATH.")
    sparse = folder/"sparse"
    sparse.mkdir(exist_ok=True)
    db = folder/"camera.db"
    dense = folder/"dense"
    def run(command, *args):
        with (folder/"colmap.log").open("ab") as log:
            subprocess.run(["colmap", command, *map(str, args)], check=True,
                           timeout=3600, stdout=log, stderr=log)
    stage("Estimating cameras", "SIFT, exhaustive matching and incremental mapping.")
    run("feature_extractor", "--database_path", db, "--image_path", folder,
        "--ImageReader.single_camera", "1")
    run("exhaustive_matcher", "--database_path", db)
    run("mapper", "--database_path", db, "--image_path", folder, "--output_path", sparse)
    model = sparse/"0"
    if not (model/"images.bin").exists():
        raise ValueError("No camera solution. Capture more overlapping views.")
    registered = int.from_bytes((model/"images.bin").read_bytes()[:8], "little")
    if registered < .75*len(list(folder.glob("*.jpg"))):
        raise ValueError(f"Only {registered} cameras registered. Improve coverage.")
    stage("Reconstructing", f"{registered} cameras registered. Running dense stereo.")
    run("image_undistorter", "--image_path", folder, "--input_path", model,
        "--output_path", dense, "--output_type", "COLMAP", "--max_image_size", 1600)
    run("patch_match_stereo", "--workspace_path", dense, "--PatchMatchStereo.geom_consistency", "true")
    run("stereo_fusion", "--workspace_path", dense, "--input_type", "geometric",
        "--output_path", dense/"fused.ply")
    stage("Extracting mesh", "Poisson surface reconstruction.")
    run("poisson_mesher", "--input_path", dense/"fused.ply", "--output_path", dense/"shoe.ply")
    return trimesh.load_mesh(dense/"shoe.ply")


def neural(folder, kind, stage):
    """Use trusted, locally installed executables only. Never pass provider secrets."""
    env = {k: v for k, v in os.environ.items() if k.upper() in {
        "PATH", "HOME", "USERPROFILE", "SYSTEMROOT", "TEMP", "TMP", "CUDA_HOME",
        "CUDA_VISIBLE_DEVICES", "LD_LIBRARY_PATH", "HF_HOME", "LOCALAPPDATA"
    }}
    env["WANDB_MODE"] = "disabled"
    def invoke(*args):
        with (folder/"training.log").open("ab") as log:
            subprocess.run([str(x) for x in args], cwd=folder, env=env,
                           check=True, timeout=14400, stdout=log, stderr=log)
    if kind == "TripoSR":
        runner = Path(os.getenv("TRIPOSR_ROOT", ""))/"run.py"
        python = os.getenv("TRIPOSR_PYTHON")
        if not python or not Path(python).is_file() or not runner.is_file():
            raise RuntimeError("Set TRIPOSR_ROOT and TRIPOSR_PYTHON on the GPU worker.")
        stage("Reconstructing", "TripoSR single-image inference and mesh extraction.")
        invoke(Path(python).resolve(), runner.resolve(), folder/"000.jpg",
               "--chunk-size", "4096", "--mc-resolution", "192",
               "--model-save-format", "glb", "--output-dir", folder/"inference")
        return trimesh.load_scene(folder/"inference/0/mesh.glb").to_geometry()
    commands = ["ns-process-data", "ns-train", "ns-export", "colmap"]
    if not all(shutil.which(c) for c in commands):
        raise RuntimeError("Install Nerfstudio, COLMAP and CUDA on the GPU worker.")
    images, data, runs = folder/"input", folder/"poses", folder/"training"
    if not (data/"transforms.json").exists():
        images.mkdir(exist_ok=True)
        for frame in folder.glob("*.jpg"):
            shutil.copyfile(frame, images/frame.name)
        stage("Estimating cameras", "Solving camera poses for Nerfstudio.")
        invoke("ns-process-data", "images", "--data", images, "--output-dir", data)
    method = kind.lower()
    stage("Training", f"Optimizing {kind} from calibrated images.")
    invoke("ns-train", method, "--data", data, "--output-dir", runs,
           "--vis", "tensorboard", "--viewer.quit-on-train-completion", "True")
    configs = list(runs.rglob("config.yml"))
    if not configs:
        raise RuntimeError("Nerfstudio did not produce a training configuration.")
    config = max(configs, key=lambda path: path.stat().st_mtime)
    export = folder/"surface"
    stage("Extracting mesh", "TSDF fusion from rendered depth and colour.")
    invoke("ns-export", "tsdf", "--load-config", config, "--output-dir", export)
    outputs = list(export.rglob("*.obj")) or list(export.rglob("*.ply"))
    if not outputs:
        raise RuntimeError("No TSDF surface recovered. Inspect training.log.")
    return trimesh.load_scene(outputs[0]).to_geometry()


def gpu_python():
    """Python of the optional GPU environment prepared by npm run studio:local."""
    if os.getenv("STRIDE_3D_ENGINE", "auto").lower() == "v2":
        return None
    configured = os.getenv("STRIDE_SHAPE_PYTHON")
    here = Path(__file__).resolve().parents[2]
    for candidate in ([Path(configured)] if configured else []) + [
            here/".venv-gpu"/"Scripts"/"python.exe", here/".venv-gpu"/"bin"/"python"]:
        if candidate.is_file():
            return candidate
    return None


def saved_shapes(folder):
    """Shapes generated earlier for exactly these photos (an earlier build of the same
    pair). They take the GPU minutes to make and never change, so reuse them."""
    first = folder/"000.jpg"
    if not first.is_file():
        return []
    key = first.read_bytes()
    count = len(list(folder.glob("[0-9]*.jpg")))
    for other in folder.parent.iterdir():
        photo = other/"000.jpg"
        try:
            if (photo.is_file() and photo.stat().st_size == len(key) and
                    len(list(other.glob("[0-9]*.jpg"))) == count and photo.read_bytes() == key):
                found = sorted(other.glob("prior_*.glb"))
                if found:
                    return found
        except OSError:
            continue
    return []


def gpu_prior(folder, stage):
    """Shape prior callback for spin.reconstruct, or None when no GPU environment is set
    up. Each view set is saved as PNGs, prior.py (Hunyuan3D-2mv) runs in its own
    process. It is retried when the GPU is busy; a job never settles for a rough hull on
    a machine that can do better."""
    python = gpu_python()
    if python is None:
        return None
    import json

    def run(sets):
        ready = saved_shapes(folder)
        if ready:
            stage("Generating shape", "Reusing the shape generated earlier from these photos.")
            return [trimesh.load(path, force="mesh") for path in ready]
        spec = {"sets": []}
        for i, views in enumerate(sets):
            names = {}
            for tag, rgba in views.items():
                name = f"view_{i}_{tag}.png"
                Image.fromarray(rgba).save(folder/name)
                names[tag] = name
            spec["sets"].append(names)
        (folder/"prior.json").write_text(json.dumps(spec))
        for old in folder.glob("prior_*.glb"):
            old.unlink()
        keep = {"PATH", "SYSTEMROOT", "USERPROFILE", "HOME", "TEMP", "TMP", "LOCALAPPDATA",
                "APPDATA", "HF_HOME", "HF_HUB_CACHE", "HY3DGEN_MODELS", "CUDA_VISIBLE_DEVICES",
                "PYTORCH_CUDA_ALLOC_CONF", "STRIDE_SHAPE_MODEL", "STRIDE_SHAPE_SUBFOLDER",
                "STRIDE_SHAPE_OCTREE"}
        env = {k: v for k, v in os.environ.items() if k.upper() in keep}
        env.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")
        # Another app can hold the GPU's memory for a moment: wait and try again.
        for attempt in range(3):
            stage("Generating shape", "Hunyuan3D-2mv on the GPU from four turntable photos."
                  + (f" Attempt {attempt + 1} of 3." if attempt else ""))
            try:
                with (folder/"prior.log").open("ab") as log:
                    subprocess.run([str(python), str(Path(__file__).with_name("prior.py")), str(folder)],
                                   env=env, check=True, timeout=1800, stdout=log, stderr=log)
                break
            except (subprocess.SubprocessError, OSError) as exc:
                print("Shape model failed:", type(exc).__name__)
                if attempt < 2:
                    time.sleep(20 * (attempt + 1))
        else:
            raise RuntimeError("The GPU could not generate the shape. Close games, Ollama and "
                               "other GPU apps, then build this pair again.")
        return [trimesh.load(path, force="mesh") for path in sorted(folder.glob("prior_*.glb"))]
    return run


def publish(execute, transaction, job_id, pipeline, detail):
    """Put a finished turntable model live on its product page. Earlier jobs of the same
    pair that were still waiting for review are superseded."""
    with transaction():
        product = execute("SELECT product FROM assets WHERE id=?", (job_id,)).fetchone()[0]
        execute("UPDATE products SET model=?,region=NULL WHERE id=?", ("/api/assets/"+job_id, product))
        execute("UPDATE assets SET status='Rejected' WHERE product=? AND id<>? AND status='Review' "
                "AND kind IN ('Spin','Estimate')", (product, job_id))
        execute("UPDATE assets SET status='Approved',detail=?,pipeline=? WHERE id=?", (detail, pipeline, job_id))


def clear_generated_files(folder):
    """Only remove regenerable files belonging to a completed database job."""
    for pattern in ("prior_*.glb", "view_*.png", "prior.json", "model.glb", "final.glb"):
        for path in folder.glob(pattern):
            try:
                path.unlink(missing_ok=True)
            except OSError as exc:
                print("Could not remove temporary reconstruction file:", exc)


def publish_finished(db, root):
    """Models finished outside the queue: <job>/final.glb with a final.json beside it is
    uploaded and put live once, then marked done."""
    import json
    pg = not isinstance(db, sqlite3.Connection)
    def transaction():
        return db.transaction() if pg else db
    def execute(sql, params=()):
        return db.execute(sql.replace("?", "%s") if pg else sql, params)
    waiting = sorted(p for p in root.glob("*/final.json") if not (p.parent/"final.done").exists())
    for i, path in enumerate(waiting):
        job_id, model = path.parent.name, path.parent/"final.glb"
        if not re.fullmatch(r"[0-9a-f-]{36}", job_id) or not model.is_file():
            continue
        row = execute("SELECT status FROM assets WHERE id=?", (job_id,)).fetchone()
        if not row or row[0] in ("Validating", "Reconstructing", "Generating shape"):
            continue
        info = json.loads(path.read_text())
        payload = model.read_bytes()
        if pg:
            with transaction():
                execute("INSERT INTO media VALUES(?,?) ON CONFLICT(id) DO UPDATE SET bytes=excluded.bytes", (job_id, payload))
        else:
            (path.parent/"model.glb").write_bytes(payload)
        publish(execute, transaction, job_id, info["pipeline"],
                f"Pipeline v{info['pipeline']} · Hunyuan3D-2mv shape, silhouette IoU {info['shape_iou']:.2f}, "
                f"photo error {info['photo_error']:.1f}. {info['faces']} triangles.")
        (path.parent/"final.done").touch()
        if pg:
            clear_generated_files(path.parent)
        print(f"3D model {i + 1} of {len(waiting)} is live.", flush=True)


def process(db, root):
    pg = not isinstance(db, sqlite3.Connection)
    def transaction():
        return db.transaction() if pg else db
    def execute(sql, params=()):
        return db.execute(sql.replace("?", "%s") if pg else sql, params)
    with transaction():
        job = execute("""UPDATE assets SET status='Validating' WHERE id=(
          SELECT id FROM assets WHERE status='Queued' ORDER BY rowid LIMIT 1""" +
          (" FOR UPDATE SKIP LOCKED" if pg else "")+
          ") AND status='Queued' RETURNING id,kind").fetchone()
    if not job:
        return False
    started = time.monotonic()
    job_id, kind = job
    note = ""
    if not re.fullmatch(r"[0-9a-f-]{36}", job_id):
        raise ValueError("Invalid job ID")
    folder = root/job_id

    def stage(status, detail):
        with transaction():
            execute("UPDATE assets SET status=?,detail=? WHERE id=?", (status, detail, job_id))

    try:
        if kind in ("Nerfacto", "Splatfacto", "TripoSR"):
            if kind != "TripoSR":
                for _ in read_frames(folder):
                    pass
            mesh = neural(folder.resolve(), kind, stage)
        elif kind == "COLMAP":
            for _ in read_frames(folder):
                pass
            mesh = colmap(folder, stage)
        elif kind == "Spin":
            # Retail turntables (spin.py): perspective calibration refined by
            # photo-consistency, a Hunyuan3D-2mv shape when the GPU environment is
            # installed (v3) or the visual hull (v2), and visibility-aware texture
            # baking from the real photos.
            from spin import reconstruct, PIPELINE_PRIOR
            frames = list(read_frames(folder))
            mesh, info = reconstruct(frames, log=lambda d: stage("Reconstructing", d[:500]),
                                     shape_prior=gpu_prior(folder, stage))
            pipeline = info["pipeline"]
            if gpu_python() is not None and pipeline < PIPELINE_PRIOR:
                raise ValueError("The generated shape did not match the photos. Build this pair again.")
            note = (f"Pipeline v{pipeline} · " +
                    ("Hunyuan3D-2mv shape, " if pipeline >= PIPELINE_PRIOR else "") +
                    f"camera tilt {info['tilt']:.0f}°, silhouette IoU "
                    f"{info['shape_iou'] or info['iou']:.2f}, photo error {info['photo_error']:.1f}. ")
        else:
            mesh = turntable(folder, stage)
        if mesh.is_empty or not np.isfinite(mesh.vertices).all() or len(mesh.faces)>500000:
            raise ValueError("Invalid or oversized mesh. Review inputs and resolution.")
        mesh.apply_translation(-mesh.bounds.mean(axis=0))
        mesh.apply_scale(2/max(mesh.extents))
        payload = mesh.export(file_type="glb")
        if len(payload)>25000000:
            raise ValueError("Mesh exceeds the 25 MB viewer limit.")
        if pg:
            with transaction():
                execute("INSERT INTO media VALUES(?,?) ON CONFLICT(id) DO UPDATE SET bytes=excluded.bytes", (job_id, payload))
        else:
            (folder/"model.glb").write_bytes(payload)
        done = f"{note}{len(mesh.faces)} triangles in {time.monotonic()-started:.0f}s."
        if kind == "Spin":
            # Without a GPU the silhouette model is the best this computer can make.
            publish(execute, transaction, job_id, PIPELINE_PRIOR, done)
        else:
            stage("Review", done + " Check every side and orientation before publication.")
        if pg:
            clear_generated_files(folder)
    except Exception as exc:
        stage("Failed", str(exc)[:500])
    return True


class DatabaseError(Exception):
    pass


class NeonHTTP:
    """Postgres over HTTPS (Neon's /sql endpoint) for networks that block port 5432.
    Speaks just enough of the psycopg connection API for this worker: every
    statement is its own transaction, which is all process() and recover() need."""

    class _Rows:
        def __init__(self, rows):
            self.rows = rows

        def fetchone(self):
            return tuple(self.rows[0]) if self.rows else None

    def __init__(self, url):
        from urllib.parse import urlparse
        self.url = url
        self.endpoint = f"https://{urlparse(url).hostname}/sql"

    def transaction(self):
        import contextlib
        return contextlib.nullcontext()

    def execute(self, sql, params=()):
        import json
        import urllib.error
        import urllib.request
        n = 0

        def number(_):
            nonlocal n
            n += 1
            return f"${n}"
        query = re.sub(r"%s", number, sql).replace("%%", "%")
        values = [None if v is None else
                  "\\x" + bytes(v).hex() if isinstance(v, (bytes, bytearray, memoryview)) else str(v)
                  for v in params]
        request = urllib.request.Request(
            self.endpoint, method="POST",
            data=json.dumps({"query": query, "params": values}).encode(),
            headers={"Content-Type": "application/json", "Neon-Connection-String": self.url,
                     "Neon-Array-Mode": "true"})
        try:
            with urllib.request.urlopen(request, timeout=180) as response:
                body = json.load(response)
        except urllib.error.HTTPError as exc:
            raise DatabaseError(exc.read().decode(errors="replace")[:300]) from None
        except OSError as exc:
            raise DatabaseError(str(exc)) from None
        return self._Rows(body.get("rows") or [])


FINAL = ("Queued", "Review", "Approved", "Rejected", "Failed", "Cancelled")


def recover(db):
    """Jobs left mid-build when the worker last stopped: queue each one again once,
    and fail it if it already stopped the worker before (so one bad job cannot loop)."""
    pg = not isinstance(db, sqlite3.Connection)
    mark = "?" if not pg else "%s"
    holes = ",".join([mark]*len(FINAL))
    db.execute(f"""UPDATE assets SET status='Failed',
        detail='The worker stopped twice during this job. Check the photos, then Retry.'
        WHERE status NOT IN ({holes}) AND detail LIKE 'Restarted%%'""", FINAL)
    db.execute(f"""UPDATE assets SET status='Queued',
        detail='Restarted after the worker stopped'
        WHERE status NOT IN ({holes})""", FINAL)
    if not pg:
        db.commit()


if __name__ == "__main__":
    from dotenv import load_dotenv
    load_dotenv(".env.local")
    root = Path(os.getenv("STRIDE_DATA", ".data")).resolve()
    url = os.getenv("DATABASE_URL") if not os.getenv("STRIDE_FIXTURES") else None
    if url and os.getenv("STRIDE_DB_WEBSOCKET") == "1":
        # Port 5432 is blocked on this network (see scripts/run.mjs): use HTTPS.
        db = NeonHTTP(url)
        recover(db)
        publish_finished(db, root)
        while True:
            try:
                while process(db, root):
                    pass
            except DatabaseError as exc:
                print("Database over HTTPS failed:", str(exc)[:200])
            time.sleep(15)
    elif url:
        import psycopg
        with psycopg.connect(url, prepare_threshold=None, autocommit=True) as db:
            recover(db)
            publish_finished(db, root)
        # Never hold a transaction open while waiting or reconstructing.
        while True:
            try:
                with psycopg.connect(url, prepare_threshold=None, autocommit=True) as db:
                    while process(db, root):
                        pass
            except psycopg.Error as exc:
                print("Postgres worker connection failed", type(exc).__name__)
            time.sleep(15)
    else:
        db = sqlite3.connect(root/"stride.db", timeout=30)
        recover(db)
        publish_finished(db, root)
        while True:
            if not process(db, root):
                time.sleep(3)
