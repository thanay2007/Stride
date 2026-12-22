# Studio reconstruction

## Deploying the current catalogue

The 73 catalogue models are self-contained GLBs stored in Neon Postgres. Each product links to an approved asset through `/api/assets/<id>`. The API checks approval before reading the bytes from `media`. Deploy the app with the same database connection. Viewing the models needs neither a GPU nor a directory of GLBs on the web server.

## Adding products after deployment

Use a complete turntable for each colourway. Compare the finished model with both sides, the toe, heel, collar and outsole. Areas outside the photos, especially the tread and lining, are estimates.

### Run the existing worker on a local GPU

1. Point the workstation's ignored `.env.local` at the deployed Neon database. Install Node.js 22.16+, Git, uv and the NVIDIA driver. Stop other Studio workers on this queue before starting the local one.
2. Run `npm run studio:local` in the project directory. It prepares Python and PyTorch, fetches Hunyuan3D-2mv and its decoder, then starts the local store and worker. Allow several GB for the first download. Later runs reuse installed packages and cached weights.
3. Open **Admin → 3D Studio** on the **local** store. Choose the new product and build it. This keeps the downloaded turntable frames on the same machine as the worker. If starting jobs from a remote web server, both processes need a shared persistent `STRIDE_DATA` directory.
4. The worker fits a shape to the photo outlines, bakes colour from the turntable, uploads the GLB to Neon and automatically links successful Spin builds. Refresh the deployed product page and choose **3D model**.

Postgres jobs clean up generated meshes after successful storage. Input JPEGs and logs can remain for diagnosis. SQLite development uses a local model file. After stopping the worker, you can remove the generated `.venv-gpu` and `third_party/Hunyuan3D-2` directories to reclaim space. The next local GPU run installs them again. Hugging Face maintains a separate shared weights cache.

### Run a model on a cloud GPU

Host an image-to-3D model such as Microsoft TRELLIS on a GPU service. For a manual workflow, submit the product photo to that service, export the textured mesh as a self-contained GLB, then upload and approve it in the deployed admin. Use the file limits below. Check the model's licence and the provider's image retention terms before sending catalogue photos.

Automating this option requires a new worker adapter. The current worker has no TRELLIS endpoint. Have the adapter send the selected photos from private storage, save the provider job ID for retries, poll for completion, validate the returned GLB and stage it for review. Keep provider credentials on the server. Preserve the current product model until approval.

## Capture

For the CPU turntable prefer 30–80 distinct JPEGs, 480 pixels or more on the short edge, at most 24 megapixels each, under 125 MB combined. Put the shoe on a level turntable against a contrasting uniform background. Use a fixed distant camera, long focal length, even lighting, constant framing and a complete revolution in equal angular increments. Keep the spin axis in the centre of the image. Use the lateral profile for frame zero. Number files in order and omit the repeated final view. Do not include the turntable surface in the silhouette.

For an existing model upload one self-contained GLB under 25 MB with embedded PNG or JPEG textures, ordinary triangle geometry and no external references. Review the geometry, texture alignment, orientation and lighting. Approving a version changes the linked product viewer. Rejecting a pending asset leaves the current model unchanged. Select a printable panel in Admin → Stickers after approval. See the README for instant estimates, sparse capture and optional GPU modes.

## Method

The separate Python process claims a durable job and checks JPEG readability, sharpness, light and repeated views. OpenCV separates the largest foreground region by its colour difference from the backdrop. Assuming orthographic projection and known turntable angles, a voxel receives one vote per silhouette. Marching cubes extracts the visual hull at 224 voxels across. Trimesh repairs normals and applies Taubin smoothing. Each face uses its most frontal source among eight views. A 4096-pixel-wide UV atlas preserves more local detail than per-vertex colour. Atlas seams and projection errors can remain. Reviewers see actual stages when refreshing the admin page. Worker interruption during a job needs manual review and resubmission.

This classical method cannot recover a hidden shoe interior. Thin laces, white materials on pale backgrounds, wrong image order, camera tilt and shadows can corrupt the hull. Surface colour is approximate and can bleed across edges. It has no learned model or material inference.

The separate experimental [COLMAP](https://colmap.github.io/cli.html) mode targets COLMAP 3.9 with CUDA on PATH. Move the camera around a stationary shoe, preserving background features and intrinsics. It runs SIFT matching, incremental camera estimation, a 75% registration check, dense stereo, depth fusion and Poisson extraction. It can include background geometry. This path was not run and requires cleanup and validation before use. The CPU Docker image does not bundle COLMAP.

## Controlled evaluation

Run `python services/reconstruction/evaluate.py` from the project root with the worker dependencies installed. This rasterizes 36 orthographic images of Shopify’s sample, then reconstructs the mesh from those images alone. The reference mesh is used for synthesis and scoring. Six intermediate angles are held out. Mean mask IoU is the intersection area divided by union area averaged over those angles. The symmetric distance is the mean of the two directed nearest-neighbour averages using 20,000 seeded surface samples per mesh divided by reference length. Evaluation uses the common generated coordinates before viewer normalization.

| Local run | Result |
|---|---:|
| Mean held-out silhouette IoU | 0.95391 |
| Symmetric distance / shoe length | 0.01521 |
| Output triangles | 100,144 |
| GLB bytes | 4,923,476 |
| Reconstruction and export | 5.713 s |

![Actual synthetic reconstruction rendered in private admin review](turntable.png)

[Example GLB](reconstruction.glb) · [Raw results](benchmark.json) · [Evaluator](../services/reconstruction/evaluate.py)

These measurements cover one synthetic object under known cameras. No physical capture, independent product split or GPU comparison was performed. Future evaluation should split by identity, measure real pose failures and compare matched views and geometry on appropriately licensed footwear. Potential research baselines include [NeRF](https://arxiv.org/abs/2003.08934), [Gaussian splatting](https://github.com/graphdeco-inria/gaussian-splatting) and [InstantMesh](https://github.com/TencentARC/InstantMesh). They are not bundled. Verify framework, weight and dataset licenses separately before adding any of them.
