# Jira Masala

Jira Masala is a project planning app for small teams: workspaces, projects and stories, viewed as a table, a Kanban board or a calendar. It adds a few things a plain tracker doesn't have, such as AI help to write stories, a clear "do this next" on the Home page, and project health checks.

**Try it without an account:** the public homepage (`/`) has a demo with made-up data that runs only in your browser. Live site: coming soon.

![Home: the best next story, this week's progress and workspace numbers](docs/screenshots/home.jpg)

## What makes it different

- **Auto-fill for new stories.** Describe an idea in one sentence and the Create story form fills in a title, description, acceptance criteria, points, due date, priority, assignee and project. It tries Gemini first, then Groq. If neither is available, a rule-based Quick fill takes what the text clearly says, with no AI. It only fills empty fields, never saves anything by itself, and Undo puts the form back.
- **One best next story.** Home shows the single story to work on next and why, picked by fixed rules (no AI), plus this week's progress.
- **Project health and risks.** Overdue work, deadline pressure, stalled stories, high-priority backlog, overloaded members and workload imbalance, all calculated from the project's real data.
- **Dependencies.** A story can be blocked by others. The app refuses links that would create a cycle and shows what is waiting on what.
- **An AI assistant.** A chat panel that reads the workspace through tools (projects, stories, members, workload, health, bottlenecks, dependencies) and proposes stories or changes for you to confirm.
- **Roles and private projects.** Workspace roles (owner, admin, member, viewer), optional roles per project, and private projects that only their members can see.
- **Live updates.** Teammates' changes appear without a refresh. While the tab is visible, the page asks the server a small "has anything changed?" question about every 30 seconds (less often when you're idle). It never reloads in the middle of a drag, while you type or with a form open, and it respects private projects and roles.
- **Sprints (optional).** Plan a sprint, add stories, start it (one active sprint per project), watch stories and points move to done, and choose where unfinished stories go when it ends. Project admins run sprints; members add and remove stories. Switched on by one setting; without it the app works exactly as before.
- **Epics (optional).** Group a project's stories under coloured epics, see each epic's progress and points, and filter the story list by epic. Deleting an epic never deletes its stories. Also switched on by one setting.
- **5 themes.** Original, plus four illustrated themes: Sweet Shop, Garden Journal, Scrapbook Archive and Creative Studio.
- **A public homepage with a demo.** Visitors can drag stories, create one with Quick fill, watch the best next story change and try every theme, with no account. Nothing is sent or saved.

## Screenshots

All screenshots use made-up data.

| | |
|---|---|
| ![The public homepage with the demo board](docs/screenshots/homepage.jpg) | ![The Kanban board](docs/screenshots/board.jpg) |
| The public homepage and its demo | The Kanban board |
| ![Create story after Auto-fill](docs/screenshots/autofill.jpg) | ![Project health and risks](docs/screenshots/health.jpg) |
| Auto-fill (captured with the test suite's scripted model) | Project health and risks |
| ![The board in the Sweet Shop theme](docs/screenshots/board-sweet-shop.jpg) | ![The theme picker](docs/screenshots/themes.jpg) |
| The board in Sweet Shop | Choosing a theme |

<img src="docs/screenshots/mobile-home.jpg" alt="Home on a phone" width="300">

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["Next.js + React UI<br/>TanStack Query"]
  end
  subgraph Server["Next.js server"]
    API["Hono API<br/>/api/*"]
    Authz["Permission checks<br/>roles + private projects"]
    AI["AI layer<br/>assistant + Auto-fill"]
    QF["Quick fill<br/>(rules, no AI)"]
  end
  Appwrite[("Appwrite<br/>auth, database, storage")]
  Gemini["Gemini"]
  Groq["Groq"]

  UI -->|HTTP| API
  API --> Authz
  Authz --> Appwrite
  API --> AI
  AI --> Gemini
  AI -->|if Gemini is unavailable| Groq
  AI -->|if both are unavailable| QF
```

In tests, an in-memory Appwrite emulator takes Appwrite's place and a scripted model takes the AI providers' place.

## Tech stack

- **App:** Next.js 15 (App Router), React 19, TypeScript
- **UI:** Tailwind CSS, Radix UI (shadcn/ui), lucide icons, Recharts, react-big-calendar, @hello-pangea/dnd
- **Data and forms:** TanStack Query, React Hook Form, Zod 4, nuqs
- **API:** Hono, running inside a Next.js route
- **Backend:** Appwrite (node-appwrite) for auth, database and file storage; sign-in with email, Google or GitHub
- **AI:** Vercel AI SDK, with Google Gemini and Groq (through its OpenAI-compatible API); OpenAI can also be used for the assistant
- **Tests:** Vitest and Playwright

## Engineering stories

**Auto-fill that still works without AI.** Free AI plans run out, get busy or time out. Auto-fill tries Gemini, then Groq, with at most two AI calls and 20 seconds per click. A provider that hits its quota is skipped until its retry time. If no AI answers, Quick fill, a pure function, reads only what the text clearly states: dates such as "by Friday" or "kal tak", "3 points", "Urgent:", "assign to me" and project names. Anything unclear stays empty. Whichever source answers, the server checks every field again before the form sees it: the project must be one you can use, the assignee must be able to work in it, the date must be real and the points must be on the scale.

**Permission checks on the server.** Every workspace API route loads the caller's workspace role and project roles and checks the permission it needs before reading or writing anything. Private projects and their stories are left out of lists, search, insights and AI answers for anyone who isn't a member. The assistant's tools and Auto-fill go through the same checks, so the AI can only see and propose what the user could do themselves.

**Testing against an in-memory Appwrite emulator.** Instead of a shared test database, the repository has a small Appwrite emulator (`tests/emulator/`) that answers the Appwrite calls the app makes, including its queries. All access rules live in the API layer, which is what the tests exercise. Unit and API tests send the app's Appwrite traffic to it inside the test process and refuse any other network call. The end-to-end tests build the app for production, start the emulator as a server, and drive Chromium with Playwright. With the scripted AI model, the whole suite runs without credentials or network access.

## Design notes

- [Roles and permissions](docs/RBAC_ARCHITECTURE.md)
- [Story dependencies](docs/STORY_DEPENDENCY_ENGINE.md)
- [Insights: bottlenecks, change impact and handover](docs/INSIGHTS.md)
- [Workload scoring](docs/WORKLOAD_SCORING.md)
- [Themes](docs/themes-plan.md)

## Run it locally

You need Node.js 22 (or 20), npm and an Appwrite project with the app's database, collections and storage bucket.

```bash
npm ci
cp .env.example .env.local   # then fill in the values
npm run dev
```

Then open http://localhost:3000.

Settings (names only; see `.env.example`):

- App: `NEXT_PUBLIC_APP_URL`
- Appwrite: `NEXT_PUBLIC_APPWRITE_ENDPOINT`, `NEXT_PUBLIC_APPWRITE_PROJECT`, `NEXT_APPWRITE_KEY`
- Appwrite IDs: `NEXT_PUBLIC_APPWRITE_DATABASE_ID`, `NEXT_PUBLIC_APPWRITE_WORKSPACES_ID`, `NEXT_PUBLIC_APPWRITE_MEMBERS_ID`, `NEXT_PUBLIC_APPWRITE_PROJECTS_ID`, `NEXT_PUBLIC_APPWRITE_TASKS_ID`, `NEXT_PUBLIC_APPWRITE_ACTIVITIES_ID`, `NEXT_PUBLIC_APPWRITE_NOTIFICATIONS_ID`, `NEXT_PUBLIC_APPWRITE_COMMENTS_ID`, `NEXT_PUBLIC_APPWRITE_DEPENDENCIES_ID`, `NEXT_PUBLIC_APPWRITE_PROJECT_MEMBERS_ID`, `NEXT_PUBLIC_APPWRITE_IMAGES_BUCKET_ID`
- Optional features: `NEXT_PUBLIC_APPWRITE_SPRINTS_ID` (the `sprints` collection plus `tasks.sprintId`) and `NEXT_PUBLIC_APPWRITE_EPICS_ID` (the `epics` collection plus `tasks.epicId`). Leave one unset and that feature stays hidden.
- AI (optional, server only): `AI_PROVIDER`, `AI_CHAT_MODEL`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`
- Auto-fill (optional): `AI_AUTOFILL_PROVIDERS`, `AI_AUTOFILL_GEMINI_MODEL`, `AI_AUTOFILL_GROQ_MODEL`, `AI_AUTOFILL_OPENAI_MODEL`, `AI_AUTOFILL_RATE_LIMIT`, `AI_AUTOFILL_TIMEOUT_MS`, `AI_AUTOFILL_ATTEMPT_TIMEOUT_MS`

Without any AI key, the assistant is unavailable and Auto-fill uses Quick fill.

## Testing

```bash
npm run lint
npm run typecheck
npm test               # unit and API tests (Vitest)
npx playwright install chromium   # once, before the first E2E run
npm run test:e2e       # production build, then Playwright (Chromium)
E2E_FEATURES=none npm run test:e2e   # the same with optional features switched off
```

Current counts: 383 unit tests and 296 API tests, plus 165 end-to-end tests (164 run with optional features on, 157 with them off). None of them need credentials or network access.

Real-model checks for Auto-fill are kept separate and only run when you ask for them, with your own keys: `npx vitest run -c vitest.live.config.ts`.

GitHub Actions (`.github/workflows/ci.yml`) runs lint, the type check, unit and API tests, then the build and end-to-end tests (with optional features on and off), on pull requests and pushes to `main`.

## Known limits

- English is the main language. Quick fill understands English and some Hinglish ("kal tak", "mujhe assign karo"), not other languages.
- Auto-fill's rate limit, saved answers and provider cool-downs are kept in memory, per server.
- The free AI plans have daily and per-minute limits; when they run out, Auto-fill falls back to Quick fill and the assistant is unavailable.
- End-to-end tests run in Chromium only.
- Setting up a new Appwrite project (database, collections, bucket) is a manual step.

## What's next

- A live site
- A setup script for a new Appwrite project

---

Not affiliated with Atlassian.
