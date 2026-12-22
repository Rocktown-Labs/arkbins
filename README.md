# arkbins

This project was created with [Better-T-Stack](https://github.com/AmanVarshney01/create-better-t-stack), a modern TypeScript stack that combines React, TanStack Start, Hono, and more.

## Features

- **TypeScript** - For type safety and improved developer experience
- **TanStack Start** - SSR framework with TanStack Router
- **React Native** - Build mobile apps using React
- **Expo** - Tools for React Native development
- **TailwindCSS** - Utility-first CSS for rapid UI development
- **Shared UI package** - shadcn/ui primitives live in `packages/ui`
- **Hono** - Lightweight, performant server framework
- **workers** - Runtime environment
- **Drizzle** - TypeScript-first ORM
- **PostgreSQL** - Database engine
- **Authentication** - Better-Auth
- **Oxlint** - Oxlint + Oxfmt (linting & formatting)
- **Turborepo** - Optimized monorepo build system

## Getting Started

First, install the dependencies:

```bash
bun install
```

## Database Setup

Alchemy provisions PlanetScale, passes its connection credentials directly to the deployed application, and manages database deployment in the same stack as the consuming app. You do not need to copy a hosted `DATABASE_URL` into the app environment.

Generate and commit migration SQL with `bun run db:generate`. Deployment applies checked-in migrations after provisioning the database.

The generated PlanetScale resource uses the `PS_DEV` size. PlanetScale may charge for this database; adjust `clusterSize` in `packages/infra/alchemy.run.ts` before deployment if needed.

Run `bun run dev` or `bun run deploy` from the project root to let Alchemy supply the connection. For standalone type checks and builds outside Alchemy, export the database settings from the app's `.env.schema` using a local database. Migration generation with Drizzle and Prisma client generation work before provisioning.

Then, run the development server:

```bash
bun run dev
```

Open [http://localhost:3001](http://localhost:3001) in your browser to see the web application. From `apps/native`, run the `ios` script for iOS or the `android` script for Android to build and launch the app. See [Expo development builds](https://docs.expo.dev/develop/development-builds/introduction/) for device setup. The API is running at [http://localhost:3000](http://localhost:3000).

## UI Customization

React web apps in this stack share shadcn/ui primitives through `packages/ui`.

- Change design tokens and global styles in `packages/ui/src/styles/globals.css`
- Update shared primitives in `packages/ui/src/components/*`
- Adjust shadcn aliases or style config in `packages/ui/components.json` and `apps/web/components.json`

### Add more shared components

Run this from the project root to add more primitives to the shared UI package:

```bash
npx shadcn@latest add accordion dialog popover sheet table -c packages/ui
```

Import shared components like this:

```tsx
import { Button } from "@arkbins/ui/components/button";
```

### Add app-specific blocks

If you want to add app-specific blocks instead of shared primitives, run the shadcn CLI from `apps/web`.

## Environment Configuration

Each app owns its environment schema in `.env.schema`. Varlock generates `src/env.ts` during installation. Run `bun run env:generate` after changing a schema. Commit schemas, and keep secrets in ignored env files or your deployment platform.

Import the generated `ENV` accessor in application code. Shared database and auth packages receive configuration or initialized clients from the application. See [Varlock's monorepo guide](https://varlock.dev/guides/monorepos/).

For Cloudflare, Alchemy loads and validates deployment inputs with `varlock/auto-load` in its Node/Bun deployment process. Worker code reads native bindings; web clients use the framework's public env API through `src/env.public.ts` where needed. Alchemy supplies resource URLs and managed database credentials. In-Worker Varlock protections are deferred until an official Alchemy integration is available; see [the non-Wrangler deployment guidance](https://varlock.dev/integrations/cloudflare/#non-wrangler-deploy-tools-alchemy-sst-pulumi).

Bun's automatic env loading is disabled in `bunfig.toml`. The framework integration or server bootstrap loads Varlock. Node deployments must include Varlock and its dependencies alongside the app schema.

Run standalone Node/Bun tools that use Varlock from the owning app directory so they load that app's schema and env files. `env:generate` only generates TypeScript files; it does not initialize environment values in a subsequent command.

## Deployment

### Alchemy

- Target: web on Cloudflare + server on Cloudflare
- Configure provider accounts: `cd packages/infra && bunx alchemy profile edit`
- Dev: bun run dev
- Deploy: bun run deploy
- Destroy: bun run destroy

`alchemy profile edit` stores the selected Axiom, Cloudflare, Neon, PlanetScale, and/or Prisma provider profiles under `~/.alchemy`; no provider-specific setup command is required by this scaffold.

Previews use the `auth`, `local`, or `pr-<number>` stages through `alchemy.run.ts`. Production has its own entry point, `production.run.ts`, with separate D1, R2, and Workers. `ARKBINS_PRODUCTION_DOMAINS` is required and has no default:

- `custom` attaches `arkbins.com` and `api.arkbins.com` and turns off the workers.dev URLs.
- `workers-dev` leaves DNS untouched and serves from `arkbins-production-web.rocktown-labs.workers.dev` and `arkbins-production-api.rocktown-labs.workers.dev`.

`ARKBINS_PAYMENTS_MODE` is also required for production and has no default:

- `test` opens the public order flow against the Stripe sandbox. It needs an `sk_test_` or `rk_test_` key and the signing secret of a sandbox webhook endpoint. The public site has no site-wide test banner; the booking review step clearly flags the test checkout, shows the Stripe test card, and orders are saved with `simulated=1`. They show as "Test order" in both dashboards, send no confirmation, reminder, or pickup emails, and never count as paid.
- `live` charges real cards. It needs an `sk_live_` or `rk_live_` key and a live-mode webhook secret.

The server enforces the same rule at runtime. A key from the other mode turns checkout off, and a webhook event from the other mode is refused, so a misplaced live key or a live event can't move money or mark a test order paid. Previews always run in `test`.

```bash
cd packages/infra && ARKBINS_PRODUCTION_READY=yes ARKBINS_PRODUCTION_DOMAINS=custom ARKBINS_PAYMENTS_MODE=test bun run deploy:production
```

Moving from `workers-dev` to `custom` later keeps the same Workers, D1, and R2; only the routes change. Signed-in users sign in again on the new host, and the Stripe webhook endpoint URL must be updated when switching.

The production deploy refuses to run unless the readiness flag is set and `STRIPE_SECRET_KEY` (matching the payment mode), `STRIPE_WEBHOOK_SECRET`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, and `RADAR_SECRET_KEY` are supplied.

Online checkout opens only for cities with a verified tax rate (Searcy today). Other cities see a clear notice and are never charged a guessed rate, in either mode.

Going live later: create a live-mode webhook endpoint for `https://api.arkbins.com/api/auth/stripe/webhook`, then redeploy with `ARKBINS_PAYMENTS_MODE=live` and the live key and secret. Test orders stay flagged in D1 and can be cancelled from the admin panel.

### Production sign-in

- Password test sign-in and `@example.invalid` accounts work only on preview stages.
- Production uses email-link sign-in, sent from `notify.arkbins.com`.
- Google sign-in is preview-only until a production OAuth client exists; production deploys fail if Google credentials are supplied.

## Git Hooks and Formatting

- Run checks: `bun run check`

## Project Structure

```
arkbins/
├── apps/
│   ├── web/         # Frontend application (React + TanStack Start)
│   ├── native/      # Mobile application (React Native, Expo)
│   └── server/      # Backend API (Hono)
├── packages/
│   ├── ui/          # Shared shadcn/ui components and styles
│   ├── auth/        # Authentication configuration & logic
│   └── db/          # Database schema & queries
```

## Available Scripts

- `bun run dev`: Start all applications in development mode
- `bun run build`: Build all applications
- `bun run dev:web`: Start only the web application
- `bun run dev:server`: Start only the server
- `bun run check-types`: Check TypeScript types across all apps
- `bun run dev:native`: Start the React Native/Expo development server
- `bun run db:push`: Push schema changes to database
- `bun run db:generate`: Generate database client/types
- `bun run db:migrate`: Run database migrations
- `bun run db:studio`: Open database studio UI
- `bun run check`: Run Oxlint and Oxfmt
