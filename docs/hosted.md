# Hosted HardlyDeveloping

The cloud server in `apps/cloud` hosts accounts, profile metadata and profile
bundle sync behind cookie authentication. It serves the same built PWA that
local play uses. Provider AI and dialogue are **not** available on the hosted
server: there are no dialogue routes, and startup refuses to run when provider
API key environment variables are present.

## Local run

From the repository root:

```bash
npm ci
npm run build
DATA_DIR=/tmp/hardlydeveloping-data \
PORT=8080 \
PUBLIC_ORIGIN=http://localhost:8080 \
node apps/cloud/src/main.ts
```

`PORT` defaults to `8080` and `DATA_DIR` defaults to `/data`. `PUBLIC_ORIGIN`
must match the browser origin exactly; when it starts with `https://`, session
cookies are marked `Secure` automatically. `COOKIE_SECURE=true|false` can
override that choice. The data directory holds
`hardlydeveloping.sqlite` (plus `-wal`/`-shm` siblings while open).

## Environment and caps

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8080` | HTTP listen port. |
| `DATA_DIR` | `/data` | Directory containing the SQLite database. |
| `PUBLIC_ORIGIN` | same-origin from headers | Allowed request origin and cookie scheme. Set explicitly in production. |
| `COOKIE_SECURE` | inferred from `PUBLIC_ORIGIN` | Force `Secure` cookies on or off. |
| `TRUST_PROXY` | off | Accept `1`/`true` to key the auth rate limiter on `X-Forwarded-For`. |

Request limits enforced by the server:

- JSON request bodies: 32 KiB.
- Profile names: trimmed, 1 to 80 characters.
- Sync bundles: 2 MiB compressed (streamed with a hard cap), 8 MiB decoded;
  gzip JSON format `hardlydeveloping-profile` version 1 only. Bundles carry no
  API keys or secrets.
- Sync writes use `X-Hardly-Base-Revision` compare-and-swap; a mismatch returns
  `409` with the current revision and never overwrites the stored bundle.
- Credential attempts (signup, login and account deletion) are rate limited per
  client IP (30 attempts per 15 minutes by default).

### Proxies and `TRUST_PROXY`

`TRUST_PROXY` is off by default, so the rate limiter uses the socket peer
address and ignores `X-Forwarded-For`; this avoids client spoofing. When
enabled, the limiter keys on the **left-most** `X-Forwarded-For` hop. Only set
`TRUST_PROXY=1` (or `true`) behind a reverse proxy that strips or normalizes
incoming `X-Forwarded-For`; otherwise a client can choose its own rate-limit
key by supplying that header.

## Docker and Compose

Build the server image directly from `apps/cloud` (context is the repository
root):

```bash
docker compose -f apps/cloud/compose.yaml build
docker compose -f apps/cloud/compose.yaml up -d
```

`compose.yaml` publishes container port `8080`, sets `PORT=8080` and
`DATA_DIR=/data`, passes `PUBLIC_ORIGIN` (default
`http://localhost:8080`; set it to the real public origin) and `TRUST_PROXY`
(default `0`), and mounts the named volume `hardlydeveloping-data` at `/data`.
The image runs as the non-root `node` user and exposes a health check against
`/api/health`.

TLS termination and the reverse proxy are external to this stack. Terminate
TLS in front of port `8080`, forward the real `PUBLIC_ORIGIN`, and configure
`TRUST_PROXY` only under the proxy conditions described above.

## Backup and restore

The only persistent state is the SQLite database in the `/data` volume.
For a consistent offline copy, stop the container, then copy the database
together with any `-wal` and `-shm` files (or copy the whole volume):

```bash
docker compose -f apps/cloud/compose.yaml stop cloud
docker run --rm -v hardlydeveloping-data:/data -v "$PWD":/backup \
  alpine tar czf /backup/hardlydeveloping-data-$(date +%F).tar.gz -C /data .
docker compose -f apps/cloud/compose.yaml start cloud
```

For a live snapshot without stopping the server, use SQLite's backup command
against the database file, for example:

```bash
sqlite3 /var/lib/docker/volumes/hardlydeveloping-data/_data/hardlydeveloping.sqlite \
  ".backup '/backup/hardlydeveloping.sqlite'"
```

Restore by stopping the server, replacing the files in `/data` with the backup
(or restoring the tar archive into the volume), and starting it again.

## Deployment boundary

This repository ships the deployable image, Compose file and these operating
notes only. Creating the VPS deployment, DNS records, TLS certificates and
the real public domain is a separate owner action and is not performed by the
build or test suite.
