# Setup guide

[All docs](../README.md) · [How-to guide](../how-to/README.md) · [Features](../features/README.md) · [Architecture](../architecture/README.md)

## 1. Docker Compose and environment

Install Docker with Compose and create a PostgreSQL database named `sheetconnect`, or use an existing database and adjust `DB_NAME`. The one-time database and account setup commands also need Node.js 20.9+ and npm.

```sh
git clone https://github.com/aash591/SheetConnect.git
cd SheetConnect
cp env.example .env.local
```

The included [docker-compose.yml](../../docker-compose.yml) runs the prebuilt app with `3000:3000`, loads `.env.local`, and persists files in `./uploads`. PostgreSQL is provided separately.

Install the setup dependencies and generate a secret:

```sh
npm ci
npm run generate-jwt-secret
```

Edit `.env.local`. Set your database connection and paste the generated secret:

```dotenv
DB_HOST=your-postgres-host
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=your-database-password
DB_NAME=sheetconnect
DB_SSL=false
JWT_SECRET=paste-your-generated-secret-here

PROJECT_ENVIRONMENT=PRODUCTION
DB_SCHEMA_NAME_PROD=public
NEXT_PUBLIC_APP_URL=http://localhost:3000
STORAGE_PROVIDER=local
```

Use a database hostname/IP reachable from the app container. Container `localhost` refers to the container itself. For PostgreSQL on a Docker Desktop host, the app can use `host.docker.internal`; the setup commands on that host should use its host-side database address instead.

Run migrations and create the first account from the source checkout. These scripts are not included in the production image.

```sh
npx tsx scripts/run-migrations.ts
npm run create-admin
```

Select `super_admin` for the first account, then start the app:

```sh
docker compose pull
docker compose up -d
```

Open [http://localhost:3000](http://localhost:3000) and sign in. Use `docker compose logs -f` to inspect startup logs. All optional settings are listed in [env.example](../../env.example).

## 2. Development server

Use the same source checkout and `.env.local`, with a database address reachable from your development machine. For a development schema, set `PROJECT_ENVIRONMENT=DEVELOPMENT` and `DB_SCHEMA_NAME_DEV` to the schema you want to use; run migrations and create your user in that schema.

Stop the Docker app first if it is using port 3000:

```sh
docker compose stop
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## 3. Build and run

For a production Node.js build:

```sh
npm ci
npm run build
npm start
```

For your own Docker image, set `VER` in `.env.local`, then run:

```sh
npm run build:docker
```

This builds `aash591/sheetconnect:v<VER>`. Set the same tag in `docker-compose.yml`, then run `docker compose up -d` to use it. Keep `.env.local` and the uploads volume on the deployment machine.

## 4. Serve your domain with cloudflared

If you have a domain managed by Cloudflare, use a Cloudflare Tunnel to serve the running app over HTTPS.

1. In the Cloudflare dashboard, open **Networking → Tunnels** and create a tunnel.
2. Select your server's operating system. Install and run `cloudflared` on the same host as SheetConnect using the command Cloudflare provides.
3. Add a **Published application** route:

   | Setting | Value |
   | --- | --- |
   | Hostname | `sheets.example.com` |
   | Service URL | `http://localhost:3000` |

4. Set `NEXT_PUBLIC_APP_URL=https://sheets.example.com` in `.env.local` and restart the app. For Compose, use `docker compose up -d --force-recreate`.
5. Open `https://sheets.example.com`.

The service URL above assumes `cloudflared` runs on the host, not inside another container. If Google sign-in is enabled, register `https://sheets.example.com/api/admin/auth/google/callback` as its redirect URI.

See Cloudflare's [tunnel setup instructions](https://developers.cloudflare.com/tunnel/get-started/) for the current installation commands and dashboard steps.
