# Backend Integration Guide — Campus Quest (PHP + MySQL)

This app ("Campus Quest") is currently a **frontend-only demo**. All game data — teams, members, rounds, progress, scores — lives in the browser's `localStorage` (see `src/App.jsx`, function `readData()`/`saveData()`). There is no server, no database, and no real security: anyone can open devtools and edit their own team's progress or score.

Your job: build a PHP + MySQL backend that replaces `localStorage` with real persistence and moves every rule below out of the browser and onto the server, where it can't be tampered with. The frontend will then call your API instead of reading/writing `localStorage` directly.

Read this whole doc before writing code — the business rules (especially §4 and §5) are easy to get subtly wrong and are the entire point of this game.

## 1. Current data model (what you're replacing)

Everything currently lives in one JSON blob in `localStorage` shaped like this:

```js
{
  teams: [
    {
      id: "THT-001",          // team login ID, also used in UI
      name: "The Clue Crew",
      password: "team123",     // PLAIN TEXT right now — hash this server-side (bcrypt/argon2)
      secret: "K3F9QZAB1C",     // random, used to derive unguessable QR tokens (see §4)
      stage: 1,                 // next round ID this team must complete (see §5 for why this is tricky)
      completed: [1, 2],         // array of round IDs this team has finished
      members: [
        { id: "THT-001-M1", name: "Ayesha Rahman", pin: "1001" }
      ],
      riddleOverrides: {         // optional per-team custom riddle text, keyed by round id
        "3": "Custom riddle text just for this team"
      }
    }
  ],
  stages: [                     // "rounds" — shared structure, but see §6 for exclusive rounds
    {
      id: 1,
      name: "Library",
      location: "Library",
      riddle: "Thousands of stories live here...",
      points: 10,
      teamId: undefined          // if SET, this round only exists for that one team (§6)
    }
  ],
  penalties: { "THT-001": 5 }    // optional point deductions by team id
}
```

Admin login is currently hardcoded: username `admin`, password `admin12345`. Replace this with a real admin account (or accounts) in the database, password hashed.

## 2. Suggested MySQL schema

```sql
CREATE TABLE admins (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(64) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL
);

CREATE TABLE teams (
  id VARCHAR(32) PRIMARY KEY,         -- e.g. "THT-001", chosen by admin, must stay unique
  name VARCHAR(128) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  secret VARCHAR(32) NOT NULL UNIQUE, -- random, generated server-side, never guessable (§4)
  current_stage INT NOT NULL DEFAULT 1, -- see §5 before implementing "advance" logic
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE members (
  id VARCHAR(32) PRIMARY KEY,         -- e.g. "THT-001-M1"
  team_id VARCHAR(32) NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name VARCHAR(128) NOT NULL,
  pin VARCHAR(8) NOT NULL             -- informational only now; no longer required to scan (§7)
);

CREATE TABLE stages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(128) NOT NULL,
  location VARCHAR(128) NOT NULL,
  riddle TEXT NOT NULL,               -- default/shared riddle text
  points INT NOT NULL DEFAULT 10,
  team_id VARCHAR(32) NULL REFERENCES teams(id) ON DELETE CASCADE
  -- team_id NULL = shared round, visible to every team
  -- team_id SET  = exclusive round, visible ONLY to that team (§6)
);

CREATE TABLE team_completions (
  team_id VARCHAR(32) NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  stage_id INT NOT NULL REFERENCES stages(id) ON DELETE CASCADE,
  completed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (team_id, stage_id)
);

CREATE TABLE team_riddle_overrides (
  team_id VARCHAR(32) NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  stage_id INT NOT NULL REFERENCES stages(id) ON DELETE CASCADE,
  riddle TEXT NOT NULL,
  PRIMARY KEY (team_id, stage_id)
);

CREATE TABLE penalties (
  team_id VARCHAR(32) PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
  points INT NOT NULL DEFAULT 0
);
```

`team_completions` as its own table (rather than a JSON `completed` column) is deliberate — it gives you `completed_at` for free, which the current frontend doesn't track but an organizer will eventually want.

## 3. Every team only has its OWN rounds — this is the core mechanic

A team's "applicable rounds" = every shared round (`stages.team_id IS NULL`) **plus** any round exclusively assigned to them (`stages.team_id = their id`). Exclusive rounds assigned to *other* teams must not appear anywhere in a team's view — not in their round list, not in their progress count, not in any API response for that team. This filter (`stagesFor` in the current frontend code) needs to be applied server-side, every time, not trusted from the client.

```php
function stagesForTeam(string $teamId, PDO $db): array {
    $stmt = $db->prepare("SELECT * FROM stages WHERE team_id IS NULL OR team_id = ? ORDER BY id ASC");
    $stmt->execute([$teamId]);
    return $stmt->fetchAll();
}
```

Different teams can therefore have different total round counts. Every "X / Y rounds" display, every progress percentage, and the leaderboard's "Completed" status must be computed **per team** using that team's own applicable list — never a single global round count. (This was a real bug in the frontend during development: round numbers and totals leaked the global count instead of the per-team count. Don't repeat it.)

## 4. QR tokens — must not be guessable

Each round's QR code encodes a short text token. **The token must not be derivable from information a team already has, like its own login ID — or like one of its own other tokens.** If you generate tokens as `"{team_id}-R{round_id}"`, any team (or a stranger who knows a team's login ID, which is usually public/guessable, like `THT-001`, `THT-002`...) could type in another team's token and fraudulently complete their checkpoints without ever finding the real QR code.

**Don't stop at swapping the team ID for a secret, though.** An earlier version of this app used `"{team_secret}-R{round_id}"`, which closes the cross-team leak but opens a same-team one: the moment a team scans round 1 and sees their own token (e.g. `4MNUP3P5PM-R2`), the `-R{n}` suffix is a plain incrementing integer, so they can simply write `-R3`, `-R4`... themselves and finish the whole hunt without ever finding rounds 3–5 in person. Any scheme where the token is a *concatenation* of the secret and the round number has this problem, no matter how the secret itself is generated — the round number must not appear in the token in recoverable form.

Current approach: each team gets a random `secret` (generated server-side with a cryptographically secure random source, not PHP's `rand()`/`mt_rand()` — use `random_bytes()` or `bin2hex(random_bytes(8))`), generated once at team creation and stored in `teams.secret`. The token for a given team + round is a **one-way hash** of the secret and round ID, not a concatenation:

```php
function tokenFor(array $team, array $stage): string {
    $hash = hash('sha256', $team['secret'] . ':' . $stage['id'] . ':jarvis5-qr-salt');
    return strtoupper(substr($hash, 0, 10));
}
```

Because it's a one-way hash, knowing one round's token (or even the team's own secret) gives no shortcut to compute any other round's token — you'd have to brute-force the hash, which isn't practical for a live event. This is **computed on demand, not stored per-round** — no token database to keep in sync, and the admin's QR-generation screen can always regenerate the correct code for any team/round pair just from `teams.secret`. (The exact hash algorithm doesn't need to match the React demo's — the demo uses a fast JS hash called `cyrb53` for the same purpose — only the *property* matters: one-way, and the round number never appears in recoverable form.)

**Validating a scanned token** (this is the most important endpoint — get this right):

1. Normalize the submitted token (trim, uppercase).
2. Search every team × every one of that team's *own applicable* stages (§3) for a computed `tokenFor()` match. (In practice: look at the currently logged-in team's own `secret` first, since a token can only ever belong to the team that's trying to redeem it — see rule 2 below. You don't need to brute-force every other team's secret.)
3. If no match → reject: "QR code not recognized."
4. If the matched round's `team_id` is set and isn't the current team → reject: "This QR code belongs to another team." (Belt-and-suspenders — shouldn't be reachable if you only search the current team's own tokens, but validate it anyway.)
5. If the team already completed that round → reject: "Already completed."
6. If it isn't the team's current next round (see §5 for what "next" means) → reject: "Not your next checkpoint — follow the riddles in order."
7. Otherwise: insert into `team_completions`, recompute the team's new "current stage" (§5), return success + points awarded.

All of this must run server-side in one transaction. Never trust a `completed: true` flag sent from the client.

## 5. Advancing to the "next round" — mind the gaps

Because exclusive rounds (§6) can create gaps in a team's own round-ID sequence, "next round" is **not** simply `current_stage + 1`. It must be computed from that team's own sorted, filtered round-ID list:

```php
$myStageIds = array_column(stagesForTeam($teamId, $db), 'id'); // already sorted by id
sort($myStageIds);
$idx = array_search($completedStageId, $myStageIds);
$nextStageId = ($idx !== false && isset($myStageIds[$idx + 1]))
    ? $myStageIds[$idx + 1]
    : PHP_INT_MAX; // sentinel: no more rounds for this team — they're done
```

Similarly, any "Round N of M" label shown to a team or admin should be that round's **1-based position in the team's own filtered list** (`array_search($stageId, $myStageIds) + 1`), never the raw database `id` — the raw id is a global counter across all teams and rounds, and will not match what a specific team should see as "their round 3" once exclusive rounds exist.

"Completed the whole hunt" = `count(completions for this team) >= count(stagesForTeam(team))`. Don't compare `current_stage > some_global_total` — use the count-based check, since IDs can have gaps.

## 6. Exclusive (per-team-only) rounds

An admin can create a round and assign it to one specific team only (`stages.team_id = that team's id`), instead of all teams (`team_id = NULL`). This is for giving different teams genuinely different hunts, not just different QR codes for the same shared path. When this happens:

- That round must not appear **at all** for any other team — not listed, not counted, not quietly shown with a placeholder. It's as if it doesn't exist for them.
- The admin UI needs a way to pick "All teams" vs. one specific team when creating a round.
- Deleting a team should either cascade-delete their exclusive rounds or leave them orphaned (invisible to everyone) — either is fine; just don't let them leak to other teams.

## 7. What's intentionally NOT required anymore

Earlier iterations of this app required picking a team member and entering their PIN to complete a checkpoint, and blocked the same member from scanning twice in a row. **Both of those rules are gone.** Current behavior: any authenticated team session can redeem any of that team's own tokens — no member selection, no PIN check, no rotation rule. Member records (`members` table) still exist for the admin's own bookkeeping/roster display, but they play no role in checkpoint validation. Don't reintroduce PIN checks unless explicitly asked.

## 8. Per-team custom riddles

A round's riddle text shown to a team is: that team's row in `team_riddle_overrides` for that round, if one exists, otherwise the round's default `stages.riddle`. This is independent of whether the round is shared or exclusive — even a shared round can have different wording per team. Admin endpoints need: set override, clear override (revert to default).

## 9. Suggested API surface

All endpoints JSON in/out. Team and admin sessions should be separate (e.g. two different cookie-based sessions, or a `role` claim in a signed token) — don't let a team session call admin endpoints or vice versa.

**Auth**
- `POST /api/auth/team-login` `{team_id, password}` → session + team summary
- `POST /api/auth/admin-login` `{username, password}` → admin session
- `POST /api/auth/logout`

**Team-facing**
- `GET /api/me` → current team's dashboard data: their applicable rounds (§3), current round (with riddle via §8), completed list, score, total round count
- `POST /api/scan` `{token}` → runs the full validation in §4–§5, returns success/failure + message
- `GET /api/leaderboard` → all teams ranked by score, each with their own total round count (§3) and completion status (§5)

**Admin-facing**
- `GET/POST /api/admin/teams` — list / create (generates `secret` server-side, hashes password, auto-generates member PINs)
- `DELETE /api/admin/teams/{id}`
- `GET/POST /api/admin/stages` — list / create (`team_id` optional for exclusive rounds, §6)
- `DELETE /api/admin/stages/{id}`
- `PUT /api/admin/stages/{id}/riddle/{team_id}` — set a per-team override (§8)
- `DELETE /api/admin/stages/{id}/riddle/{team_id}` — clear override, revert to default
- `GET /api/admin/stages/{id}/qr/{team_id}` — return the computed token (§4) for generating/printing that team's QR for that round
- `POST /api/admin/reset-demo` — wipe and reseed (dev/testing convenience only; consider removing or protecting heavily before a real event)

## 10. Scoring

```
score(team) = SUM(points of that team's completed rounds) - penalties.points (default 0)
```
Compute server-side from `team_completions` joined to `stages`, not from a client-supplied number.

## 11. Migration checklist

- [ ] Stand up the schema in §2.
- [ ] Hash existing demo passwords (`team123`, `admin12345`) if you seed the same demo data — don't store plaintext.
- [ ] Implement `tokenFor()` (§4) and the scan-validation flow (§4–§5) server-side; this is the security-critical path.
- [ ] Implement `stagesForTeam()` (§3) and use it everywhere a round list/count is needed — frontend currently does this client-side and it must move server-side.
- [ ] Wire the React frontend (`src/App.jsx`) to call your API instead of `localStorage` — the component structure and the shapes of `data.teams`/`data.stages` above should map fairly directly onto your API responses, so the UI changes should mostly be swapping `setData`/`localStorage` calls for `fetch()` calls.
- [ ] Remove the hardcoded `admin`/`admin12345` credential check once real admin accounts exist.
