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

npm run web:dev                       # SPA on 5173, proxies /api to 3000; start the API too
npm run web:build                     # tsc -b + vite build to web/dist
npm run web:lint                      # ESLint for web/ (no --fix)
npm run web:test                      # Vitest + React Testing Library; no API needed

npm run contracts:generate            # nest build, write openapi.json, regenerate web/src/api/schema.gen.ts
npm run contracts:check               # same, then fail if either generated file differs from git
```

`web/` is an npm workspace, so the root `npm install` covers both. Backend ESLint ignores `web/**`, and the backend `tsconfig.json` only includes `src` and `test`.

Start MongoDB with the env file named explicitly. Plain `docker compose up -d` only reads `.env`, which lacks `MONGO_ROOT_*`, so the credentials come through blank:

```bash
docker compose --env-file .env.development.local up -d
```

E2E details:

- `test/setup-e2e.ts` hardcodes `root:local-development-password@localhost:27017/hostomat-test`, so the Mongo volume must have been initialized with those root credentials.
- Boot apps with `createE2eApp()` from `test/e2e-app.ts`, which checks `NODE_ENV=test` and refuses to run against any database other than `hostomat-test`. The workflow suite wipes the database before each test.

## Architecture

Feature modules live in `src/`: `auth`, `hosts`, `accommodations`, `bookings`. `common` holds shared utilities and validators; `config` holds env validation. Almost all domain logic is in `bookings`.

**Global app setup.** `configureApplication()` in `src/app.setup.ts` sets the `api` prefix, cookie parser, and `ValidationPipe`. E2E tests call it directly, so request-handling setup they should exercise belongs there. Helmet and Swagger UI are configured only in `bootstrap()` in `src/main.ts`, which starts the server on import, so don't import that file from tests. The document itself is built by `buildOpenApiDocument()` in `src/openapi/openapi.config.ts`, shared with `src/openapi/generate-openapi.ts`, which creates the app in preview mode (no providers, no database). The `@nestjs/swagger` CLI plugin (`nest-cli.json`) infers DTO properties and controller return types, but only in `nest build`, not ts-node or ts-jest, so the generator runs from `dist/`. Controller methods need an explicit `Promise<SomeDto>` return type for a response schema. The pipe uses `whitelist` and `forbidNonWhitelisted`, so a DTO property without a validation decorator is rejected with a 400.

**Booking aggregate.** Guest registrations are embedded in the booking document, which is why transactions aren't needed. A booking snapshots the accommodation name and time zone, so later accommodation edits don't affect existing bookings. `checkIn` and `checkOut` are `YYYY-MM-DD` strings. Accommodations are soft-deleted through `isActive`.

**Bookings is split by actor:**

- `HostBookingService`, `CoordinatorBookingService`, and `GuestRegistrationService` are the application services called by controllers.
- `BookingAccessService` (tokens, expiration, revocation) and `GuestSlotService` (slot lookup and mutation) work in memory only and never touch the database.
- `BookingRepository` owns all queries. `BookingMapper` builds response DTOs.

**Rate limiting.** `ThrottlerGuard` is applied per route or controller, not globally: signup and signin use `AUTH_RATE_LIMIT`, and the public controllers use the default. Limits are in `src/common/throttling/rate-limit.constants.ts` and are counted per IP and route in memory, so they reset on restart and aren't shared between instances. `@Throttle()` overrides match by throttler name, so keep them keyed on `DEFAULT_THROTTLER`. The session-clearing `DELETE` routes use `@SkipThrottle()`. `trust proxy` is set only when `TRUST_PROXY_HOPS` is configured; without it, behind a reverse proxy, all clients count as one IP.

**Three authentication paths:**

| Actor       | Credential                                     | Read through                                   |
| ----------- | ---------------------------------------------- | ---------------------------------------------- |
| Host        | JWT in `hostomat_host_access` cookie (password or Google sign-in) | `JwtAuthGuard` + `@CurrentHostId()` |
| Coordinator | Raw token in `hostomat_coordinator_access`     | `@CoordinatorAccessToken()`                    |
| Guest       | Raw token in `hostomat_guest_access`           | `@GuestAccessToken()`                          |

Public tokens are returned once when generated, then exchanged through `POST /api/public/sessions/{coordinator,guest}` with `Authorization: Bearer`, which sets the cookie. Guest exchange returns 200 with `{ guestId }`; coordinator exchange returns 200 with `{ bookingId }`, and the coordinator context repeats that `bookingId` so the SPA can check the cookie still belongs to the booking it shows. Exchange doesn't consume the token. Only SHA-256 hashes are stored. Generating a new token replaces the hash, which invalidates the old link and any cookie holding it.

**Google sign-in (hosts).** Server-side redirect flow in `src/auth/google/`: `GET /api/auth/google?returnTo=` stores state, PKCE verifier, nonce and a sanitized `returnTo` in the short-lived `hostomat_google_oauth` cookie (a JWT with its own audience, path `/api/auth/google`), then `GET /api/auth/google/callback` verifies it, resolves the host through `HostsService.findOrCreateFromGoogle`, sets the normal session cookie via `AuthService.issueSession` and redirects to the SPA route `/signin/google/complete?returnTo=`. Every failure redirects to `/signin?error=google` and logs a reason code only. A verified email matching an existing host auto-links it only if Google is authoritative for the address (`gmail.com`/`googlemail.com`, or the ID token `hd` equals the email domain, see `google-email-authority.ts`); otherwise the failure reason is `email_not_authoritative` and the host is untouched. The link is one atomic update whose filter repeats the read conditions (`email`, `isActive: true`, no `googleSub`); it sets `googleSub`, unsets `passwordHash` and increments `sessionVersion`. Session JWTs carry the host's version in an `sv` claim (missing means 0); `AuthService.issueSession` takes it from the host snapshot it is given, and `JwtStrategy` rejects any token whose `sv` differs from the host's `sessionVersion` (an invalid `sv` is rejected too), using the host it already loads, so no second DB query. Password signin issues from the snapshot read together with the password hash, before bcrypt, so a signin that raced the link carries the old version and is rejected; the Google callback issues from the host re-read after the link. `sessionVersion` is optional and needs no index; hosts and tokens without it count as 0, so deploying signs no one out. Re-sign-in by `googleSub` and creating a new host (no password) for an unknown email don't need authority. The state JWT is signed with a secret derived from `JWT_SECRET` (HMAC with a fixed label), so it never verifies as a session. Unexpected callback errors log `unexpected_error` plus the error name only. Throttled start/callback routes redirect to the failure URL (`GoogleThrottleRedirectFilter`). `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI` are all-or-none. `GOOGLE_REDIRECT_URI` must have path `/api/auth/google/callback` and be https in production; it must also be on the SPA origin and proxy to the callback, but that origin is not checked. `GoogleOAuthClient` wraps google-auth-library and is the test seam (`createE2eApp({ googleClient })`). Known limits: one state cookie per browser means two concurrent tabs break the first; the `googleSub` partial unique index needs a manual rollout in production; the redirect URI origin is not checked.

**Two write models. Pick the one that matches the actor:**

- Host writes load the aggregate, mutate it, and call `repository.save()`. Mongoose optimistic concurrency applies, and `VersionError` becomes a 409.
- Coordinator and guest writes are conditional atomic updates in `BookingRepository`. The update filter repeats every authorization condition: booking open, token hash match, not revoked, not expired.
- Guest slot writes from both actors take an optional `expectedUpdatedAt` precondition (`GuestSlotService.assertExpectedUpdatedAt`); a mismatch is a 409. The SPA sends the version the draft started from, tracked in `GuestForm`, not the latest fetched one. A public write that loses a race while access is still valid is also a 409; only lost access is the uniform 404.

**Frontend (`web/`).** React SPA served on the same origin as the API, so it relies on the API's HttpOnly cookies and needs no CORS. Notes:

- `src/api/client.ts` is the only place that calls `fetch`. Every failure becomes an `ApiError` with a `kind`, and components branch on `kind`, not status codes.
- Private host query keys are `['host', hostId, ...]` (get the ID from `useCurrentHost()`), and the session lives under `host-session`. A 401 from a `host` query, or from a mutation with `meta: { hostId }`, doesn't sign out directly: if that host ID is still the current session, it rechecks `/auth/me`, because someone may have signed in again since the request was sent. If nobody is signed in, the session fetch drops all host data and `HostLayout` redirects to signin. A late 401 sent as an earlier host just drops that host's cache. `endHostSession` is for explicit signout. Don't set that meta on signin, where a 401 means wrong credentials. `HostLayout` shows its error state only before any session has loaded, so a failed background recheck keeps the page and its draft.
- Another tab can switch the shared cookie to a different host. Each session fetch drops cached data for any other host ID, signin and signout broadcast on a `BroadcastChannel` so other tabs recheck, and `HostLayout` keys the page outlet by host ID, so a draft typed as one host is discarded rather than submitted as the next one.
- Queries retry only network and 5xx errors, never 429.
- API types come from the OpenAPI document. `src/api/schema.gen.ts` is generated from the checked-in `openapi.json`; `src/api/types.ts` aliases its schemas to short names, plus a few frontend-only narrowings (`GuestInput`, `GuestSaveBody`). After changing a DTO or controller return type, run `npm run contracts:generate` and commit both files. Don't edit the generated files or import backend DTO classes.
- UI text lives in `src/locales/en.ts`.
- Public links (`/guest#token=…`, `/coordinator#token=…`) are captured in `main.tsx` before the router starts, via `createInvitationStore` in `src/lib/public-invitation.ts`, which removes the fragment and keeps the token in memory only. The bare route exchanges it and replaces navigation with the identity-scoped route (`/guest/:guestId`, `/coordinator/:bookingId`); a context whose ID differs from the route is treated as unavailable.
- Coordinator data lives under `['coordinator', bookingId]` (no personal data, so it uses the query cache; guest data stays in component state). A 404 from a coordinator write refetches the booking first: only if that read fails too does the page show the unavailable notice.
- Tests render the real route table through `src/test/render-app.tsx`, and `mockApi` fails on any request without a declared handler.

## Invariants

- New public writes must repeat the authorization conditions in the update filter, not just check them on read, and must `$inc: { __v: 1 }` so a concurrent host save gets a conflict.
- Host queries must be scoped by `hostId`; this is the tenant boundary.
- Public access failures must not reveal why access failed (invalid, expired, revoked, or closed booking). Services return a uniform 404; a missing cookie or bearer header is a 401.
- Coordinators must never receive guest personal data. `findByCoordinatorToken` and `findAllForHost` project it out, and guest reads return only the matching slot.
- Never log raw tokens or guest personal data.
- Public access expires at midnight at the start of the check-in date in the booking's time zone, via `getAccessExpiration`. When check-in changes, `updateAccessExpiration` must update existing access. Host editing continues after that deadline while the booking is open.
- Revoking coordinator access doesn't cascade to guest links already issued.

## Repository notes

- CORS is commented out in `main.ts`. `FRONTEND_ORIGIN` is still required by env validation, and `PUBLIC_WEB_URL` is validated but currently unused.
- `autoIndex` is off in production, so index changes need a separate rollout there.
- `docs/spa-ui-plan.md` is the SPA plan. Built so far: the Phase 2 foundation (host auth, the bookings list, and accommodation list and create), accommodation edit and delete (`/app/accommodations/:accommodationId`), booking create and detail, guest registration (the public `/guest/:guestId?` page and the host guest editor), and the coordinator pages (`/coordinator/:bookingId?`). Most Phase 1 API changes don't exist yet, so don't treat the rest of the plan as current behavior.

## Agent skills

### Issue tracker

Issues live in GitHub Issues on kubaak/hostomat-api (gh CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.
