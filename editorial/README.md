# ZemZem Editorial — staging checkpoint

This branch is NOT live. Private hosting must be inspected before integration. The PHP endpoint is disabled unless a private config exists outside the document root. Publishing is separately disabled until the native uploader's version concurrency contract and old-version preservation are validated.

Implemented: native bearer authentication, entitlement-gated report submission, admin permission check, private SQLite queue, real PDF region removal/replacement with preview, original hash verification, guarded draft/publish/recovery, rollback as a new version, and eight synthetic PDF tests. The UI integration is pending. PHP runtime and host route compatibility have not been tested.

Host preflight: confirm PHP PDO_SQLite/cURL/proc_open and private storage path; provision a private environment with PyMuPDF and review its licensing for this deployment; configure exact native ebook_files path column, root and prefix; validate native upload retains old versions and compare-and-swap/serialization; confirm Arabic font/RTL visual output and scanned page correction. Never enable publishing until this is verified. Keep all working PDFs and SQLite private and implement retention.
