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
from skimage.measure import marching_cubes


def read_frames(folder):
    paths = sorted(folder.glob("*.jpg"))
    if not 30 <= len(paths) <= 80:
        raise ValueError("Supply 30–80 frames.")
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


def project(points, angle, shape):
    h, w = shape[:2]
    u = points[:, 0]*np.cos(angle) + points[:, 2]*np.sin(angle)
    x = np.rint((u+1)*w/2).astype(int)
    y = np.rint((1-points[:, 1]*w/h)*h/2).astype(int)
    return x.clip(0, w-1), y.clip(0, h-1)


def texture_atlas(mesh, frames, masks, angles):
    """Keep textile detail in a UV atlas, choosing the most frontal view per facet."""
    picks = np.rint(np.arange(8)*len(frames)/8).astype(int)
    theta = angles[picks]
    directions = np.stack([-np.sin(theta), np.zeros(8), np.cos(theta)], axis=1)
    normals = mesh.vertex_normals
    choice = (normals[mesh.faces].mean(axis=1) @ directions.T).argmax(axis=1)
    # Duplicate only vertices on camera seams, preserving smooth normals.
    keys = mesh.faces*8 + choice[:, None]
    unique, inverse = np.unique(keys.ravel(), return_inverse=True)
    idx, camera = divmod(unique, 8)
    xyz = mesh.vertices[idx]
    h, w = frames[0].shape[:2]
    a = theta[camera]
    u = (xyz[:, 0]*np.cos(a) + xyz[:, 2]*np.sin(a) + 1)/2
    v = (1-xyz[:, 1]*w/h)/2
    uv = np.column_stack(((u.clip(.001, .999)+camera%4)/4,
                          1-(v.clip(.001, .999)+camera//4)/2))
    atlas = np.zeros((h*2, w*4, 3), np.uint8)
    for slot, source in enumerate(picks):
        row, col = divmod(slot, 4)
        tile = frames[source].copy()
        tile[masks[source] == 0] = 0
        # Extend the border to avoid sampling the white backdrop at grazing angles.
        outside = 1-masks[source]
        rim = cv2.dilate(masks[source], np.ones((19, 19), np.uint8))*outside
        tile = cv2.inpaint(tile, rim, 3, cv2.INPAINT_TELEA)
        atlas[row*h:(row+1)*h, col*w:(col+1)*w] = tile[:, :, ::-1]
    material = trimesh.visual.material.PBRMaterial(
        baseColorTexture=Image.fromarray(atlas), metallicFactor=0, roughnessFactor=.85)
    return trimesh.Trimesh(vertices=xyz, faces=inverse.reshape(-1, 3),
                           vertex_normals=normals[idx], process=False,
                           visual=trimesh.visual.TextureVisuals(uv=uv, material=material))


def turntable(folder, stage, resolution=224):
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
    stage("Reconstructing", "Intersecting calibrated turntable silhouettes.")
    h, w = frames[0].shape[:2]
    dims = (resolution, round(resolution*h/w), resolution)
    grid = np.zeros(dims, np.uint8)
    angles = np.linspace(0, 2*np.pi, len(frames), endpoint=False)
    # Accumulate silhouette votes one camera at a time.
    xx, zz = np.indices((resolution, resolution)).reshape(2, -1)
    points = np.stack([xx, xx*0, zz], axis=1)*2/resolution - 1
    hits = np.zeros((len(xx), dims[1]), np.uint8)
    rows = (np.arange(dims[1])[::-1]*h/dims[1]).astype(int)
    for angle, mask in zip(angles, masks):
        x, _ = project(points, angle, mask.shape)
        hits += mask[rows[:, None], x].T
    grid[xx, :, zz] = hits >= len(masks)-1
    if not grid.any():
        raise ValueError("No common volume. Check turntable alignment and frame order.")
    verts, faces, _, _ = marching_cubes(grid, .5)
    verts = (verts - np.array(dims)/2)*2/resolution
    mesh = trimesh.Trimesh(verts, faces)
    mesh.fix_normals()
    trimesh.smoothing.filter_taubin(mesh, iterations=10)
    stage("Texturing", "Projecting eight views into a 4096-pixel texture atlas.")
    return texture_atlas(mesh, frames, masks, angles)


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


def process(db, root):
    with db:
        job = db.execute("""UPDATE assets SET status='Validating' WHERE id=(
          SELECT id FROM assets WHERE status='Queued' ORDER BY rowid LIMIT 1)
          RETURNING id,kind""").fetchone()
    if not job:
        return False
    job_id, kind = job
    if not re.fullmatch(r"[0-9a-f-]{36}", job_id):
        raise ValueError("Invalid job ID")
    folder = root/job_id

    def stage(status, detail):
        with db:
            db.execute("UPDATE assets SET status=?,detail=? WHERE id=?", (status, detail, job_id))

    try:
        if kind == "COLMAP":
            for _ in read_frames(folder):
                pass
            mesh = colmap(folder, stage)
        else:
            mesh = turntable(folder, stage)
        if mesh.is_empty or not np.isfinite(mesh.vertices).all() or len(mesh.faces)>500000:
            raise ValueError("Invalid or oversized mesh. Review inputs and resolution.")
        mesh.apply_translation(-mesh.bounds.mean(axis=0))
        mesh.apply_scale(2/max(mesh.extents))
        mesh.export(folder/"model.glb")
        stage("Review", f"{len(mesh.faces)} triangles. Check every side and orientation before publication.")
    except Exception as exc:
        stage("Failed", str(exc)[:500])
    return True


if __name__ == "__main__":
    root = Path(os.getenv("STRIDE_DATA", ".data")).resolve()
    db = sqlite3.connect(root/"stride.db", timeout=30)
    while True:
        if not process(db, root):
            time.sleep(3)
