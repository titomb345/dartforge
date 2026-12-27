# DartForge

A dedicated desktop client for [DartMUD](http://dartmud.com), built with Tauri v2, React, and xterm.js.

It's made for one game only, so there's no server list and nothing to set up: [download it](https://github.com/titomb345/dartforge/releases/latest), start it, and press Enter.

## Features

- **Maps** that draw themselves as you walk, for the wilderness and for towns. Search every town, and travel to any room with one click
- **Body, stats, vitals and allocations** at a glance
- **Counters and charts** for your improves, and a journal for powercasts
- **Chat** in a window of its own, with colors, filters and sounds
- **Who, castles and guilds**, notes, bank balances, a currency converter, and a language trainer
- **Aliases, triggers, timers, macros and scripts**, with a way to try them before you save
- **Mobile Companion**: the game, map and chat on your phone or laptop, over your own network
- **Session logs** you can search, and automatic backups

The Guide inside DartForge explains all of it. What changed in each version is in the [changelog](CHANGELOG.md).

## Tech Stack

| Layer    | Technology |
|----------|------------|
| Shell    | [Tauri v2](https://v2.tauri.app/) (Rust) |
| Frontend | React 19, TypeScript |
| Terminal | [xterm.js](https://xtermjs.org/) v6 with fit + web-links addons |
| Network  | tokio async TCP (Rust backend) |
| Storage  | tauri-plugin-store for persistent settings |
| Build    | Vite 7, Cargo |

## Development

### Prerequisites

- [Node.js](https://nodejs.org/) v25+ (see `.nvmrc`)
- [Rust](https://www.rust-lang.org/tools/install) (stable toolchain)
- Tauri v2 system dependencies -- see the [Tauri prerequisites guide](https://v2.tauri.app/start/prerequisites/)

### Setup

```bash
git clone https://github.com/titomb345/dartforge.git
cd dartforge
npm install
```

### Run (dev mode)

```bash
npm run tauri dev
```

This starts Vite's dev server and launches the Tauri window with hot-reload.

### Build

```bash
npm run tauri build
```

Produces platform-specific installers in `src-tauri/target/release/bundle/`.

### Rust-only checks

```bash
cd src-tauri
cargo check      # type-check
cargo clippy      # lint
cargo fmt         # format
```

## Project Structure

```
dartforge/
├── src/                          # React frontend
│   ├── App.tsx                   # Root layout
│   ├── components/
│   │   ├── Terminal.tsx          # xterm.js terminal wrapper
│   │   ├── CommandInput.tsx      # Input with history + password masking
│   │   ├── Toolbar.tsx           # Top bar (connect/disconnect, appearance toggle)
│   │   └── ColorSettings.tsx     # Appearance panel (colors, font, debug)
│   ├── hooks/
│   │   ├── useMudConnection.ts   # Tauri IPC listeners, send/reconnect/disconnect
│   │   └── useThemeColors.ts     # Persistent theme + display settings
│   └── lib/
│       ├── defaultTheme.ts       # Default ANSI color palette
│       └── splash.ts             # ASCII art for connect/disconnect screens
├── src-tauri/                    # Rust backend
│   ├── src/
│   │   ├── lib.rs                # Tauri setup, IPC commands, state
│   │   ├── connection.rs         # Async TCP connection to DartMUD
│   │   ├── ansi.rs               # ANSI passthrough handling
│   │   └── events.rs             # Event payloads
│   └── tauri.conf.json           # Tauri app config
├── scripts/
│   └── bump-version.sh           # Automated version bumper
├── .github/workflows/
│   ├── ci.yml                    # PR checks (tsc, cargo check, clippy)
│   ├── version-bump.yml          # Auto-bump on merge to main
│   └── build-release.yml         # Build + GitHub Release on tag push
└── CHANGELOG.md                  # Drives versioning (see below)
```

## Versioning & Releases

DartForge uses a CHANGELOG-driven versioning system. No manual version edits needed.

1. Add changes under an `[Unreleased-patch]`, `[Unreleased-minor]`, or `[Unreleased-major]` header in `CHANGELOG.md`
2. Open a PR to `main` -- CI runs TypeScript and Rust checks
3. On merge, GitHub Actions reads the bump type from the changelog header, bumps the version in `package.json`, `tauri.conf.json`, and `Cargo.toml`, stamps the changelog with the new version and date, then tags the commit
4. The tag triggers a build workflow that compiles the Tauri app and creates a GitHub Release with the changelog entry as release notes

## About DartMUD

[DartMUD](http://dartmud.com) is a text-based multiplayer game (MUD) featuring hex-based exploration, a numberless combat system, class archetypes (Mage, Fighter, Multi-class), and permadeath mechanics. It's been running at `dartmud.com:2525` for decades.
