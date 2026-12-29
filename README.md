# Hostbot

Hostbot is a NestJS API for accommodation providers to manage bookings and collect guest registration details through secure shareable links.

It is a project focused on production-minded backend development: clear application boundaries, tenant isolation, secure browser sessions, MongoDB aggregate design, atomic updates, validation, concurrency control, testing, and containerized local development.

## What Hostbot does

A host creates a booking and specifies how many guests are expected. The host can share booking-level access with a coordinator, who then shares the booking's one guest link with the group. Each guest registers through it, filling one of the booking's guest registrations. Guests submit their details without creating an account, while the host retains full administrative access.

```mermaid
flowchart LR
    H[Host creates booking] --> C[Coordinator opens secure link]
    C --> S[Shares the booking's guest link]
    S --> G[Guests submit registrations]
    G --> R[Host reviews and manages registrations]
    R --> E[Reporting and export]
```

### Current capabilities

- Host signup, signin, signout, and cookie-based authentication
- Host-scoped accommodation and booking management
- Embedded guest registrations, added up to the booking's guest count
- Coordinator links scoped to one booking
- One shared guest link per booking; each guest's submission adds a registration
- Guest link generation, rotation, and revocation by host or coordinator
- Write-once guest submission: guests never read a registration back; the coordinator or host releases one for a guest to resubmit
- One registration per identity document within a booking
- Releasing a registration, which frees its place for another guest
- Full host access to view and edit registrations
- Automatic public-access expiration at check-in
- Rate limiting on credential and public endpoints
- Swagger/OpenAPI documentation
- DTO validation and normalization
- Optimistic concurrency for host updates
- Docker-based local MongoDB

## Architecture

Hostbot follows a feature-oriented NestJS structure. The bookings feature is divided by actor and responsibility rather than being implemented in one large service.

```mermaid
flowchart TB
    subgraph Clients
        H[Host application]
        C[Coordinator page]
        G[Guest form]
    end

    subgraph HTTP["NestJS HTTP layer"]
        HC[Bookings controller]
        PC[Public booking controller]
        SC[Public session controller]
    end

    subgraph Application["Application services"]
        HS[HostBookingService]
        CS[CoordinatorBookingService]
        GS[GuestRegistrationService]
    end

    subgraph Domain["Focused domain services"]
        AS[BookingAccessService]
        SS[GuestSlotService]
        M[BookingMapper]
    end

    R[BookingRepository]
    DB[(MongoDB)]

    H -->|Host HttpOnly cookie| HC
    C -->|Coordinator HttpOnly cookie| PC
    G -->|Guest HttpOnly cookie| PC

    HC --> HS
    PC --> CS
    PC --> GS
    SC --> CS
    SC --> GS

    HS --> AS
    HS --> SS
    HS --> M
    CS --> AS
    CS --> M
    GS --> AS
    GS --> SS
    GS --> M

    HS --> R
    CS --> R
    GS --> R
    R --> DB
```

### Responsibility boundaries

| Component                   | Responsibility                                                |
| --------------------------- | ------------------------------------------------------------- |
| `HostBookingService`        | Authenticated host booking administration                     |
| `CoordinatorBookingService` | Public coordinator operations                                 |
| `GuestRegistrationService`  | Public guest registration operations                          |
| `BookingAccessService`      | Token creation, hashing, expiration, rotation, and revocation |
| `GuestSlotService`          | In-memory guest registration rules, lookup, and mutation      |
| `BookingRepository`         | Mongoose queries, persistence, and atomic public writes       |
| `BookingMapper`             | Response DTO construction                                     |

Controllers remain thin. They extract HTTP values, call the appropriate application service, and set or clear cookies where required.

## Domain model

A booking is the main aggregate. Guest registrations are embedded in the booking document so booking-level changes remain atomic without requiring transactions.

```mermaid
classDiagram
    Host "1" --> "*" Accommodation

    Accommodation "1" --> "*" Booking
    Booking "1" *-- "*" GuestRegistration

    class Accommodation {
        hostId
        Name
        TimeZone
    }

    class Booking {
        hostId
        accommodationId
        accommodationName
        accommodationTimeZone
        checkIn
        checkOut
        status
        coordinatorAccess
        guestRegistrations
    }

    class GuestRegistration {
        author
        details
        submittedAt
        updatedAt
    }
```

The booking stores snapshots of the accommodation name and time zone. Existing bookings therefore remain stable when accommodation settings change, and public booking reads do not require another accommodation lookup.

Guest stay dates are stored once on the booking rather than duplicated in every registration.

The lead guest is stored beside the guest registrations and exists from booking creation (ADR 0003). Every other guest's registration exists only once someone submits it, and the booking holds at most as many as its guest count allows (ADR 0004).

## Access model

| Role            | Permissions                                                                           |
| --------------- | ------------------------------------------------------------------------------------- |
| **Host**        | Full access to accommodations, bookings, guest registrations, and public links        |
| **Coordinator** | View booking progress and guest names, manage the guest link, release registrations   |
| **Guest**       | Register one or more guests                                                           |

The host uses the normal authenticated-host session. Coordinator and guest access are limited capabilities tied to a booking; the guest link only submits registrations and never reads one.

## Secure public links

Raw tokens are never stored in MongoDB. Only their SHA-256 hashes are persisted.

A generated guest or coordinator token is returned once to the sender in the response body. Share the recipient link with the token in its fragment. The guest SPA captures `/guest#token=…`, removes the fragment before router startup, and exchanges it for a scoped HttpOnly cookie using the Authorization: Bearer header. The API validates the token, issues the cookie, and the frontend discards the token. The sender must not exchange a recipient's token.

`POST /api/public/sessions/guest` returns 200 with `{ bookingId }` from the same token validation that issues the guest link cookie. The SPA binds the first context read to this ID, so a cookie switch during bootstrap cannot select another booking. `POST /api/public/sessions/coordinator` returns 200 with `{ bookingId }`; the coordinator context repeats this ID so the SPA can reject a cookie for another booking. Both session DELETE endpoints return 204. `GET /api/public/guest/booking` returns the booking basics and whether another guest can be added. `POST /api/public/guest/registrations` adds a registration and returns 201 with `{ bookingId }` only (409 `BOOKING_FULL` when the guest count is reached). Any write whose document is already registered in the booking returns 409 `DUPLICATE_DOCUMENT`. Host and coordinator add guests with `POST`, and their PUT corrections accept an optional `expectedUpdatedAt`: the registration `updatedAt` the draft was based on, or `null` for a lead guest that was never saved. A mismatch returns 409 without writing. A public write that loses a race while access is still valid is also a 409; only lost access is the uniform 404. Required guest text is trimmed and length-validated before persistence (surname 100, given names 150, document/visa 100, address 500 characters).

```mermaid
sequenceDiagram
    participant F as Frontend
    participant A as Hostbot API
    participant D as MongoDB

    Note over A,F: Guest or coordinator token is returned in a previous API response

    F->>A: POST session exchange with Authorization: Bearer token
    A->>D: Hash and validate token
    D-->>A: Active access and expiration
    A-->>F: Set scoped HttpOnly cookie
    F->>F: Discard the bearer token
    F->>A: Continue using the cookie
```

Security properties:

- Coordinator and guest cookies are separate.
- Generating a replacement token immediately invalidates the previous link and cookie.
- Public access expires at midnight at the start of the check-in date in the accommodation time zone.
- Public errors do not reveal whether a token is invalid, expired, revoked, or associated with a closed booking.
- Security conditions are checked again during atomic writes, preventing a revoked or rotated token from being used between an initial read and the final update.
- Raw tokens and guest personal information must never be logged.

## Concurrency and atomicity

Host operations load a booking aggregate, mutate it in memory, and save it with Mongoose optimistic concurrency. A stale save results in a conflict instead of silently overwriting a concurrent update.

Coordinator and guest writes use conditional MongoDB updates. Authorization conditions are included in the update filter so the token must still be valid at the exact moment the document is modified.

Because normal booking operations modify a single MongoDB document, transactions are not required.

## Technology

| Area                 | Technology                            |
| -------------------- | ------------------------------------- |
| Runtime              | Node.js and TypeScript                |
| Framework            | NestJS                                |
| Database             | MongoDB                               |
| Data access          | Mongoose                              |
| Host authentication  | Passport, JWT, HttpOnly cookie        |
| Public sessions      | Scoped HttpOnly cookies               |
| Validation           | class-validator and class-transformer |
| API documentation    | Swagger / OpenAPI                     |
| Testing              | Jest                                  |
| Frontend             | React, Vite, TanStack Query, Tailwind |
| Frontend testing     | Vitest, React Testing Library         |
| Local infrastructure | Docker Compose                        |

## Project structure

```text
src/
├── accommodations/
│   ├── dto/
│   ├── schemas/
│   ├── accommodations.controller.ts
│   ├── accommodations.service.ts
│   └── accommodations.module.ts
│
├── auth/
│   ├── decorators/
│   ├── dto/
│   ├── guards/
│   ├── strategies/
│   ├── auth.controller.ts
│   ├── auth.service.ts
│   └── auth.module.ts
│
├── bookings/
│   ├── services/
│   │   ├── host-booking.service.ts
│   │   ├── coordinator-booking.service.ts
│   │   ├── guest-registration.service.ts
│   │   ├── booking-access.service.ts
│   │   └── guest-slot.service.ts
│   ├── repositories/
│   │   └── booking.repository.ts
│   ├── mappers/
│   │   └── booking.mapper.ts
│   ├── public-access/
│   ├── dto/
│   ├── schemas/
│   ├── bookings.controller.ts
│   ├── public-bookings.controller.ts
│   ├── public-access-sessions.controller.ts
│   └── bookings.module.ts
│
├── common/
│   ├── throttling/
│   ├── transformers/
│   ├── utilities/
│   └── validation/
│
├── hosts/
├── app.module.ts
├── app.setup.ts
└── main.ts
```

Public-access infrastructure remains inside the bookings feature because coordinator and guest credentials are booking-scoped capabilities rather than application-wide identities.

The SPA lives in `web/`, a separate npm workspace with its own TypeScript, ESLint and test setup:

```text
web/src/
├── app/          # router, layouts, query client, error pages
├── api/          # fetch wrapper, error model, types, query keys
├── components/ui/
├── features/     # auth, accommodations, bookings
├── lib/          # dates, time zones, safe redirects
└── locales/      # interface strings
```

It implements host signin/signup/signout, accommodation list/create/edit/delete, coordinator pages (`/coordinator/:bookingId`), booking list/create/edit and access controls, and guest registration. Hosts open individual guest editors from a booking's registration list. Guests use `/guest#token=…`, then `/guest/:bookingId` for cookie restoration, submitting guests one at a time, and finishing. A submission is confirmed without showing its details again. Public data stays in component memory; explicit saves preserve drafts on failure. A cookie switch cannot retarget a saved draft. Citizenship and purpose of stay are dropdowns of names that submit the API's `CitizenshipCode` (ISO 3166-1 alpha-3) and `PurposeCode` (two-digit) enum values.

## Local development

### Prerequisites

- Node.js 26.15.1 LTS (see [.nvmrc](.nvmrc); `nvm use` if using nvm)
- npm
- Docker with Docker Compose

### 1. Clone and install

```bash
git clone <repository-url>
cd hostbot
npm install
```

### 2. Configure the environment

Create `.env.development.local` in the project root.

```dotenv
NODE_ENV=development
PORT=3000

MONGODB_URI=mongodb://root:local-development-password@localhost:27017/hostbot?authSource=admin

# Used by Docker Compose to initialize MongoDB. The e2e tests expect these credentials.
MONGO_ROOT_USERNAME=root
MONGO_ROOT_PASSWORD=local-development-password
MONGO_DATABASE=hostbot

PUBLIC_WEB_URL=http://localhost:5173
FRONTEND_ORIGIN=http://localhost:5173

JWT_SECRET=replace-with-a-long-random-development-secret
JWT_EXPIRES_IN_SECONDS=3600

# Optional. Number of reverse proxies in front of the API. Rate limits are
# counted per client IP, so set this when deploying behind a proxy or load balancer.
# TRUST_PROXY_HOPS=1

# Optional. Sign in with Google. Set all three or none (startup fails otherwise).
# GOOGLE_CLIENT_ID=
# GOOGLE_CLIENT_SECRET=
# GOOGLE_REDIRECT_URI=http://localhost:5173/api/auth/google/callback

# Optional. Email hosts through Resend. Set both or none (startup fails
# otherwise); PUBLIC_WEB_URL is then required for the links in emails.
# RESEND_API_KEY=
# EMAIL_FROM=Hostbot <notifications@example.com>
```

#### Email notifications (optional)

When a guest submits a guest registration through the guest link, the booking's host gets a guest registration notification: an email with the guest's position, the booking's submitted count and a link to the booking, and no guest personal data. Host edits in the guest editor send nothing. Sending goes through [Resend](https://resend.com): verify a sending domain there and use an address on it for `EMAIL_FROM`. Without `RESEND_API_KEY` and `EMAIL_FROM`, nothing is sent and startup logs one line saying email is disabled. Delivery is best-effort: the guest's save never waits for the email, and a failed send is logged, not retried.

#### Sign in with Google (optional)

Hosts can sign in through a server-side OAuth redirect (authorization code with PKCE). In the Google Cloud console, create an OAuth client of type "Web application" and add `GOOGLE_REDIRECT_URI` as an authorized redirect URI. That URI must be on the SPA origin and route through to `/api/auth/google/callback`. In development the Vite proxy does this (`http://localhost:5173/api/auth/google/callback`), so the session cookie is set on the SPA origin. When the variables are unset, `GET /api/auth/google` redirects to `/signin?error=google`.

Known limitations: the OAuth state lives in a single cookie per browser, so starting Google sign-in in two tabs at once makes the first tab's callback fail and it must be retried.

Account handling: a verified Google email that matches an existing host links that host to the Google account only when Google is authoritative for that address: the domain is `gmail.com` or `googlemail.com`, or the ID token's `hd` claim equals the email's domain. Any other match is refused and the host is left untouched. Linking removes the host's password and increments the host's `sessionVersion` in the same atomic update. Session JWTs carry that version, so neither a credential nor a session issued before the link (for example by whoever pre-registered the email) works afterwards, including a password signin that was still running when the link landed: password signin returns the usual 401 and the old cookie is rejected with 401. The session issued right after the Google link carries the new version. `sessionVersion` is optional, needs no index, and hosts and tokens without it count as version 0. An unknown verified email creates a host with no password, whatever its domain. Unverified emails and deactivated hosts are refused. `GOOGLE_REDIRECT_URI` must use https in production and its path must be exactly `/api/auth/google/callback`. Throttled Google routes redirect to `/signin?error=google` instead of returning JSON 429. The link is stored as `googleSub` behind a partial unique index. With `autoIndex` off in production, create it first:

```js
db.hosts.createIndex(
  { googleSub: 1 },
  { unique: true, partialFilterExpression: { googleSub: { $type: 'string' } } },
);
```

Environment files are loaded in this order:

1. `.env.${NODE_ENV}.local`
2. `.env.${NODE_ENV}`
3. `.env`

### 3. Start MongoDB

```bash
docker compose --env-file .env.development.local up -d
```

The `--env-file` option is required because Docker Compose only reads `.env` by default. MongoDB data is persisted in a named Docker volume, and the root credentials only apply when that volume is first created.

### 4. Start the API

```bash
npm run start:dev
```

Swagger/OpenAPI documentation is available at `/api/docs`.

### 5. Start the frontend

In a second terminal:

```bash
npm run web:dev
```

Open http://localhost:5173. Vite proxies `/api` to the API on port 3000, so the browser sees one origin and the session cookies work without CORS.

### 6. Run quality checks

```bash
npm run lint
npm run build
npm test
npm run test:e2e

npm run web:lint
npm run web:test
npm run web:build
```

## Production

### Images

[`images.yml`](.github/workflows/images.yml) builds two images from the repository root and smoke-tests them on pull requests. On `main` it publishes multi-arch (amd64 and arm64) `sha-<commit>` tags:

| Image | Dockerfile | Serves |
| --- | --- | --- |
| `ghcr.io/kubaak/hostbot-api` | [`Dockerfile.api`](Dockerfile.api) | `node dist/main` on port 3000, as the non-root `node` user. Liveness probe: `GET /api/health`, which never touches MongoDB and is left out of the OpenAPI contract. |
| `ghcr.io/kubaak/hostbot-web` | [`web/Dockerfile`](web/Dockerfile) | The built SPA from unprivileged nginx on port 8080, with history-route fallback to `index.html` and `GET /healthz`. It never proxies `/api`. |

Production runs both behind one origin: the ingress routes `/api` to the API and everything else to the SPA. Deployment manifests, the runbook and the deploy workflow live in `kubaak/platform-infra` under `clusters/hetzner/apps/hostbot`. The API reads its configuration from environment variables only; no `.env` file is copied into the image.

### Creating indexes for a new database

`autoIndex` is off in production, so a new production database has no indexes, including the unique ones. Create all of them before the first deployment. This list mirrors the `*.schema.ts` files; keep it in sync when a schema index changes.

```js
// mongosh, against the production database
db.hosts.createIndex({ email: 1 }, { unique: true });
db.hosts.createIndex(
  { googleSub: 1 },
  { unique: true, partialFilterExpression: { googleSub: { $type: 'string' } } },
);
db.accommodations.createIndex({ hostId: 1, isActive: 1 });
db.bookings.createIndex({ hostId: 1, accommodationId: 1, checkIn: 1 });
db.bookings.createIndex({ hostId: 1, status: 1, checkOut: 1 });
db.bookings.createIndex({ 'coordinatorAccess.tokenHash': 1 }, { unique: true });
db.bookings.createIndex(
  { 'guestLinkAccess.tokenHash': 1 },
  {
    unique: true,
    partialFilterExpression: {
      'guestLinkAccess.tokenHash': { $type: 'string' },
    },
  },
);
```

### Deploying index changes

`autoIndex` is off in production, so schema index changes must be applied by hand. The accommodation index moved from `{ hostId, active }` to `{ hostId, isActive }`. Create the new index first, then drop the old one:

```js
// mongosh, against the production database
db.accommodations.createIndex({ hostId: 1, isActive: 1 });
db.accommodations.dropIndex('hostId_1_active_1');
```

Run the `dropIndex` line in existing development databases too, where `autoIndex` already created the new index.

Guest links moved from one link per registration to one shared link per booking (ADR 0002). The token hash moved from `guestRegistrations.access.tokenHash` to `guestLinkAccess.tokenHash`. Create the new index before deploying, so guest-link lookups don't scan the collection and the hash stays unique, then drop the old one:

```js
// mongosh, against the production database
db.bookings.createIndex(
  { 'guestLinkAccess.tokenHash': 1 },
  {
    unique: true,
    partialFilterExpression: {
      'guestLinkAccess.tokenHash': { $type: 'string' },
    },
  },
);
db.bookings.dropIndex('guestRegistrations.access.tokenHash_1');
```

Per-registration guest links and `hostbot_guest_access` cookies issued before this deploy stop working: they return the uniform 404. There's no migration. Hosts or coordinators must generate the booking's guest link and send it again for any booking still waiting on guest registrations. Run the `dropIndex` line in existing development databases too.

## Key engineering decisions

**Booking aggregate**  
Guest registrations are embedded in the booking, allowing atomic updates and straightforward consistency rules.

**Actor-specific application services**  
Host, coordinator, and guest workflows are separated because they have different permissions and security requirements.

**Lazy guest-link generation**  
The booking's guest link is generated only when the host or coordinator shares it.

**Append-only guest registrations**  
Extra guests' registrations are added up to the guest count rather than created as empty placeholders, so concurrent writers never compete for the same registration (ADR 0004).

**Token rotation**  
Every Share action replaces the stored token hash, so only the newest link remains valid.

**One-time token exchange**  
Shared tokens are exchanged for HttpOnly cookies instead of being repeatedly exposed in API URLs or frontend storage.

**Write-time authorization**  
Public mutations recheck token state in the MongoDB update filter, protecting against concurrent revocation, expiration, or token rotation.

**Time-zone-aware expiration**  
Public access expires according to the accommodation time zone rather than the API server time zone.

**DTO-first validation**  
Formatting and validation happen at the HTTP boundary. Application services focus on authorization and domain rules.

## Roadmap

- trpc
- zustand
- UbyPort-compatible guest export
- Accommodation city-tax calculation
- Booking completion and cancellation workflow
- Email or SMS guest-link delivery
- Host email verification (notification emails currently go to unverified addresses)
- Production deployment and observability

## What this project demonstrates

Hostbot goes beyond basic CRUD and demonstrates:

- feature-oriented NestJS architecture;
- explicit application and persistence boundaries;
- multi-tenant authorization;
- secure capability-based public access;
- MongoDB aggregate modelling;
- atomic embedded-document updates;
- optimistic concurrency;
- browser security with HttpOnly cookies;
- production-minded validation, configuration, and testing.
