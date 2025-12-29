# Digital Library (backend + frontend)

This repository contains three Spring Boot services wired together with Docker Compose:
- `api-gateway` — Spring Cloud Gateway facade with Keycloak auth checks.
- `file-service` — file upload/download metadata + MinIO storage; publishes processing tasks to RabbitMQ.
- `data-processing-service` — consumes tasks from RabbitMQ, reads files from MinIO, updates status via `file-service`, and writes progress to Redis.

Topic (for your assignment): **Цифрлық кітапхана** — электронды кітап/құжаттарды сақтау және фондық өңдеу (upload → MinIO, task → RabbitMQ, status → Redis/PostgreSQL, auth → Keycloak).

RBAC:
- `ADMIN`: upload/update/delete, толық басқару
- `USER`: тек list/get/download және өңдеу статусын көру (read-only)

Infrastructure containers: PostgreSQL, Redis, RabbitMQ (with management UI), MinIO, Keycloak. Kubernetes is **not** used here.

## Running locally (Docker Compose)
1) Install Docker/Compose.
2) From repo root, build and start: `docker compose -p file-platform up --build`
3) Endpoints:
   - Frontend: http://localhost:3000
   - API Gateway: http://localhost:8080
   - File Service: http://localhost:8081
   - Data Processing Service: http://localhost:8082
   - PostgreSQL: localhost:5432 (user/postgres, password from compose)
   - Redis: localhost:6379
   - RabbitMQ: AMQP 5672, UI http://localhost:15672 (guest/guest)
   - MinIO: API http://localhost:9000, console http://localhost:9001 (minio/minio123)
   - Keycloak Admin Console (master realm): http://localhost:8085/admin/ (`master-admin` / `master-admin`)
   - Keycloak Admin Console (file-platform realm): http://localhost:8085/admin/file-platform/console/ (`admin` / `admin`)

## Notes
- Keycloak realm bootstrap is included via `keycloak/import/file-platform-realm.json` (imported on container start).
- Security: downstream services do not enforce JWT; rely on the gateway and internal network.
- Tests are not provided; add integration tests for upload → queue → status flow and auth paths as needed.

Keycloak tips:
- In the Admin Console, switch realm from `master` to `file-platform` (top-left dropdown).
- If you login as `admin/admin` and see “Network response was not OK”, you are likely in the `master` realm (use `master-admin/master-admin` or open the `file-platform` console URL above).
- Client secret must be taken from: `file-platform` → Clients → `gateway` → Credentials (or keep the default `gateway-secret`).
- Role assignment: `file-platform` → Users → (select user) → Role mapping → assign realm role `ADMIN` or `USER`.

If Keycloak credentials changes don’t apply, reset only the Keycloak data volume:
- `docker compose down`
- `docker volume rm file-platform_keycloak_data`
- `docker compose up --build`

## Frontend (dev mode)
From repo root:
- `cd frontend`
- `npm install`
- `npm run dev`
Then open `http://localhost:5173` (the dev server proxies `/api/*` to `http://localhost:8080`).
