# ZemZem editorial corrections

The public reader submits a report against the active PDF version and an authenticated entitlement. The private native module checks the existing administrator permissions and MFA, provides an editable preview and publishes the corrected file as a new immutable version. Original PDFs are preserved. A published correction can be reversed as a new version.

## Server installation (private, outside public_html)
Copy editorial-native.mjs and pdf_editor.py into the existing native Node app directory. Apply backend-integration.patch to the current backend.mjs after creating a backup and checking that the three anchors still match. Start with editorial-config.json matching {"enabled":true,"editing":false,"publishing":false,"python":""}. Run syntax checks, restart, and test the unchanged reader/backend plus authorized and unauthorized report operations. Only then deploy reader and admin web assets.

The Python engine is local-only; provision a supported Python environment with the tested PyMuPDF version (1.26.6) and review its AGPL/commercial licensing requirements for this deployment. Set python to the absolute interpreter path, enable editing, perform staged preview tests with a synthetic book in the actual host, and separately enable publishing after publication and rollback verification. No public Python route is required. The configuration file and editorial-data must never be in the document root. The PHP endpoint is inactive.

Tests: python -m unittest discover -s tests -p test_editor.py -v; node --test tests/edition-native.test.mjs. The Node workflow test uses a simulated DB and synthetic PDF, not production data. Non-rotated PDF pages, including scans, are supported; complex layout and Arabic glyphs require visual review. Keep a retention/backup policy for reports and drafts, including former editions and disk capacity.
