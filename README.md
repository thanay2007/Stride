# STRIDE

An India-focused footwear shop with Packet catalog imports, Neon Postgres, a 3D editor and an admin console. Checkout is for testing. Store prices and quantities are illustrative. There is no physical fulfilment.

## Start

Use Node 22.16+ and Python 3.12. This workspace already has an ignored .env.local with the Packet key and Neon URLs. Do not replace that file. Double-click Run-STRIDE.cmd on Windows or run the following commands in the project directory.

```sh
npm ci
npm run db:migrate
npm run dev
```

For a fresh installation, copy .env.example to .env.local first. Set DATABASE_URL to a pooled connection and DATABASE_URL_UNPOOLED to a direct connection for migrations. Without DATABASE_URL the app opens a separate local SQLite database. New installations start with an empty catalogue. Test fixtures are isolated in tests/fixtures.ts.

Open **Admin** in the site footer and sign in with the built-in local admin: username `admin`, password `Admin@1234`. Change them with STRIDE_ADMIN_USER and STRIDE_ADMIN_PASSWORD in .env.local, and set `STRIDE_ADMIN_PASSWORD=off` before putting the store online, because these defaults are public. `node scripts/admin.mjs <email>` still grants admin to a registered account. Use a different email for customer testing.

## Retail operations

- **Import** searches [Packet's StockX catalog](https://pckt.sh/docs) using PCKT_API_KEY on the server. Preview a result, choose the cover, enter an INR price and import a draft. Provider IDs and SKUs prevent duplicate inserts. Missing fields must be completed before publication. Search and details use credits. Storefront traffic reads saved data.
- **Products** controls the description, fit, SKU, gallery, publication, sale and regular prices, release label and UK 4–12 quantities. New imports have zero inventory. The initial 20 products in this workspace have randomized demo inventory. The optional npm run stock:demo command is a one-time initializer for untouched imports. It refuses repeat runs.
- **Sales** applies or ends a discount on selected items and manages checkout codes. **Campaigns** controls the header slides, feature selection, section order, visibility, scroll feature and sale banner. The big slide title comes from the product name (type your own to override it). Save and preview a draft before publishing.
- **3D Studio** lists every pair in the catalogue with its 3D state. **Build missing** queues what is not finished; completed models go live on their product pages by themselves. Open a pair to turn the model around or build it again. Uploaded models stay private until approved.
- **Stickers** has 23 original designs. Everything is on by default; tap one to hide it from customers. Below, click an approved mesh to place a print, adjust its width and save. A design can combine a sticker, symbol, lettering, font and colors. The editor adds ₹750. Order details retain the model version and print data.
- **Orders** supports cancellation before unpaid fulfilment, fulfilment steps, tracking and design export. **Payments** lists payment states. **Audit** shows recent admin changes.

### Loading more brands and activities

`npm run catalog:discover` searches Packet for about 40 popular lines across Nike, Jordan, Adidas, Puma, New Balance, ASICS, Onitsuka Tiger, Vans, Converse, Hoka, On, Salomon, Reebok and Saucony, and assigns Running, Basketball, Skateboarding, Trail or Lifestyle. Apply the new migration first. Each search and product detail uses credits and runs about 7 seconds apart. Responses are cached in .data/packet, so a re-run never pays twice.

```sh
npm run db:migrate
npm run catalog:discover -- --spin-only                  # 360° frames for products already imported, free
npm run catalog:discover -- --dry                        # preview what would be imported
npm run catalog:discover -- --per 2 --publish --demo-stock
npm run catalog:discover -- --brands "Puma,Hoka" --per 3 --publish --demo-stock
```

`--per` sets pairs per search line, `--max` caps the run (default 80), `--publish` makes complete listings live and `--demo-stock` assigns illustrative UK 5–11 quantities (never copied from StockX).

### Real 3D models from the 360° photos (pipeline v4)

Every imported pair with a StockX turntable (36 or 72 photos) gets a `Spin` build queued automatically. To build the rest, use **Admin → 3D Studio → Build missing** or `npm run catalog:discover -- --spin-only --build-3d`. Run-STRIDE.cmd starts the worker and applies database migrations. The worker (`services/reconstruction/spin.py`):

1. **Cut-out**: removes the white backdrop with a flood fill and GrabCut, then the soft floor shadow, which would otherwise become a disc fused to the sole.
2. **Calibration**: fits a perspective turntable camera to every silhouette and refines it, including the turning direction, by how well each photo predicts its neighbours.
3. **Shape**: four of the photos go to **Hunyuan3D-2mv turbo** on the GPU (fp16, one stage at a time, 6 GB is enough). The result is registered with separate length, height and width scales, then bent on a 3D lattice until its outline matches every photo. This gives real collars, laces and tabs.
4. **Texture**: each texel is coloured only from photos that actually see it. The lining is filled in and darkened with depth, and the outsole takes the rubber colour seen around its rim. StockX never photographs the bottom, so tread patterns are not reproduced.

Shapes are kept in `.data/<job>/prior_*.glb` and reused when the same photos are built again. If the GPU is busy the job retries, then fails with a clear message instead of settling for a rough shape. Without the GPU environment the worker carves the shape from the silhouettes alone (collar closed over).

### GPU environment

TRELLIS.2 needs a 24 GB GPU on Linux, TRELLIS 16 GB, and Hunyuan3D-2.1 10 GB for shape plus 21 GB for texture, so STRIDE uses Hunyuan3D-2mv for shape only and the real photos for texture.

To install it, double-click **Setup-3D-GPU.cmd**. It creates `.venv-gpu` with PyTorch 2.6 (CUDA 12.4), installs `third_party/Hunyuan3D-2` (shape code only), downloads about 5 GB of weights and runs a test generation. Then restart Run-STRIDE.cmd; the worker uses the GPU environment automatically. To use the CPU only, set `STRIDE_3D_ENGINE=v2`. Logs for each job are in `.data/<job>/prior.log`.

Hunyuan3D-2 code and weights are under the Tencent Hunyuan Non-Commercial License (not licensed in the EU, UK or South Korea). Keep GPU-built models to this demo, or use the CPU mode for anything commercial. The TRELLIS, TRELLIS.2 and Hunyuan3D-2.1 checkouts in `third_party/` are kept for reference.

### Sneaks-API as a second source

`--source both` (default) also asks [Sneaks-API](https://github.com/druv5319/Sneaks-API) for StockX style codes and merges them with Packet results. Each Sneaks find is looked up on Packet by style code for the full record and turntable. With `--source sneaks` it imports from Sneaks data alone (no Packet credits). Install it first with `npm install --save-dev sneaks-api`. The package dates from 2022 and searches StockX through an old public Algolia key; if that no longer answers, the script says so and carries on with Packet.

### 360° view and customisation

Products with a StockX turntable show a photographic 360° view (36 or 72 real frames) under **3D · 360°**. Single-photo estimated meshes are only offered where no turntable exists, with the camera limited to the side they were built from. Every product has **Customise this pair**: lettering, a sticker, a symbol, print and fabric colours, drag-to-place on the product photo. Pairs with an approved print area on a full GLB can also preview the design on the 3D model. The old /customize links redirect to the product page.

Bulk CLI import accepts Packet product UUIDs and a configured STRIDE_USD_INR rate. For example, run `npm run catalog:import -- <uuid>` to create a draft. The initial import used USD retail × 92.31, rounded to whole rupees, using a [Frankfurter reference rate](https://api.frankfurter.dev/v1/2026-12-18?base=USD&symbols=INR) dated 18 December 2026. These are editable store prices. StockX market availability is never used as stock. Product photos, descriptions and marks belong to their respective owners. Confirm licensing before commercial use.

## Payment sandbox

The blank Razorpay entries are ready in .env.local. Set RAZORPAY_KEY_ID beginning with rzp_test_, RAZORPAY_KEY_SECRET and a separate RAZORPAY_WEBHOOK_SECRET. Restart Next.js. Register a reachable HTTPS /api/payments/webhook for payment.captured and refund.processed. See [Razorpay checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) and [webhook verification](https://razorpay.com/docs/webhooks/validate-test/).

Cash on delivery creates an unpaid test order. Online checkout validates signatures. Only a captured webhook matching the provider order, amount and INR records payment. Pending orders can reopen checkout. Reservations expire after 20 minutes on subsequent traffic. Late captures require manual reconciliation. Full processed refunds are tracked. Partial refund accounting and initiating refunds remain manual. Live sandbox checkout has not been exercised with provider keys.

## Reconstruction

A single clear side photo with margins and a plain backdrop generates an immediate textured GLB estimate in the web process. A background flood fill isolates the silhouette and measured vertical profiles constrain elliptical cross-sections. The reverse side is mirrored. Depth, underside and top surfaces are approximate. This mode uses geometry and image processing. Inspect every model before publishing it.

For multi-view and optional neural jobs run the worker in a second terminal.

```sh
uv venv --python 3.12
uv pip install -r services/reconstruction/requirements.txt
uv run --no-project python services/reconstruction/worker.py
```

The CPU turntable accepts 4–80 equally spaced JPEGs. Prefer 30 or more. See [capture guidance and synthetic evaluation](docs/studio.md). The worker needs the same database and STRIDE_DATA directory as the web process. Keep the directory private. Polling consumes database compute while the worker is running.

Optional GPU paths require separately installed dependencies. [COLMAP](https://github.com/colmap/colmap) uses overlapping views from a moving camera. For [TripoSR](https://github.com/VAST-AI-Research/TripoSR) set TRIPOSR_ROOT to a trusted checkout and TRIPOSR_PYTHON to its Python executable with weights and dependencies ready. Nerfacto and Splatfacto call Nerfstudio CLI tools with COLMAP camera estimation and [TSDF export](https://docs.nerf.studio/quickstart/export_geometry.html). These three neural adapters are experimental and unverified on this laptop. No neural quality or speed results are claimed.

## Architecture and tests

```mermaid
flowchart LR
  Browser --> Next[Next.js storefront and admin]
  Next --> DB[(Neon Postgres)]
  Next --> Packet
  Next --> Razorpay
  Next --> Files[Private capture folders]
  Files --> Worker[Python worker]
  Worker --> DB
```

[Postgres schema](migrations/001_store.sql) and [SQLite schema](lib/schema.ts) cover products, size inventory, photo references, media, users and sessions, saved baskets, addresses, reviews, offers, orders, payment events, assets, CMS settings and audit data. Checkout validates prices, design versions and stock inside a transaction. Prices are integral INR with conversion to paise at the payment boundary. Product covers and GLBs are stored in the database. Alternate views reference provider URLs. Capture inputs and local email remain under STRIDE_DATA. Configure SMTP_URL, MAIL_FROM and HTTPS STORE_ORIGIN to replace the private outbox.

Run `docker compose --env-file .env.local up --build` after migrations for a web server and CPU worker sharing a volume. Keep credentials outside Docker images. Docker deployment is unverified. For a local production build run npm run build then npm start.

```sh
npm run typecheck
python -m pytest services/reconstruction -q
python services/reconstruction/evaluate.py
npm run build
npm test
```

Set STRIDE_WORKER_TEST to the Python executable before npm test to enable the browser turntable test. Playwright uses a separate SQLite store. See [implementation status](docs/status.md).

The [Materials Variants Shoe](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/MaterialsVariantsShoe) test fixture is © 2021 Shopify under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Magic UI Marquee](https://magicui.design/docs/components/marquee) was adapted under its [MIT notice](docs/MagicUI-LICENSE). The original generated shoe fixtures are kept for regression testing. Archivo and Manrope are distributed by Fontsource under the SIL Open Font License.
