# Sofia Host (Docker)

The Den control plane, its web app and their Docker images moved to the
`sofia-cloud` repository.

## Pre-baked Micro-Sandbox Image

For micro-sandbox work, use the pre-baked image that compiles `sofia-server` from source and downloads the pinned `engine` binary during `docker build`.

Build it from the repo root:

```bash
./scripts/build-microsandbox-sofia-image.sh
```

Run it locally:

```bash
docker run --rm -p 8787:8787 \
  -e SOFIA_CONNECT_HOST=127.0.0.1 \
  sofia-microsandbox:dev
```

Defaults:
- `SOFIA_TOKEN=microsandbox-token`
- `SOFIA_HOST_TOKEN=microsandbox-host-token`
- `SOFIA_APPROVAL_MODE=auto`

Verification:
- Health: `curl http://127.0.0.1:8787/health`
- Authenticated API call: `curl -H "Authorization: Bearer microsandbox-token" http://127.0.0.1:8787/workspaces`
- Docker health: `docker inspect --format '{{json .State.Health}}' <container>`

Useful overrides:
- `SOFIA_TOKEN` — set your own client bearer token
- `SOFIA_HOST_TOKEN` — set your own host/admin token
- `SOFIA_CONNECT_HOST` — host name embedded in the printed connect URL
- `DOCKER_PLATFORM` — optional platform passed to `docker build`

---

## Production container

This is a minimal packaging template to run the Sofia Host contract in a single container.

It runs:

- `sofia-server` published on `0.0.0.0:8787` (the only published surface)
- Managed `engine` launched internally by `sofia-server`

### Local run (compose)

From this directory:

```bash
docker compose up --build
```

Then open:

- `http://127.0.0.1:8787/health`

### Config

Recommended env vars:

- `SOFIA_TOKEN` (client token)
- `SOFIA_HOST_TOKEN` (host/owner token)

Optional:

- `SOFIA_APPROVAL_MODE=auto|manual`
- `SOFIA_APPROVAL_TIMEOUT_MS=30000`

Persistence:

- Workspace is mounted at `/workspace`
- Host data dir is mounted at `/data` (Sofia caches + Sofia server config/tokens)

### Notes

- Sofia is not exposed directly; access it via the Sofia proxy (`/engine/*`).
- For PaaS, replace `./workspace:/workspace` with a volume or a checkout strategy (git clone on boot).
