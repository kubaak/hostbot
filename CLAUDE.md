# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Hostbot is a NestJS + MongoDB (Mongoose) API. Hosts manage accommodations and bookings; coordinators and guests reach one booking or registration through shareable links, without accounts. See [README.md](README.md) for the product overview and diagrams.

## Commands

```bash
npm run start:dev                     # API on PORT (default 3000); Swagger at /api/docs
npm run build                         # nest build to dist/
npm run lint                          # ESLint; applies --fix, so it rewrites files
npm run lint:check                    # lint without modifying files
npm run typecheck                     # tsc over src and test; the only check that type-checks spec files
npm run format                        # Prettier on src/ and test/
npm run check                         # everything CI runs except e2e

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

- `test/setup-e2e.ts` hardcodes `root:local-development-password@localhost:27017/hostbot-test`, so the Mongo volume must have been initialized with those root credentials.
- Boot apps with `createE2eApp()` from `test/e2e-app.ts`, which checks `NODE_ENV=test` and refuses to run against any database other than `hostbot-test`. The workflow suite wipes the database before each test.

## Architecture

Feature modules live in `src/`: `auth`, `hosts`, `accommodations`, `bookings`. `common` holds shared utilities and validators; `config` holds env validation. Almost all domain logic is in `bookings`.

**Global app setup.** `configureApplication()` in `src/app.setup.ts` sets the `api` prefix, cookie parser, and `ValidationPipe`. E2E tests call it directly, so request-handling setup they should exercise belongs there. Helmet and Swagger UI are configured only in `bootstrap()` in `src/main.ts`, which starts the server on import, so don't import that file from tests. The document itself is built by `buildOpenApiDocument()` in `src/openapi/openapi.config.ts`, shared with `src/openapi/generate-openapi.ts`, which creates the app in preview mode (no providers, no database). The `@nestjs/swagger` CLI plugin (`nest-cli.json`) infers DTO properties and controller return types, but only in `nest build`, not ts-node or ts-jest, so the generator runs from `dist/`. Controller methods need an explicit `Promise<SomeDto>` return type for a response schema. The pipe uses `whitelist` and `forbidNonWhitelisted`, so a DTO property without a validation decorator is rejected with a 400.

**Booking aggregate.** Guest registrations are embedded in the booking document, which is why transactions aren't needed. The required `leadGuest` (ADR 0003) is the coordinator's own registration, stored beside `guestRegistrations`, which holds the extra guests only. `guestCount` is a cap the host sets: `guestRegistrations.length + 1` never exceeds it (the schema's pre-validate hook checks it), and lowering it below that is a 409, so the host releases registrations first. An extra guest's registration exists only once submitted, so it has no status; only the lead guest is pending or submitted (ADR 0004). Registrations keep the order they were added in. The lead's names live in `firstName`/`lastName` and its `details` hold no names, so the mapper and `GuestDto` writes translate to and from `givenNames`/`surname`. It has its own `GET`/`PUT` routes (`/bookings/:id/lead-guest`, `/public/coordinator/lead-guest`) and no release: it is corrected, never released. A booking snapshots the accommodation name and time zone, so later accommodation edits don't affect existing bookings. `checkIn` and `checkOut` are `YYYY-MM-DD` strings. Accommodations are soft-deleted through `isActive`.

**Bookings is split by actor:**

- `HostBookingService`, `CoordinatorBookingService`, and `GuestRegistrationService` are the application services called by controllers.
- `BookingAccessService` (tokens, expiration, revocation) and `GuestSlotService` (slot lookup and mutation) work in memory only and never touch the database.
- `BookingRepository` owns all queries. `BookingMapper` builds response DTOs.

**Rate limiting.** `ThrottlerGuard` is applied per route or controller, not globally: signup and signin use `AUTH_RATE_LIMIT`, and the public controllers use the default. Limits are in `src/common/throttling/rate-limit.constants.ts` and are counted per IP and route in memory, so they reset on restart and aren't shared between instances. `@Throttle()` overrides match by throttler name, so keep them keyed on `DEFAULT_THROTTLER`. The session-clearing `DELETE` routes use `@SkipThrottle()`. `trust proxy` is set only when `TRUST_PROXY_HOPS` is configured; without it, behind a reverse proxy, all clients count as one IP.

**Three authentication paths:**

| Actor       | Credential                                                       | Read through                        |
| ----------- | ---------------------------------------------------------------- | ----------------------------------- |
| Host        | JWT in `hostbot_host_access` cookie (password or Google sign-in) | `JwtAuthGuard` + `@CurrentHostId()` |
| Coordinator | Raw token in `hostbot_coordinator_access`                        | `@CoordinatorAccessToken()`         |
| Guest       | Link token in `hostbot_guest_access`                             | `@GuestLinkToken()`                 |

Public tokens are returned once when generated, then exchanged through `POST /api/public/sessions/{coordinator,guest}` with `Authorization: Bearer`, which sets the cookie. Both exchanges return 200 with `{ bookingId }`, and each context repeats it so the SPA can check the cookie still belongs to the booking it shows. Exchange doesn't consume the token. Only SHA-256 hashes are stored. Generating a new token replaces the hash, which invalidates the old link and any cookie holding it.

A booking has one guest link (ADR 0002). Each guest submission through it adds a registration and is write-once: no guest route reads a registration back or corrects one, and the submit response carries only `{ bookingId }`. To fix a mistake the coordinator or host releases the registration, which removes it, and the guest submits again. Regenerating or revoking the guest link stops new submissions only. The guest link never reads or fills the lead guest, which always counts towards the cap, so a booking with no place left for an extra guest is `BOOKING_FULL` for guests even while the lead guest is pending.

**Google sign-in (hosts).** Server-side redirect flow in `src/auth/google/`. Before changing it, or anything touching `sessionVersion`, the `sv` claim or host account linking, read `docs/google-signin.md`.

**Two write models. Pick the one that matches the actor:**

- Host writes load the aggregate, mutate it, and call `repository.save()`. Mongoose optimistic concurrency applies, and `VersionError` becomes a 409.
- Coordinator and guest writes are conditional atomic updates in `BookingRepository`. The update filter repeats every authorization condition: booking open, token hash match, not revoked, not expired.
- Host and coordinator add an extra guest with `POST .../guests` and correct one with `PUT .../guests/:guestId`; an unknown id is a 404, never an add. The coordinator's add is an atomic `$push` whose filter also carries the cap (`$expr` on `$size`) and the document check. When it fails, one read explains it, in this order: lost access is 404, a duplicate document is `DUPLICATE_DOCUMENT`, no place is `BOOKING_FULL`, anything else a plain 409. The guest submission works the same way.
- Corrections take an optional `expectedUpdatedAt` precondition (`GuestSlotService.assertExpectedUpdatedAt`); a mismatch is a 409. `null` only means something for a lead guest that was never saved. The SPA sends the version the draft started from, tracked in `GuestForm`, not the latest fetched one. A public write that loses a race while access is still valid is also a 409; only lost access is the uniform 404.

**Notifications.** `src/notifications/` sends the guest registration notification after a guest's write. Delivery is best-effort and in-process: the guest registration service doesn't await the notifier, the notifier catches and logs its own errors, and there's no queue or retry. `EmailSender` is Resend-backed when `RESEND_API_KEY` and `EMAIL_FROM` are set, otherwise a no-op; e2e tests replace it through `createE2eApp({ emailSender })`.

**Resend templates.** Manage them with the `resend` CLI (see the `resend-cli` skill), which authenticates through the `claude-agent` profile, a dedicated full-access key selected by `RESEND_PROFILE` in `.claude/settings.local.json`. If that variable isn't set, pass `--profile claude-agent` rather than falling back to the user's default login. `.claude/settings.json` lets template create, update and list run freely, prompts for `templates publish` and `emails send`, and denies deletes, keys, auth, domains and broadcasts. Treat publishing as a deploy: once the app sends by template alias, a publish changes live email. Today the app sends inline HTML, so no template is live yet. Template sources live in `emails/`, which is the source of truth. Edit them there and push them with the command in `emails/README.md`.

**Frontend (`web/`).** React SPA on the same origin as the API, relying on its HttpOnly cookies. Conventions are in `web/CLAUDE.md`, which loads when you work under `web/`.

## Invariants

- New public writes must repeat the authorization conditions in the update filter, not just check them on read, and must `$inc: { __v: 1 }` so a concurrent host save gets a conflict.
- Host queries must be scoped by `hostId`; this is the tenant boundary.
- Public access failures must not reveal why access failed (invalid, expired, revoked, or closed booking). Services return a uniform 404; a missing cookie or bearer header is a 401.
- Coordinators must never receive guest-written details (`author: guest`) beyond the surname and given names. The lead guest is never guest-written, so the coordinator reads and writes it in full. They may read and write details whose author is the coordinator or the host, and may replace guest-written details only with an explicit replace flag. A host or coordinator add records the writer as the author; a host correction keeps the author, and a coordinator correction sets it to the coordinator. See `docs/adr/0001-coordinators-fill-in-non-guest-written-registrations.md` and `docs/adr/0002-one-shared-guest-link-per-booking.md`. `findAllForHost` projects all guest personal data out, and the guest link returns no registration at all.
- A document (citizenship plus document number, uppercased, without whitespace or dashes: `toDocumentKey`) is registered at most once per booking, for every writer, across the lead guest and the extra guests. Every stored details object carries a required `documentKey`. Public writes enforce uniqueness in the atomic update filter (`$ne` on `guestRegistrations.details.documentKey` and `leadGuest.details.documentKey`); host writes check it before `save()` (`GuestSlotService.assertUniqueDocument`). A duplicate is a 409 with code `DUPLICATE_DOCUMENT`; an add with no place left is a 409 with code `BOOKING_FULL`.
- Never log raw tokens or guest personal data.
- Public access expires at midnight at the start of the check-in date in the booking's time zone, via `getAccessExpiration`. When check-in changes, `updateAccessExpiration` must update existing access. Host editing continues after that deadline while the booking is open.
- Revoking coordinator access doesn't affect the guest link or submitted registrations.

## Repository notes

- CORS is commented out in `main.ts`. `FRONTEND_ORIGIN` is still required by env validation. `PUBLIC_WEB_URL` is only used for links in emails, and is required when email is configured.
- `autoIndex` is off in production, so index changes need a separate rollout there.

## Agent skills

### Issue tracker

Issues live in GitHub Issues on kubaak/hostbot (gh CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.
