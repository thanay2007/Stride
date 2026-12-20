import cv2
import numpy as np
import pytest
import sqlite3
import trimesh
from worker import process, segment


def test_background_only():
    with pytest.raises(ValueError):
        segment(np.full((500, 600, 3), 255, np.uint8))


def test_turntable(tmp_path):
    job = "a"*36
    folder = tmp_path/job
    folder.mkdir()
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE assets(id TEXT,kind TEXT,status TEXT,detail TEXT)")
    db.execute("INSERT INTO assets VALUES(?,'Turntable','Queued','')", (job,))
    for i, angle in enumerate(np.linspace(0, 2*np.pi, 36, endpoint=False)):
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
