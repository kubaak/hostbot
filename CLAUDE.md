# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Hostomat is a NestJS + MongoDB (Mongoose) API. Hosts manage accommodations and bookings; coordinators and guests reach one booking or registration through shareable links, without accounts. See [README.md](README.md) for the product overview and diagrams.

## Commands

```bash
npm run start:dev                     # API on PORT (default 3000); Swagger at /api/docs
npm run build                         # nest build to dist/
npm run lint                          # ESLint; applies --fix, so it rewrites files
npx eslint "{src,test}/**/*.ts"       # lint without modifying files
npm run format                        # Prettier on src/ and test/

npm test                              # unit tests, src/**/*.spec.ts; no database needed
npx jest src/common/utilities/token.utils.spec.ts   # one unit test file
npx jest -t "name fragment"                         # unit tests by name
npm run test:e2e                      # test/*.e2e-spec.ts; needs MongoDB running
```

Start MongoDB with the env file named explicitly. Plain `docker compose up -d` only reads `.env`, which lacks `MONGO_ROOT_*`, so the credentials come through blank:

```bash
docker compose --env-file .env.development.local up -d
```

E2E details:

- `test/setup-e2e.ts` hardcodes `root:local-development-password@localhost:27017/hostomat-test`, so the Mongo volume must have been initialized with those root credentials.
- The suite wipes the database before each test and refuses to run against any database other than `hostomat-test`.
- It imports `configureApplication` from `src/main.ts`, and importing that file also runs `bootstrap()`, which binds `PORT`. A dev server on the same port may conflict.

## Architecture

Feature modules live in `src/`: `auth`, `hosts`, `accommodations`, `bookings`. `common` holds shared utilities and validators; `config` holds env validation. Almost all domain logic is in `bookings`.

**Global app setup.** `configureApplication()` in `src/main.ts` sets the `api` prefix, cookie parser, and `ValidationPipe`. E2E tests call it directly, so request-handling setup they should exercise belongs there. Helmet and Swagger are configured only in `bootstrap()`. The pipe uses `whitelist` and `forbidNonWhitelisted`, so a DTO property without a validation decorator is rejected with a 400.

**Booking aggregate.** Guest registrations are embedded in the booking document, which is why transactions aren't needed. A booking snapshots the accommodation name and time zone, so later accommodation edits don't affect existing bookings. `checkIn` and `checkOut` are `YYYY-MM-DD` strings. Accommodations are soft-deleted through `isActive`.

**Bookings is split by actor:**

- `HostBookingService`, `CoordinatorBookingService`, and `GuestRegistrationService` are the application services called by controllers.
- `BookingAccessService` (tokens, expiration, revocation) and `GuestSlotService` (slot lookup and mutation) work in memory only and never touch the database.
- `BookingRepository` owns all queries. `BookingMapper` builds response DTOs.

**Three authentication paths:**

| Actor       | Credential                                     | Read through                                   |
| ----------- | ---------------------------------------------- | ---------------------------------------------- |
| Host        | JWT in `hostomat_host_access` cookie           | `JwtAuthGuard` + `@CurrentHostId()`            |
| Coordinator | Raw token in `hostomat_coordinator_access`     | `@CoordinatorAccessToken()`                    |
| Guest       | Raw token in `hostomat_guest_access`           | `@GuestAccessToken()`                          |

Public tokens are returned once when generated, then exchanged through `POST /api/public/sessions/{coordinator,guest}` with `Authorization: Bearer`, which sets the cookie. Exchange doesn't consume the token. Only SHA-256 hashes are stored. Generating a new token replaces the hash, which invalidates the old link and any cookie holding it.

**Two write models. Pick the one that matches the actor:**

- Host writes load the aggregate, mutate it, and call `repository.save()`. Mongoose optimistic concurrency applies, and `VersionError` becomes a 409.
- Coordinator and guest writes are conditional atomic updates in `BookingRepository`. The update filter repeats every authorization condition: booking open, token hash match, not revoked, not expired.

## Invariants

- New public writes must repeat the authorization conditions in the update filter, not just check them on read, and must `$inc: { __v: 1 }` so a concurrent host save gets a conflict.
- Host queries must be scoped by `hostId`; this is the tenant boundary.
- Public access failures must not reveal why access failed (invalid, expired, revoked, or closed booking). Services return a uniform not-found error, even where Swagger documents a 401.
- Coordinators must never receive guest personal data. `findByCoordinatorToken` and `findAllForHost` project it out, and guest reads return only the matching slot.
- Never log raw tokens or guest personal data.
- Public access expires at midnight at the start of the check-in date in the booking's time zone, via `getAccessExpiration`. When check-in changes, `updateAccessExpiration` must update existing access. Host editing continues after that deadline while the booking is open.
- Revoking coordinator access doesn't cascade to guest links already issued.

## Repository notes

- The README's project tree is out of date: booking controllers sit directly in `src/bookings/`, and validators are in `src/common/validation/decorators/`.
- The README's env template lists `MONGODB_*_POOL*` and `MONGODB_WAIT_QUEUE_TIMEOUT_MS`, but nothing reads them. It also omits the `MONGO_ROOT_USERNAME`, `MONGO_ROOT_PASSWORD`, and `MONGO_DATABASE` values that `compose.yaml` needs.
- CORS is commented out in `main.ts`. `FRONTEND_ORIGIN` is still required by env validation, and `PUBLIC_WEB_URL` is validated but currently unused.
- `autoIndex` is off in production, so index changes need a separate rollout there.
- `docs/spa-ui-plan.md` is a proposal for a future `web/` React SPA, including API changes it needs. None of it exists yet; don't treat it as current behavior.
