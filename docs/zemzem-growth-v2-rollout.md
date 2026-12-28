# ZemZem growth v2 — candidate on separate branch, not production

This is a conservative extension of the existing native-hosted storefront. The repo has no private Node/PostgreSQL backend: do not deploy its older account or admin assets over the latest cPanel files. The existing main-branch deployment uploads a protected set of files; this branch must not be merged or manually deployed as-is. First reconcile cPanel's current hashes and use a selective deploy.

## 1. Cart recovery
The storefront displays a local reminder linking back to a nonempty paid-book cart. It uses only existing cart data, without transmitting new personal information. The existing account preference is displayed as unchecked unless the server explicitly returns true.
- Existing API: `ebook-experience/save_cart`; existing admin reminder endpoint. No automatic email job is enabled in this branch.
- Before scheduling email, write explicit consent timestamp and source for each customer; older default-true preferences do not qualify. Check latest consent at queue AND delivery, confirmed email, cart age 24–72h, nonempty unpaid cart, not owned, not converted, not expired, no suppression/opt-out. Limit 1 reminder per cart; no old backfill, no actual emails until a dry run passes. Use server-generated amounts and same-site checkout link; never include payment credentials. Keep existing mail worker. Confirm conversion and deduplication against order finalization and both payment paths.
- `tests/abandoned-cart-policy.test.cjs` tests an isolated proposed policy; it is not installed in the backend.

## 2. Free samples
Create a *separate PDF* of explicitly authorized sample pages (never copy or symlink the complete protected book). Use lowercase UUID filenames: `ebook-samples/<ebook UUID>.pdf`. Add that exact UUID to `ebook-samples/manifest.json` as `{"approved":true,"pages":5}`. Publish sample only after checking it contains no more than the approved pages and metadata. No source/private PDF paths, no storage access tokens. The storefront only offers a separately approved PDF that returns successful PDF HEAD. No actual sample files are provided or published in this branch.

## 3. Collections and discounts
Existing `ebook-experience/catalog_extras` is the source of bundle memberships. Customer can add the available, published, unowned paid titles in one action. A bundle price is not promised: only the existing server-validated coupon/checkout quote can apply a discount. Do not create a live coupon, write pricing configuration, or use a synthetic price. Configure real promotion and verify quote, finalization, owned-item exclusion, refunds, and both payment methods before advertising a package discount.

## 4. Mobile installation
Manifest uses ebook-only start URL, 192 and 512 PNGs converted from existing brand favicon, catalogue/library/cart shortcuts. On iOS the button gives Safari Add to Home Screen instructions; supporting browsers use the native install prompt. No offline copies of protected PDF, private account data, checkout or API. The existing network-only service worker is retained; the redirecting index will not unregister the official worker. Android/iPhone device installation still requires live-device smoke testing after deployment.

## 5. Reader
Existing authenticated reader session, watermark, license, progress storage, notes and highlights are retained. Added mobile fit-to-width, render task cancellation and stale-result protection, clearer keyboard/accessibility controls and night contrast. PDF documents are not made public or cached. Scanned PDFs remain images; fit/zoom works, but text selection/search requires an existing text layer.

## Selective deployment checklist
- Snapshot current production source; reconcile account.html/account.js against growth-pro deployed earlier.
- Review the actual live native backend before integrating cart email. Test rollback-only, without real recipients.
- Verify exact published book samples and actual configured discount; no fabricated samples or prices.
- Deploy only reviewed paths, back up each original, and restore on any failed smoke check.
- Verify catalogue, sample HTTP content type, cart, existing authentication, quote flow, reader and health; test no real payments and no real mail.

## Validation in this branch
- 19 unit tests passed, JavaScript syntax checks passed and PNG dimensions verified.
- The mocked browser smoke script is included but could not run in the execution environment because Chromium executable was unavailable. Run it in a Playwright environment with `CHROMIUM=/path/to/browser node tests/zemzem-growth-ui.cjs`. No live traffic or customer data are used in the script.
