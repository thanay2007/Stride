"""Retail turntable reconstruction (STRIDE pipeline v2 / v3).

Built for product turntables such as StockX 360° sets: 24–72 photos of a shoe on a
rotating plate against a white sweep, taken by a fixed camera slightly above.

Stages
  1. Matting      backdrop flood fill, refined with GrabCut in a thin edge band so
                  white leather against white paper keeps its outline; eyelet and
                  lace pin-holes are filled.
  2. Calibration  perspective turntable camera (tilt, perspective strength, spin
                  direction, axis offset). A coarse search maximises silhouette
                  agreement of the carved volume; a second pass refines the camera
                  by photo-consistency, i.e. how well each photo predicts its
                  neighbours through the surface (this is what keeps texture sharp).
  3. Geometry     v2: visual hull (silhouette carving) on a 224-voxel grid →
                  marching cubes → Taubin smoothing → about 70k triangles.
                  v3: a generative shape prior (Hunyuan3D-2mv, see prior.py) is fed
                  four of the real photos; each candidate is registered to the
                  turntable (every up axis × 24 headings, then Nelder–Mead on
                  rotation, scale and position by silhouette IoU) and replaces the
                  hull only if it explains the silhouettes at least as well. This
                  recovers what silhouettes cannot: the collar opening, laces, tabs.
  4. Texture      xatlas UV charts; every texel is coloured from the photos that can
                  actually see it (z-buffer visibility), weighted by viewing angle and
                  distance from the silhouette edge, blending the best three. Unseen
                  texels (the outsole) are filled by diffusing colour over the mesh.

Only numpy, OpenCV, SciPy, scikit-image, trimesh, xatlas and fast-simplification are
needed here, so v2 runs on any CPU in about two minutes for 36 photos.
"""
from __future__ import annotations

import io
import math

import cv2
import numpy as np
import trimesh
from PIL import Image
from scipy.ndimage import binary_fill_holes, distance_transform_edt, gaussian_filter
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes

# Recorded on each finished job (assets.pipeline) so older models can be rebuilt.
# 2 = silhouette hull + photo texture; 3 = generative shape prior + photo texture.
PIPELINE = 2
PIPELINE_PRIOR = 3


# ----------------------------------------------------------------------------- matting
def matte(image: np.ndarray) -> np.ndarray:
    """Foreground mask of a shoe on a bright, even backdrop."""
    h, w = image.shape[:2]
    border = np.vstack([image[:10].reshape(-1, 3), image[-10:].reshape(-1, 3),
                        image[:, :10].reshape(-1, 3), image[:, -10:].reshape(-1, 3)])
    bg = np.median(border, axis=0).astype(np.int16)
    diff = np.abs(image.astype(np.int16) - bg).max(axis=2)
    tol = 6 if bg.min() > 230 else 30
    near = (diff < tol).astype(np.uint8)
    flood = np.zeros((h + 2, w + 2), np.uint8)
    back = near.copy()
    for x, y in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1), (w // 2, 0), (w // 2, h - 1),
                 (0, h // 2), (w - 1, h // 2)):
        if back[y, x] == 1:
            cv2.floodFill(back, flood, (x, y), 2)
    mask = (back != 2).astype(np.uint8)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    # Refine the outline with GrabCut in a band around the first estimate.
    try:
        band = cv2.dilate(mask, np.ones((9, 9), np.uint8)) - cv2.erode(mask, np.ones((9, 9), np.uint8))
        gc = np.where(mask > 0, cv2.GC_PR_FGD, cv2.GC_BGD).astype(np.uint8)
        gc[cv2.erode(mask, np.ones((9, 9), np.uint8)) > 0] = cv2.GC_FGD
        gc[(band > 0) & (mask == 0)] = cv2.GC_PR_BGD
        bgm, fgm = np.zeros((1, 65)), np.zeros((1, 65))
        cv2.grabCut(image, gc, None, bgm, fgm, 2, cv2.GC_INIT_WITH_MASK)
        refined = np.isin(gc, (cv2.GC_FGD, cv2.GC_PR_FGD)).astype(np.uint8)
        # GrabCut may only adjust the band; it never invents distant regions.
        mask = np.where(band > 0, refined, mask)
    except cv2.error:
        pass
    n, labels, stats, _ = cv2.connectedComponentsWithStats(mask, 8)
    if n < 2:
        raise ValueError("Foreground missing. Use a contrasting plain background.")
    keep = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])
    big = stats[1:, cv2.CC_STAT_AREA] > 0.02 * stats[keep, cv2.CC_STAT_AREA]
    mask = np.isin(labels, 1 + np.nonzero(big)[0]).astype(np.uint8)
    # Laces and eyelets leave pin-holes; real through-holes are rare in a side view.
    holes = binary_fill_holes(mask).astype(np.uint8) - mask
    n, labels, stats, _ = cv2.connectedComponentsWithStats(holes, 8)
    small = np.nonzero(stats[1:, cv2.CC_STAT_AREA] < 0.0015 * h * w)[0] + 1
    mask[np.isin(labels, small)] = 1
    x, y, bw, bh = cv2.boundingRect(mask)
    if min(x, y, w - x - bw, h - y - bh) < 2 or bw * bh < mask.size * 0.02:
        raise ValueError("Centre the complete shoe with some margin on every side.")
    return mask


# ----------------------------------------------------------------------------- camera
class Camera:
    """Fixed perspective camera looking at a turntable.

    World units: one unit = half the image width in pixels at the spin axis.
    Object point X is turned by the plate angle, then viewed from a camera tilted
    down by `tilt`. `persp` = 1/distance (0 is orthographic)."""

    def __init__(self, w, h, tilt=0.0, persp=0.0, offset=0.0, direction=1):
        self.w, self.h, self.tilt, self.persp, self.offset, self.direction = w, h, tilt, persp, offset, direction

    def copy(self, **kw):
        c = Camera(self.w, self.h, self.tilt, self.persp, self.offset, self.direction)
        for k, v in kw.items():
            setattr(c, k, v)
        return c

    def to_camera(self, pts, angle):
        a = angle * self.direction
        x = pts[..., 0] * np.cos(a) + pts[..., 2] * np.sin(a)
        d = -pts[..., 0] * np.sin(a) + pts[..., 2] * np.cos(a)
        e = self.tilt
        y = pts[..., 1] * np.cos(e) - d * np.sin(e)
        z = pts[..., 1] * np.sin(e) + d * np.cos(e)  # toward the camera
        return x, y, z

    def project(self, pts, angle):
        x, y, z = self.to_camera(pts, angle)
        k = 1.0 / np.maximum(1 - self.persp * z, 0.05)
        s = self.w / 2
        return self.w / 2 + self.offset + s * x * k, self.h / 2 - s * y * k, z

    def ray(self, u, v, z, angle):
        """World points for pixels (u, v) at camera depth z."""
        s = self.w / 2
        k = 1 - self.persp * z
        x = (u - self.w / 2 - self.offset) / s * k
        y = -(v - self.h / 2) / s * k
        e, a = self.tilt, angle * self.direction
        py = y * np.cos(e) + z * np.sin(e)
        d = -y * np.sin(e) + z * np.cos(e)
        px = x * np.cos(a) - d * np.sin(a)
        pz = x * np.sin(a) + d * np.cos(a)
        return np.stack([px, py, pz], -1)

    def view_dir(self, angle):
        """Unit vector from the object toward the camera, in world coordinates."""
        return self.ray(np.array(self.w / 2 + self.offset), np.array(self.h / 2), np.array(1.0), angle) - \
            self.ray(np.array(self.w / 2 + self.offset), np.array(self.h / 2), np.array(0.0), angle)


# ----------------------------------------------------------------------------- carving
def grid_points(res, h, w):
    ny = int(round(res * h / w))
    xs = (np.arange(res) - res / 2 + .5) * 2 / res
    ys = (np.arange(ny) - ny / 2 + .5) * 2 / res
    return xs, ys, xs, (res, ny, res)


def carve(masks, angles, cam, res, misses=1):
    h, w = masks[0].shape
    xs, ys, zs, dims = grid_points(res, h, w)
    idx = np.indices(dims).reshape(3, -1).T.astype(np.int32)
    pts = np.stack([xs[idx[:, 0]], ys[idx[:, 1]], zs[idx[:, 2]]], 1).astype(np.float32)
    miss = np.zeros(len(pts), np.uint8)
    for a, m in zip(angles, masks):
        u, v, _ = cam.project(pts, a)
        ui, vi = np.rint(u).astype(np.int32), np.rint(v).astype(np.int32)
        ok = (ui >= 0) & (ui < w) & (vi >= 0) & (vi < h)
        hit = np.zeros(len(pts), bool)
        hit[ok] = m[vi[ok], ui[ok]] > 0
        miss += ~hit
        keep = miss <= misses
        idx, pts, miss = idx[keep], pts[keep], miss[keep]
        if not len(pts):
            break
    grid = np.zeros(dims, np.uint8)
    grid[idx[:, 0], idx[:, 1], idx[:, 2]] = 1
    return grid, pts


def agreement(pts, masks, angles, cam, res):
    """Mean IoU between silhouettes and the re-projected volume."""
    if not len(pts):
        return 0.0
    h, w = masks[0].shape
    r = max(1, int(round(w / res * 0.9)))
    ker = np.ones((2 * r + 1, 2 * r + 1), np.uint8)
    scores = []
    for a, m in zip(angles, masks):
        u, v, _ = cam.project(pts, a)
        ui, vi = np.clip(np.rint(u).astype(int), 0, w - 1), np.clip(np.rint(v).astype(int), 0, h - 1)
        sh = np.zeros_like(m)
        sh[vi, ui] = 1
        sh = cv2.dilate(sh, ker)
        union = (sh | m).sum()
        scores.append((sh & m).sum() / union if union else 0)
    return float(np.mean(scores))


def axis_offset(masks):
    n = len(masks)
    if n % 2:
        return 0.0
    w = masks[0].shape[1]
    c = []
    for i in range(n // 2):
        a, b = masks[i].any(0).nonzero()[0], masks[i + n // 2].any(0).nonzero()[0]
        if len(a) and len(b):
            c += [(a[-1] + b[0]) / 2, (a[0] + b[-1]) / 2]
    return float(np.median(c) - (w - 1) / 2) if c else 0.0


def calibrate(masks, angles, log=print):
    h, w = masks[0].shape
    sw = 256
    small = [cv2.resize(m, (sw, round(sw * h / w)), interpolation=cv2.INTER_AREA) for m in masks]
    small = [(s > 0).astype(np.uint8) for s in small]
    step = max(1, len(masks) // 18)
    sub, sa = small[::step], angles[::step]
    off = axis_offset(masks)
    base = Camera(sw, small[0].shape[0], offset=off * sw / w)

    def score(c, res=72, data=(sub, sa)):
        _, p = carve(data[0], data[1], c, res)
        return agreement(p, data[0], data[1], c, res)

    best = (-1, None)
    for d in (1, -1):
        for t in range(0, 33, 4):
            for p in (0.0, 0.1, 0.2, 0.3, 0.4):
                c = base.copy(tilt=math.radians(t), persp=p, direction=d)
                s = score(c)
                if s > best[0]:
                    best = (s, c)
    c = best[1]
    # Coordinate descent on tilt, perspective and axis offset.
    steps = {"tilt": math.radians(2), "persp": 0.06, "offset": 2.0}
    cur = score(c, 96)
    for _ in range(4):
        improved = False
        for k, st in steps.items():
            for sgn in (1, -1):
                v = getattr(c, k) + sgn * st
                if k == "persp" and not 0 <= v <= 0.6:
                    continue
                if k == "tilt" and not 0 <= v <= math.radians(40):
                    continue
                cand = c.copy(**{k: v})
                s = score(cand, 96)
                if s > cur + 1e-4:
                    c, cur, improved = cand, s, True
        if not improved:
            steps = {k: v / 2 for k, v in steps.items()}
    full = c.copy(w=w, h=h, offset=c.offset * w / sw)
    log(f"Camera tilt {math.degrees(full.tilt):.1f}°, perspective {full.persp:.2f}, "
        f"axis offset {full.offset:.0f}px, spin {'+' if full.direction > 0 else '−'}, "
        f"silhouette IoU {cur:.3f}")
    return full, cur


# ----------------------------------------------------------------------------- photometric
def _splat_depth(cam, angle, pts, shape, r=1):
    """Nearest camera depth per pixel from a dense point set (higher z = nearer)."""
    h, w = shape
    u, v, z = cam.project(pts, angle)
    ui, vi = np.rint(u).astype(np.int64), np.rint(v).astype(np.int64)
    ok = (ui >= 0) & (ui < w) & (vi >= 0) & (vi < h)
    flat = vi[ok] * w + ui[ok]
    depth = np.full(h * w, -np.inf, np.float32)
    np.maximum.at(depth, flat, z[ok].astype(np.float32))
    depth = depth.reshape(h, w)
    if r:
        depth = cv2.dilate(depth, np.ones((2 * r + 1, 2 * r + 1), np.uint8))
    return depth


def photo_error(cam, frames_gray, masks, angles, res=112, every=4):
    """Mean absolute grey-level difference between each photo and its two neighbours,
    sampled on the carved hull's front surface. Lower means the camera explains the
    photos better; this is what keeps the texture sharp."""
    h, w = masks[0].shape
    grid, _ = carve(masks, angles, cam, res, 1)
    if grid.sum() < 500:
        return 1e9
    xs, ys, zs, _ = grid_points(res, h, w)
    surf = np.argwhere((grid & ~cv2_erode3d(grid)) > 0)
    spts = np.stack([xs[surf[:, 0]], ys[surf[:, 1]], zs[surf[:, 2]]], 1).astype(np.float32)
    r = int(np.ceil(w / res / 2)) + 1
    n, errs = len(masks), []
    for i in range(0, n, every):
        front = _splat_depth(cam, angles[i], spts, (h, w), r)
        m = cv2.erode(((masks[i] > 0) & np.isfinite(front)).astype(np.uint8), np.ones((9, 9), np.uint8))
        vv, uu = np.nonzero(m)
        vv, uu = vv[::5], uu[::5]
        if not len(vv):
            continue
        P = cam.ray(uu.astype(np.float32), vv.astype(np.float32), front[vv, uu], angles[i])
        for o in (1, -1):
            u2, v2, _ = cam.project(P, angles[(i + o) % n])
            c2 = _sample(frames_gray[(i + o) % n], u2, v2).ravel()
            errs.append(np.abs(frames_gray[i][vv, uu] - c2).mean())
    return float(np.mean(errs)) if errs else 1e9


def refine(cam, frames, masks, angles, log=print):
    """Coordinate descent on tilt, perspective and axis offset by photo-consistency."""
    gray = [cv2.GaussianBlur(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY), (3, 3), 0).astype(np.float32)
            for f in frames]
    every = max(1, len(frames) // 9)
    cur = photo_error(cam, gray, masks, angles, every=every)
    start = cur
    steps = {"tilt": math.radians(2), "persp": 0.05, "offset": 2.0}
    for _ in range(3):
        moved = False
        for k, st in steps.items():
            for sgn in (1, -1):
                v = getattr(cam, k) + sgn * st
                if (k == "persp" and not 0 <= v <= 0.6) or (k == "tilt" and not 0 <= v <= math.radians(40)):
                    continue
                cand = cam.copy(**{k: v})
                e = photo_error(cand, gray, masks, angles, every=every)
                if e < cur - 0.02:
                    cam, cur, moved = cand, e, True
                    break
        steps = {k: v / 2 for k, v in steps.items()} if not moved else steps
    log(f"Photo-consistency refined: tilt {math.degrees(cam.tilt):.1f}°, perspective {cam.persp:.2f}, "
        f"axis offset {cam.offset:.1f}px, neighbour error {start:.1f} → {cur:.1f}")
    return cam, cur


def cv2_erode3d(grid):
    g = grid.astype(bool)
    e = g.copy()
    for ax in range(3):
        e &= np.roll(g, 1, ax) & np.roll(g, -1, ax)
    return e.astype(np.uint8)


# ----------------------------------------------------------------------------- surface
def surface(grid, res, h, w, faces=70000):
    xs, ys, zs, dims = grid_points(res, h, w)
    vol = gaussian_filter(np.pad(grid, 3).astype(np.float32), 1.0)
    verts, tris, _, _ = marching_cubes(vol, 0.5)
    verts -= 3
    verts = (verts - np.array(dims) / 2 + .5) * 2 / res
    m = trimesh.Trimesh(verts, tris, process=True)
    m = max(m.split(only_watertight=False), key=lambda p: len(p.faces))
    trimesh.smoothing.filter_taubin(m, lamb=0.5, nu=-0.53, iterations=25)
    if len(m.faces) > faces:
        import fast_simplification
        v, f = fast_simplification.simplify(m.vertices.astype(np.float32), m.faces.astype(np.int32),
                                            target_reduction=1 - faces / len(m.faces))
        m = trimesh.Trimesh(v, f, process=True)
    m.fix_normals()
    return m


# ----------------------------------------------------------------------------- texture
def _raster_ids(shape, tris2d, order):
    """Triangle id per pixel (painter's algorithm in `order`); -1 where empty."""
    h, w = shape
    img = np.zeros((h, w, 3), np.uint8)
    pts = np.rint(tris2d * 16).astype(np.int32)
    for f in order:
        c = int(f) + 1
        cv2.fillConvexPoly(img, pts[f], (c & 255, (c >> 8) & 255, (c >> 16) & 255), cv2.LINE_8, 4)
    ids = img[..., 0].astype(np.int64) | (img[..., 1].astype(np.int64) << 8) | (img[..., 2].astype(np.int64) << 16)
    return ids - 1


def _sample(img, u, v):
    """Bilinear colour lookup for many points (remap needs maps under 32k rows)."""
    n = len(u)
    if n == 0:
        return np.zeros((0, img.shape[2] if img.ndim == 3 else 1), np.float32)
    width = 4096
    rows = -(-n // width)
    mx = np.full(rows * width, -1, np.float32)
    my = np.full(rows * width, -1, np.float32)
    mx[:n], my[:n] = u, v
    out = cv2.remap(img, mx.reshape(rows, width), my.reshape(rows, width), cv2.INTER_LINEAR,
                    borderMode=cv2.BORDER_REPLICATE)
    return out.reshape(-1, img.shape[2] if img.ndim == 3 else 1)[:n].astype(np.float32)


def _fill_unseen(mesh, vmap, F, tf, seen, color, l0, l1, l2):
    """Colour texels no photo saw (mainly the outsole) by diffusing vertex colours
    from seen surface across the mesh, then interpolating inside each triangle."""
    from scipy import sparse
    nv = len(mesh.vertices)
    orig = vmap[F]  # atlas faces → original vertex ids
    acc = np.zeros((nv, 3))
    cnt = np.zeros(nv)
    for k, l in enumerate((l0, l1, l2)):
        vid = orig[tf[seen], k]
        w = l[seen]
        np.add.at(acc, vid, color[seen] * w[:, None])
        np.add.at(cnt, vid, w)
    known = cnt > 1e-6
    vc = np.zeros((nv, 3))
    vc[known] = acc[known] / cnt[known, None]
    e = mesh.edges_unique
    A = sparse.coo_matrix((np.ones(2 * len(e)), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])),
                          shape=(nv, nv)).tocsr()
    deg = np.asarray(A.sum(1)).ravel() + 1e-9
    have = known.astype(float)
    for _ in range(400):
        num = A @ (vc * have[:, None])
        den = A @ have
        grow = (~known) & (den > 0)
        vc[grow] = num[grow] / den[grow, None]
        have = np.maximum(have, grow.astype(float))
        if have.all():
            break
    un = ~seen
    f = orig[tf[un]]
    return (vc[f[:, 0]] * l0[un, None] + vc[f[:, 1]] * l1[un, None] + vc[f[:, 2]] * l2[un, None])


def bake(mesh, frames, masks, angles, cam, size=2048, log=print):
    import xatlas
    log("Unwrapping UV charts.")
    vmap, faces, uvs = xatlas.parametrize(mesh.vertices.astype(np.float32), mesh.faces.astype(np.uint32))
    V = mesh.vertices[vmap]
    N = mesh.vertex_normals[vmap]
    F = faces.astype(np.int64)
    # Texel → triangle via UV rasterisation, then barycentric position and normal.
    uvpix = np.stack([uvs[:, 0] * size - .5, (1 - uvs[:, 1]) * size - .5], 1)
    ids = _raster_ids((size, size), uvpix[F], range(len(F)))
    ty, tx = np.nonzero(ids >= 0)
    tf = ids[ty, tx]
    a, b, c = uvpix[F[tf, 0]], uvpix[F[tf, 1]], uvpix[F[tf, 2]]
    p = np.stack([tx, ty], 1).astype(np.float64)
    v0, v1, v2 = b - a, c - a, p - a
    den = v0[:, 0] * v1[:, 1] - v1[:, 0] * v0[:, 1]
    den[np.abs(den) < 1e-12] = 1e-12
    l1 = (v2[:, 0] * v1[:, 1] - v1[:, 0] * v2[:, 1]) / den
    l2 = (v0[:, 0] * v2[:, 1] - v2[:, 0] * v0[:, 1]) / den
    l1, l2 = np.clip(l1, 0, 1), np.clip(l2, 0, 1)
    l0 = np.clip(1 - l1 - l2, 0, 1)
    X = (V[F[tf, 0]] * l0[:, None] + V[F[tf, 1]] * l1[:, None] + V[F[tf, 2]] * l2[:, None])
    Nn = (N[F[tf, 0]] * l0[:, None] + N[F[tf, 1]] * l1[:, None] + N[F[tf, 2]] * l2[:, None])
    Nn /= np.linalg.norm(Nn, axis=1, keepdims=True) + 1e-9
    Nn = Nn.astype(np.float32)
    # Turntable cameras never see the outsole from below; colouring it from grazing
    # side views paints the floor shadow onto it. Fill it from neighbours instead.
    down_ok = Nn[:, 1] > -0.45
    X = X.astype(np.float32)
    h, w = masks[0].shape
    K = 3
    topw = np.zeros((len(X), K), np.float32)
    topc = np.zeros((len(X), K, 3), np.float32)
    # Visibility uses the original mesh rasterised per view (painter's, far → near).
    proxy = mesh
    if len(mesh.faces) > 30000:
        import fast_simplification
        pv_, pf_ = fast_simplification.simplify(mesh.vertices.astype(np.float32), mesh.faces.astype(np.int32),
                                                target_reduction=1 - 30000 / len(mesh.faces))
        proxy = trimesh.Trimesh(pv_, pf_, process=False)
    mv, mf = proxy.vertices, proxy.faces
    log(f"Projecting {len(frames)} photos into {len(X):,} texels.")
    for i, (img, m, a) in enumerate(zip(frames, masks, angles)):
        u, v, z = cam.project(mv, a)
        tri = np.stack([u, v], 1)[mf]
        zf = z[mf].mean(1)
        ids_v = _raster_ids((h, w), tri, np.argsort(zf))
        # Depth of the visible surface per pixel, from the face plane at its centroid.
        zbuf = np.where(ids_v >= 0, zf[np.clip(ids_v, 0, None)], -np.inf).astype(np.float32)
        zbuf = cv2.dilate(zbuf, np.ones((3, 3), np.uint8))
        edge = distance_transform_edt(cv2.erode(m, np.ones((3, 3), np.uint8)))
        edge = np.clip(edge / 10.0, 0, 1).astype(np.float32)
        vd = cam.view_dir(a)
        vd = vd / np.linalg.norm(vd)
        cos = (Nn @ vd).astype(np.float32)
        # Only texels facing this photo can take colour from it.
        sel = np.nonzero((cos > 0.2) & down_ok)[0]
        if not len(sel):
            continue
        pu, pv, pz = cam.project(X[sel], a)
        iu, iv = np.rint(pu).astype(np.int32), np.rint(pv).astype(np.int32)
        ok = (iu >= 0) & (iu < w) & (iv >= 0) & (iv < h)
        iu, iv = np.clip(iu, 0, w - 1), np.clip(iv, 0, h - 1)
        vis = ok & (pz >= zbuf[iv, iu] - 0.025)
        wgt = np.where(vis, (cos[sel] ** 4) * edge[iv, iu], 0).astype(np.float32)
        keep = wgt > 0
        sel, wgt, pu, pv = sel[keep], wgt[keep], pu[keep], pv[keep]
        if not len(sel):
            continue
        col = _sample(img, pu, pv)
        # Keep the K best views per texel.
        mn = topw[sel].argmin(1)
        rep = wgt > topw[sel, mn]
        r, m_ = sel[rep], mn[rep]
        topw[r, m_] = wgt[rep]
        topc[r, m_] = col[rep]
    # Sharpen the blend toward the best view.
    wsum = (topw ** 4).sum(1)
    color = (topc * (topw ** 4)[..., None]).sum(1) / np.maximum(wsum, 1e-9)[:, None]
    seen = topw.max(1) > 1e-3
    if (~seen).any() and seen.any():
        color[~seen] = _fill_unseen(mesh, vmap, F, tf, seen, color, l0, l1, l2)
    atlas = np.zeros((size, size, 3), np.uint8)
    atlas[ty, tx] = np.clip(color, 0, 255).astype(np.uint8)
    used = np.zeros((size, size), np.uint8)
    used[ty, tx] = 1
    # Fill rasterisation gaps and bleed chart borders (mean of filled neighbours) so
    # bilinear and mip-mapped lookups never reach an empty texel.
    acc = atlas.astype(np.float32)
    for _ in range(8):
        cnt = cv2.boxFilter(used.astype(np.float32), -1, (3, 3), normalize=False)
        tot = cv2.boxFilter(acc * used[..., None], -1, (3, 3), normalize=False)
        nxt = (cnt > 0) & (used == 0)
        acc[nxt] = tot[nxt] / cnt[nxt][:, None]
        used = used | nxt.astype(np.uint8)
    atlas = np.clip(acc, 0, 255).astype(np.uint8)
    log(f"{seen.mean() * 100:.0f}% of the surface seen directly; the rest is filled from neighbours.")
    rgb = atlas[:, :, ::-1]
    buf = io.BytesIO()
    Image.fromarray(rgb).save(buf, format="JPEG", quality=90)
    buf.seek(0)
    tex = Image.open(buf)
    mat = trimesh.visual.material.PBRMaterial(baseColorTexture=tex, metallicFactor=0.0,
                                              roughnessFactor=0.8, doubleSided=False)
    return trimesh.Trimesh(vertices=V, faces=F, vertex_normals=N, process=False,
                           visual=trimesh.visual.TextureVisuals(uv=uvs, material=mat))


# ----------------------------------------------------------------------------- shape prior
def _side_frame(masks):
    """Index of the photo that shows the shoe most side-on (widest silhouette)."""
    widths = [np.ptp(np.nonzero(m.any(0))[0]) for m in masks]
    return int(np.argmax(widths))


def _toe_points_left(mask):
    """In a side view the heel end is taller (collar); the toe is the lower end."""
    cols = np.nonzero(mask.any(0))[0]
    x0, x1 = cols[0], cols[-1]
    span = x1 - x0
    tops = np.array([np.argmax(mask[:, x] > 0) for x in range(x0, x1 + 1)])
    left = tops[int(span * .05):int(span * .25)].mean()
    right = tops[int(span * .75):int(span * .95)].mean()
    return right < left  # heel (higher top = smaller y) on the right


def prior_views(frames, masks):
    """Two view sets for a multi-view shape model (front, left, back, right), one per
    possible turning sense. Each image is RGBA with the backdrop removed."""
    n = len(frames)
    q = n // 4
    s = _side_frame(masks)
    if not _toe_points_left(masks[s]):
        s = (s + 2 * q) % n
    def rgba(i):
        a = (masks[i] * 255).astype(np.uint8)
        return np.dstack([frames[i][:, :, ::-1], a])
    sets = []
    for d in (1, -1):
        order = {"front": s - d * q, "left": s, "back": s + d * q, "right": s + 2 * q}
        sets.append({k: rgba(v % n) for k, v in order.items()})
    return sets


def _rot(yaw, pitch, roll):
    cy, sy, cp, sp, cr, sr = (np.cos(yaw), np.sin(yaw), np.cos(pitch), np.sin(pitch),
                              np.cos(roll), np.sin(roll))
    ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    rx = np.array([[1, 0, 0], [0, cp, -sp], [0, sp, cp]])
    rz = np.array([[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]])
    return ry @ rx @ rz


UPS = [np.eye(3),                                     # y up (Hunyuan3D, glTF)
       np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]]),  # z up
       np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]]),
       np.array([[0, 1, 0], [-1, 0, 0], [0, 0, 1]]),  # x up
       np.array([[0, -1, 0], [1, 0, 0], [0, 0, 1]]),
       np.array([[1, 0, 0], [0, -1, 0], [0, 0, -1]])]  # upside down


class SilhouetteFit:
    """Fast silhouette IoU of a point set against the turntable masks."""

    def __init__(self, masks, angles, cam, width=128, views=12):
        h, w = masks[0].shape
        self.s = width / w
        self.h, self.w = int(round(h * self.s)), width
        idx = np.linspace(0, len(masks), views, endpoint=False).astype(int)
        self.angles = angles[idx]
        self.masks = [cv2.resize(masks[i], (self.w, self.h), interpolation=cv2.INTER_AREA) > 0
                      for i in idx]
        self.cam = cam.copy(w=self.w, h=self.h, offset=cam.offset * self.s)

    def iou(self, pts):
        total = 0.0
        for a, m in zip(self.angles, self.masks):
            u, v, _ = self.cam.project(pts, a)
            ui, vi = np.rint(u).astype(int), np.rint(v).astype(int)
            ok = (ui >= 0) & (ui < self.w) & (vi >= 0) & (vi < self.h)
            img = np.zeros((self.h, self.w), np.uint8)
            img[vi[ok], ui[ok]] = 1
            img = cv2.morphologyEx(img, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8)) > 0
            union = (img | m).sum()
            total += (img & m).sum() / union if union else 0
        return total / len(self.masks)


def register(mesh, hull_pts, fit, log=print):
    """Place a generated mesh in the turntable frame: try every up axis and 24 headings,
    scaled and centred on the visual hull, then refine rotation, scale and position by
    silhouette IoU (Nelder–Mead). Returns (transform 4×4, iou)."""
    from scipy.optimize import minimize
    raw = mesh.sample(6000).astype(np.float64)
    c0 = raw.mean(0)
    pts = raw - c0
    target_c = hull_pts.mean(0)
    target_r = np.sqrt(((hull_pts - target_c) ** 2).sum(1).mean())
    r0 = np.sqrt((pts ** 2).sum(1).mean())
    pts *= target_r / r0

    def place(x, up):
        R = _rot(x[0], x[1], x[2]) @ up
        return pts @ R.T * np.exp(x[3]) + target_c + x[4:7]
    best = []
    for k, up in enumerate(UPS):
        for yaw in np.radians(np.arange(0, 360, 15)):
            x = np.array([yaw, 0, 0, 0, 0, 0, 0.0])
            best.append((fit.iou(place(x, up)), k, x))
    best.sort(key=lambda t: -t[0])
    out = None
    for score, k, x0 in best[:3]:
        res = minimize(lambda x: -fit.iou(place(x, UPS[k])), x0, method="Nelder-Mead",
                       options={"maxfev": 260, "xatol": 1e-3, "fatol": 1e-4,
                                "initial_simplex": x0 + np.vstack([np.zeros(7), np.diag(
                                    [.12, .06, .06, .05, .03, .03, .03])])})
        if out is None or -res.fun > out[0]:
            out = (-res.fun, k, res.x)
    iou, k, x = out
    R = _rot(x[0], x[1], x[2]) @ UPS[k]
    scale = target_r / r0 * np.exp(x[3])
    T = np.eye(4)
    T[:3, :3] = R * scale
    T[:3, 3] = target_c + x[4:7] - (R * scale) @ c0
    return T, float(iou)


def clean(mesh, faces=70000):
    mesh = trimesh.Trimesh(mesh.vertices, mesh.faces, process=True)
    # Drop floaters but keep real parts (a separate outsole, pull tabs, laces).
    parts = mesh.split(only_watertight=False)
    if len(parts) > 1:
        big = max(p.area for p in parts)
        mesh = trimesh.util.concatenate([p for p in parts if p.area >= 0.02 * big])
    if len(mesh.faces) > faces:
        import fast_simplification
        v, f = fast_simplification.simplify(mesh.vertices.astype(np.float32), mesh.faces.astype(np.int32),
                                            target_reduction=1 - faces / len(mesh.faces))
        mesh = trimesh.Trimesh(v, f, process=True)
    mesh.fix_normals()
    return mesh


# ----------------------------------------------------------------------------- pipeline
def reconstruct(frames, log=print, resolution=224, texture=None, shape_prior=None):
    """frames: BGR images in turntable order. Returns (textured trimesh, metrics).

    shape_prior, if given, is called with view sets from prior_views() and returns one
    generated mesh per set (for example Hunyuan3D-2mv). The best one, once registered to
    the photos, replaces the visual hull when it explains the silhouettes as well."""
    log(f"Matting {len(frames)} photos.")
    masks = [matte(f) for f in frames]
    angles = np.linspace(0, 2 * np.pi, len(frames), endpoint=False)
    log("Calibrating the turntable camera.")
    cam, iou = calibrate(masks, angles, log)
    cam, err = refine(cam, frames, masks, angles, log)
    h, w = masks[0].shape
    log("Carving the visual hull.")
    grid, _ = carve(masks, angles, cam, resolution, misses=1 if len(frames) >= 12 else 0)
    if grid.sum() < 1000:
        raise ValueError("No common volume. Check turntable alignment and frame order.")
    mesh = surface(grid, resolution, h, w)
    engine, fit_iou = PIPELINE, None
    if shape_prior is not None:
        fit = SilhouetteFit(masks, angles, cam)
        hull_pts = mesh.sample(6000)
        hull_iou = fit.iou(hull_pts)
        log("Generating the shape with the multi-view model.")
        candidates = [c for c in shape_prior(prior_views(frames, masks)) if c is not None]
        best = None
        for i, cand in enumerate(candidates):
            T, score = register(cand, hull_pts, fit, log)
            log(f"Shape candidate {i + 1}: silhouette IoU {score:.3f} (hull {hull_iou:.3f}).")
            if best is None or score > best[1]:
                best = (cand, score, T)
        if best and best[1] >= max(0.8, hull_iou - 0.05):
            m = best[0].copy()
            m.apply_transform(best[2])
            mesh, engine, fit_iou = clean(m), PIPELINE_PRIOR, best[1]
            log(f"Using the generated shape ({len(mesh.faces):,} triangles).")
        else:
            log("Generated shape did not match the photos; keeping the visual hull.")
    log(f"Surface: {len(mesh.faces):,} triangles.")
    # The atlas only needs to match the photos' own detail: 2048² already holds more
    # texels than the shoe covers in an 800-pixel photo.
    texture = texture or (2048 if w <= 1000 else 4096)
    out = bake(mesh, frames, masks, angles, cam, texture, log)
    # Sole down, centred, longest side 2 units.
    out.apply_translation(-out.bounds.mean(0))
    out.apply_scale(2 / max(out.extents))
    return out, {"iou": iou, "photo_error": err, "tilt": math.degrees(cam.tilt),
                 "persp": cam.persp, "pipeline": engine, "shape_iou": fit_iou}
