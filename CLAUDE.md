# DartForge — DartMUD Client

## Overview
DartForge is a dedicated desktop MUD client exclusively for **DartMUD** (`dartmud.com:2525`). Built with Tauri v2 (Rust backend + React/TypeScript frontend). Auto-connects on launch — no generic MUD client features.

## Connection
- **Host**: `dartmud.com`
- **Port**: `2525`
- **Protocol**: Raw TCP (with potential Telnet IAC handling)
- Connects when the player presses Enter (or the power button)
- **Dec 2026 upgrade**: DartMUD moved to LDMud 3.6 / PostgreSQL (tested first on a public beta server, beta.dartmud.com; DartForge's beta support was removed once live had moved). Login prompt is `Character Name or Email:`. The game sends an ASCII DARTMUD logo on every connection, before and after the upgrade; `lib/loginBanner.ts` hides it before the screen AND the session log, so a log without it proves nothing
- **Startup wait**: the game may answer a new connection with `Ferdarchi is finishing startup, please wait a moment...> `, then a dot every 2-4 s (no newline), and the login prompt only after 30 s (`Startup is taking longer than expected -- proceeding to login.`). Seen on both ports Dec 19-20 2026 with the game up 4+ days, on every connection. Commands sent meanwhile get `What ?`. `lib/loginWait.ts` tracks the wait (status bar notice, screen note); until a character is in, `OutputFilter.loginScreen` shows unfinished lines (prompts, dots) as they come. Test: `npx tsx scripts/test-login-wait.ts`
- **TLS**: connects to 2526 with rustls (ring provider) + `rustls-platform-verifier` (Windows does the chain check, which fetches the Let's Encrypt intermediate the server doesn't send). The cert is for `dartmud.com` (`CERT_NAMES` in `connection.rs`). Falls back to plain 2525 if TLS fails. Network checks: `cargo test tls -- --ignored`
- **GMCP**: DartMUD speaks GMCP only when the client asks first (it never offers it); it refused it before the Dec 2026 upgrade. The backend sends `IAC DO GMCP` on every connection, then `Core.Hello` and a broad `Core.Supports.Set` once the server says yes (`connection.rs`, parsing in `ansi.rs`). Messages arrive as `mud:gmcp` events (`{ package, data }`, data is the raw JSON), in stream order with the text around them (`ProcessedOutput.parts` in `ansi.rs`: a `Room.Info` follows the room text it describes; logs from before Dec 16 2026 put each read's GMCP first). The frontend sends with `send_gmcp`, re-greets after login with `gmcp_hello`, and asks `gmcp_status` whether the server agreed. At a login with GMCP on, `LOGIN_COMMANDS` skip `hp` and `score` (`LOGIN_VITALS_COMMANDS` in App.tsx) and the first `Char.Vitals` fills the status bar (`lib/gmcpVitals.ts`, no game colors); after 5 s without one they are sent anyway. After a login answered "reconnecting to old object" the game often sends no `Room.Info` or `Char.Vitals` for the whole session; `lib/gmcpRestart.ts` tries two ways to restart them (logged as `[gmcp] DartForge.Restart`; which one works is not known yet, check the logs) and tells the player when neither does. Reload logins are unchanged (the connection's `Outgoing` channel carries lines and GMCP). Besides the login vitals, `Room.Info` drives both mappers (see GMCP mapping below); `lib/gmcp.ts` keeps what came in for `/gmcp`, and the session log writes each as `<< [gmcp] Package {json}`. Seen on the beta server (Dec 2026, same game as live now): at login one each of `Char.Base` (name, race), `Char.Status` (posture, in_combat), `Char.Vitals` (health, concentration, aura, hunger, thirst, movement, encumbrance, as the score screen words them), `Char.Combat` (opponents), `Comm.Channel.List`, `Room.Info`. `Room.Info` has a stable room id (`num`), `exits` as direction to destination id (they match the next room's `num`), `area` tags (`nonhex`, `beaten_path`, `market`...) and a brief `name` with exits. Updates are not sent as things happen: beta checks on a fixed 4-second beat and sends what changed since the last check (every `Room.Info` and `Char.Vitals` in a 10-minute session landed on the same beat; only the login burst, the answer to the post-login greeting, was off it). So a room passed through between two checks never gets a `Room.Info` (a five-room speedwalk gave only the last), and `Char.Vitals` (all seven readings each time) can trail the text by up to 4 seconds. A hex (wilderness) room's `Room.Info` is thin: `name` is just the terrain (`farmland`), `area` is empty, no coordinates, but it has its `num` and the six neighbours' ids. Chat arrives as `Comm.Channel.Text` (`channel`, `subtype` such as `zephyr`, `talker`, `text`; a zephyr's talker is empty). Two kinds of id, seen across a beta reboot (Dec 4 2026): an exit names its destination's permanent address, while a room's own `num` is only permanent for ordinary rooms. Town rooms and the sloping tunnel kept their `num` through that reboot and it equals the address exits use, but a town `num` can still change: the senior Bedchamber was b103cf838b65 from Dec 4 to Dec 10 and fb9922e73b6e from Dec 13 (a rebuild or another reboot). Nums are never reused for another room. On live, a town room's `exits` come with empty destinations (`{"west":"","east":""}`); beta filled them in. An ocean hex has an empty `num`. A hex's `num` changed at the reboot (47ca1a4315b7 to bf68cc683fd3, same six neighbour addresses), and exits into it use a third value (fa652d76ed1f from Eris Road west and from the cave entrance north). Underdark rooms look the same as hexes: their `num` never matches the exits into them, but the exits form a consistent grid (the tunnel south of the cave has east/west equal to the cave's southeast/southwest). So key the map on exit addresses, not on `num`, for hexes and the Underdark. Not yet checked: an Underdark room's `num` after a reboot (predicted to change).
- **GMCP mapping** (`lib/gmcpRoom.ts` parses `Room.Info`; `useMapTracker.feedGmcp` feeds both localizers, through the session hold like text). Hex map: each hex cell can carry the exit address the game uses for it (`HexCell.addr`, unique per map); a `Room.Info` on a hex learns its six neighbours' addresses and their terrain, confirms the position, or corrects it when the addresses' majority says elsewhere (joining islands when they live on another). A survey the terrain search cannot place waits for its `Room.Info` (up to 9 s since the last one, else terrain again; never at all before the first one after a login); one the player walks on from, or that a building entry interrupts, is dropped, never guessed. After a terrain-search placement, addresses learned are provisional (no evidence for the guess, never over an address learned before, shifted with the position when known addresses correct it) until 4 surveys in a row fit only there (`GUESS_CONFIRM_FITS`). Moves and messages can fall out of step (the game can be several moves behind; a failure whose message is not known leaves every survey after it taking the move before its own), so: a `Room.Info` none of whose addresses are known learns nothing while moves are queued (`deferred`); a correction always spends the queued head (`stepped` when it was a dark step, and then the exit anchor is not moved); addresses that the last survey's view (singled out by terrain, nothing since) proves a hex off are forgotten and relearned (`repaired`). A match by terrain (a search, or a join by terrain alone, `tryMergeProbe`) needs 12 known hexes or 3 terrains under the view, never one terrain (`matchTells`), and its agreeing hexes must beat chance by 8 bits, each counting as rare as its terrain is on the map (`MATCH_SPARE_BITS`: for a search, the view against the whole map; for a join, the two islands' agreeing hexes against the larger one's size). A join also needs the two islands agreeing elsewhere (one difference per 4 agreeing, `mergeSupported`) and their addresses not clashing (`HexMapStore.addressesAgree`). A one-hex view the hex underfoot contradicts with no move queued drops the position (moved unasked: portal, boat, another way out). A held survey that no known address places and that is too small to search starts a fresh island (its addresses join it to the rest later; without this a one-hex viewer away from known addresses stayed lost for good), and it keeps the move it answered for "back" (`HeldSurvey.step`). A Room.Info correction onto another island spends the queued move like one on the same island (`spendHead`). When several hexes fit a view, the move's hex wins whenever nothing painted there contradicts it. Randomized walks (dark steps, unseen failures, portals, logins over look-alike terrain) found all of these; a time limit for dead moves is not safe (the game's backlog runs to many seconds). Town map: `TownRoom.num` stamps the room the player stands in; another room holding the same number under the same name is folded into it (`TownMapStore.fuseRooms` for a copy in the same link component, with its copied neighbours in lockstep; `mergeTowns` otherwise), unless the two are within 3 link steps (twins: the position moves instead, and the exit that led into the wrong one is re-pointed, but never while a sent move is unanswered: a room's text was missed and the next taken for its arrival, so the arrival's move may not be the one that led there; a move the message shows walked is answered, `spendWalkedMove`; and from a room no message settled on that visit, only once messages have shown that exit leading to the same room on two visits, `mayRepoint`: re-pointed at once, as many right links broke as wrong ones were fixed in town-sim; a room's text again with no move to explain it undoes the settle for this until the next one, `settleDoubted`: the player may have stepped unseen into a look-alike). After a login, a saved number that comes back means the saved numbers hold; two rooms that fit their message but carry a different saved number mean the game renumbered (`NumberEra`), and rooms take the new numbers. The map counts renumberings (`TownMapStore.renumbered`, saved) and each room keeps the count from when the game last sent its number (`TownRoom.numEra`): a number from before the latest renumbering, not sent since, is stale and takes the message's even after a saved number came back. A session that counted a renumbering takes it back once more saved numbers came back than missed (`doubtRenumbering`: the misses were the engine in look-alikes; a full renumbering never sends a saved number). A firm number the game contradicts on two visits or more, and on more than confirmed it, is no longer firm (`doubtNumber`). A room without a number that messages moved the position off to the same numbered room on two visits is folded into it (`isCopyOf`; not when the two lead into each other or the original's number was contradicted; when the strict fold is refused, the pair alone is folded on a third visit, `FuseOptions.alone`, `COPY_ALONE_VISITS`). Leaving a town: the first survey goes to the hex one of the exit room's anchors names when the view fits there (`TownLocalizer.exitHexes`, `HexLocalizer.placeAtExit`; a quarter of a wide view may differ, a one-hex view must match), before any terrain search, and a later address correction moves that anchor (`onOutdoorCorrected`); anchors follow island joins (`HexMapStore.onIslandsMerged` -> `rekeyAnchors`). "back" is a step: it retraces `HexMapStore.lastStep`, saved with the position, kept over "reconnecting to old object" (the game keeps it, even after an app restart) and cleared by a fresh login. `scripts/sim/town-sim.ts` simulates town walks with `Room.Info` on and off over a seeded world of look-alike streets, plazas, inns, doors and reboots (`--seed S --trace` for one; its noise rates are harsh, so compare on against off, not the absolute rates). Validate with the town tests (`test-town-room-numbers.ts`, `test-hex-room-info.ts`, `test-hex-exit-back.ts`, `test-hex-slips.ts`) and `scripts/town-validate.sh` (old logs carry no `Room.Info`, so their numbers must not move; the replay places an old log's message, logged before the text it follows, by its terrain when no address decides).
- **Map icons**: drawings and colors in `lib/mapGlyphs.ts` (check with `npx tsx scripts/render-map-glyphs.ts out.png`), types and name rules in `lib/mapMarkers.ts`. A town save carries `iconRules`; when the room rules change what they give, bump `ROOM_ICON_RULES` and extend `upgradeRoomIcon`, or saved rooms keep the old icons. Zoom and position per map: `lib/mapViews.ts` (localStorage)
- **Town drawing**: `lib/townLayoutSolver.ts` (called by `townDisplayLayout.ts`) places rooms from their links alone, deterministic, no two on a cell. Score and draw real saves with `npx tsx scripts/town-layout.ts <map.json> [--against old.ts] [--png <town> out.png]`
- **Town map editor** (`TownMapCanvas` edit mode, `lib/townMapEdit.ts`): moving rooms writes `Town.layout` (display cells, saved with the town); the localizer never reads it, so the store's x/y stay its working grid (rewriting those for looks measurably raised duplicates in replay). The first move freezes every room's current display cell; rooms mapped later are drawn beside a linked neighbour (`applyManualLayout`). Merging a copy uses `fuseRooms` (`planHandMerge`: any two rooms of one name merge; when the map speaks against it, the player is warned and only the pair is folded, and `fuseByHand` drops the false exits a slip left), deleting uses `TownMapStore.deleteRooms` (never `map.pos`'s room); both call `TownLocalizer.onRoomsRemoved`. Ctrl+Z history is per town for the session (module-level in TownMapCanvas, keyed by the town object from `getTownKey`, never its id: another character's map reuses town ids); editor drags use pointer capture; the editor's own keys (`isMapEditorKey`) skip macros while its canvas has focus. `unreachableCopies` flags rooms no walked link reaches from a known-real room (entry, anchors, portal/teleport arrivals, the player's room, numbered rooms) that share a name with a reachable one

## Architecture
- **Rust backend** (`src-tauri/`): Async TCP connection via tokio, Tauri IPC command handlers, event emission
- **React frontend** (`src/`): xterm.js terminal, command input with history, status bar, class mode toggle

## Directory Structure
```
dartforge/
├── CLAUDE.md                     # This file
├── docs/PLAN.md                  # Architecture plan
├── src/                          # React frontend
│   ├── main.tsx                  # Entry point
│   ├── App.tsx                   # Root layout
│   ├── components/               # UI components
│   │   ├── Terminal.tsx          # xterm.js terminal
│   │   ├── CommandInput.tsx      # Command input with history
│   │   ├── StatusBar.tsx         # Connection status + class toggle
│   │   └── ClassModeToggle.tsx   # Mage/Fighter/Multi toggle
│   ├── hooks/                    # React hooks
│   │   ├── useMudConnection.ts   # Tauri event listeners + sendCommand
│   │   └── useClassMode.ts       # Class mode state
│   ├── lib/                      # Utilities
│   │   ├── constants.ts          # Class mode definitions
│   │   ├── settingsMigrations.ts # Settings versioning + migration pipeline
│   │   └── tauriEvents.ts       # Event name constants
│   └── types/index.ts            # Shared TS interfaces
└── src-tauri/                    # Rust backend
    ├── Cargo.toml
    ├── tauri.conf.json
    ├── capabilities/default.json
    └── src/
        ├── main.rs
        ├── lib.rs                # Tauri builder + state
        ├── connection.rs         # Async TCP to DartMUD
        ├── ansi.rs               # ANSI passthrough
        └── events.rs             # Event payloads
```

## Commands
- `npm run tauri dev` — Run in development mode
- `npm run tauri build` — Build release binary
- `npm run format` — Format TS/TSX/CSS with Prettier
- `npm run format:check` — Verify formatting (enforced by CI)
- `npm run lint` — Lint the frontend with ESLint
- `npm test` — Every automated test (`scripts/test-*.ts`, the town suite, the companion page in headless Chrome). CI runs it on each PR along with lint and `cargo test`; a new `scripts/test-*.ts` is picked up by itself (exit non-zero on failure)
- `cargo check` — Check Rust code (from src-tauri/)
- `cargo clippy` — Lint Rust code
- `cargo fmt` — Format Rust code

## Code Quality Rules
- **Fix ALL build errors and warnings immediately when seen.** Never dismiss them as "pre-existing" or defer them. If `tsc`, `cargo check`, or `cargo clippy` reports an issue, fix it right then and there — no exceptions.

## Code Style
- **TypeScript**: Prettier — single quotes, semicolons, 100-char width. `src/` is fully formatted and CI fails on drift, so run `npm run format` before committing
- **Rust**: `cargo fmt` defaults

## Key Patterns
- **Tauri IPC events**: `mud:output` (server → frontend), `mud:connection-status` (status updates)
- **Tauri commands**: `send_command` (frontend → server), `get_connection_status` (last known status; read on startup so a webview reload picks the live session back up)
- **State**: `Mutex<Option<mpsc::Sender<String>>>` for command channel
- **Idle cost**: a `SlideOut` mounts on first opening and is frozen while closed (`FrozenContexts`), so work a panel must do while closed belongs outside it, or it is `alwaysLive` (Notes). Seconds that tick use `useSecondTick`/`Countdown` in the leaf that shows them, never app state
- **Trigger and alias lists are immutable**: the engines prepare each array once (WeakMap), so replace the array, never edit it in place
- **Data file writes** go to Rust as raw bytes (`encodeDataFileWrite` / `write_data_file`); `map-*.json` and `chat-history.json` are stored compact. `restoreBackup` holds all writes and reloads the webview
- **Automation through the companion socket** (`ws://127.0.0.1:3333/ws`, `companion.rs`): a text frame runs through the full command pipeline like typing (aliases, `/` built-ins). `state` frames carry keyed snapshots (`clock`, `who`, `counters`, `quickbuttons`, `alloc`), and the latest of each is replayed on connect, so a one-shot script can read panel state. `alloc` holds each limb's live allocation (with `null`), every profile and the active one. To change allocations and keep the active profile in step, send `/alloc <limb> <slot> <n>`; a raw `set combat allocation` only updates the Live view

## Settings & Migrations
Settings are persisted via `@tauri-apps/plugin-store` in `settings.json` (Tauri app data dir). On load, a migration pipeline in `src/lib/settingsMigrations.ts` runs before settings are read:
- `_version` key tracks the schema version (missing = `0`, pre-versioning installs)
- Sequential migration functions (`MIGRATIONS[0]` = v0→v1, `MIGRATIONS[1]` = v1→v2, ...) run to reach `CURRENT_VERSION`
- After migrations, the existing spread-defaults pattern (`{ ...DEFAULTS, ...saved }`) acts as a final safety net

**Adding a setting to the current unreleased version:**
1. Add the `if (!('key' in data))` default to the *last* migration function in the array (the one for the current unreleased release)
2. That's it — no version bump needed for additions within the same release

**Adding a migration for a new release:**
1. Bump `CURRENT_VERSION` to N+1 in `src/lib/settingsMigrations.ts`
2. Add `MIGRATIONS[N]` function with all new settings for that release
3. Add a mapping entry in `normalizeVersion()` so users on the old version number get routed correctly

Migrations are collapsed to **one per release** (not one per feature). The `normalizeVersion()` function maps old per-feature version numbers from prior releases to the collapsed scheme.

## Changelog & Releases
Versioning is automated via CHANGELOG.md bump hints and GitHub Actions.

**Workflow:**
1. Every PR to `main` must include an `[Unreleased-patch]`, `[Unreleased-minor]`, or `[Unreleased-major]` section in CHANGELOG.md (enforced by CI)
2. List changes under that section using [Keep a Changelog](https://keepachangelog.com/) format (Added/Changed/Fixed/Removed)
3. On merge to `main`, the `version-bump.yml` workflow:
   - Reads the bump type from the `[Unreleased-<type>]` header
   - Runs `scripts/bump-version.sh` which updates version in `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml`, then stamps the changelog with the new version and date
   - Creates a version bump PR, tags it, and triggers the build-release workflow
4. `build-release.yml` builds the Tauri app on Windows and creates a GitHub Release with notes extracted from CHANGELOG.md

**Version files** (all kept in sync by `scripts/bump-version.sh`):
- `package.json`
- `src-tauri/tauri.conf.json`
- `src-tauri/Cargo.toml`

**Always update the changelog:** When a task is complete — whether it's a new feature, bug fix, refactor, or any user-visible change — update `CHANGELOG.md` before committing. If an `[Unreleased-*]` section already exists, add your entry to it under the appropriate sub-heading (Added/Changed/Fixed/Removed). If no unreleased section exists, create one with the right bump type (`[Unreleased-patch]`, `[Unreleased-minor]`, or `[Unreleased-major]`). Every commit with functional changes must have a corresponding changelog entry. **Exception:** Only log `### Fixed` entries for bugs in previously released versions. Fixes to features in the current unreleased section don't need separate entries — just make sure the feature's description in `### Added` or `### Changed` reflects the correct behavior.

## Guide (`src/lib/helpContent.ts`)
When adding a new feature, panel, keyboard shortcut, or non-obvious interaction, update the in-app guide:
- **New panel** → add entry to the "Panels & Layout" section (`key: 'panels'`)
- **New keyboard shortcut** → add entry to "Keyboard Shortcuts" (`key: 'shortcuts'`)
- **Non-obvious interaction** (right-click, double-click, drag, hover) → add to "Hidden Powers" (`key: 'hidden'`) with the appropriate `interaction` type
- **New built-in command** (`/echo`, `/delay`, etc.) → add to "Built-in Commands" (`key: 'commands'`)
- If the feature has a toolbar button, set `helpId` to match its `data-help-id` (e.g., `'toolbar-timers'`) so the "Show me" spotlight works

## Shared Components & UI Conventions
Before building new UI, check `src/components/` for existing shared components. **Always reuse these** instead of writing one-off equivalents.

### Mandatory Components
| Component | File | When to use |
|-----------|------|-------------|
| `ConfirmDeleteButton` | `ConfirmDeleteButton.tsx` | **Every** delete action. Two-step: trash icon → "Del?" confirm. Variants: `row` (hidden until hover) and `fixed` (always visible). |
| `PanelHeader` | `PanelHeader.tsx` | Top bar for every panel. Provides icon, title, badge, pin/close controls, and a toolbar slot via `children`. |
| `FilterPill` | `FilterPill.tsx` | Togglable filter buttons (e.g. chat type filters). Supports `exclusive` mode, `soundAlert` dot, and right-click. |
| `MudInput` / `MudTextarea` / `MudButton` | `shared.tsx` | All form inputs and buttons. Accent colors: cyan, red, purple, pink, green, orange. Sizes: sm, md, lg. |
| `MudNumberInput` | `shared.tsx` | Numeric inputs with clamping on blur. Use instead of raw `<input type="number">`. |
| `ToggleSwitch` | `shared.tsx` | Boolean on/off toggles with custom accent color. |
| `IconButton` | `IconButton.tsx` | Toolbar icon buttons (30x30). Supports `toggled`, `pinned`, and `helpId` for spotlight. |
| `FontSizeControl` | `FontSizeControl.tsx` | Reusable font size +/- stepper used in panel headers. |
| `StatusBadge` | `StatusBar.tsx` | Colored status dots with optional animation and glow. |
| `StatusReadout` | `StatusBar.tsx` | Collapsible status displays (icon + label) with compact/auto-compact modes. |
| `SlideOut` | `SlideOut.tsx` | Wrapper for slide-out panels with open/close transitions. |
| `PopoverMenu` | `PopoverMenu.tsx` | **Every** portal-rendered context menu / popover (right-click menus, gear menus, pickers). Owns backdrop, Escape-to-close, and viewport clamping; anchor at cursor (`x`/`y`) or toolbar (`top`/`right`). Never hand-roll `createPortal` + backdrop again. |
| `ErrorBoundary` | `ErrorBoundary.tsx` | Wrap panel content to catch rendering crashes gracefully. |
| `icons.tsx` | `icons.tsx` | 60+ SVG icons. Always import from here — never inline raw SVGs. |

### UI Rules
- **Delete = always confirm.** Use `ConfirmDeleteButton`. Never wire a delete action to a single click.
- **Panel structure:** `PanelHeader` at top → optional toolbar/filter rows → scrollable content area. Use `panelRootClass()` from `lib/panelUtils.ts` for the root div.
- **Accent colors:** Stick to the shared palette (cyan, red, purple, pink, green, orange, amber). Don't invent new theme colors.
- **Text sizing:** Use `text-[Npx]` with font-mono for data-dense UI. Panel content typically 10–12px.
- **Hover actions:** Wrap rows in `group` class, hide action buttons with `hidden group-hover:flex`.
- **Help spotlight:** Set `data-help-id` on toolbar buttons so the in-app guide's "Show me" feature can highlight them.

## DartMUD Notes
- Numberless combat interface
- Class archetypes: Mage, Fighter, Multi-class
- Class mode toggle is cosmetic for now, drives feature panels later
- Hex-based map system
- Permadeath mechanics

## Git Workflow
- **NEVER commit directly to `main`.** Always create a new feature branch.
- When asked to commit, check the current branch first. If on `main`, create a contextual branch (e.g., `feature/skill-tracker`, `fix/connection-bug`) before committing.
- PRs go to `main` (the only long-lived branch — there is no `staging` branch).

## GitHub
- Repo: `titomb345/dartforge`
