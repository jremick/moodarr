# Container runtime

Moodarr's supported container platform is Linux `amd64`. The application build
uses the pinned Node 24 builder. The final image contains Node 24 and its required
Wolfi packages, runs as `999:999`, and has no shell or package manager. The
`/nodejs/bin/node` path remains available for health checks and operator tools.

The runtime package files are locked by SHA-256 in
[`docker/runtime-packages.sha256`](../docker/runtime-packages.sha256), with exact
versions in [`docker/runtime-packages.lock`](../docker/runtime-packages.lock).
The build checks those hashes and authenticates package identities through the
preserved vendor-signed [`APK index`](../docker/runtime-APKINDEX.tar.gz). It installs
from that local repository with networking disabled and signature checks enabled.
The signed index is retained because the vendor packages do not all carry standalone
signatures; a newly generated unsigned index would break the trust chain. The final
image retains the installed package database so scanners can identify its contents.
Download and package-install tools are not copied into the runtime.

## Node and operating-system updates

The public Wolfi x86_64 index used here supplies glibc 2.44-r39 but lacks
the Node 24.24.0 security release listed in the
[Wolfi security feed](https://packages.wolfi.dev/os/security.json).
A clean stage of the pinned official Node image supplies the upstream Linux
x64 executable and its license. The build verifies the executable's SHA-256
against the value derived from the
[Node 24.24.0 release](https://nodejs.org/dist/v24.24.0/SHASUMS256.txt).
Only Wolfi packages supply operating-system libraries. The runtime retains
Node's license at `/usr/share/doc/node/LICENSE`.

Node bundles OpenSSL 3.5.10 and zlib. These libraries are updated with Node.
The APK database covers the operating system, so also compare the executable
and its bundled libraries with upstream advisories. The container smoke test
checks the running Node and OpenSSL versions.

## Refreshing the runtime

1. Select a supported Node 24 release and verify the signed checksums for its
   Linux x64 archive. Hash the extracted `bin/node` executable. Pin the official
   Node image index for both build stages and the backup examples. Pin its
   Linux amd64 child manifest in the install and upgrade validators. Update
   the executable checksum and versions in the Dockerfile and tests.
2. Verify the current Wolfi package-index signature and resolve the complete
   set of libraries required by the executable. Fetch the packages from the
   official Wolfi repository. Preserve its verified signed index, then update
   the version and checksum locks and the index hash in the Dockerfile.
   Refresh the package-install image as needed. Keep all OS packages from
   one distribution and leave signature verification enabled.
3. Build the final image. Read back Node's loaded library versions, installed
   package inventory, user, entrypoint and health check. Verify SQLite search,
   crypto, compression, international text, DNS and HTTPS certificate validation.
4. Run the packaging and container acceptance checks described in
   [the release guide](RELEASE.md). Scan the exact final image with a current
   vulnerability database, retain the report and reconcile its image digest.
   A clean scan does not replace package coverage or runtime verification.

Package pins do not update automatically. Refresh the complete set when applying
native-library fixes; updating only the build-stage image does not update the
locked runtime packages.
