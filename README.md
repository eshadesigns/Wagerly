# Wagerly

**Stake your success.**

Wagerly helps people turn goals into actionable plans and build accountability.
Users can create personal goals, generate task plans using AI or enter tasks
manually, and track their progress as they work toward completing their goals.

The React frontend is connected to an Express backend that uses Supabase
for authentication and database storage and UF's NaviGator AI Toolkit
for AI-generated task plans.

## Features

- User registration, login, and session management.
- Personal goal creation and management.
- AI-generated task plans using NaviGator.
- Manual task entry and editing saved tasks.
- Sending, accepting, and declining accountability partner invitations.
- Creating accountability pacts with virtual stakes or custom consequences.
- Marking tasks as complete.
- Accountability partner approval and rejection of completed tasks.
- Dashboard and progress tracking.
- Completed and missed goal outcomes.
- Viewing previous goal outcomes and history.

Wagerly supports virtual stakes and custom consequences. Real-money
payments are not supported.

## Stack

- Frontend: React, TypeScript, Vite, and Tailwind CSS.
- Backend: Node.js ES modules and Express.
- Authentication and database: Supabase Auth and Postgres, with row-level
  security for user-owned goals and tasks.
- AI: the official `openai` JavaScript SDK connected to UF's NaviGator AI
  Toolkit, called only from the backend.

## Run the frontend locally

Prerequisite: Node.js 20+ and npm.

```sh
cd frontend
npm install
```

In PowerShell, create the local frontend environment file from the example if
you need to override the default API origin:

```powershell
Copy-Item .env.example .env
```

Then start Vite:

```sh
npm run dev
```

Open `http://localhost:5173`. The frontend calls
`http://localhost:3000` by default; change `VITE_API_BASE_URL` in
`frontend/.env` only when using a different local API origin. Goal and task
records are loaded from the backend, not browser-local records. The browser
stores the Supabase session for reload/refresh support. Build and preview the
production frontend with `npm run build` and `npm run preview`.

## Run the backend locally

Run this in a separate VS Code terminal from the frontend, starting from
the main Wagerly folder. The backend requires a configured Supabase project.
NaviGator credentials are needed for live AI generation.

```sh
npm install
```

In PowerShell, create the private backend environment file:

```powershell
Copy-Item .env.example .env
```

Set `FRONTEND_ORIGIN=http://localhost:5173` and fill in the required
`SUPABASE_URL` and `SUPABASE_ANON_KEY` values. Set `NAVIGATOR_TOOLKIT_API_KEY`
for live task generation. The URL and model default to
`https://api.navigator.ai.ufl.edu/v1` and `gpt-oss-120b`. Keep the NaviGator
key only in the backend `.env` file.

Apply the following database migrations in order using the Supabase SQL
Editor or migration tooling if they have not already been applied.

1. [Sprint 1 backend](./supabase/migrations/20261026000000_sprint1_backend.sql)
2. [Sprint 2 backend](./supabase/migrations/20261127000000_sprint2_backend.sql)
3. [Allow small task batches](./supabase/migrations/20261128000000_allow_small_task_batches.sql)
4. [Serialize pact creation](./supabase/migrations/20261128000100_serialize_pact_creation.sql)

The Sprint 1 and Sprint 2 migrations set up the database for authentication,
goals, tasks, accountability partners, pacts, task verification, and goal
outcomes. The two follow-up migrations enable one- and two-task batches
and keep pact creation consistent with goal resolution.

Each teammate creates their own local `.env` and `frontend/.env`; share neither
file. Do not use a Supabase service-role key. Start the API at
`http://localhost:3000` with:

```sh
npm run dev
```

`GET /health` checks server availability. Run backend mocked tests from the
repository root with `npm test`; run the frontend tests from `frontend/`
with `npm test`, and its type check/build with `npm run build`.

See [`docs/api.md`](./docs/api.md) for the API contract, Supabase email setup,
and opt-in live tests.

## Automated Testing

The frontend and backend have separate automated tests. These tests help
us check that the features work as expected and that adding new features
does not break anything that was already working.

The tests cover both positive and negative scenarios, including successful
actions, invalid information, error handling, access restrictions, and
checking that information is saved correctly.

Make sure the dependencies are installed in both the main Wagerly
folder and the `frontend/` folder before running the tests.

### Backend tests

From the main Wagerly folder, run:

```sh
npm test
```

This runs the backend API, NaviGator, task validation, and Sprint 2
backend validation tests. These tests cover authentication, goal creation,
AI task generation, task validation, and error handling.

The Sprint 2 backend validation tests cover task editing, accountability
pacts, partner invitations, partner reviews, and database error handling.

To run these tests separately:

```sh
node --test tests/sprint2.js
```

To run just the task validation tests:

```sh
node --test tests/taskValidation.test.js
```

The task validation tests check that:

- Valid task information is accepted.
- Extra spaces are removed from titles and descriptions.
- Task lists with seven tasks are accepted.
- Empty task lists and lists with more than seven tasks are rejected.
- Missing or invalid task titles and descriptions are rejected.

All 39 backend automated tests passed successfully with no failed
or skipped tests.

### Frontend tests

From the main Wagerly folder, run:

```sh
cd frontend
npm test
```

This runs the frontend integration, goal outcome, frontend API,
accountability, and session handling tests.

The frontend integration tests check:

- User registration, confirmation, and login.
- Goal creation and AI task generation.
- Switching from AI generation to manual task entry.
- Adding, editing, removing, and saving manual tasks.
- Required task information and task limits.
- Saving and retrieving tasks for the correct goal.
- Dashboard functionality and goal navigation.
- Loading saved goals when reopening the application.
- Preventing users from accessing another user's goals.
- Handling backend errors and session renewal.

The 14 Sprint 2 frontend API tests check that the frontend sends the
correct requests to the backend for the following features:

- Editing saved tasks and handling invalid task information.
- Sending accountability partner invitations and handling invalid emails.
- Accepting and declining partner invitations.
- Creating accountability pacts and handling invalid pact information.
- Marking tasks as complete.
- Approving and rejecting tasks as an accountability partner.
- Retrieving dashboard progress.
- Retrieving completed and missed goal outcomes.

The seven accountability and session handling tests check task editing,
accountability workflows, error handling, goal outcomes, and session
handling.

To run just the goal outcome tests from the `frontend/` folder:

```sh
npm test -- tests/goalOutcome.test.tsx
```

The goal outcome tests check that:

- The correct outcome is displayed for completed and missed goals.
- The progress percentage is calculated and rounded correctly.
- Zero progress is displayed when no tasks are completed.
- Goals with no tasks are handled correctly.
- The Back to Dashboard button calls the correct function.

To run just the Sprint 2 frontend API tests from the `frontend/` folder:

```sh
npm test -- tests/sprint2.integration.test.tsx
```

To run just the accountability and session handling tests:

```sh
npm test -- tests/accountability.test.tsx
```

The frontend test suite contains the following test files:

| Test file | Number of tests |
| --- | ---: |
| `app.integration.test.tsx` | 25 |
| `goalOutcome.test.tsx` | 6 |
| `sprint2.integration.test.tsx` | 14 |
| `accountability.test.tsx` | 7 |
| **Total** | **52** |

All 52 frontend automated tests passed successfully with no failed
or skipped tests.

To make sure the frontend builds without any errors, run:

```sh
npm run build
```

The frontend TypeScript check and production build were both
completed successfully.

### Live integration tests

The Supabase and NaviGator live tests are run separately because they
require additional setup and credentials.

From the main Wagerly folder, run the following commands.

#### Supabase

```sh
npm run test:integration
```

The Supabase integration test suite contains 57 tests that check the
backend functionality using a dedicated Supabase test database.

During Sprint 2, 53 new Supabase integration tests were initially added
to cover the following features:

| Feature | Tests added |
| --- | ---: |
| Task editing | 7 |
| Accountability partner invitations | 9 |
| Accountability pacts | 6 |
| Task completion | 6 |
| Partner verification | 8 |
| Dashboard and progress tracking | 8 |
| Goal outcomes and history | 9 |
| **Total** | **53** |

The suite also includes the two original Supabase integration tests
and two additional tests added with the final Sprint 2 changes,
bringing the total to 57.

These tests check both positive and negative scenarios, including
successful actions, invalid actions, access restrictions, and checking
that information is saved correctly in the database.

The tests require a dedicated Supabase test project with all four database
migrations applied, email confirmation disabled, and authentication rate
limits that support the creation of temporary test users.

The following environment variables are required for the Supabase
integration tests:

- `SUPABASE_TEST_URL`
- `SUPABASE_TEST_ANON_KEY`
- `SUPABASE_TEST_DB_URL`
- `SUPABASE_TEST_PROJECT_REF`
- `SUPABASE_TEST_ALLOW_CLEANUP`

Only enable test cleanup for a dedicated test database. Do not run these
tests against the shared application database or a production database.
Keep all test credentials private.

All 57 Supabase integration tests were successfully run against an
actual Supabase test database, with no failed or skipped tests.

#### NaviGator

```sh
npm run test:live:navigator
```

The live NaviGator test checks that tasks can be generated using UF's
NaviGator AI Toolkit and that the generated tasks contain valid titles
and descriptions.

The test also checks that the generated task plan contains between
three and seven tasks.

A valid NaviGator API key must be configured in the backend `.env`
file before running this test.

The live NaviGator test was completed successfully with no failures
or skipped tests.

See [`docs/api.md`](./docs/api.md) for the setup needed to run these tests.

### Sprint 2 Final Testing Results

After merging the final Sprint 2 frontend and backend changes, the
automated tests were run to make sure the new features worked with
the existing functionality.

The final testing results include the tests implemented during previous
sprints and the additional tests added throughout Sprint 2.

| Test category | Total | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: | ---: |
| Backend API and NaviGator tests | 17 | 17 | 0 | 0 |
| Task validation tests | 7 | 7 | 0 | 0 |
| Sprint 2 backend validation tests | 15 | 15 | 0 | 0 |
| Frontend integration tests | 25 | 25 | 0 | 0 |
| Goal outcome tests | 6 | 6 | 0 | 0 |
| Sprint 2 frontend API tests | 14 | 14 | 0 | 0 |
| Accountability and session tests | 7 | 7 | 0 | 0 |
| Live Supabase integration tests | 57 | 57 | 0 | 0 |
| Live NaviGator test | 1 | 1 | 0 | 0 |
| **Total** | **149** | **149** | **0** | **0** |

**Final Test Pass Rate: 100%**

All 149 automated tests passed successfully with no failed or skipped
tests. This includes 39 backend automated tests, 52 frontend automated
tests, 57 live Supabase integration tests, and one live NaviGator AI test.

The frontend TypeScript check and production build were also completed
successfully.

During Sprint 2, we expanded our testing to cover the remaining user
stories while also making sure the functionality from previous sprints
continued to work. We tested both successful and unsuccessful scenarios
to make sure the application handles invalid information, errors, access
restrictions, and different goal outcomes correctly.

Note: If PowerShell blocks the npm commands, use `npm.cmd` instead of
`npm`.

## Frontend/backend integration status

The frontend and backend are connected for authentication, goal creation,
AI-generated tasks, manual task entry, task editing, accountability
partner invitations, accountability pacts, task completion, partner
verification, progress tracking, and goal outcomes.

The goal outcome component is connected to the main application workflow.
Users can view their completed and missed goals and track their progress
through the dashboard.

The frontend integration tests run the actual Express app with
Supabase and NaviGator mocked. Additional frontend API and accountability
tests use mocked responses to check frontend functionality and
communication with the backend.

The live Supabase integration tests were run separately to check
database functionality, access restrictions, and saved information.
The live NaviGator test successfully verified AI task generation.

All frontend, backend, Supabase integration, and live NaviGator automated
test suites have passed. The frontend production build was also successful.

The automated testing results verify the functionality covered by the
test suites. Mocked frontend tests and live backend integration tests
are separate from manual testing of the complete application in a
deployed environment.

## Security

Never expose server-only secrets in `VITE_` variables.

Keep `.env` local and private. Never use or share a Supabase service-role key.
