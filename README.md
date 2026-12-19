# SGAME — how to run

A multiplayer quiz game: Go backend, Next.js frontend, MongoDB, Redis, Minio (S3-compatible storage) and a local LLM (Ollama) for checking answers.

There are two Docker Compose setups:

| File                        | Use it for                              | Open                    |
| --------------------------- | --------------------------------------- | ----------------------- |
| `docker-compose.dev.yaml`   | Development, with hot reload            | http://localhost:3000   |
| `docker-compose.local.yaml` | Production images on your machine, optionally public through a Cloudflare tunnel | http://localhost |

Both run the same services: nginx, frontend, backend, attachment-processor (transcodes uploaded media), MongoDB, Redis, Minio and Ollama.

## Prerequisites

- **Docker Desktop** (or Docker Engine with Compose v2)
- Around 4 GB of free RAM and 5 GB of disk: the answer validator model (`llama3.2:3b`) is downloaded on the first start

## 1. Configure

```bash
cp .env.template .env
```

Fill in:

| Variable                                          | Notes                                                                                                   |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `MONGO_ROOT_USER`, `MONGO_ROOT_PASSWORD`          | Any values; MongoDB is created with them                                                                 |
| `MONGO_NAME`                                      | Use `sgame` (the dev setup always uses `sgame`)                                                          |
| `REDIS_USERNAME`, `REDIS_PASSWORD`                | Any values                                                                                               |
| `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`          | Any values; the password must be at least 8 characters                                                   |
| `GRAFANA_ADMIN_PASSWORD`                          | Only used by `docker-compose.local.yaml`                                                                 |
| `DOMAIN`, `CLOUDFLARED_TOKEN`                     | Only used by `docker-compose.local.yaml`, see [Public access](#public-access-cloudflare-tunnel)           |

The `GCP_*` and `STORAGE_USE_SSL` variables are not used by either local setup and can stay empty.

## 2a. Development (hot reload)

```bash
docker compose -f docker-compose.dev.yaml up -d --build
```

- **App:** http://localhost:3000
- **API:** http://localhost:3000/api (or directly at http://localhost:8080/api)
- **Swagger:** http://localhost:3000/api/swagger/index.html
- **Minio console:** http://localhost:9001 (log in with `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`)

Source folders are mounted into the containers: the frontend reloads on save, and the backend and attachment-processor are rebuilt by [air](https://github.com/air-verse/air) when Go files change.

The first start takes a while because the backend waits until Ollama has downloaded the model. Follow it with `docker compose -f docker-compose.dev.yaml logs -f ollama-init backend`.

## 2b. Production images

```bash
docker compose -f docker-compose.local.yaml up -d --build
```

- **App:** http://localhost
- **API:** http://localhost/api
- **Swagger:** http://localhost/api/swagger/index.html
- **Grafana:** http://localhost/grafana (user `admin`, password `GRAFANA_ADMIN_PASSWORD`)
- **Minio console:** http://localhost:9001

### Public access (Cloudflare tunnel)

The `cloudflared` service connects the stack to a Cloudflare tunnel, so it is reachable at `https://<DOMAIN>` without opening ports; Cloudflare provides HTTPS.

1. In the Cloudflare dashboard, create a tunnel (Zero Trust → Networks → Tunnels) and add a public hostname for your domain that points to `http://nginx:80`.
2. Put the domain in `DOMAIN` and the tunnel token in `CLOUDFLARED_TOKEN`, then start the stack as above.

Without a token, `cloudflared` keeps restarting, but everything else works on http://localhost.

After changing code, rebuild the affected service, for example `docker compose -f docker-compose.local.yaml up -d --build frontend`.

## Everyday commands

Replace `<file>` with the compose file you are using.

```bash
docker compose -f <file> logs -f backend attachment-processor   # logs
docker compose -f <file> ps                                     # status
docker compose -f <file> down                                   # stop (data is kept in volumes)
docker compose -f <file> down -v                                # stop and delete all data
```

MongoDB (`27017`), Redis (`6379`), Minio (`9000`) and Ollama (`11434`) are published on localhost, so you can connect to them with your usual tools.

### Export and import packs

Packs can be moved between environments as a zip of `pack.json` plus media. Run the commands in the attachment-processor container; `-T` is required so the zip isn't corrupted by a terminal:

```bash
# production images (docker-compose.local.yaml)
docker compose -f docker-compose.local.yaml exec -T attachment-processor /export-pack -pack <id> -out - > pack.zip
docker compose -f docker-compose.local.yaml exec -T attachment-processor /import-pack -user <login> - < pack.zip

# development (docker-compose.dev.yaml): the binaries aren't prebuilt there, so run them from source
docker compose -f docker-compose.dev.yaml exec -T attachment-processor go run ./cmd/export-pack -pack <id> -out - > pack.zip
docker compose -f docker-compose.dev.yaml exec -T attachment-processor go run ./cmd/import-pack -user <login> - < pack.zip
```

Use `-draft <id>` instead of `-pack <id>` to export a draft, and `-name <new name>` on import to rename the pack.

The import creates a draft owned by `<login>`; publish it from the editor.

### Tests

```bash
cd backend && go test ./...                                  # unit tests
cd backend && go test ./test/e2e/... -race -timeout 120s     # e2e tests (start their own MongoDB and Redis via Docker)
cd frontend && npm run lint
```

## Kubernetes (Minikube)

Use this to test the app in a cluster: ingress routing, several backend replicas sharing rooms, and WebSockets through the ingress. It runs the same services as Compose except Ollama, so the LLM answer check is off and the moderator validates answers (see `k8s/config.yaml` to turn it on).

1. Install the tools and start a cluster with the ingress addon:

   ```bash
   brew install minikube kubectl
   minikube start --driver=docker --cpus=4 --memory=6g
   minikube addons enable ingress
   ```

2. Build the images inside Minikube (the manifests use `imagePullPolicy: Never`):

   ```bash
   minikube image build -t sgame-backend:local backend
   minikube image build -t sgame-frontend:local frontend
   ```

   Rebuild after code changes, then restart the deployment, e.g. `kubectl rollout restart deployment/sgame-backend`.

3. Create the secrets file (it is gitignored) and change the passwords:

   ```bash
   cp k8s/secret.template.yaml k8s/secret.yaml
   ```

4. Deploy everything:

   ```bash
   kubectl apply -k k8s
   kubectl get pods -w        # wait until everything is Running and sgame-minio-init is Completed
   ```

5. Make the hostnames reach the ingress. With the Docker driver on macOS, keep `minikube tunnel` running in a separate terminal and add to `/etc/hosts`:

   ```
   127.0.0.1 sgame.local minio.sgame.local
   ```

   On Linux, use the address from `minikube ip` instead of `127.0.0.1`; no tunnel is needed.

- **App:** http://sgame.local
- **API:** http://sgame.local/api
- **Minio console:** http://minio.sgame.local
- **Logs:** `kubectl logs -f -l app=sgame-backend --prefix` (or `app=sgame-attachment-processor`)
- **Remove everything:** `kubectl delete -k k8s` (this also deletes the data volumes)

## Cloud

The production setup on GCP is in `terraform/gcp` (see its README).
