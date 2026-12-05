# Coding standards

Read during review. Lint, formatting and types are enforced by `npm run check`; this file holds the judgement calls no check can make. Apply every rule to every changed file.

## Domain language

- Identifiers, comments, test names and UI copy use the terms in `GLOSSARY.md`, including its _Avoid_ lists. A synonym for a glossary term is a finding, even when the code works.
- A change that introduces a new domain concept or changes what a term means updates `GLOSSARY.md` in the same diff.

## Invariants

- Check the diff against every rule in the **Invariants** section of `CLAUDE.md`. Each violation is a finding at the highest severity.
- Coordinator and guest writes follow the write model in `CLAUDE.md` (**Two write models**): the update filter repeats the authorization conditions, and the update bumps `__v`.

## API contract

- A public controller method's name is its OpenAPI `operationId`. Renaming one is a contract change: it needs `npm run contracts:generate` and both generated files in the diff.
- A DTO or controller return-type change without the regenerated `openapi.json` and `web/src/api/schema.gen.ts` is a finding.

## Tests

- E2E suites share setup through helpers in `test/` (for example `test/guest-registration-fixtures.ts`) rather than copying booking and guest fixtures between spec files.
- A behaviour change to a public route has an e2e test that drives it through HTTP.

## Consistency

- New code matches the patterns of its neighbours: the actor-split services in `src/bookings`, queries only in `BookingRepository`, response DTOs only from `BookingMapper`.
