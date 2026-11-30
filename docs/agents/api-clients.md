# API client placement

Outbound calls to Graveshift services belong in an src/api/ folder inside the owning app or package. This keeps routes, HTTP methods, credentials, timeouts, body shapes, response parsing and transport errors out of domain logic.

## Ownership

- The daemon's private API facade lives in apps/daemon/src/api/. Expose named operations such as hauntings.getContext(ref) or work.claim(...).
- API-to-daemon HTTP clients live in apps/api/src/api/daemon/. Keep API-owned audit work in the API.
- Events, Actuator and MCP clients live in packages/events/src/api/, packages/actuator/src/api/ and packages/mcp-client/src/api/.
- Keep each service's HTTP boundary with the app or package that owns it. Do not create a shared transport package just to share URLs or request code.

Domain code can choose which named operation to call and when. Keep ordering, policy checks, state transitions, cache updates and audit sequencing in the domain or orchestration module. Do not pass a route, HTTP verb, schema or request options from domain code.

## Exceptions

External provider integrations keep their own provider adapters. Inbound HTTP handlers and composition roots can register or construct API clients, but should not perform outbound requests. Test fixtures can stub transport boundaries.

## Enforcement and tests

Run bun run check:api-clients to detect first-party endpoints and raw client access outside src/api/. Run bun run test:emulate to exercise Graveshift client contracts over loopback HTTP with real client transports and contract schemas. Both checks run in CI. Existing focused unit tests remain useful for edge cases that do not need an HTTP boundary.
