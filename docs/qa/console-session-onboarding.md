# Console session and onboarding QA

Date: 2026-11-30. Browser: Chrome through Browse MCP; clean-page console/network checks and a performance trace through Chrome DevTools MCP. API: isolated PostgreSQL container and a local NestJS API. Planned correction limit: 3 iterations. The limit was exceeded while fixing defects found during the pass; a human decision is requested on the additional fixes and on the unexercised 375 px row below.

| Route | Control | Before → after | URL | Evidence | Width |
| --- | --- | --- | --- | --- | --- |
| /register | Registration form | No Account → registered Account with one owner Organization later created through onboarding | http://localhost:3001/register → /onboarding | POST /api/console/auth/register 200; account id 7f54ce81…; screenshot onboarding-1280.png | 1280 |
| /sign-in | Invalid credentials | Sign-in form → inline error, no session | http://localhost:3001/sign-in | POST /api/console/auth/login 401; alert "Email or password is not valid." | 1280 |
| /sign-in | Valid credentials | Signed out → signed in, returned to requested route | /sign-in?next=%2Foverview → /overview | POST /api/console/auth/login 200; shell shows account email; overview snapshot | 1280 |
| /overview | Private route gate | Anonymous request → sign-in with next parameter | http://localhost:3001/overview | 1 redirect to /sign-in?next=%2Foverview; proxy response 307 | 1280 |
| /onboarding | Organization creation | Create form → existing Organization selectable | http://localhost:3001/onboarding | Organization step completed; Stepper marks "Organization, completed" | 1280 |
| /onboarding | Project creation | No Project → QA Service · 1000 created | http://localhost:3001/onboarding | Project step completed; Integrations selector shows QA Service · 1000 | 1280 |
| /onboarding | GitHub callback state | github=error → safe error banner | http://localhost:3001/onboarding?github=error | Rendered body contains "GitHub connection not completed"; no raw GitHub response shown | 1280 |
| /integrations | Repository status and issue settings | Issues off → issues on with public confirmation → saved | http://localhost:3001/integrations?projectId=1000 | GET /api/console/github/repositories 200; POST /api/console/github/issue-settings 200; unconfirmed submit made no API request; integrations-768.png shows success | 1280 and 768 |
| /settings/account | Password change | Old password → new password accepted | http://localhost:3001/settings/account | POST /api/console/account/change-password 200 after stripping confirmPassword; new password used for later sign-in | 1280 |
| Console navigation | Sign out | Signed in → session cookie cleared, sign-in page | http://localhost:3001/sign-in | POST /api/console/auth/logout 200; subsequent /api/console/session 401 | 1280 |
| /onboarding | Wizard layout | Four-step wizard fits narrow layout | http://localhost:3001/onboarding | onboarding-768.png; no horizontal overflow, nav reachable, menu path visible | 768 |
| /integrations | Repository panel layout | Project selector, repository card and settings fit narrow layout | http://localhost:3001/integrations?projectId=1000 | integrations-768.png; status text and both checkboxes visible | 768 |
| Browser runtime | Console errors and API statuses | Clean page → expected 401 only | http://localhost:3001/sign-in | Chrome DevTools: 37 requests all 200 except /api/console/session 401; one expected console error from that 401; no uncaught errors | 1280 |
| All affected routes | 375 px layout | Not exercised | http://localhost:3001/* | Correction limit exceeded before the 375 px pass; human decision requested | 375 |

Performance trace: sign-in LCP 87 ms, TTFB 20 ms, CLS 0.00; raw trace at `console-trace.json` in the private QA directory. Lighthouse (navigation, desktop): Accessibility 95, Best Practices 96, SEO 91, Agentic Browsing 50. Failed audits: expected 401 console error, three contrast findings reported under the clean browser's light theme (the signed-in screenshots render the dark theme), missing robots.txt/llms.txt/ARD manifest. These are outside this slice.

Webhook delivery: signed raw-body, replay, and database-isolation tests pass in `bun run test:database`. A live GitHub delivery was not exercised: `GRAVESHIFT_GITHUB_WEBHOOK_SECRET` is intentionally unset, and no public callback tunnel is running.
