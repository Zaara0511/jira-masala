# Story Dependency Engine

"Story B is blocked by story A" means B cannot finish (or start) until A is finished. Jira Masala records these links explicitly and uses them in:
- the story page, the edit dialog and the create dialog;
- Kanban cards and the table;
- the project's Dependencies map;
- the Bottleneck Finder, the Change Impact preview and the Handover brief;
- the AI assistant.

A relationship that was never recorded is never assumed.

## Data model

A new Appwrite collection, `dependencies` (env `NEXT_PUBLIC_APPWRITE_DEPENDENCIES_ID`), stores **one document per edge**:

| Attribute | Type | Notes |
|---|---|---|
| `workspaceId` | string(36), required | Scope of every query |
| `blockerId` | string(36), required | Must finish first |
| `blockedId` | string(36), required | Waits on the blocker |
| `blockerProjectId` | string(36), required | For project-level cascades and graph filters |
| `blockedProjectId` | string(36), required | Same |
| `createdBy` | string(36), required | User ID |

**Document ID:** `dep` followed by the first 33 hex characters of `sha256("<blockerId>><blockedId>")`, 36 characters in total. Because the ID is derived from the pair, two simultaneous requests for the same link collide in Appwrite (409), so a duplicate edge cannot exist.

**Indexes:**
- `workspaceId` (key);
- `blockerId` (key);
- `blockedId` (key);
- `blockerProjectId` (key);
- `blockedProjectId` (key).

**Why one document per edge?** An array of IDs on each story was rejected for three reasons:
- an edge collection can be queried in both directions ("what blocks X", "what X blocks");
- it avoids write contention on the story document;
- cascades can be done with indexed deletes.

Links **across projects of the same workspace are allowed**, because real work crosses projects (for example, a mobile story waiting on an API story). Links across workspaces are rejected.

## API

All endpoints require a session (401) and membership of the stories' workspace (403).

| Method & path | Purpose | Errors |
|---|---|---|
| `GET /api/dependencies?taskId=` | `{ blockedBy[], blocks[], isBlocked }` for one story, with name, status, due date, project and owner of each related story | 404 missing story |
| `GET /api/dependencies/graph?workspaceId&projectId?` | Nodes (with `layer`, `blocked`, `done`, `outsideProject`) and edges for the map | 400 project from another workspace |
| `POST /api/dependencies` `{ blockerId, blockedId }` | Create a link | 400 self link or blocker in another workspace · 409 duplicate or cycle (the message names the loop) · 503 collection not set up yet |
| `DELETE /api/dependencies/:id` | Remove a link | 404 |

**Other API changes:**
- `GET /api/tasks` returns `dependencies: { blockedBy, openBlockers, blocking }` for every story, which drives the badges.
- Deleting a story or project, or moving a story to another project, keeps edges consistent (see Deletion below).
- Adding or removing a link is written to the blocked story's activity log.

## Graph algorithms

The code is in `src/features/dependencies/lib/graph.ts`: pure functions, unit-tested, and iterative (no recursion depth limits). V is the number of stories and E the number of links in a workspace.

| Operation | Algorithm | Complexity |
|---|---|---|
| Build adjacency (both directions) | Hash maps of sets | O(V + E) |
| **Would A → B create a cycle?** | DFS from B along "blocks" edges; a cycle exists if A is reachable | O(V + E) |
| Explain the loop | BFS with parent pointers, B → … → A | O(V + E) |
| Verify the graph after a write | Three-colour DFS (`findCycle`) | O(V + E) |
| Downstream / upstream with distances | BFS | O(V + E) |
| Longest unfinished chain | Kahn topological order plus longest-path DP, over unfinished stories only | O(V + E) |
| Map layers | Kahn order, layer = longest distance from a source | O(V + E) |

A unit test checks a 5,000-link chain: cycle check plus longest chain complete in well under a second.

### Concurrency

| Race | Protection |
|---|---|
| Same link requested twice at once | Deterministic document ID: Appwrite rejects the second with 409 |
| Opposite links (A → B and B → A) at once | Each request re-reads the graph after its write. If a cycle now includes its own edge, it deletes that edge and answers 409 "linked the other way meanwhile". Both may back off; neither leaves a cycle behind |

## Validation rules

1. No self links (400).
2. No duplicates (409).
3. No cycles, direct or indirect (409). The message names the loop, for example: `"Schema" blocks "Migrations" blocks "Seed data"`.
4. Both stories must be in the same workspace. A blocker from another workspace gives "The blocking story is not in this workspace", and nothing about it is revealed.
5. Unknown request fields are rejected (400).

## Deletion and moves

| Event | Edges removed or updated |
|---|---|
| Story deleted | Every edge with `blockerId` or `blockedId` equal to the story (`deleteTaskCascade`) |
| Project deleted | Every edge whose `blockerProjectId` or `blockedProjectId` is the project, including cross-project edges |
| Workspace deleted | Every edge with that `workspaceId` |
| Story moved to another project | `blockerProjectId` / `blockedProjectId` updated |

## Blocked status

A story is **blocked** when at least one of its blockers is not finished. "Finished" means a terminal status: today only `DONE`, behind `isTerminal()` in `src/lib/story-scales.ts`, so a future Cancelled status is one change.

## How dependencies feed the intelligence features

| Feature | What it now uses |
|---|---|
| **Bottleneck Finder** | Each finding lists the real stories as evidence: blocked stories (with their blockers); key blockers (2 or more unfinished dependents, with the total down the chain); overdue blockers (with everything downstream); the longest unfinished chain (in order); and unblocked stories not yet started. Overdue blockers are not repeated as key blockers. Blockers in other projects are named but not counted in the project's scope |
| **Change Impact** | `dependencies.direct` (distance 1) and `dependencies.downstream` (distance 2 or more). A *calculated* warning when a dependent is due before the blocker's new date. A downstream slip is labelled an *estimate*. "Finishing it unblocks …" lists only stories whose other blockers are all done. A reassignment says who now becomes the blocker. Other stories are never changed |
| **Handover brief** | Blocked by: the member's open stories waiting on unfinished work. Others waiting on them: colleagues' stories gated by the member's open work. Plus a `blocked` flag |
| **AI assistant** | A new read-only `getDependencies` tool: for one story, what it waits on and what waits on it; or, for the workspace or a project, blocked stories, top blockers, overdue blockers and the longest chain. `explainChangeImpact` includes dependency effects. The prompt forbids inferring links and claiming changes |

## UI

- **Story page:** a Dependencies panel drawn as a top-to-bottom flow (blocked by, then this story, then blocking), with a status pill ("Blocked: waiting on N unfinished stories" or "Not blocked"). It has search-to-add on both sides and a remove button per link, with a descriptive label such as "Remove: X no longer waits on Y". Finished stories are muted with a check.
- **Edit dialog:** the same panel. Changes there are saved immediately, and the dialog says so.
- **Create dialog:** an optional "Blocked by" picker. Links are created right after the story.
- **Kanban and table:** a "Blocked" badge (lock icon, screen-reader text "by N unfinished stories") and "Blocks N".
- **Project → Dependencies tab:** a layered map, with Step 1 on the left (nothing blocks it) and later steps to the right. Each card says what it waits on. Columns stack on phones. No graph library was added.

## Migration and rollback

Production must not be touched until this has been verified on a separate staging Appwrite project ([STAGING_VERIFICATION_PLAN.md](STAGING_VERIFICATION_PLAN.md)).

1. **Staging:** create the `dependencies` collection with the attributes and indexes above. Collection permissions should follow the same pattern as `comments` (users with a session; the API enforces membership).
2. **Staging:** set `NEXT_PUBLIC_APPWRITE_DEPENDENCIES_ID` and rebuild. It is inlined at build time, like the other IDs.
3. **Staging:** run the checks listed in [PHASE_1_IMPLEMENTATION_REPORT.md](PHASE_1_IMPLEMENTATION_REPORT.md) §8.
4. **Production:** the same two steps, collection first and then the environment variable.

**Safe rollout:** until the collection exists, every read treats dependencies as empty and every cascade skips them. Story lists, deletes and insights keep working. Only creating a link returns 503 "not set up yet". This is tested.

**Rollback:** redeploy the previous build. The collection can stay; nothing else references it. No existing data is altered, and the collection is purely additive.

## Limitations

- Only explicit "blocked by" links exist. There are no other relation types ("relates to", "duplicates") and no lag or lead times.
- Map layout is layered columns, not a free-form graph with drawn edges. With very wide graphs, columns scroll horizontally.
- The graph is computed per request from the workspace's edges (fine up to thousands of links). Caching would be needed for very large workspaces.
- Verified only against the in-memory emulator. A real Appwrite project still needs to be verified (see the Phase 1 report).
