# Beta.11 dependency update

Beta.11 updates the server, web and preview MCP dependencies. The Linux AMD64 image uses Node 24.24.0 with OpenSSL 3.5.10 and signed Wolfi glibc 2.44-r39. The official image keeps schema 34 and the `none` policies for AI-provider and TMDB content. Preview MCP deployment remains separate. The [existing beta limitations](BETA9_RELEASE.md#existing-beta-limitations) still apply.

## Direct upgrade baseline

The [beta.10 source tag](https://github.com/jremick/moodarr/tree/v0.1.0-beta.10) points to `26b036c8e9bd4df1e67383ef0c4aefa01c1d3d3c`. The public image `ghcr.io/jremick/moodarr:v0.1.0-beta.10` resolves to OCI index `sha256:52f9ae441c070d9141970240608b2af412a8d84d04fc9d9ff5b9d909cf47a815`. Its Linux AMD64 manifest is `sha256:20f947e2ff280be19007ac434ad3b99319a0dd88911591643538e07384d87d58`.

## Required evidence

1. Verify the final source on main, including all dependency audits, web and MCP tests, secret checks, image scan, CodeQL and native rehearsals.
2. Build and sign the Linux AMD64 candidate through the [local release controller](LOCAL_CI.md#release-trust). Check the immutable digest, anonymous pull, signed provenance, SBOM, image scan and revocations.
3. Validate a fresh installation and direct upgrades from alpha.21 and beta.1 through beta.10 against that candidate. Verify restart and cold-backup rollback for each path.
4. Use [fresh catalog evidence](BETA_CATALOG_IMPORT_VALIDATION.md) and check the downloadable asset against the pinned checksum.
5. Promote only the verified digest. Check the protected tag, immutable GitHub prerelease and public downloads after publishing.
