import cv2
import numpy as np
import pytest
import sqlite3
import trimesh
from worker import process, segment


def test_background_only():
    with pytest.raises(ValueError):
        segment(np.full((500, 600, 3), 255, np.uint8))


@pytest.mark.parametrize("views", [8,36])
def test_turntable(tmp_path,views):
    job = "a"*36
    folder = tmp_path/job
    folder.mkdir()
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE assets(id TEXT,kind TEXT,status TEXT,detail TEXT)")
    db.execute("INSERT INTO assets VALUES(?,'Turntable','Queued','')", (job,))
    for i, angle in enumerate(np.linspace(0, 2*np.pi, views, endpoint=False)):
        img = np.full((480, 640, 3), 255, np.uint8)
        radius = int(np.hypot(235*np.cos(angle), 86*np.sin(angle)))
        cv2.ellipse(img, (320, 240), (radius, 108), 0, 0, 360, (i*5, 82, 20), -1)
        # Asymmetric painted registration mark distinguishes opposite views.
        cv2.circle(img, (320 + int(60*np.cos(angle)), 240+int(68*np.sin(angle))), 19, (20, 210, 60), -1)
        cv2.imwrite(str(folder/f"{i:03}.jpg"), img)
    assert process(db, tmp_path)
    status, detail = db.execute("SELECT status,detail FROM assets").fetchone()
    assert status == "Review", detail
    shoe = trimesh.load_scene(folder/"model.glb").to_geometry()
    assert len(shoe.faces)>100
    assert np.allclose(shoe.extents, [2, .92, .73], atol=.1)
    assert not process(db, tmp_path)


def test_missing_neural_worker(monkeypatch, tmp_path):
    from worker import neural
    monkeypatch.delenv("TRIPOSR_PYTHON", raising=False)
    with pytest.raises(RuntimeError, match="TRIPOSR_ROOT"):
        neural(tmp_path, "TripoSR", lambda *_: None)


def test_retail_turntable_calibration():
    """StockX-style capture: camera tilted down, axis off centre, reversed spin."""
    from worker import calibrate, project, view_direction
    shoe = trimesh.util.concatenate([
        trimesh.creation.box((1.4, .45, .55)),
        trimesh.creation.box((.5, .5, .5), trimesh.transformations.translation_matrix((-.45, .35, 0))),
    ])
    true = {"elevation": np.radians(15), "offset": 20.0}
    shape = (480, 720)
    angles = np.linspace(0, 2*np.pi, 36, endpoint=False)
    masks = []
    for a in -angles:
        x, y = project(shoe.vertices, a, shape, true)
        tri = np.stack((x, y), 1).astype(np.int32)[shoe.faces]
        mask = np.zeros(shape, np.uint8)
        for t in tri:
            cv2.fillConvexPoly(mask, t, 1)
        masks.append(mask)
    camera, direction, agreement = calibrate(masks, angles)
    assert direction == -1
    assert abs(np.degrees(camera["elevation"]) - 15) <= 4
    assert abs(camera["offset"] - 20) <= 3
    assert agreement > .8


def test_retail_pipeline_v2(tmp_path):
    """A StockX-style 'Spin' job runs pipeline v2: perspective camera from above,
    reversed spin, painted panels. The model must come back textured, in proportion,
    with the panel colours on the right sides."""
    from spin import Camera, PIPELINE_PRIOR
    job = "b"*36
    folder = tmp_path/job
    folder.mkdir()
    shoe = trimesh.util.concatenate([
        trimesh.creation.box((1.3, .42, .5)),
        trimesh.creation.box((.45, .42, .46), trimesh.transformations.translation_matrix((-.42, .38, 0))),
    ])
    # Paint the +z side red and the -z side blue, everything else grey.
    normals = shoe.face_normals
    colours = np.where(normals[:, 2:3] > .5, [30, 30, 200], np.where(normals[:, 2:3] < -.5, [200, 60, 30], [150, 150, 150]))
    cam = Camera(800, 600, tilt=np.radians(10), persp=.12, offset=12, direction=-1)
    angles = np.linspace(0, 2*np.pi, 36, endpoint=False)
    for i, a in enumerate(angles):
        img = np.full((600, 800, 3), 255, np.uint8)
        u, v, z = cam.project(shoe.vertices*.8, a)
        tri = np.stack((u, v), 1)[shoe.faces]
        zf = z[shoe.faces].mean(1)
        light = .6 + .4*np.clip(normals @ cam.view_dir(a)/np.linalg.norm(cam.view_dir(a)), 0, 1)
        for f in np.argsort(zf):
            if normals[f] @ cam.view_dir(a) <= 0:
                continue
            cv2.fillConvexPoly(img, np.rint(tri[f]*16).astype(np.int32), (colours[f]*light[f]).tolist(), cv2.LINE_AA, 4)
        # Fine texture so frames pass the focus check and stay distinguishable.
        cv2.putText(img, str(i), (20, 580), cv2.FONT_HERSHEY_SIMPLEX, .6, (200, 200, 200), 1)
        cv2.imwrite(str(folder/f"{i:03}.jpg"), img)
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE assets(id TEXT,product TEXT,kind TEXT,status TEXT,detail TEXT,pipeline INTEGER DEFAULT 1)")
    db.execute("CREATE TABLE products(id TEXT,model TEXT,region TEXT)")
    db.execute("INSERT INTO products VALUES('shoe',NULL,NULL)")
    db.execute("INSERT INTO assets(id,product,kind,status,detail) VALUES('old','shoe','Spin','Review','')")
    db.execute("INSERT INTO assets(id,product,kind,status,detail) VALUES(?,'shoe','Spin','Queued','')", (job,))
    assert process(db, tmp_path)
    status, detail, pipeline = db.execute("SELECT status,detail,pipeline FROM assets WHERE id=?", (job,)).fetchone()
    assert status == "Approved", detail
    assert detail.startswith("Pipeline v2") and pipeline == PIPELINE_PRIOR
    # Finished turntable models go live and supersede older ones still in review.
    assert db.execute("SELECT model FROM products").fetchone()[0] == "/api/assets/" + job
    assert db.execute("SELECT status FROM assets WHERE id='old'").fetchone()[0] == "Rejected"
    model = trimesh.load(folder/"model.glb", force="mesh")
    ext = np.sort(model.extents)
    assert np.allclose(ext, np.sort([2, .8/1.3*2, .5/1.3*2]), atol=.18), ext
    tex = np.asarray(model.visual.material.baseColorTexture.convert("RGB")).reshape(-1, 3).astype(int)
    # Both painted sides made it into the atlas.
    assert ((tex[:, 0] > 150) & (tex[:, 2] < 90)).mean() > .02
    assert ((tex[:, 2] > 150) & (tex[:, 0] < 90)).mean() > .02


def test_shape_prior_registration():
    """Pipeline v3 plumbing: view sets go to the shape model, the returned mesh (in an
    arbitrary pose and scale, like Hunyuan3D-2mv output) is registered to the photos and
    wins over the hull; a decoy shape is rejected."""
    from spin import Camera, reconstruct, PIPELINE_PRIOR
    shoe = trimesh.util.concatenate([
        trimesh.creation.box((1.3, .42, .5)),
        trimesh.creation.box((.45, .42, .46), trimesh.transformations.translation_matrix((-.42, .38, 0))),
    ])
    shoe.apply_scale(.8)
    cam = Camera(800, 600, tilt=np.radians(10), persp=.12, offset=-8, direction=1)
    angles = np.linspace(0, 2*np.pi, 24, endpoint=False)
    frames = []
    shade = (60 + 150*np.abs(shoe.face_normals)).astype(int)
    for i, a in enumerate(angles):
        img = np.full((600, 800, 3), 255, np.uint8)
        u, v, z = cam.project(shoe.vertices, a)
        tri = np.stack((u, v), 1)[shoe.faces]
        for f in np.argsort(z[shoe.faces].mean(1)):
            cv2.fillConvexPoly(img, np.rint(tri[f]*16).astype(np.int32), shade[f].tolist(), cv2.LINE_AA, 4)
        cv2.putText(img, str(i), (20, 580), cv2.FONT_HERSHEY_SIMPLEX, .6, (200, 200, 200), 1)
        frames.append(img)
    seen = {}

    def prior(sets):
        seen["sets"] = sets
        guess = shoe.copy()
        guess.apply_transform(trimesh.transformations.rotation_matrix(2.2, [0, 1, 0]))
        guess.apply_scale(1.7)
        guess.apply_translation([.3, -.2, .1])
        return [guess, trimesh.creation.icosphere(2)]
    mesh, info = reconstruct(frames, resolution=128, texture=512, shape_prior=prior)
    assert len(seen["sets"]) == 2 and set(seen["sets"][0]) == {"front", "left", "back", "right"}
    assert seen["sets"][0]["left"].shape == (600, 800, 4)
    assert info["pipeline"] == PIPELINE_PRIOR and info["shape_iou"] > .9, info
    assert np.allclose(np.sort(mesh.extents), np.sort([2, .8/1.3*2, .5/1.3*2]), atol=.12)


def test_publish_finished_model(tmp_path):
    """A model finished outside the queue is uploaded and put live exactly once."""
    import json
    from worker import publish_finished
    job = "c"*36
    (tmp_path/job).mkdir()
    (tmp_path/job/"final.glb").write_bytes(trimesh.creation.box().export(file_type="glb"))
    (tmp_path/job/"final.json").write_text(json.dumps(
        {"pipeline": 4, "shape_iou": .95, "photo_error": 9.1, "faces": 12}))
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE assets(id TEXT,product TEXT,kind TEXT,status TEXT,detail TEXT,pipeline INTEGER)")
    db.execute("CREATE TABLE products(id TEXT,model TEXT,region TEXT)")
    db.execute("INSERT INTO products VALUES('shoe',NULL,NULL)")
    db.execute("INSERT INTO assets VALUES(?,'shoe','Spin','Review','',2)", (job,))
    publish_finished(db, tmp_path)
    assert db.execute("SELECT status,pipeline FROM assets").fetchone() == ("Approved", 4)
    assert db.execute("SELECT model FROM products").fetchone()[0] == "/api/assets/" + job
    db.execute("UPDATE products SET model=NULL")
    publish_finished(db, tmp_path)
    assert db.execute("SELECT model FROM products").fetchone()[0] is None


def test_saved_shapes_are_reused(tmp_path):
    from worker import saved_shapes
    a, b = tmp_path/"a", tmp_path/"b"
    for folder in (a, b):
        folder.mkdir()
        (folder/"000.jpg").write_bytes(b"same photo")
    assert saved_shapes(b) == []
    (a/"prior_0.glb").write_bytes(b"x")
    assert saved_shapes(b) == [a/"prior_0.glb"]
    (b/"001.jpg").write_bytes(b"another view")
    assert saved_shapes(b) == []
