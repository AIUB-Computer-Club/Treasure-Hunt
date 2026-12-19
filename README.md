# ACC Treasure Hunt Platform

An offline-first, QR-driven campus treasure hunt web application built for **AIUB Computer Club (ACC)**. Organizers can manage multi-event hunts, riddles, randomized teams, A4 printable QR cut-sheets, live monitoring, and finish-desk verification, while participants play seamlessly from mobile browsers—even in campus dead zones with zero mobile data.

---

## Key Features

### Participant Portal
- **Offline-First PWA + Outbox Sync:** Works in basements/annexes without internet via Service Worker (`frontend/public/sw.js`) and an offline scan outbox (`frontend/src/core/syncQueue.js`) that auto-syncs to `/api/sync.php` when reconnected.
- **Compact Signed QRs + Encrypted Offline Riddles:** Physical QR codes carry only a compact ~54-byte signed payload (`{ t, s, k, sig }`), keeping QR modules large and fast to scan even for long Unicode/Bangla riddles. Future riddles are pre-cached as SHA-256 encrypted ciphertext from `backend/api/game.php` and decrypted locally on scan.
- **Pure QR-Scan Progression & Shared Final Treasure:** Teams scan their unique checkpoint QRs for Missions `1..(N-1)`, then race to a **Shared Final Treasure QR** paired with a physical item to unlock a signed **Victory QR**.
- **Pre-Kickoff Gate & Ready Check:** Teams stay on standby until the organizer starts the clock, can mark their team **Ready**, and see a live countdown timer during the hunt.
- **Single-Device Lock & Instant Camera Scanner:** Binds a team session to one phone (`deviceId`) and requests rear-camera permission at login using direct `Html5Qrcode` (`QR_CODE` only).

### Organizer / Admin Dashboard
- **Multi-Event & Role Support:** Manage draft/active/archived events with custom title, subtitle, and logo (`Super Admin` and `Desk Operator` roles).
- **Dynamic Missions & Riddle Bank:** Create custom or auto-numbered missions, add/edit riddles with duplicate detection, and record detailed placement spots.
- **Allocation Matrix:** Assign riddles to teams with shared-riddle conflict detection and one-click auto-distribution.
- **Participants & Teams Manager:**
  - Import solo registrations from CSV (supports split `First Name` / `Last Name`, `Student ID` / `AIUB ID`, and `Contest` filtering) with non-destructive `upsert` / `replace` diffing.
  - Auto-shuffle randomized teams, edit/delete teams (with typed `DELETE` bulk confirmation), and **Export/Restore Teams Backup (`.json`)** across test runs.
  - Export a compact, `Ctrl+F`-searchable **Team Grouping PDF** (12 teams per A4 page, no passwords) for participants, plus a Credentials CSV for organizers.
- **QR Print Center (6-per-A4 Cut-Sheets):**
  - Exports a single multi-page **A4 PDF** (`2 × 3` grid) with anonymous wall stickers (**Event Title + QR only**) above a dashed `✂` cut line and detailed multi-line placement instructions (`Team ID · Mission`) below for organizers to slice off before mounting.
  - Filter/pick all, reprint-needed, specific teams, or individual QRs, and sort by Team or Location.
- **Live Team Radar, Leaderboard & Finish Verification:**
  - Auto-refreshes every 5 seconds to track readiness, mission progress, and standings.
  - Finish Desk scans a team's Victory QR and confirms the physical treasure item.
  - One-click **Reset Game Progress** (requires typing `RESET`) wipes test-run scores/locks while preserving teams, riddles, and printed QRs.

---

## Project Structure

```text
├── frontend/                  # React 18 + Vite 6 + Vitest PWA
│   ├── public/                # Static assets & Service Worker (sw.js)
│   └── src/
│       ├── core/              # Pure logic: crypto, stateMachine, syncQueue, adminStore, csvTeams
│       └── components/admin/  # AdminPortal, LiveRadar, FinishVerification, RiddleBank, AllocationMatrix, TeamsManager, QRPrintCenter, EventsManager, OrganizersManager
├── backend/
│   ├── api/                   # PHP 8.2 REST endpoints (auth, admin, game, sync, leaderboard, health)
│   └── private/               # MySQL schema migrations, bootstrap, config.example.php, CLI scripts
├── scripts/                   # Release bundler (package.mjs) & SSH deploy scripts
├── tests/                     # Unit tests (Vitest) & API integration suite (Node + PHP/MariaDB)
└── .github/workflows/         # CI/CD workflow (unit tests, PHP lint, API integration tests, SSH deploy)
```

---

## Local Development & Testing

### Prerequisites
- **Node.js `>= 20`** and `npm`
- **PHP 8.2+** and **MySQL / MariaDB** (for running the backend locally)

### 1. Frontend Setup
```bash
cd frontend
npm install
cd ..
npm run dev
```

### 2. Backend Setup (PHP + MySQL)
```bash
cp backend/private/config.example.php backend/private/config.php
# Edit backend/private/config.php with your DB credentials and custom QR_SALT

php backend/private/migrate.php
php backend/private/create-admin.php admin your_secure_password super
```

### 3. Run Tests & Production Build
```bash
npm test          # Runs Vitest unit tests (tests/unit/*.test.mjs)
npm run build     # Builds frontend & packages release/treasure-hunt.tar.gz
```

*(Note: Before hosting a live event, set a unique `QR_SALT` in both `backend/private/config.php` and `frontend/src/core/crypto.js`.)*

---

## License

Licensed under the [MIT License](LICENSE).
