# STRIDE checkpoint

## In the connected store

- 20 Packet StockX listings across Jordan, Nike, Adidas, Puma, ASICS, Vans and New Balance. Each includes provider ID, SKU, description and a photo. Additional angles depend on the listing.
- The initial setup assigned 1,236 simulated units across 180 product and size combinations. No availability was copied from StockX.
- 20 photo-derived meshes passed glTF validation. After visual inspection, 15 estimated previews were enabled and five left in Studio for review. Seven products have a print area. The single-image preview is a textured geometric estimate with mirrored imagery.
- Neon stores the catalogue, cover images, meshes, settings, inventory, ecommerce data and job states. API keys remain server-side. The original illustrated dataset is isolated in the automated tests.
- See the [README](../README.md) for setup, launching, admin access, provider controls and technical limitations.

## Verified

- Production build, TypeScript checks and nine Playwright tests passed. Browser inspection at 1366 and 390 pixels. Desktop WebGL displayed lettering and a star together on the imported Jordan model.
- An expiring Neon test branch exercised registration, administrator access, stock editing, sale pricing, coupon validation, design save, customized delivery checkout and cancellation. Order total, sticker snapshot and inventory restoration were checked.
- Four Python tests passed, including eight-view and 36-view synthetic reconstruction. The [existing benchmark](benchmark.json) uses a synthetic capture. No real-photo or neural quality benchmark has been established.

## Remaining

- Add Razorpay test credentials and verify capture, retries and refunds with a reachable webhook before taking online payments. Fulfilment and refund initiation remain manual.
- Install, run and evaluate the optional neural and COLMAP modes. Production worker isolation, job recovery, object storage and independent quality evaluation remain open.
- The retail console supports a single placement per shoe and an enabled subset of six included stickers. Multiple independently placed layers, artwork uploads and manufacturing are outside this checkpoint.
- Further work from the larger brief includes server-side catalogue pagination and fuzzy search, spreadsheet transfers, scheduled campaigns, fine-grained staff permissions, email verification, review moderation, expanded analytics, full API documentation and deployment, performance and security audits.

