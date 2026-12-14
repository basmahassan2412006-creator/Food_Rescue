# FoodRescue Backend

REST API for a surplus-food rescue platform connecting customers, restaurants, charities, inspectors, drivers and administrators.

## Stack

- Node.js 20+, Express 5, TypeScript
- PostgreSQL 14+ and Prisma ORM 6
- JWT access/refresh tokens and bcrypt password hashing
- Helmet, CORS, JSON body parsing and Zod environment validation

## Local setup (Windows PowerShell)

1. Install Node.js 20+ and PostgreSQL 14+.
2. Install dependencies: `npm.cmd install`
3. Copy the environment template: `Copy-Item .env.example .env`
4. Update `DATABASE_URL` to match a local PostgreSQL database and set two independent random JWT secrets (at least 32 characters each).
5. Generate Prisma Client and apply migrations:
   ```powershell
   npm.cmd run prisma:generate
   npm.cmd run prisma:deploy
   ```
6. Create development sample records: `npm.cmd run prisma:seed`
7. Start development server: `npm.cmd run dev`
8. API health check: http://localhost:4000/api/health
9. API metadata/docs: http://localhost:4000/api/docs

Docker Compose is also provided for environments with Docker Desktop: `docker compose up -d postgres`. The compose database defaults match the values in .env.example.

## Development seed accounts

The seed creates an administrator, a restaurant and a customer. All use the temporary development password `ChangeMe123!`:
- admin@foodrescue.local
- restaurant@foodrescue.local
- customer@foodrescue.local
- charity@foodrescue.local (approved demo charity)

These credentials are for local development only. Never deploy them or the seed password to production.

## Implemented API areas

All routes below are prefixed with `/api`. Protected routes require `Authorization: Bearer <accessToken>`.

### Authentication and profiles
- `POST /auth/register` — customer, restaurant or charity registration
- `POST /auth/login`, `POST /auth/refresh`
- `GET /auth/me`, `PATCH /users/me`

Restaurant and charity accounts require administrator approval. Customer accounts are approved at registration.

### Offers, meals and inspections
- `GET /offers`, `GET /offers/:id` — public active offers with pagination/search
- `POST /restaurants/me/meals`, `GET /restaurants/me/meals`, `PATCH /restaurants/me/meals/:id`
- `GET /inspections/pending`, `POST /inspections/:offerId/decision`

New restaurant offers remain pending until an inspector/admin approves food safety.

### Reservations and inventory
- `POST /reservations`, `GET /reservations/me`, `GET /reservations/:id`
- `POST /reservations/:id/cancel`
- `GET /restaurants/me/reservations`, `PATCH /restaurants/me/reservations/:id/status`
- `POST /reservations/:id/verification-codes`, `POST /reservations/:id/verify`
- `PATCH /admin/offers/:id/inventory`

Reservation stock changes and inventory movements are performed transactionally. Pickup/delivery verification codes are stored as hashes and expire after ten minutes.

### Donations, waste and bundles
- `POST /donations`, `GET /donations/available`
- `POST /restaurants/me/offers/:id/waste` — records all remaining stock as waste by default (or a supplied positive `quantity`) and writes a `WASTE` inventory movement.
- `GET /restaurants/me/waste` — lists the restaurant's waste history.
- `GET /charities` — lists approved charities only.
- `POST /donations/:id/accept`, `POST /donations/:id/inspection`
- `POST /bundles`, `GET /bundles`

### Delivery operations
- `GET /deliveries`, `POST /deliveries/:id/assign`, `PATCH /deliveries/:id/status`
- `POST /admin/delivery-companies`, `POST /admin/drivers`, `GET /admin/drivers`

### Administration and notifications
- `GET /admin/users`, `PATCH /admin/users/:id/approval`, `GET /admin/dashboard`
- `GET /notifications`, `PATCH /notifications/:id/read`

## Scripts

- `npm.cmd run dev` — development server with reload
- `npm.cmd run build` — compile to dist
- `npm.cmd start` — run compiled server
- `npm.cmd run typecheck` — TypeScript validation
- `npm.cmd test` — API smoke tests (requires the server and database to be running)
- `npm.cmd run prisma:generate` — generate Prisma Client
- `npm.cmd run prisma:deploy` — apply committed migrations
- `npm.cmd run prisma:seed` — add development sample data

## Production checklist

- Replace all development secrets and remove seeded accounts/data.
- Use HTTPS, a production database user with least privilege, backups and monitoring.
- Restrict CORS to the deployed frontend origin.
- Add persistent refresh-token revocation/session storage before production use.
- Configure email/SMS delivery before enabling real account verification or customer messaging.
- Review legal, food-safety, privacy and payment requirements for the operating region.

## Restaurant portal integration

- Open the Arabic restaurant dashboard at `http://localhost:4000/restaurant-portal/`.
- The portal authenticates with `POST /api/auth/login` and sends the access token as a Bearer token.
- It reads restaurant meals/offers, reservations, donations and charities from the API; it no longer uses the ZIP's in-memory demo records.
- Adding a meal uses `POST /api/restaurants/me/meals`; new offers remain pending inspection.
- Discount changes use `PATCH /api/restaurants/me/offers/:id/discount` and are stored in PostgreSQL.
- Bundle suggestions are persisted with `POST /api/bundles`; donations are submitted through `POST /api/donations` and remain subject to donation inspection.
- The meal `category` column supports `cooked`, `prepared` and `bakery`. The migration `20261214193000_add_meal_category` adds it with a safe `prepared` default for existing meals.
- `src/services/foodrescue-scheduler.ts` runs every minute and applies the pricing formula, sends near-expiry and pending-QC notifications, expires offers, and sends pickup-window reminders based on each offer's `pickupEnd`.
- The original Colab notebook used a separate SQLite database. Its scheduled work has been adapted to Prisma/PostgreSQL instead; it should not be run alongside the API scheduler. Pickup reminders use the backend's pickup window because reservations do not have a separate pickup-time column.
