"""Generate a controlled orthographic turntable and measure unseen silhouettes."""
import json
import time
from pathlib import Path
import cv2
import numpy as np
import trimesh
from scipy.spatial import cKDTree
from worker import project, turntable

TARGET = Path(".data/benchmark")
SHAPE = (540, 800)


def render(mesh, angle, colors=None):
    background = np.full((*SHAPE, 3), 255, np.uint8)
    x, y = project(mesh.vertices, angle, SHAPE)
    triangles = np.stack((x, y), axis=1).astype(np.int32)[mesh.faces]
    depth = mesh.triangles_center @ [-np.sin(angle), 0, np.cos(angle)]
    if colors is None:
        mask = np.zeros(SHAPE, np.uint8)
        for tri in triangles:
            cv2.fillConvexPoly(mask, tri, 1)
        return mask.astype(bool)
    for i in np.argsort(depth):
        cv2.fillConvexPoly(background, triangles[i], colors[i])
    return background


def main():
    TARGET.mkdir(exist_ok=True, parents=True)
    shoe = trimesh.load_scene("public/studio.glb").to_geometry()
    shoe.apply_translation(-shoe.bounds.mean(axis=0))
    shoe.apply_scale(1.65/max(shoe.extents))
    colors = (shoe.visual.to_color().vertex_colors[shoe.faces, :3].mean(axis=1)*.83)
    colors = colors[:, ::-1].astype(int).tolist()
    step = 2*np.pi/36
    for i in range(36):
        image = render(shoe, i*step, colors)
        cv2.imwrite(str(TARGET/f"{i:03}.jpg"), image)
    start = time.perf_counter()
    hull = turntable(TARGET, print)
    out = TARGET/"reconstruction.glb"
    hull.export(out)
    duration = time.perf_counter()-start
    a = trimesh.sample.sample_surface(shoe, 20000, seed=713)[0]
    b = trimesh.sample.sample_surface(hull, 20000, seed=714)[0]
    mean_distance = (cKDTree(a).query(b)[0].mean()+cKDTree(b).query(a)[0].mean())/2
    scores = []
    for angle in np.arange(0, 36, 6)*step + step/2:
        ref, pred = render(shoe, angle), render(hull, angle)
        scores.append(float((ref & pred).sum()/(ref | pred).sum()))
    result = dict(views=36, held_out_views=len(scores), resolution=224,
                  source="Shopify MaterialsVariantsShoe", triangles=len(hull.faces),
                  seconds=round(duration, 3), glb_bytes=out.stat().st_size,
                  mean_silhouette_iou=round(float(np.mean(scores)), 5),
                  symmetric_mean_distance_over_length=round(float(mean_distance/1.65), 5))
    print(result)
    Path("docs/benchmark.json").write_text(json.dumps(result, indent=2)+"\n")


if __name__ == "__main__":
    main()
