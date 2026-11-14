# Hostomat SPA implementation plan

Status: in progress. The SPA foundation, host authentication, accommodation list/create, booking list/create/edit and access controls, and shared host/public guest registration are implemented in `web/`. Guest token exchange, identity-scoped restoration, submission/correction, and session clearing are implemented. Coordinator pages (token exchange, booking-scoped route, progress, guest-link generation/replacement/revocation, refresh on focus, session clearing) are implemented. Accommodation settings, remaining API readiness work, and release verification remain planned.

## 1. Product scope

Build one SPA with three separate experiences:

| Actor       | Primary task                                               | Experience                                        |
| ----------- | ---------------------------------------------------------- | ------------------------------------------------- |
| Host        | Manage accommodations, bookings, registrations, and access | Authenticated application with navigation         |
| Coordinator | Distribute individual guest links and track completion     | Lightweight booking page without account creation |
| Guest       | Submit and correct their own registration                  | Mobile-first form without account creation        |

The first release is complete when a host can create an accommodation and booking, share coordinator access, have guests register through individual links, and review or correct those registrations.

Include signup/signin/signout, accommodation CRUD, booking creation/editing, explicit guest-slot removal, link generation/replacement/revocation, registration progress, and submission/correction.

Defer UbyPort export, tax calculation, email/SMS delivery, booking completion/cancellation, password recovery, and account settings until their API workflows exist. UbyPort configuration fields already exist but can remain an optional advanced accommodation section; saving them does not imply export is available.

Working assumptions: React is acceptable, the SPA lives in this repository, and the initial interface is English with strings kept ready for Czech translation. These are proposals, not existing project requirements.

## 2. Frontend architecture

- **React + TypeScript + Vite**, in a new `web/` directory with an independent package, browser TypeScript configuration, and build output. Keep the existing NestJS project in place.
- **React Router** with browser history, route-level lazy loading, and separate host/public layouts. Browser history routing also leaves URL fragments available for access tokens.
- **TanStack Query** for API reads, invalidation, and request state. Keep form state local; a global state store is unnecessary initially.
- **React Hook Form + Zod** for accessible form validation. Match API rules; the server remains authoritative.
- **Tailwind CSS + a small set of shadcn/ui components** for consistent inputs, dialogs, tables, and alerts. Use semantic HTML and avoid unnecessary component dependencies.
- **A small fetch wrapper** for credentials, JSON/204 handling, normalized errors, and request cancellation. Generate API types from OpenAPI once the missing schemas are fixed; do not import NestJS DTO classes into the browser bundle.
- **Vitest + React Testing Library** for behavior tests, **Playwright** for browser workflows, and **axe** for automated accessibility checks.

Proposed structure:

```text
web/
  src/
    app/                 # router, providers, layouts, error boundaries
    api/                 # fetch wrapper, generated types, query keys
    components/ui/       # shared accessible primitives
    features/
      auth/
      accommodations/
      bookings/
      coordinator/
      guest-registration/
    lib/                 # dates, validation helpers, public-link bootstrap
    locales/             # interface strings
  e2e/
```

Scope backend TypeScript compilation and linting so they do not pick up the browser project. The current backend TypeScript configuration has no explicit source-only include, and `tsconfig.build.json` only excludes paths, so `nest build` would compile `web/**/*.ts(x)`; ESLint's `projectService` would also type-check browser files against the Node configuration. Add `include: ["src"]` (and `test` where needed) and a `web/**` ESLint ignore or separate config. Prefer npm workspaces over an unlinked nested package so one `npm ci` installs both. Extend ignore rules for frontend dependencies, build output, and browser test artifacts. Add frontend commands without changing the meaning of existing backend commands.

Use relative `/api` requests, a Vite development proxy to port 3000, and a same-origin production reverse proxy. Forward `/api` to NestJS and serve SPA history fallback only for frontend routes. Existing credentialed cross-origin CORS configuration is commented out; enable an explicit origin allowlist only if separate browser/API origins become a requirement.

## 3. Screens and routes

| Route                                      | Screen and behavior                                                                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `/`                                        | Redirect to `/app/bookings`; host layout resolves authentication                                                               |
| `/signin`                                  | Email/password, validation, return to a safe internal route after signin                                                       |
| `/signup`                                  | Email, optional display name, password; explicitly sign in after successful signup because signup alone sets no session cookie |
| `/app/bookings`                            | Booking list, accommodation/status/date/reference filters, sort, empty state, create action                                    |
| `/app/bookings/new`                        | Accommodation, stay dates, external reference, guest count; one-time coordinator-link result                                   |
| `/app/bookings/:bookingId`                 | Stay summary, submitted/total progress, registration list, booking edit, coordinator-access controls                           |
| `/app/bookings/:bookingId/guests/:guestId` | Host view/edit of one guest, guest-link controls                                                                               |
| `/app/accommodations`                      | Active accommodations and create action                                                                                        |
| `/app/accommodations/new`                  | Name, address, searchable IANA time zone, optional advanced UbyPort configuration                                              |
| `/app/accommodations/:accommodationId`     | Accommodation settings and soft-delete confirmation                                                                            |
| `/coordinator#token=…`                     | Capture/exchange token, remove fragment, replace navigation with booking-scoped coordinator route                              |
| `/coordinator/:bookingId`                  | Stay summary, submitted/total progress, anonymous guest slots, generate/replace/revoke link, end session                       |
| `/guest#token=…`                           | Capture/exchange token, remove fragment, replace navigation with registration-scoped guest route                               |
| `/guest/:guestId`                          | Stay context, guest form, confirmation, correction action, end session                                                         |
| Unmatched route                            | Accessible not-found page with an appropriate navigation action                                                                |

Scope identifiers in public routes support identity checks; they grant no access. Public identity fields and write preconditions needed for these routes are part of phase 1 below.

Start the host landing page with bookings rather than a separate dashboard. The current booking list has no submitted counts, so show progress on the detail page; do not fetch every booking detail to populate the list. Client-side filtering/sorting is sufficient for an initial small host dataset. Add server pagination and validated query filters when volume requires them; the current controller does not expose the repository's optional filters.

Coordinator slots use labels such as “Guest 1” and status badges. Never show names, document details, or other guests' personal information in this experience.

## 4. UI and interaction rules

- Use a calm, compact operations interface: neutral surfaces, one primary accent, clear typography, consistent spacing, and text alongside status colors.
- Host navigation contains Bookings, Accommodations, and signout. Use a sidebar on desktop and a compact mobile navigation. Public pages have a minimal header and a centered content column.
- Desktop lists use tables; narrow screens use cards. Guest forms use one column with sections for identity, travel document/address, and stay declarations.
- Every read has loading, empty, error, and retry states. Every mutation has a pending state and visible success/failure feedback. Preserve unsaved form input after validation or network failure.
- Use explicit saves. Disable unchanged booking updates because the API rejects no-op updates. Avoid background autosave of guest personal information.
- Confirm link replacement/revocation, guest-slot removal, and accommodation deletion. Show which registrations will be removed, especially submitted registrations. Submit the IDs of the slots to retain when reducing guest count.
- The accommodation-deletion confirmation must state that existing bookings stay open and their public links keep working; deletion only hides the accommodation from new bookings. Booking filters built from `GET /accommodations` will not list deleted accommodations, so derive the filter options from the booking list's snapshot names.
- Hide or disable coordinator and guest link generation once the booking's public deadline has passed. Both host token endpoints return `404 Booking not found` after `coordinatorAccess.expiresAt`, and host-issued guest links inherit that expiry. Explain that changing the check-in date is the only way to reopen public access, and never present that 404 as a missing booking.
- The external reference cannot currently be cleared: `UpdateBookingDto` turns an empty string into "unchanged". Until the API supports clearing it (see §6), the edit form must not offer clearing as an action.
- Keep dates as `YYYY-MM-DD` strings end to end. Localize display without parsing stay dates as UTC instants. Show public-access deadlines from the booking's saved time zone, not the browser time zone or the accommodation's current settings.
- Show a searchable citizenship picker that submits the API's three-letter uppercase code. Obtain approved citizenship and purpose-code lists before presenting named options; do not invent an interpretation for two-digit purpose codes.
- Include keyboard operation, visible focus, labels, error summaries linked to fields, announced status updates, and focus management after navigation/dialogs. Target WCAG 2.2 AA and a usable 360 px guest form.

The implemented shared guest form includes surname, given names, date of birth, citizenship, purpose, document number, optional visa number, permanent home address, Czech permanent-residence declaration, and business-stay declaration. Document number and address are required on writes; legacy response fields remain optional. Guest DTO validation now trims and enforces required text and schema length limits. Citizenship and purpose currently use explicitly labelled raw code inputs with format hints; named pickers await approved reference lists.

## 5. Public links and browser sessions

1. The host/coordinator explicitly generates a token. The SPA builds the recipient URL client-side from `window.location.origin` (same-origin deployment) and a fragment: `/guest#token=…` or `/coordinator#token=…`. If links ever need a different public origin than the one serving the SPA, have the API build them from `PUBLIC_WEB_URL` instead, which is already validated but unused; do not add a second, frontend-only origin setting.
2. Display the generated URL in a transient share dialog with copy and manual-copy fallback. Keep it outside persistent query/mutation caches and storage. Copying the currently displayed URL must not generate another token.
3. The recipient bootstrap captures the fragment in memory and immediately removes it with `history.replaceState`, before analytics, router initialization, or application requests can record it.
4. Exchange it through `POST /api/public/sessions/guest` or `/coordinator` using `Authorization: Bearer …`. Guest exchange returns 200 with `{ guestId }` bound to the validated invitation; immediately replace navigation with `/guest/:guestId` using this ID so session restoration survives a failed context read. Coordinator exchange returns 200 with `{ bookingId }`, used the same way for `/coordinator/:bookingId`. Discard the token after exchange and continue through the HttpOnly cookie. A temporary network failure may retry using only the in-memory token; a full reload requires reopening the original link if exchange never succeeded.
5. Read guest context on the identity-scoped route and verify its ID before displaying any details. Bare `/guest` requires an invitation and never restores an existing cookie on its own. Subsequent reads and writes must match the intended booking/registration, including when another tab changes the cookie.
6. Treat invalid, expired, revoked, and closed-booking access as one “This registration link is unavailable” state with guidance to contact the host. Handle both public 401 and 404 responses; current invalid access often returns 404.
7. A 404 from a public **mutation** does not by itself mean the session is gone. Coordinator guest-link revocation returns 404 when that guest's link was already revoked or expired, for example when the host revoked it first. On a mutation 404, refetch the actor's context (`GET /public/coordinator/booking` or `GET /public/guest-registration`). Show the unavailable state only if the refetch also fails; otherwise show a slot-level message and the refreshed data.

Important semantics:

- Generation returns a token once; it cannot be retrieved later. A replacement invalidates the old link and its cookie. Use “Create replacement link” and explain that effect.
- The person generating a recipient link must not exchange it into their own public session. Exchange happens when the recipient opens it.
- The API does not consume a token on exchange. “Shown once” describes the generation response, not a single-use invitation.
- Public access expires at midnight at the start of check-in in the booking's accommodation time zone. Host editing remains available for open bookings after that public deadline.
- Coordinator revocation is not currently a cascade revocation of existing guest links. Explain the actual scope of each action.
- The current cookie model allows one coordinator context and one guest context per browser cookie jar. Opening another link of the same role replaces that context across tabs. Include server-enforced identity preconditions so an old guest form cannot silently submit into a newly selected registration. Clear/invalidate corresponding UI caches on context changes; tab notifications are a usability aid, not an authorization mechanism.
- Keep personal information and tokens out of logs, analytics, browser storage, error reporting, and persistent caches. Clear actor-scoped in-memory data when leaving a session. Use a restrictive referrer policy for public pages and exclude sensitive headers/bodies from browser test traces and reports.

On host-session expiry, redirect only the host experience to signin and clear its cached private data. Public access failures must stay in the public flow. Do not automatically retry token-generation POSTs after an ambiguous network failure: the server may already have rotated the token. Explain the outcome and offer an explicit replacement action.

## 6. API readiness work

These changes are planned dependencies unless noted as implemented. The Phase column says which build phase (§8) owns each item. Guest context now returns `guestId`, and public PUT requires this identity and rejects a cookie/identity mismatch before the existing atomic token-and-slot-authorized write. Host and public guest PUT accept an optional `expectedUpdatedAt`: the slot `updatedAt` the draft was based on, or `null` for a slot that was never saved. A mismatch returns 409 without writing. A public write that loses a race while access is still valid is also a 409; only lost access is the uniform 404. Guest string validation and optional `updatedAt` response metadata are aligned; the other contract work below remains planned.

| Phase | Priority                       | Gap in the current implementation                                                                                                                                                                                                                                   | Planned resolution                                                                                                                                                                                                     |
| ----- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Before generated client        | Booking controllers and several DTOs lack explicit Swagger response/property schemas. Responses also carry undeclared fields: `BookingMapper.toBookingResponse` and `toBookingDetailResponse` add `hostId`, which `BookingResponseDto` does not declare             | Add complete request/response/error metadata; remove `hostId` from host booking responses (or declare it deliberately); verify generated types against actual responses                                                |
| 1     | Before coordinator pages       | Implemented: coordinator exchange and context both return `bookingId`                                                                                                                                                                                               | —                                                                                                                                                                                                                      |
| 1     | Before access controls         | Host detail responses omit active-link state and access expiry; public responses omit exact expiry/time zone                                                                                                                                                        | Return safe access status, `expiresAt`, and booking snapshot time zone where needed, without hashes/raw tokens; keep host/coordinator/guest response boundaries                                                        |
| 1     | Remaining input contracts      | Guest text validation and optional updatedAt metadata are aligned. CreateBookingDto externalReference still lacks the schema MaxLength(100)/Trim validation                                                                                                         | Align booking creation reference validation; retain optional legacy guest response fields                                                                                                                              |
| 1     | Before booking editing         | `UpdateBookingDto.externalReference` maps an empty string to "unchanged", so a reference cannot be cleared                                                                                                                                                          | Accept an explicit `null` (or empty string) as "clear" and `$unset` the field                                                                                                                                          |
| 1     | Before host deep links         | Host routes return `400 Invalid bookingId format` for malformed IDs, while accommodation routes return 404                                                                                                                                                          | Return 404 for malformed host route IDs, consistent with accommodations; until then the frontend treats a malformed-ID 400 on a route parameter as not-found                                                           |
| 1     | Before named purpose selection | API validates code format but provides no approved citizenship/purpose reference data                                                                                                                                                                               | Confirm an authoritative versioned source and add static frontend reference data or a small reference-data endpoint                                                                                                    |
| 5     | Before release                 | Browser mutation protection is not explicitly configured beyond cookie SameSite behavior                                                                                                                                                                            | Review and implement a consistent CSRF strategy for cookie-authenticated writes and session exchange, such as validated Origin checks under the same-origin deployment; cover it with browser/API checks               |
| 5     | Before release                 | The app does not set `trust proxy`. Behind the planned reverse proxy every client counts as one IP, so all hosts share 10 signin/signup requests per minute and all public users share 60 requests per minute per route. Limits are also in-memory and per instance | Configure `trust proxy` for the exact proxy hop count (never `true`); check `DEFAULT_RATE_LIMIT` against expected SPA traffic, including refetch-on-focus; use a shared throttler store if more than one instance runs |
| 5     | Before release                 | Swagger UI is always mounted at `/api/docs`, and a same-origin proxy forwarding `/api` would make it public                                                                                                                                                         | Decide explicitly: disable it in production or restrict it at the proxy                                                                                                                                                |
| —     | Later scaling                  | Booking list is unpaginated and lacks exposed query filters/submitted counts                                                                                                                                                                                        | Keep initial list within its existing fields; add API filtering/pagination and aggregate progress only when required                                                                                                   |

The API's optimistic concurrency detects overlapping server saves. It does not currently provide an edit-version precondition for a form opened earlier. Handle returned 409s with a refresh/review action and preserve the draft; defer full stale-form detection unless simultaneous host editing becomes a release requirement. Do not silently retry a conflicting write.

## 7. API integration map

All paths below include the existing `/api` prefix.

| UI capability                                   | Existing API                                                                                               |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Register / signin / signout / session bootstrap | `POST /auth/signup`, `POST /auth/signin`, `POST /auth/signout`, `GET /auth/me`                             |
| Accommodation CRUD                              | `GET/POST /accommodations`, `GET/PATCH/DELETE /accommodations/:id`                                         |
| Create booking                                  | `POST /accommodations/:accommodationId/bookings`                                                           |
| List / read / edit booking                      | `GET /bookings`, `GET/PATCH /bookings/:bookingId`                                                          |
| Host registration read / full replacement       | `GET/PUT /bookings/:bookingId/guests/:guestId`                                                             |
| Host guest link generation / revocation         | `POST /bookings/:bookingId/guests/:guestId/token`, `DELETE /bookings/:bookingId/guests/:guestId/access`    |
| Coordinator link replacement / revocation       | `POST /bookings/:bookingId/regenerate-coordinator-token`, `DELETE /bookings/:bookingId/coordinator-access` |
| Public session exchange / clearing              | `POST/DELETE /public/sessions/coordinator`, `POST/DELETE /public/sessions/guest`                           |
| Coordinator context                             | `GET /public/coordinator/booking`                                                                          |
| Coordinator guest link generation / revocation  | `POST /public/coordinator/guests/:guestId/token`, `DELETE /public/coordinator/guests/:guestId/access`      |
| Guest context / submission / correction         | `GET/PUT /public/guest-registration`                                                                       |

Normalize API validation failures, host 401s, public access errors, 409 conflicts, 429 rate-limit responses (show a "try again shortly" message and never auto-retry in a loop), network failures, and server errors centrally while keeping actor-specific navigation behavior. Send both stay dates whenever either changes, send actual booleans and numeric guest counts, omit unsupported fields, and send the full guest payload for PUT.

## 8. Build sequence and acceptance gates

### Phase 1 — Contracts and interaction design

- Resolve the Phase 1 API gaps in §6, document exact error behavior, and generate a checked-in OpenAPI type contract.
- Sketch the booking detail, share dialog, coordinator slots, and guest form at desktop/mobile widths.
- Specify empty, invalid-link, session-expired, conflict, submitted, and correction states alongside the main screens.

**Gate:** endpoint contracts support the planned screens; public writes cannot target a different registration after a same-role cookie switch; code-list and language assumptions are recorded.

### Phase 2 — Foundation and one complete workflow

- Scaffold the isolated frontend project, router, layouts, UI primitives, API wrapper, query keys, error handling, and development proxy.
- Build signin/signup/session bootstrap plus minimal accommodation and booking creation.
- Complete host-created coordinator link → coordinator-created guest link → guest submission → host review.
- Integrate against the real API early; use request mocks only for deterministic UI states and failures.

**Gate:** the full workflow succeeds in separate browser contexts, survives page reloads after session exchange, and displays registration progress correctly.

### Phase 3 — Complete host administration

- Add accommodation settings/soft deletion and booking listing/filtering/sorting.
- Add booking/date/count changes, retained-slot selection on reduction, and guest correction using a shared form presentation with separate host/guest API adapters.
- Add all host access controls, accurate status/expiry display, clear replacement/revocation dialogs, and 409 handling.

**Gate:** CRUD and access management use actual API rules; rejected updates preserve drafts; slot deletion requires an explicit selection and confirmation.

### Phase 4 — Public-flow and accessibility polish

- Complete coordinator refresh/end-session behavior and guest confirmation/edit flows.
- Refetch progress on focus and explicit refresh; consider light polling only for visible coordinator progress, never over a dirty guest form. Keep the combined request rate well inside the public rate limit (60 per minute per route and IP) and stop polling after a 429.
- Finish mobile layouts, keyboard/focus behavior, validation summaries, clipboard fallback, and generic unavailable-link states.
- Verify cache cleanup and safe behavior when another tab changes the same-role session.

**Gate:** public pages work independently of host authentication and never expose another guest's details or submit against an unintended slot.

### Phase 5 — Release verification and deployment

- Run the existing backend checks plus frontend type checking, lint, production build, focused behavior tests, and Playwright workflows.
- Resolve the Phase 5 API gaps in §6: CSRF strategy, `trust proxy` and rate-limit review, and production Swagger exposure.
- Configure same-origin serving, HTTPS cookies, SPA deep-link fallback, static asset caching, and private API no-store behavior. Helmet's `Referrer-Policy` and CSP apply only to API responses, so the proxy must send its own referrer policy and a CSP for the SPA HTML.
- Document local commands, environment configuration, public-link origin, and deployment routing. Only public configuration belongs in the Vite bundle.

**Gate:** a clean checkout can run the documented workflow; production deep links and cookie sessions work; CSRF protection is verified; rate limits are counted per real client IP behind the proxy; browser checks pass with no token/PII leakage in retained artifacts.

## 9. Verification priorities

Test user-visible boundaries rather than mirroring component implementation:

- Full host → coordinator → guest → host workflow, including correction and session restoration.
- Tenant isolation, coordinator privacy, and one-registration guest authorization.
- Link rotation/revocation, generic invalid access, and expiration at check-in midnight across time zones/DST.
- Two guest tabs with different links: an older form must fail safely rather than write into the newer cookie context.
- Guest-count reduction retains exactly the selected slots and invalidates removed-slot access.
- Date-only round trips, required document/address fields, code mappings, and full PUT payloads.
- API validation/network failure retains drafts; 409 requires review; an ambiguous token-generation failure never triggers silent rotation retries.
- Host expiry and public expiry produce their respective navigation states.
- A public mutation 404 while the session is still valid (for example, revoking a guest link the host already revoked) shows a slot-level error, not the unavailable-link state.
- Link controls are unavailable after the public deadline; blank and over-long guest fields return field errors rather than 500s; 429s show a retry message without loops.
- Keyboard-only and mobile completion, accessible errors/dialogs, and direct navigation to SPA routes.

## Source references

- [Product and access model](../README.md)
- [API bootstrap and CORS configuration](../src/main.ts)
- [Host authentication endpoints](../src/auth/auth.controller.ts)
- [Host booking endpoints](../src/bookings/bookings.controller.ts)
- [Public endpoints](../src/bookings/public-bookings.controller.ts)
- [Public session exchange](../src/bookings/public-access-sessions.controller.ts)
- [Booking response contracts](../src/bookings/dto/booking-response.dto.ts)
- [Guest input contract](../src/bookings/dto/guest.dto.ts)
- [Public and host guest response contracts](../src/bookings/dto/guest-response.dto.ts)
- [Public cookie options](../src/bookings/public-access/public-access-cookie.service.ts)
- [Guest-slot update rules](../src/bookings/services/guest-slot.service.ts)
- [Booking persistence and concurrency](../src/bookings/repositories/booking.repository.ts)
- [Existing API workflow test](../test/guest-registration-workflow.e2e-spec.ts)
