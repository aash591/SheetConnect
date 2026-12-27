# Setup

[All docs](../README.md) | [How-to](../how-to/README.md) | [Updates](updating.md)

Choose the option that fits how you want to run SheetConnect. These are separate options, not steps to complete in order. You can connect a domain after the app is running.

## Run with Docker

Install Docker with Compose, then download the project and create your environment file:

```sh
git clone https://github.com/aash591/SheetConnect.git
cd SheetConnect
cp env.example .env
```

All configuration lives in `.env`. See [env.example](../../env.example) for optional settings.

### With PostgreSQL included

Set `DB_PASSWORD` in `.env`. Keep `DB_HOST=postgres`; choose any `DB_NAME`.

```sh
docker compose up -d
```

### With your own PostgreSQL

Create the database first. In `.env`, set `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME`, or use `DATABASE_URL`. Enable `DB_SSL=true` if your provider requires TLS; connection URLs need their own SSL settings.

```sh
docker compose -f docker-compose.external.yml up -d
```

Use `host.docker.internal` for a database running on your Docker Desktop host. Keep using `-f docker-compose.external.yml` for this setup's Compose commands.

Open **[localhost:3000](http://localhost:3000)** and create your admin account. Startup runs migrations automatically, creates a signing secret if needed, and adds the [example project](../demo.md) to an empty workspace.

Database data persists in a Docker volume with the included PostgreSQL, or in your own database. Uploads are in `./uploads`. Follow the [update guide](updating.md) before upgrading.

## Run for development

Install Node.js 26.15.1 LTS and npm. Use a PostgreSQL database reachable from your machine. Set its connection in `.env` and set `PROJECT_ENVIRONMENT=DEVELOPMENT`. For a local database, use `DB_HOST=localhost`.

```sh
npm ci
npm run db:generate
npm run db:migrate
npm run dev
```

Open [localhost:3000](http://localhost:3000). Stop any Docker app using port 3000 first. When returning to the bundled Docker setup, restore `DB_HOST=postgres` and `PROJECT_ENVIRONMENT=PRODUCTION`.

## Build it yourself

For Node.js, with your database and `.env` configured:

```sh
npm ci
npm run build
npm start
```

For Docker, set `VER` in `.env`:

```sh
npm ci
npm run build:docker
docker compose up -d --no-build
```

The Docker build updates both Compose files and `.env` to use the built version. For your own database, use the external Compose file in the last command.

## Connect your domain (optional)

If your domain is on Cloudflare, install **cloudflared** on the same host as SheetConnect. Create a tunnel and point your hostname, such as `sheets.example.com`, to `http://localhost:3000`.

Follow [Cloudflare's tunnel setup guide](https://developers.cloudflare.com/tunnel/get-started/), then open your domain over HTTPS.
