# STRIDE

A running footwear demo for India. Browse a release, save a design, choose a UK size, place an unpaid delivery order and review the order in the retail console.

![Storefront at desktop width](docs/home.png)

## Run on Windows

Install Node.js 22.16+ with npm and either uv or Python 3.12. Double-click **Run-STRIDE.cmd** in the root folder. The first launch needs internet for packages. It installs project dependencies, builds the storefront, finds an available localhost port from 3000 to 3019, starts the web server and Studio worker, then opens the store. Keep the window open. Ctrl+C stops both processes. Use `Run-STRIDE.cmd --no-browser` to skip opening a tab or `Run-STRIDE.cmd --check` for a temporary startup check.

For development use `npm ci` followed by `npm run dev`. In a second terminal run the following from the repository root.

```sh
uv venv --python 3.12
uv pip install -r services/reconstruction/requirements.txt
uv run --no-project python services/reconstruction/worker.py
```

The first web request initializes SQLite, applies schema migrations and seeds 11 demonstration pairs. No external keys are required. To create an administrator, register your own account at `/register`, then grant that specific account privileges from the project folder.

```sh
node scripts/admin.mjs your-registered-email@example.com
```

Visit `/admin` to manage products, size inventory, orders, featured slides, customer messages and reconstruction jobs. No shared admin password is shipped. Set the same STRIDE_DATA environment variable on all processes if you change the default .data directory.

Admins can upload product photos, select a cover and save campaign drafts before publishing. Customers can save delivery addresses and use them at checkout. For local password resets and demo order confirmations, test messages are saved in `.data/outbox`. Set SMTP_URL, MAIL_FROM and the HTTPS STORE_ORIGIN in `.env.local` to send through an SMTP provider. Treat the outbox as private data.

## Try the store

- Swipe or use the campaign arrows, pause the floating shoe, then scroll through releases and the pinned Vaporfly feature. [Phone preview](docs/phone.png).
- Filter the catalogue by activity, brand, size or availability. Try a guest order with fictional Indian delivery details. The order shows **Unpaid**. There is no shipment.
- The Chicago listing has an estimated 3D preview fitted to the lateral illustration. [Source for the fitted mesh](services/reconstruction/chicago.py). Its width, inner panels, tongue, laces, sole and heel are artistic estimates. Use the 360° control to spin or pause, drag to inspect, zoom in, or reset the camera.
- At `/customize`, rotate the Studio Runner, choose a tint and add up to ten characters plus one symbol to its outer heel. Save and reopen a design from your account. A customised order snapshots the design and adds ₹750.
- Use `/admin/studio` to review a GLB or queue a reconstruction. [Capture instructions and actual benchmark](docs/studio.md).

![Lettering on the outer heel](docs/heel.png)

## Payment sandbox

Copy .env.example to .env.local. Set RAZORPAY_KEY_ID to a test key beginning with rzp_test_, set RAZORPAY_KEY_SECRET and configure a separate RAZORPAY_WEBHOOK_SECRET. Register a reachable HTTPS webhook at `/api/payments/webhook` for payment.captured. Restart the app. Choose Razorpay test at checkout. Use only test credentials and data.

Order creation runs on the server. Only a signed captured-payment webhook matching provider order, amount and INR changes payment to Paid. Reload order history to see webhook updates. Pending reservations expire after 20 minutes on subsequent store traffic. A late capture enters Needs refund for manual reconciliation. Refunds are not automated. No provider credentials were supplied for live sandbox verification. [Razorpay test integration](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) and [webhook verification](https://razorpay.com/docs/webhooks/validate-test/).

## Architecture and deployment

```mermaid
flowchart LR
  Client[Browser] --> Web[Next.js storefront and admin]
  Web --> API[TypeScript route handlers]
  API --> DB[(SQLite WAL)]
  API --> Files[(Private job folders)]
  API --> Razorpay[Razorpay test]
  Razorpay --> API
  DB <--> Worker[Python worker]
  Files <--> Worker
```

The App Router renders the initial catalogue and user state on the server. Local fonts, Motion, GSAP ScrollTrigger, native page transitions, a Magic UI marquee and on-demand React Three Fiber keep WebGL out of initial shopping routes. The [SQL migration](lib/schema.ts) and [seed](lib/seed.ts) run inside a transaction. Users have sessions and baskets. Inventory uses product and size as a composite key. Order rows hold immutable line snapshots. Asset records link products to private files. The worker claims queued records atomically.

The JSON POST endpoints in [the commerce router](app/api/%5Baction%5D/route.ts) cover register, login, logout, add, quantity, wish, save, checkout, review, newsletter, contact and admin operations. The browser uses an HTTP-only session cookie. POST /api/assets accepts authenticated admin multipart uploads. GET /api/assets/{id} restricts unapproved meshes to admin review. Keep .data private and backed up together with the database. Stop both processes before copying the directory.

Run `docker compose up --build` to start a single-host store and CPU worker with a persistent local volume. Grant admin rights with `docker compose exec store node scripts/admin.mjs your-registered-email@example.com`. The Compose configuration was not run locally because Docker Desktop was offline. Do not host the SQLite volume on network storage or ephemeral serverless filesystems.

## Verification

```sh
npm run build
npm test
python -m pytest services/reconstruction -q
python services/reconstruction/evaluate.py
```

Use the worker virtual environment for the Python commands. Local Playwright uses Chrome. Run the evaluation first and set STRIDE_WORKER_TEST to the Python executable to include the full photo upload test. In PowerShell use `$env:STRIDE_WORKER_TEST='.venv\Scripts\python.exe'` before npm test. Tests create independent databases in .data/tests. GitHub Actions installs Chromium and runs the full suite.

Measured locally on Windows with Node 22.19 and Python 3.12. Eight browser/API tests and two Python tests passed, including photo upload through private mesh review, GLB approval, customised ordering, price and stock rejection, and phone checkout. See [benchmark output](docs/benchmark.json) for reconstruction results.

## Scope

This is a single-host demo. It uses Node SQLite and local files in place of managed PostgreSQL, Redis and object storage. The admin and commerce server share one Next.js app. The shop uses generated illustrative assets, unisex stock, client-side filtering and pagination, and a small catalogue. Email subscription and support forms store records locally. External product import, real fulfilment, advanced analytics, multi-region editing, neural reconstruction and real-photo evaluation remain open. Before public operation add production abuse controls, upload isolation and quotas, retention policies, independent security and accessibility reviews, licensed product photography, and tested payment reconciliation.

## Attribution

The hero, background and catalogue illustrations were generated for STRIDE. Brand names and marks belong to their respective owners. No affiliation is implied. The [Materials Variants Shoe](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/MaterialsVariantsShoe) is © 2021 Shopify under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The supplied model is unchanged. The thumbnail, editor preview and reconstructed example are derived from it. [Magic UI Marquee](https://magicui.design/docs/components/marquee) was adapted to plain CSS with its [MIT notice](docs/MagicUI-LICENSE). Archivo and Manrope are distributed through Fontsource under the SIL Open Font License.
