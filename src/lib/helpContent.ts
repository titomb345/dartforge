import type { SpotlightStep } from '../contexts/SpotlightContext';

export type InteractionType = 'click' | 'double-click' | 'right-click' | 'hover' | 'drag';

export interface HelpItem {
  title: string;
  description: string;
  helpId?: string;
  kbd?: string[];
  interaction?: InteractionType;
}

export interface HelpCategory {
  key: string;
  title: string;
  iconName: string;
  defaultOpen?: boolean;
  items: HelpItem[];
}

export const HELP_CATEGORIES: HelpCategory[] = [
  {
    key: 'getting-started',
    title: 'Getting Started',
    iconName: 'power',
    defaultOpen: true,
    items: [
      {
        title: 'Connection',
        description:
          'DartForge is built exclusively for DartMUD. Press Enter or click the power button to connect. Green means connected, red means disconnected. The connection is encrypted, so your password is not sent in the clear; hover the power button to see the connection. DartMUD sometimes holds every login back for about 30 seconds while it says it is starting up. The bottom bar then counts the seconds, and the login goes ahead by itself, so stay connected: reconnecting starts the wait over.',
        helpId: 'toolbar-power',
      },
      {
        title: 'Word Wrap',
        description:
          'Long lines that the game does not break itself (the welcome text, long messages, chat) run to the edge of the game screen and get cut mid-word there. Appearance > Wrap At breaks them between words at a set width instead, from 60 to 200 characters, which also keeps the text in a readable column on a wide screen. Off by default. The session log and the phone app get the lines unbroken.',
      },
      {
        title: 'Terminal Font Zoom',
        description:
          'Adjust the terminal font size on the fly. Ctrl and + to zoom in, Ctrl and - to zoom out, Ctrl and 0 to reset.',
        kbd: ['Ctrl +', 'Ctrl -', 'Ctrl 0'],
      },
      {
        title: 'Password Detection',
        description:
          'When DartMUD asks for your password, the input field automatically switches to masked mode — your keystrokes are hidden.',
      },
      {
        title: 'Sending Commands',
        description:
          'Type in the command input and press Enter. Use Shift+Enter for multi-line input. Press Escape to clear the input.',
        helpId: 'command-input',
      },
      {
        title: 'Auto-Login',
        description:
          'Store up to two character profiles in Settings > Characters. When enabled, your name and password are sent automatically on connect.',
      },
    ],
  },
  {
    key: 'panels',
    title: 'Panels & Layout',
    iconName: 'layout',
    items: [
      {
        title: 'Opening Panels',
        description:
          'Click any panel button in the toolbar to open it as a slide-out overlay on the right side. Click again or click outside to close. Every toolbar button carries its name under the icon and is grouped by kind: Panels (game information you can pin), Tools (aliases, triggers, timers, and the rest), and App. If the window is too narrow for the names, the bar falls back to icons only, except in Portrait Mode, where it keeps the names and wraps onto more rows.',
        helpId: 'toolbar-chat',
      },
      {
        title: 'Pinning Panels',
        description:
          'Ten panels (Who, Chat, Counters, Skills, Notes, Map, Allocations, Currency, Babel, Loadout) can be pinned to the left or right side. Click the pin icon in the panel header, then choose "Pin Left" or "Pin Right". Up to 3 panels per side. In Portrait Mode the choices are "Pin Top" and "Pin Right", which share 6 spots, with at most 3 on top.',
      },
      {
        title: 'Reorder & Swap',
        description:
          'Pinned panels show up/down arrows to reorder within a side, and a swap arrow to move to the opposite side.',
      },
      {
        title: 'Portrait Screens',
        description:
          'For a monitor turned on its side, turn on Appearance > Portrait Mode. The left side panels move to a full-width row above the game screen, sitting side by side, and the right side becomes a tall column beside the game screen, under that row. The two share 6 spots: the right column can take all 6, and the top row takes at most 3 (so with 4 on the right, the top has room for 2). The pin menu says "Pin Top" and "Pin Right", and the arrows move panels left, right, or up to match. Drag the handle under the top row to set its height; it is kept separately from the side widths. The toolbar keeps its button names and wraps onto more rows. Turn Portrait Mode off and the top row goes back to the left side. If the right column had more than 3 panels, the extras move to the left side while it has room, and any left over are unpinned (they are still in the toolbar).',
      },
      {
        title: 'Resize Pinned Regions',
        description:
          'Drag the thin handle between pinned panels and the terminal to resize. Widths are saved automatically.',
        interaction: 'drag',
      },
      {
        title: 'Auto-Collapsing Panels',
        description:
          'When the window is too small to fit pinned panels and the terminal, panels automatically collapse into a narrow icon strip. Click an icon to open that panel as an overlay. Your pinned layout is preserved — panels restore to full size when the window grows.',
      },
      {
        title: 'Panel Font Size',
        description:
          'Every panel has a font size control (- / +) in its header. Most panels share a global font size (adjustable from Settings > Display). Chat, Who, and Allocations can override the global with their own size — a ↺ reset button appears when overriding.',
      },
      {
        title: 'Session Logs',
        description:
          'Full-screen log viewer for browsing past sessions. Select a session from the sidebar, search across all logs with text or regex, and filter by your commands vs game output. Your typed commands are logged with a >> prefix for easy identification. Delete old sessions you no longer need.',
        helpId: 'toolbar-logs',
      },
      {
        title: 'Chat Panel',
        description:
          'Filtered chat with color-coded message types (Say, Shout/Yell, OOC, Tell, SZ). Mute senders, choose which languages ping or show, identify anonymous tells, toggle sound alerts, and search through message history. The log belongs to the active character, so each one keeps its own conversations; filters, sound alerts, and muted senders are shared.',
        helpId: 'toolbar-chat',
      },
      {
        title: 'Counters Panel',
        description:
          'Track improve rates with named counters. Start, pause, resume, or stop. Shows rates per minute, per period, and per hour. Counters belong to the active character, so each one keeps its own set. A running counter pauses itself when you disconnect and picks back up when you log in again, so time spent offline is never counted; one you paused by hand stays paused.',
        helpId: 'toolbar-counters',
      },
      {
        title: 'Skills Panel',
        description:
          'Auto-tracks skill improvements as you play. Organized by category with tier information and progress to next tier.',
        helpId: 'toolbar-skills',
      },
      {
        title: 'Notes Panel',
        description: 'Free-form text notes saved per character. Auto-saves as you type.',
        helpId: 'toolbar-notes',
      },
      {
        title: 'Map Panel',
        description:
          'Auto-maps the hex wilderness as you explore. Every survey paints all visible hexes with their terrain, so the map fills in around your path. Landmarks (towns, caves, towers) are marked with a gold diamond. If you teleport somewhere unrecognizable the map shows LOST until you reach distinctive terrain again. Step into a town or building and, once the town mapper has read the room you are in, the panel switches to a room map (Auto view — the view being shown gets a cyan tint on its Hex/Town button): rooms you walk through are laid out on a grid, one floor at a time, with stair glyphs (▲▼), amber door ticks, and dashed purple lines for special exits like "back" or boats. Each town is remembered by the hexes you enter it from, so the map picks you right back up next visit — and stepping through a portal switches to the destination\'s own town map instead of tangling the two together. The town picker in the toolbar browses any mapped town from anywhere (walking stays disabled until you\'re actually there), and clicking the cyan BROWSING badge jumps back to your current town. The map controls sit on the map itself: center-on-player (in the town view it also brings you back to your own town and floor), the floor stepper, and full screen stack in the bottom-right corner, and a walk in progress shows its cancel pill in the bottom-left. The gear menu holds the view options: terrain/room name labels, fog of war (dim hexes seen but never entered — off by default), renaming a town, and the map delete actions.',
        helpId: 'toolbar-map',
      },
      {
        title: 'Allocations Panel',
        description:
          'Tracks your combat and magic allocations. Auto-parses from "show combat allocation:all" output. Every limb shows a row of −/value/+ steppers under a sticky slot header — click a value to type an exact number, or use −/+ to step (hold Shift for ×5). The header\'s −/+ adjust that slot on every limb at once, and Apply All / Save sit in a sticky bottom bar. The panel remembers where you left it per character — tab, view, and selected profiles are restored when the client reopens.',
        helpId: 'toolbar-alloc',
      },
      {
        title: 'Loadout Panel',
        description:
          'Live view of what each of your limbs is holding and everything you\'re wearing — no more typing "eq" every few seconds. It reads the output the game already prints: a "view me" (or your x-me alias) gives it the full picture (limb roster, held and worn items, limb health as colored dots) and "equip held" re-syncs the hands. Hands are never guessed at between syncs: any hand-affecting event (summon, dismissal, hold, drop, stow, take) flips the header to "hands unverified" and a silent automatic re-sync replaces that with eq-verified truth moments later — worn tracking stays live from your wear/remove messages. Summoned items get a ✦ badge (they vanish when dismissed rather than being real gear). The two header buttons send "equip held" / "view me" for you; the hands re-sync is silent (its output never reaches the terminal, like the Who refresh). Hands are also primed automatically at login and re-synced in the background on a timer (configurable in Settings > Timers, like the Who list). Pin it next to the terminal while hunting.',
        helpId: 'toolbar-loadout',
      },
      {
        title: 'Currency Panel',
        description:
          'Convert between and list all DartMUD currency systems. Supports freeform input like "3ri 5dn" or "1 gold sun 2g".',
        helpId: 'toolbar-currency',
      },
      {
        title: 'Babel Language Trainer',
        description:
          'Automatically speaks phrases in a target language at regular intervals to train language skills. Select from your learned languages, customize the phrase list or load a .txt file, and start training. A badge appears next to the command input while active.',
        helpId: 'toolbar-babel',
      },
      {
        title: 'Timers Panel',
        description:
          'Create repeating timers that execute commands at set intervals. Supports text mode (command separator, /delay, /echo, /spam, /var) or JavaScript script mode. Toggle "Show countdown in status bar" per timer to control which countdowns appear next to the command input. Timers are Character-scoped by default; switch the scope to Global for the ones that should run for every character.',
        helpId: 'toolbar-timers',
      },
      {
        title: 'Macros Panel',
        description:
          'Bind keyboard hotkeys to command sequences or scripts. Press Ctrl+1, Alt+F5, or any key combo to instantly fire commands without typing. Supports the same command and script modes as quick buttons, aliases, and triggers.',
        helpId: 'toolbar-macros',
      },
      {
        title: 'Global Script',
        description:
          'Define shared JavaScript functions and constants available to all script-mode triggers and aliases. Open via the toolbar Scripts button (</>). Changes apply on next trigger/alias execution.',
        helpId: 'toolbar-scripts',
      },
      {
        title: 'Mobile Companion',
        description:
          "Enable in Settings > Mobile Companion to start a local web server. Open the displayed URL or scan the QR code (same WiFi network) to see MUD output with colors and send commands remotely. It adapts to the device: phones get a directional d-pad and Prev/Next history buttons, while laptops/desktops get a wider layout where the numpad sends commands using your customizable DartForge numpad bindings and the arrow keys cycle history. Your character status bar — health, concentration, aura, hunger, thirst, encumbrance, movement and alignment — mirrors the desktop client just above the command input, collapsing to icon-only chips on phones (tap one to reveal its label). A sub-bar shows the in-game clock and lets you resize the output text, and your custom quick buttons (with live toggle state) appear above the input. Collapsible Who and Counters panels mirror the online-players list and your improve counters. The word next to the status dot says Live, Reconnecting, Desktop offline, or Companion off, and the phone reconnects on its own when it wakes or regains WiFi. The sounds DartForge plays (chat chimes, trigger and script sounds, your own sound files) also play on the phone while the page is open: tap the page once to start them, and use the speaker in the sub-bar to turn them off or on for that device. The bell in the sub-bar turns on tell notifications, the clear button empties the output, the screen stays awake while connected, and the desktop toolbar shows a phone icon with a count while a phone is on. Add it to your home screen on iOS or Android to open it full screen. The QR code carries the numeric address, which works in every phone browser. A second link using your computer's name (something.local) is shown beside it for Chrome on Android and Safari on iPhone; it keeps working when your address changes, but Firefox cannot open it.",
      },
    ],
  },
  {
    key: 'hidden',
    title: 'Hidden Powers',
    iconName: 'sparkle',
    items: [
      {
        title: 'Search Settings',
        description:
          'Type in the search box at the top of Settings to jump straight to any option. Matching sections open automatically, Escape clears the search, and clicking a section header while searching takes you to that section.',
        interaction: 'click',
        helpId: 'toolbar-settings',
      },
      {
        title: 'Status Bar Menu',
        description:
          'Right-click any vital in the status bar for a menu to hide its lines from the output or shrink it to an icon, drag readouts to reorder them, and use the small gear at the end of the bar to show all hidden lines or compact everything at once.',
        interaction: 'right-click',
        helpId: 'status-bar-gear',
      },
      {
        title: 'Walk Anywhere on the Map',
        description:
          'Right-click any mapped hex in the Map panel to auto-walk there. Routes prefer easy ground (plains, farmland, woods) and steer around terrain with concentration hits (swamp, hills, mountains, wasteland) unless the detour would be far longer. Water and known blocked edges are avoided. Two moves are kept in flight at a time (as fast as spamming directions yourself) with every step verified against its survey. It stops automatically if something blocks you — or click the Walking button to cancel. Rest the cursor on a hex for a moment to see its terrain, landmarks, and visit history.',
        helpId: 'toolbar-map',
        interaction: 'right-click',
      },
      {
        title: 'Walk Through Towns Too',
        description:
          'In the town view, right-click any mapped room to auto-walk there — the route follows the exits you have actually used, climbs stairs across floors, and even takes special exits like "back". Doors on the route are handled automatically with the /door sequence (unlock with each key, open, step through, close and lock behind). Steps are verified room by room and the walk stops cleanly at anything unexpected, with the remaining route drawn as a dashed gold line (the hex map draws its walks the same way). The floor stepper (F0 ▲▼) browses other levels and snaps back to your floor when you take stairs — or double-click any stair room to follow its staircase: the view moves to the floor it leads to, centered on the room the stairs arrive in (for stairs you have not taken yet, on the nearest mapped room of that floor). Rest the cursor on a room to see its full name (labels are shortened to fit beside their neighbors), description, exits, and visit count. The gear menu also holds a room search (type a name, Enter jumps to the best match and rings it in cyan), a legend for the map glyphs, and town rename/delete.',
        helpId: 'toolbar-map',
        interaction: 'right-click',
      },
      {
        title: 'Landmark Icons on the Hex Map',
        description:
          'Hexes whose landmarks name a known kind of place get a matching icon instead of the generic landmark diamond — towns, houses, castles and fortresses, towers, lighthouses, caves and chasms, temples, ruins, graveyards, camps, farms, oases and islands, and boats/ferry landings. Shift+click any hex to pick an icon yourself (portal, mine, danger, treasure, favorite and flag are there too), remove one ("No icon"), or hand it back to auto-detection — an explicit choice is never overwritten.',
        helpId: 'toolbar-map',
        interaction: 'click',
      },
      {
        title: 'Edit the Town Map',
        description:
          'In the town view, click the four-arrow button beside the gear to edit the map. Drag a room to another square. To move several, drag a box around them on empty space, then drag any one of them (hold Ctrl to add to a selection, or Ctrl+click single rooms). While editing, drag with the right or middle mouse button to move the map. Arrow keys nudge the selection, Ctrl+Z undoes a move (each town keeps its own history while the app is open), and "Reset layout" throws your arrangement away and goes back to the automatic drawing (it asks first, and Ctrl+Z brings it back). Rooms that nothing on the map leads into, named like rooms it does reach, are outlined in red: almost always copies the mapper made when it lost track (the Copies button selects the ones on this floor). Drop a copy onto the room it copies to merge them, links and visits included; with several selected, the room you hold merges alone. If the map has reasons to think they are two rooms (they lead into each other, their exits differ, or the rooms around them do not line up), it says so before you confirm, and then merges only those two. Only rooms with different names never merge. Right-click a room to delete it (never the room you are in). Moving rooms only changes the drawing, never how the mapper finds its way; merges and deletes change the map itself and cannot be undone.',
        helpId: 'map-town-edit',
        interaction: 'drag',
      },
      {
        title: 'Room Icons on the Town Map',
        description:
          "Rooms whose names give them away get an icon by themselves: banks (coin), shops (bag), markets (stall), inns (mug), post offices (envelope), healers (red cross), smithies (anvil), stables (horseshoe), docks (anchor), pet shops (paw), OOC rooms (speech bubble), portals (purple ring) and more, each in its own color. Shift+click any room to choose from all of them, including ones that are only yours to set, like danger, favorite and flag; you can also clear an icon or return it to auto-detection. Hover the room to see the icon's meaning.",
        helpId: 'toolbar-map',
        interaction: 'click',
      },
      {
        title: 'Clear Wrong Map Marks',
        description:
          'Red edge ticks mark directions the map believes are blocked; blue edges mark rivers; dashed stone edges mark cliffs; an amber bar across a river edge marks a bridge (free crossing). If any is wrong on a hex, Ctrl+click (or Alt+click) it to clear all its marks — correct ones re-detect the next time you survey there. Blocked marks also heal themselves: successfully walking through a "blocked" edge removes the mark automatically.',
        helpId: 'toolbar-map',
        interaction: 'click',
      },
      {
        title: 'Quick Character Switch',
        description:
          'In Settings > Characters, click "Switch to [name]" to make your other character the active one. While connected it disconnects and logs straight back in as them; while offline it just repoints your per-character data (counters, timers, skills, notes, map, aliases) so you can review or edit it without connecting. A note appears if you are inside the usual 20-minute gap between characters, but the switch is never blocked.',
        interaction: 'click',
      },
      {
        title: 'Filter Status Readouts',
        description:
          'Click any status (hunger, thirst, aura, etc.) in the bottom bar to filter that status from the terminal output. A dashed border indicates a filtered status.',
        helpId: 'status-bar',
        interaction: 'click',
      },
      {
        title: 'Compact Status Readouts',
        description:
          'Right-click any status readout to toggle compact mode, saving horizontal space. The status bar also auto-compacts when it overflows.',
        helpId: 'status-bar',
        interaction: 'right-click',
      },
      {
        title: 'Reorder Status Readouts',
        description:
          'Drag and drop status readouts in the bottom bar to rearrange them in any order you prefer. Your custom order is saved automatically.',
        helpId: 'status-bar',
        interaction: 'drag',
      },
      {
        title: 'Reorder Counter Pills',
        description:
          'Drag and drop counter pills in the Counters panel to rearrange their display order.',
        helpId: 'toolbar-counters',
        interaction: 'drag',
      },
      {
        title: 'Hot & Cold Skill Highlights',
        description:
          'In the Counters panel, a skill row pulses amber when its per-period rate (the /period column) reaches the "hot" threshold and cyan when it falls to or below the "cold" threshold — so you can spot at a glance which skills are improving fastest and which have gone stale. Set both thresholds (in improves per period) in Settings > Counters; set either to 0 to turn that highlight off.',
        helpId: 'toolbar-counters',
      },
      {
        title: 'Sort the Skills List',
        description:
          'Click any column header in the Counters skills table — Skill, Imps, or the per-period rate — to sort by that field. Click the active column again to flip the direction (the arrow shows which way).',
        helpId: 'toolbar-counters',
        interaction: 'click',
      },
      {
        title: 'Chat Sound Alerts',
        description:
          'Right-click a chat filter pill (Say, Shout/Yell, OOC, Tell, SZ) to toggle sound alerts for that message type.',
        helpId: 'chat-filters',
        interaction: 'right-click',
      },
      {
        title: 'Mute Chat Senders',
        description:
          'Hover over a chat message to reveal the mute button. Click it to mute that sender. Manage muted senders in the "Muted" section.',
        interaction: 'hover',
      },
      {
        title: 'Language Tags',
        description:
          'Click the language tag on a chat message (northern, adachian, magic...) to stop that language pinging, or to keep it out of the chat window. The Langs section in Chat lists every language.',
        helpId: 'chat-languages',
        interaction: 'click',
      },
      {
        title: 'Identify Anonymous Tells',
        description:
          'When you receive a tell from an unknown sender, a "?" button appears. Click it to map their signature to a player name for future identification.',
        interaction: 'click',
      },
      // TODO: Re-enable when automapper is ready
      // {
      //   title: 'Auto-Walk on Map',
      //   description: 'Right-click any explored room on the map to automatically walk there. The client calculates the shortest path and sends direction commands.',
      //   helpId: 'map-canvas',
      //   interaction: 'right-click',
      // },
      {
        title: 'Stop a Timer',
        description:
          'Every chip next to the command input that can be stopped carries a small ×. Click it to stop that timer, refresher, or automation. Filled chips with a glowing dot are things you started; outlined chips are refreshers and timers on a clock. The +N button opens a menu for any timers that do not fit.',
        helpId: 'command-input',
        interaction: 'double-click',
      },
      {
        title: 'Terminal Context Menu',
        description:
          'Right-click the terminal for quick actions: copy, gag a line, add a line to triggers, save selected text to notes, search, show line times, and font size controls.',
        interaction: 'right-click',
      },
      {
        title: 'Cycle Game Clock',
        description:
          'Click the game clock in the bottom-right to cycle between different reckoning systems (Ferdarchian, Tirachian, etc.).',
        helpId: 'game-clock',
        interaction: 'click',
      },
      {
        title: 'Screenshot to Clipboard',
        description:
          'Click the camera icon in the toolbar (or press Ctrl+Shift+S) to capture the visible terminal as a styled PNG and copy it to your clipboard. Great for sharing moments on Discord.',
        helpId: 'toolbar-screenshot',
        interaction: 'click',
      },
      {
        title: 'Quick Button Context Menu',
        description:
          'Right-click any quick button to edit, delete, or enable/disable it. Drag and drop buttons to reorder them. Click the "+" button at the end of the row to add a new one.',
        interaction: 'right-click',
      },
      {
        title: 'Toggle Buttons',
        description:
          'Create buttons that switch between ON and OFF states. Click the "Toggle" badge in the button editor to enable toggle mode. Each state has its own label, color, and body. Toggle state is stored as a user variable (accessible via $variable_name in scripts and triggers).',
        interaction: 'click',
      },
    ],
  },
  {
    key: 'shortcuts',
    title: 'Keyboard Shortcuts',
    iconName: 'keyboard',
    items: [
      {
        title: 'Open a Panel',
        description:
          'Ctrl plus a digit opens (or closes) the Panels group in toolbar order: 1 Who, 2 Chat, 3 Counters, 4 Skills, 5 Notes, 6 Map, 7 Allocations, 8 Loadout, 9 Currency. The key is printed in the corner of each toolbar button. A pinned panel is already on screen, so its key does nothing.',
        kbd: ['Ctrl', '1-9'],
        helpId: 'toolbar-chat',
      },
      {
        title: 'Open a Tool',
        description:
          'Alt plus a letter opens the Tools and App panels: A Aliases, T Triggers, I Timers, V Variables, M Macros, C Scripts, L Logs, B Babel, P Appearance, S Settings, G Guide. Press it again to close.',
        kbd: ['Alt', 'A'],
        helpId: 'toolbar-aliases',
      },
      {
        title: 'Show Line Times',
        description:
          'Hold Alt+W and the time each line on the game screen arrived slides in from the left; let go and it slides away. It follows the 12-hour or 24-hour choice in the Chat panel. To keep the times showing, right-click the game screen and pick Show Line Times.',
        kbd: ['Alt', 'W'],
      },
      {
        title: 'Close the Open Panel',
        description:
          'Escape closes whichever slide-out is open, from anywhere, and puts the cursor back in the command input. With no panel open, Escape clears the input.',
        kbd: ['Esc'],
        helpId: 'command-input',
      },
      {
        title: 'Numpad Movement',
        description:
          'Use the numpad for instant directional movement without typing. Numpad 0 = Up, Numpad + = Back.',
        kbd: ['7', '8', '9', '4', '5', '6', '1', '2', '3'],
        helpId: 'command-input',
      },
      {
        title: 'Toggle Active Counter',
        description:
          'Toggle your active improve counter between running and paused states. Configurable in Settings → Numpad Mappings (default: Numpad *).',
      },
      {
        title: 'Cycle Movement Mode',
        description:
          'Cycle through movement modes: Normal → Leading → Rowing. Configurable in Settings → Numpad Mappings (default: Numpad /).',
      },
      {
        title: 'Tab Completion',
        description:
          'Press Tab to auto-complete from recent terminal output. Press Tab again to cycle through matches.',
        kbd: ['Tab'],
        helpId: 'command-input',
      },
      {
        title: 'Command History',
        description:
          'Navigate previous commands. If you type first, history filters to matching prefixes only. History belongs to the active character, so each one recalls only what it typed.',
        kbd: ['\u2191', '\u2193'],
        helpId: 'command-input',
      },
      {
        title: 'Multi-line Input',
        description: 'Enter multiple commands at once. Each line is sent separately.',
        kbd: ['Shift', 'Enter'],
      },
      {
        title: 'Clear Input',
        description: 'Clear the command input and reset history navigation.',
        kbd: ['Esc'],
      },
      {
        title: 'Copy from Terminal',
        description: 'Select text in the terminal, then copy it to clipboard.',
        kbd: ['Ctrl', 'C'],
      },
      {
        title: 'Terminal Search',
        description:
          'Search for text in the terminal output. Use Enter / Shift+Enter to jump between matches.',
        kbd: ['Ctrl', 'F'],
      },
      {
        title: 'Terminal Font Zoom',
        description:
          'Adjust the terminal font size on the fly. Ctrl and + to zoom in, Ctrl and - to zoom out, Ctrl and 0 to reset to default (14px).',
        kbd: ['Ctrl +', 'Ctrl -', 'Ctrl 0'],
      },
      {
        title: 'Screenshot to Clipboard',
        description:
          'Capture the visible terminal as a styled PNG with macOS-style window chrome and copy it to your clipboard. Perfect for sharing in Discord.',
        kbd: ['Ctrl', 'Shift', 'S'],
      },
      {
        title: 'Custom Macros',
        description:
          'Bind any key combo (Ctrl+1-0, Alt+1-0, F1-F12, etc.) to commands or scripts via the Macros panel. Macros fire from anywhere in the app.',
        helpId: 'toolbar-macros',
      },
      {
        title: 'Companion QR Code',
        description:
          'Show a quick dialog with the Mobile Companion QR code and URL. Press again to dismiss.',
        kbd: ['Ctrl', 'Q'],
      },
    ],
  },
  {
    key: 'commands',
    title: 'Built-in Commands',
    iconName: 'terminal',
    items: [
      {
        title: '/door',
        description:
          '"/door <dir>" passes through a (possibly locked) door in one go: unlocks trying each keyring slot (key, key 2, … — count configurable in Settings > Doors), opens, steps through (as "lead w", "row w" or "sneak w" when that movement mode is on), then closes and locks behind you. Accepts n/s/e/w/u/d, diagonals, in/out. The town map\'s auto-walk runs the same sequence automatically when a route crosses a known door — but leaves doors as it found them: a door already standing open is walked through and left open, not closed behind you.',
      },
      {
        title: '/convert',
        description:
          'Currency conversion. Use "/convert 3ri 5dn" or "/convert 1 gold sun". Supports all DartMUD currency systems with flexible parsing.',
      },
      {
        title: '/var',
        description:
          'Manage user variables. "/var name value" to set, "/var -g name value" for global, "/var -d name" to delete, "/var" to list all.',
      },
      {
        title: '/delay',
        description:
          'Pause between commands in aliases. "/delay 500" waits 500ms. Useful for timed sequences.',
      },
      {
        title: '/echo',
        description:
          'Print text to your terminal without sending to the MUD. Useful in alias and trigger bodies for local feedback.',
      },
      {
        title: '/spam',
        description:
          'Repeat a command N times. "/spam 10 kill rat" sends "kill rat" 10 times. Max 1000 repetitions.',
      },
      {
        title: '/block',
        description:
          'Manually activate action blocking. Commands typed while blocked are queued until /unblock or the action completes.',
      },
      {
        title: '/unblock',
        description:
          'Manually release action blocking and send all queued commands immediately. "/unblock clear" releases the block and throws the queued commands away without sending them.',
      },
      {
        title: '/movemode',
        description:
          'Cycle movement mode: Normal → Leading → Rowing. When active, direction commands are automatically prefixed (e.g. "e" becomes "lead e"). Also toggleable via Numpad /.',
      },
      {
        title: '/apt',
        description:
          'Look up aptitude for a spell or skill. Accepts abbreviations — "/apt lg" expands to "show aptitude:lirrin\'s_glow". Echoes the resolved name so you know what was looked up.',
      },
      {
        title: '/skill',
        description:
          'Show skill details. Accepts abbreviations — "/skill mt" expands to "show skills magic theory". Pass a full name if no abbreviation is set.',
      },
      {
        title: '/autoinscribe',
        description:
          'Automated inscription practice loop. "/autoinscribe <spell> @<power>" starts the cycle — checks concentration, inscribes, invokes, and repeats. "/autoinscribe power @<n>" adjusts power mid-loop. "/autoinscribe off" stops. "/autoinscribe status" shows current state. A blue badge appears while active.',
      },
      {
        title: '/autocast',
        description:
          'Automated spell practice loop with power auto-adjustment and weight mode. "/autocast <spell> @<power> [args]" starts the cycle. Casts are judged in batches of 4: 3 or 4 successes make it harder (power down), 2 holds, 0 or 1 make it easier (power up). "/autocast adjust batch <casts> <harder> <easier>" changes the rule, e.g. "/autocast adjust batch 6 5 2" judges every 6 casts, 5+ successes = harder, 2 or fewer = easier. "/autocast adjust batch 1 1 0" goes back to adjusting after every cast. When power hits the floor (50) and a weight item is configured, enters weight mode: takes weight from a container to make it harder, puts it back to make it easier. "/autocast adjust power @<n>" sets power directly (and restarts the current batch). "/autocast adjust power <up> <down>" sets power adjustment steps. "/autocast adjust weight <n>" force-sets carried weight. "/autocast adjust weight <up> <down>" sets weight take/put steps. "/autocast set item <item>" sets the weight item (default: tallow). "/autocast set container <name>" sets the container (default: bin). "/autocast clear container" removes the container (use ground). "/autocast off" stops (returns all weight). "/autocast status" shows current state. If something else is in progress when your concentration is ready, such as a spell a trigger cast, autocast waits for it to finish before casting again, so it never breaks it (needs Action Blocking on). The power steps, weight item, container, weight steps, and batch rule are remembered per character and carry over to the next /autocast and the next session. Green badge when active; amber badge in weight mode.',
      },
      {
        title: '/autoconc',
        description:
          'Auto-execute any command(s) on full concentration (BEBT). "/autoconc <action>" saves the action (does not start). "/autoconc on" starts with the saved action — fires once on BEBT, then waits for conc to drop and recover before firing again. The action supports aliases, /spam, /delay, /echo, /var, and the command separator for multi-command chains. "/autoconc off" stops. "/autoconc status" shows current state. The action persists across sessions. A purple badge appears while active.',
      },
      {
        title: '/autostudy',
        description:
          'Study a spellbook over and over. "/autostudy <spell>" sends "study <spell>", then studies again each time you finish. Hold the book first. Add a number of seconds to wait between studies: "/autostudy lg 5" waits 5 seconds after each one. "/autostudy delay <seconds>" changes the wait while it runs (0 for none). It stops on its own when the book vanishes (a teacher\'s book does once it has taught you the spell) or falls apart, when the book is too simple to teach you anything (after that study finishes), when a study is interrupted, or when no study starts at all. "/autostudy off" stops (the study under way still finishes). "/autostudy status" shows how many studies so far and the wait. If something else is in progress when a study ends, such as a spell a trigger cast, the next study waits for it (needs Action Blocking on). A green badge counts studies while active; click its stop button to stop.',
      },
      {
        title: '/announce',
        description:
          'Auto-broadcast skill improvements via OOC. "/announce on" sends "skillname+", "/announce brief" sends just "+", "/announce verbose" sends "skillname+ (count)". "/announce pet on|brief|verbose" controls pet announcements separately. "/announce off" disables. An orange badge shows when active.',
      },
      {
        title: '/powercast',
        description:
          'Powercast lirrin\'s glow at your spell casting level. "/powercast" casts at (spell_casting_count * 100). "/powercast -5" subtracts 5 from your count before multiplying. Flows through the normal command pipeline (action blocking, aliases, etc.).',
      },
      {
        title: '/autopowercast',
        description:
          'Charge a focus, then spend it on a powercast, over and over. It channels into your focus item a set number of times with a pause between each, then waits for your concentration to come back and discharges the item. Once the game says power came out, it sets your mind to isolated, runs /powercast, opens your mind again and waits for your concentration to come back before the next round of channels. Each wait starts with a 5 second pause, because the game reports what a cast or channel cost a moment after it ends. "/autopowercast set item <item>" picks the focus. "/autopowercast set container <name>" lets the focus live in a pack: channelling works fine while it is in there, and it is only taken out for the discharge and put straight back ("off" switches that back off). "/autopowercast set channels <n>" is how many channels to store before casting. "/autopowercast set power <n>" is the power per channel. "/autopowercast set delay <sec>" is the pause between channels. "/autopowercast set modifier <n>" is the adjustment handed to /powercast (e.g. -5). "/autopowercast set aura <level>" names the aura you have when you are topped up (e.g. "intense violet"); before each round of channels it waits for that as well as your concentration, since channelling is what draws on your aura ("off" switches that back off). It reads both from the same trackers behind the status bar pills, so nothing extra is sent to the game. "/autopowercast on" starts, "/autopowercast off" stops, "/autopowercast status" shows progress. Only channels the MUD confirms are counted. If your aura runs out partway through a round, it keeps what is stored, waits for some aura to come back and carries on. A channel that stores nothing is tried again, but eight in a row stop the loop, and so does a channel or discharge the game never answers. A powercast that comes back failed, or a focus that turns out to be empty when discharged, does not stop the loop: it recovers and channels a fresh round, but three failures in a row do stop it. Settings are remembered per character. A pink badge shows the channel count while active.',
      },
      {
        title: '/autorefresh',
        description:
          'Cast refresh_other on up to 4 people every time you reach full concentration. The casts go out one at a time, each waiting for the one before it to finish, so they never interrupt each other. Anyone who is not around is skipped. "/autorefresh add <name> [@power]" adds a target (the optional power is just for that person). "/autorefresh remove <name>" and "/autorefresh clear" edit the list. "/autorefresh power @<n>" sets the power for everyone without their own. "/autorefresh on" starts, "/autorefresh off" stops, "/autorefresh status" shows the list. The list and power are remembered per character. A cyan badge appears while active.',
      },
      {
        title: '/counter',
        description:
          'Manage improve counters from the command line. "/counter list" shows all counters with status, imps, and elapsed time. "/counter status" shows a quick one-liner for the active counter. "/counter info" shows detailed stats including rates and skills. "/counter start|toggle|pause|stop|clear" controls the active counter. "/counter toggle" smart-toggles between start and pause. "/counter switch <name>" switches the active counter by name (partial match).',
      },
      {
        title: '/levels',
        description:
          'Display a reference table of all DartMUD skill levels with their improve count ranges. Shows a two-column table from "unskilled" through "mythic".',
      },
      {
        title: '/gmcp',
        description:
          'See the hidden game data DartMUD sends next to the text (called GMCP). DartForge asks for it on every connection and writes every message to the session log. "/gmcp on" shows each message on screen as it arrives, "/gmcp off" stops that. "/gmcp" on its own lists everything received so far, and "/gmcp <name>" shows the newest message of one kind, for example "/gmcp room". It also says whether the connection has GMCP switched on. "/gmcp send <message>" sends the game a GMCP message of your own, for example "/gmcp send Core.Ping", to see what it answers.',
      },
      {
        title: '/alloc',
        description:
          'Set combat allocations from the command line and keep the Allocations panel in step. "/alloc ll d 78 s 95 a 100" sets daring, speed and aim on the lower left hand: name a limb in full or by its initials (ll, ur, llh, or l and r for a two-handed body), then any of b d s a p c with a number. "+1" or "-2" moves a slot from where it is. Slots you leave out keep their numbers, and anything over a limb\'s 300 points is refused before it reaches the game. The change goes to the game, the Live view and the active profile (the one you last applied), so the profile always holds what is set. "/alloc" on its own lists each limb and says whether the active profile matches. "/alloc apply <profile>" applies a saved profile and makes it the active one. "/alloc save" copies what is set now into the active profile ("/alloc save <profile>" for another one). Plain "set combat allocation" commands still only change the Live view.',
      },
    ],
  },
  {
    key: 'aliases',
    title: 'Aliases & Triggers',
    iconName: 'alias',
    items: [
      {
        title: 'Aliases',
        description:
          'Create shortcuts for commands. Open the Aliases panel to add, edit, or delete. Supports Exact, Prefix, and Regex match modes. Character-scoped or Global.',
        helpId: 'toolbar-aliases',
      },
      {
        title: 'Alias Variables',
        description:
          '$1-$9 for positional args, $* for all args, $- for all except last, $! for last arg, $me for character name, $Me for capitalized name, $varName for user variables.',
      },
      {
        title: 'Opposite Directions',
        description:
          'Use $opposite1-$9 to get the reverse direction of an argument. Great for "go and come back" aliases.',
      },
      {
        title: 'Speedwalk',
        description:
          'Type "3n2e" to walk north 3 times then east 2 times. Enable/disable via the "SW" toggle in the Aliases panel.',
      },
      {
        title: 'Triggers',
        description:
          'Auto-react to MUD output. Match patterns with Substring, Exact, or Regex. Supports gag (hide line), highlight (color line), cooldown, and sound selection (pick any sound from the library). Multi-line mode buffers lines between a start pattern and an end pattern (regex), then fires with the joined text — ideal for tells and messages that wrap across multiple lines. A multi-line trigger with gag on hides every line from the start pattern through the end pattern.',
        helpId: 'toolbar-triggers',
      },
      {
        title: 'Temporary Aliases, Triggers & Timers',
        description:
          'Tick "Temporary" in the alias, trigger or timer editor for something you only need tonight. It works like any other until you close DartForge, but it is never saved, so it is gone the next time DartForge opens. Reloading the window, or switching characters for a character-only one, also clears it. Temporary entries show a dashed TEMP tag in their lists. Untick the box to keep one for good.',
      },
      {
        title: 'Gag Groups',
        description:
          'Built-in pattern sets that suppress noisy MUD output. Toggle groups on/off in the Triggers panel: Pets, Creatures, Citizens, Trainers, Sparring, Channels, and Quests.',
      },
      {
        title: 'NPC Gag',
        description:
          'Gag all speech (say/ask/exclaim) and emotes (blinks, bows, grins, etc.) from specific NPCs. Add NPC names in the Triggers panel under Gag Groups. Gagged output is suppressed from both the terminal and chat panel, including multi-line messages.',
      },
      {
        title: 'Anti-Spam',
        description:
          'Collapses consecutive identical lines into a single line with a dim repeat count (e.g. "x5"). By default the collapse only kicks in at the 4th identical line — a few repeats are usually legitimate — and the threshold is configurable. Enable and set it in Settings > Output.',
      },
      {
        title: 'Command Chaining',
        description:
          'Chain commands with the configured separator (default ";;"), e.g. "kill rat;;loot corpse". Change it in Settings > Output. Prefix with \\ to use the separator literally.',
      },
      {
        title: 'Script Mode',
        description:
          'Triggers and aliases can use JavaScript instead of text expansion. Toggle "Script" in the editor to write JS bodies with: send(), echo(), delay(), setVar(), getVar(), spam(), lastUserInputTime(), getSkill/Count/Level/Tier/Next/Group(), readFile(path), writeFile(path, content), playSound(indexOrName) — e.g. playSound(1) or playSound("deathAlert"), enableTimer(name), disableTimer(name), enableTrigger(name), disableTrigger(name), enableAlias(name), disableAlias(name), enableTriggerGroup(group), disableTriggerGroup(group), enableAliasGroup(group), disableAliasGroup(group), enableTimerGroup(group), disableTimerGroup(group), getGameTime(), getCounter(name), getMovementMode(), setMovementMode(mode), and capture variables ($0-$9, $line, $me). Define shared functions in the Global Script panel. Hover over any script editor to reveal an expand button that opens a large popout modal for comfortable editing. Errors appear in red in the terminal.',
      },
      {
        title: 'Skill Functions (Text Mode)',
        description:
          'Access skill data in text-mode alias/trigger bodies: $skillCount(name) for improve count, $skillLevel(name) for tier name (e.g. "a master"), $skillTier(name) for tier number (1-29), $skillNext(name) for improves until next tier, $skillGroup(name) for category (combat, magic, etc.). Works with captures — $skillCount($1) resolves $1 first, then looks up the skill.',
      },
      {
        title: 'Skill Functions (Script Mode)',
        description:
          'Access skill data in script-mode bodies: getSkill("parry") returns { level, count, tier, next, group }. Individual accessors: getSkillCount("parry") → number, getSkillLevel("parry") → tier name, getSkillTier("parry") → tier number, getSkillNext("parry") → improves to next tier, getSkillGroup("parry") → category.',
      },
    ],
  },
  {
    key: 'chat',
    title: 'Chat & Social',
    iconName: 'chat',
    items: [
      {
        title: 'Chat Filters',
        description:
          'Click filter pills to show/hide message types. The "All" pill toggles everything. Active filters are color-coded.',
        helpId: 'chat-filters',
        interaction: 'click',
      },
      {
        title: 'Sound Alerts',
        description:
          'Right-click a filter pill to toggle sound alerts for that channel. A small dot appears when alerts are active.',
        helpId: 'chat-filters',
        interaction: 'right-click',
      },
      {
        title: 'Languages',
        description:
          'The "Langs" section in Chat sets which languages ping and which are kept out of chat. Turn off "Every language pings" and only common and magic play a sound; light the speaker on any other language you want to hear, or type one in. Your list is kept while every language pings, ready for when you switch back. Languages appear in the list once someone speaks them; hover a typed-in one to delete it. A hidden language is not saved to chat at all, which keeps language practice from filling the window. Speech with no language (Creators, and also animals and NPCs) shows as Say and is not affected; mute a noisy animal by name.',
        helpId: 'chat-languages',
        interaction: 'click',
      },
      {
        title: 'Signature Mapping',
        description:
          'DartMUD anonymizes some senders. The "Sigs" section in Chat maps message signatures to known player names, so future messages show the real name.',
      },
      {
        title: 'Search Messages',
        description:
          'Click the magnifying glass icon in the chat toolbar to search through message history. Matches sender names and message text. Press Escape to close.',
        interaction: 'click',
      },
      {
        title: 'Taskbar Alerts',
        description:
          'Enable per-channel taskbar alerts in Settings > Notifications. When a message arrives while the window is unfocused, the taskbar icon flashes to get your attention. The flash clears when you switch back to DartForge.',
      },
    ],
  },
  {
    key: 'tracking',
    title: 'Tracking & Data',
    iconName: 'data',
    items: [
      {
        title: 'Skill Auto-Tracking',
        description:
          'Skills are tracked automatically as you improve them. View your full skill database in the Skills panel, organized by category with tier progress.',
        helpId: 'toolbar-skills',
      },
      {
        title: 'Improve Counters',
        description:
          'Create named counters to track improve rates over time. Shows per-minute, per-period, and per-hour rates. Use Numpad * to quick-toggle. Drag counter pills to reorder them. Archive old counters to keep their stats for later review. Each character has its own counters, and the panel header shows which character you are looking at.',
        helpId: 'toolbar-counters',
      },
      {
        title: 'Hot & Cold Skills',
        description:
          'Skills improving quickly glow amber, slow ones glow icy blue. Configure the rate thresholds in Settings > Counters.',
      },
      {
        title: 'Alignment Tracking',
        description:
          'Automatically polls your alignment at a configurable interval, without showing the reply in the terminal. Displays alignment and conviction in the status bar. Also prevents idle disconnect. Enable in Settings > Alignment Tracking.',
      },
      {
        title: 'Allocation Tracking',
        description:
          'Combat and magic allocations auto-parse from "show combat allocation:all" and "show magic allocation" output. Each limb has a row of −/value/+ steppers — click a value to type it exactly, or step with −/+ (Shift = ×5), then Apply per-limb or all at once from the sticky bottom bar.',
        helpId: 'toolbar-alloc',
      },
      {
        title: 'Session Logging',
        description:
          'Enable in Settings. Logs all terminal output and commands to timestamped files, with ANSI codes stripped for readability.',
      },
      {
        title: 'Who List',
        description:
          'Shows online players with guild tags, soul-state dots (vibrant, engaged, distant, receptive, dim), and ANSI name colors. Auto-refreshes in the background (configurable interval in Settings > Timers). Click the refresh button for a manual update. Players using who titles (names that don\'t match the standard "Name the race" format) can be mapped to suspected or confirmed player names — hover over a title and click "?" to add a mapping. Pin the panel to keep it visible.',
        helpId: 'toolbar-who',
      },
      {
        title: 'Action Blocking',
        description:
          'Prevents interrupting channeled actions (cast, study, hunt, gather, search, etc.) by queueing commands until the action completes. An amber BLOCKED badge appears next to the input showing queue count. The automatic who, equipment and alignment checks are never queued: they wait for the action to end, then run once without showing their output. Enable in Settings.',
        helpId: 'command-input',
      },
      {
        title: 'Anti-Idle',
        description:
          'Automatically sends a command (default "hp") at intervals to prevent idle disconnect. Configure command and interval in Settings. Countdown shown in the input area.',
        helpId: 'command-input',
      },
      {
        title: 'User Variables',
        description:
          'Store values for use in aliases and triggers via $varName syntax. Manage in the Variables panel or with the /var command.',
        helpId: 'toolbar-variables',
      },
    ],
  },
];

export const QUICK_TOUR_STEPS: SpotlightStep[] = [
  {
    helpId: 'toolbar-help',
    tooltip:
      'This is your Guide. Click it anytime to learn about features, keyboard shortcuts, and hidden interactions.',
  },
  {
    helpId: 'toolbar-chat',
    tooltip:
      'These are your panel buttons. Click to open, or pin them to either side of the screen for a persistent view. Up to 3 panels per side (in Portrait Mode, 6 in all, at most 3 on top).',
  },
  {
    helpId: 'status-bar',
    tooltip:
      'Your status bar shows health, hunger, thirst, and more. Click to filter, right-click to toggle compact mode.',
    position: 'above',
  },
  {
    helpId: 'game-clock',
    tooltip: 'The game clock shows DartMUD time. Click to cycle between reckoning systems.',
    position: 'above',
  },
  {
    helpId: 'command-input',
    tooltip:
      'Type commands here. Use arrow keys for history, Tab for auto-complete, and numpad for movement. Shift+Enter for multi-line.',
    position: 'above',
  },
];
