# Third-party components

Bundled from npm registry tarballs after SHA-512 integrity verification:

- ts-fsrs 5.4.2 (MIT): `src/lib/ts-fsrs.js`, license alongside it.
- @tencent-ai/workbuddy-cloud-sdk 0.1.4-dev.ca27990.202610161713: `src/lib/workbuddy-cloud-sdk.js`, package license alongside it.

Exact tarball integrity values and file SHA-256 hashes are in `src/lib/manifest.json`. Builds verify file hashes and do not download floating tags. Neither the SDK nor scheduler requires a runtime CDN request.

Reference project design sources (read-only comparison, no application code copied): issac-js/Lexiloop at a1b4cfa3e2305608f5d7ae0b92802126962039f2; issac-js/incident-analysis at 94c8855b5354fa5a5b764ec15b0dc07cf881970c; issac-js/response-autonomy-trainer at f2c6b26c21a469e224ddaa0c299610bd6bd9f140. FSRS code was downloaded directly from its npm distribution, not copied from reference applications.
