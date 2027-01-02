import type { SpotlightStep } from '../contexts/SpotlightContext';

export type InteractionType = 'click' | 'double-click' | 'right-click' | 'hover' | 'drag';

export interface HelpItem {
  title: string;
  /** Other words somebody may ask for it with */
  also?: string;
  description: string;
  helpId?: string;
  kbd?: string[];
  interaction?: InteractionType;
}

export interface HelpCategory {
  key: string;
  title: string;
  about: string;
  items: HelpItem[];
}

export const HELP_CATEGORIES: HelpCategory[] = [
  {
    key: 'getting-started',
    title: 'Getting started',
    about: 'the first ten minutes',
    items: [
      {
        title: 'Connection',
        description:
          'DartForge is built exclusively for DartMUD. Press Enter or click "Offline" at the left of the top bar to connect. Once you are in, your character\'s name is there with a green dot; click it to see the connection or to disconnect. The connection is encrypted, so your password is not sent in the clear. DartMUD sometimes holds every login back for about 30 seconds while it says it is starting up. The bottom bar then counts the seconds, and the login goes ahead by itself, so stay connected: reconnecting starts the wait over. When the connection is lost, Enter connects again, and what you were typing is back on the line once you are in.',
        helpId: 'toolbar-power',
      },
      {
        title: 'Word wrap',
        description:
          'Long lines that the game does not break itself (the welcome text, long messages, chat) run to the edge of the game screen and get cut mid-word there. Settings > Look > Break lines at breaks them between words at a set width instead, from 60 to 200 characters, which also keeps the text in a readable column on a wide screen. Off by default. The session log and the phone app get the lines unbroken.',
      },
      {
        title: 'Terminal font zoom',
        description:
          'Adjust the terminal font size on the fly. Ctrl and + to zoom in, Ctrl and - to zoom out, Ctrl and 0 to reset.',
        kbd: ['Ctrl +', 'Ctrl -', 'Ctrl 0'],
      },
      {
        title: 'Password detection',
        description:
          'When DartMUD asks for your password, the input field automatically switches to masked mode, your keystrokes are hidden.',
      },
      {
        title: 'Sending commands',
        description:
          'Type in the command input and press Enter. Use Shift+Enter for multi-line input. Press Escape to clear the input.',
        helpId: 'command-input',
      },
      {
        title: 'Auto-login',
        description:
          'DartForge can log you in by itself: put your name and password in Settings > Characters, for up to two characters, and turn on "Sign in by itself".',
      },
    ],
  },
  {
    key: 'panels',
    title: 'Panels',
    about: 'what each one does',
    items: [
      {
        title: 'Opening panels',
        description:
          'Click any panel button in the toolbar to open it as a slide-out overlay on the right side. Click again, or press Escape, to close. The panels about the game are on the bar at the top, and a dot marks the ones you have pinned: a click on one of those shows you where it is, and opens it if it is folded. Aliases, triggers, timers, macros, variables and the shared script are in the Automation menu, and settings, look, session logs, screenshot and this guide in the DartForge menu; the menus show the key for each. If the window is too narrow for the names, the bar shows icons only, except with a monitor on its side, where it keeps the names and takes a second line.',
        helpId: 'toolbar-chat',
      },
      {
        title: 'Pinning panels',
        description:
          'Ten panels (Social, Chat, Counters, Skills, Notes, Map, Allocations, Body, Currency, Babel) can be pinned to the left or right side. Click the pin icon in the panel header, then choose "Pin Left" or "Pin Right". Up to 5 panels per side. With a monitor on its side the choices are "Pin Top", for up to 3, and "Pin Right", for up to 7. To make room, click the icon in front of a pinned panel\'s title: it folds down to its title line, and another click anywhere on that line opens it.',
      },
      {
        title: 'Reorder and swap',
        description:
          "Click the three dots at the right end of a pinned panel's title to move it up or down, send it to the other side, fold it to its name, or unpin it. A click on the icon at the left end folds it too: folded panels share a line at the bottom of their side, and a click on a name there opens that panel again. If the other side is full, the menu lists its panels: pick one to swap places with.",
      },
      {
        title: 'Portrait screens',
        description:
          'For a monitor turned on its side, turn on Settings > Look > Monitor on its side. The left side panels move to a full-width row above the game screen, sitting side by side, and the right side becomes a tall column beside the game screen, under that row. The top row holds 3 panels and the right column 7. The pin menu says "Pin Top" and "Pin Right", and the menu under the three dots moves panels left, right, or up to match. Drag the handle under the top row to set its height; it is kept separately from the side widths. The toolbar keeps its button names and wraps onto more rows. Turn it off again and the top row goes back to the left side. If the right column had more than 5 panels, the extras move to the left side.',
      },
      {
        title: 'Resize pinned regions',
        description:
          'Drag the thin handle between pinned panels and the terminal to resize. Widths are saved automatically.',
        interaction: 'drag',
      },
      {
        title: 'Auto-collapsing panels',
        description:
          'When the window is too small to fit pinned panels and the terminal, panels automatically collapse into a narrow icon strip. Click an icon to open that panel as an overlay. Your pinned layout is preserved, panels restore to full size when the window grows.',
      },
      {
        title: 'Panel font size',
        description:
          'The panels share one text size, in Settings > Look. Chat, Social and Allocations can have a size of their own, in their gear menu, with a button to go back to the shared one.',
      },
      {
        title: 'Session logs',
        description:
          'Every session you played, by day, with how long it took and who you played. What you typed is amber, improves are green and tells purple. The strip at the right has a mark for each improve and tell: click one to go there. The search looks through all of them at once; click a line it found to see it in its log, and F3 goes to the next one. "What I typed", "Chat" and "Improves" show and search only those lines. "Copy all" copies what is shown, and the trash can beside a session deletes it. Settings > Session logs turns the writing on or off.',
        helpId: 'toolbar-logs',
      },
      {
        title: 'Chat panel',
        description:
          'Everything said around you, with each speaker in a color of their own and what is said to you standing out. The row of filters shows one kind of chat (Say, Tell, OOC, Shout, SZ) or only what is said to you. A dotted line under a kind means its sound is off. The gear holds the rest: your own lines, order, sounds, muted people, signatures, languages and text size. "Sent" lists the chat commands you sent. Staff announcements show under OOC. Each character keeps its own chat; filters, sounds and muted people are shared.',
        helpId: 'toolbar-chat',
      },
      {
        title: 'Counters panel',
        description:
          'Track improve rates with named counters. The names on the title line switch between them; those that do not fit are behind the "+3". Under them are the improves so far and the rates per period and per hour: click a rate to show it for each skill. The bars are the last periods, the bright one is running now (the mouse wheel over them, or the arrow that shows, goes back to earlier ones; with Shift the wheel takes bigger steps), and "Now" is what each skill gained in it. Point at a skill in the list and the bars show its part of each period; click its name to keep them on it, and again to let go. Point at a bar to read which skills it holds. A small arrow beside the rate of a skill means that it improves faster (green) or slower (blue) in the last half hour of training it than earlier in this counter; point at it for the numbers. Improves come by luck, so it only shows when the change is hard to put down to that, after an hour of training at the least. The gear has everything else: a note in the game window at the end of each period (on or off per counter), the period length, new, rename, stop, archive, delete and your old counters. Counters belong to the active character, so each one keeps its own set. A running counter pauses itself when you disconnect and picks back up when you log in again, so time spent offline is never counted; one you paused by hand stays paused.',
        helpId: 'toolbar-counters',
      },
      {
        title: 'Counter charts',
        also: 'large big window fullscreen popout graph graphs statistics stats analytics all bars best hour stretch pace timeline',
        description:
          'The two arrows beside the gear of the Counters panel open a large window with all bars of a counter at once, each skill in its own color, and a row for each skill under them, so you see what you trained together and when. Time without improves is left out until you click "Show quiet time". "An hour" is how fast a skill improves while you train it. Point at a bar to read what it holds. Drag over a part of the chart, or click one of your best stretches, to look at that part alone: "Usual" then tells how fast the same skills go in the whole counter. "Show growth" draws each skill as a line that climbs. Point at a skill to see only it, click it to stay with it. Below are your best stretches of training, how your pace holds hour by hour, and what stands out. Esc closes the window.',
        helpId: 'toolbar-counters',
      },
      {
        title: 'Compare allocations',
        also: 'setup setups profile profiles which better help helped faster change changed combat magic points limb train',
        description:
          'Which of your allocation setups trains a skill the fastest? Open the counter charts (the two arrows on the Counters panel) and click "Compare allocations". Each setup is a column with its points drawn limb by limb, and each skill shows how many improves an hour it brought. Green is clearly better than your other setups, so it is hardly luck. The letters under the chart say when you used which. DartForge follows your allocations by itself, however you set them, and counts small steps, like taking a point away as you improve, as the same setup. It needs two setups with half an hour of training each.',
        helpId: 'toolbar-counters',
      },
      {
        title: 'Skills panel',
        description:
          'Your skills with their rank, their improves and how many more to the next rank; the bar under a row is how far through the rank you are. Combat, Magic (with your spells) and Craft are in the title, and "More" has the rest: what improved lately, all skills, movement, thief, languages and pets. Click a column heading to sort, and a group heading to fold it. "Powercasts" in the same menu is the powercast journal. The magnifying glass finds any skill by name or short form ("2hs", "lg"). Click a skill to see when it last improved, correct its count or delete it. At login the game sends its own list of your skills: ones the panel is missing are added at the start of their rank, and a count that does not fit its rank is moved to the nearest one that does. The game also names your rank at every improve; if your count does not fit it, the count is corrected and a yellow line in the game window tells you.',
        helpId: 'toolbar-skills',
      },
      {
        title: 'Powercast journal',
        also: 'new body reset power cast pcast modifier success rate best improve spell casting percent',
        description:
          'Which modifier works best for your powercasts. Open the Skills panel and pick "Powercasts" under "More". Every powercast is counted by itself, whether you typed it, used /powercast or let /autopowercast do it. For each modifier you see the casts, the successes and the percent, with the best one in green. A cast is a success when your spell casting improves. The best one needs at least 10 casts, and a line below says when it can still be luck. What works can change over time, so you can look at the last 30 days, 7 days or today alone. Click a modifier to list only its casts; point at a cast to delete it. Not sure of your spell casting count, after being taught say? The pause sign at the top (or "/powercast pause") leaves your casts out until you click it again. Got a new body? Your best modifier moves with it: the round arrow beside the pause sign (or "/powercast reset") starts the journal over. The older casts are only put away, and "Bring back" at the end of the list returns them.',
        helpId: 'toolbar-skills',
      },
      {
        title: 'Powercast charts',
        also: 'large big window fullscreen graph statistics stats analytics luck modifier chance odds dry run',
        description:
          'The two arrows at the top of the powercast journal open a large window. Each modifier is a row: the dot is the success you got, and the line shows where its real chance may lie, so a short line far to the right is a modifier to trust. Beside it is every cast you made, the successes in green. Below you see how likely each modifier is the best one, how many casts your successes took beside what luck alone would give, how your spell casting climbed, and what stands out. After a reset you can also look at the casts from before it.',
        helpId: 'toolbar-skills',
      },
      {
        title: 'Notes panel',
        description:
          'Notes for each character. Their names are the title: click one to show it, drag to move it, and + adds one. Click the text to edit it; it saves by itself, and Escape or a click elsewhere ends it. A line that starts with [ ] gets a box you can tick (Enter starts the next one), and a line that ends with a colon or starts with # is a heading. Right-click a name to rename or delete the note, or to show it for every character.',
        helpId: 'toolbar-notes',
      },
      {
        title: 'Map panel',
        description:
          'Auto-maps the hex wilderness as you explore. Every survey paints all visible hexes with their terrain, so the map fills in around your path. Landmarks (towns, caves, towers) are marked with a gold diamond. A hex with a gold rim is a place whose rooms are mapped: click it to open that town map ("Back to you" in the corner brings you back), and bigger ones show their name. Woods, mountains, water and the other terrains each have their own drawing. The top left corner says where you are: the place or terrain, and how far the nearest town is. If you teleport somewhere unrecognizable the map shows LOST until you reach distinctive terrain again. Step into a town or building and, once the town mapper has read the room you are in, the panel switches to a room map by itself: rooms you walk through are laid out on a grid, one floor at a time, with stair glyphs (▲▼), amber door ticks, and dashed purple lines for special exits like "back" or boats. Each town is remembered by the hexes you enter it from, so the map picks you right back up next visit, and stepping through a portal switches to the destination\'s own town map instead of tangling the two together. World and Town in the title show either map, and clicking the name of the town on the map lists all your towns. While you look at something other than where you are, the target button in the bottom right corner says "Back to you": click it to return, and the map follows you again. Otherwise it centers the map on you. The floor stepper and full screen are in the same corner, and a walk in progress shows where it goes, with an × to stop it, in the bottom left. The magnifying glass finds a room or place in any town. The gear menu holds the editor for town maps, the view options (room name labels in a town, terrain drawings on the world map, fog of war (dim hexes seen but never entered, off by default)), renaming a town, the map delete actions and a key to the signs on the map.',
        helpId: 'toolbar-map',
      },
      {
        title: 'Allocations panel',
        description:
          'Shows how the points of every limb are set, as one bar with the names and numbers on it. "Live" is what is set in the game right now. Point at a number on a bar and turn the mouse wheel to change it by 1 (hold Shift for 5). "Show 0s" in the title shows the slots at 0 too, as small letters at their place on the bar, so the wheel can give them points as well. Or click a limb to see all its numbers: −/+ step by 1 (hold Shift for 5), or click a number to type it ("+5" adds), Tab for the next, and Enter twice to set the limb. Change the numbers in any order: a limb with more points than it has says "5 too many" and is not set until it fits. "Clear" puts every slot at 0, "Undo" brings the old numbers back, and "All limbs" makes a change on every limb at once. Changes show as "137 → 139" and go to the game when you press "Set + save" ("Set + save limb" for just one), which also saves them in the profile they started from. The arrow in the title takes the last change back, in the profile too. Your saved profiles are in the list next to Live, and "Set all" in it switches to one right away. Click a name to look at it first: what you change there is saved as you go. "To Live" takes its numbers over as changes, not set yet. A check mark means your limbs match the profile right now; "Kill, changed" means they did, and Save stores the new numbers in it. The gear saves what you have as a new profile or over an old one, and sets the text size. Combat and Magic in the title switch between the two.',
        helpId: 'toolbar-alloc',
      },
      {
        title: 'Body panel',
        description:
          'Your body in four tabs. Body draws it, whatever your race or form, with your left hand on the left. A part turns yellow, orange or red as it gets hurt, with the words of the game beside it; stripes mean it is disabled, a dotted outline that it is destroyed. A part that is hit lights up with the word for the hit, and a number counts how often it was hit since the last quiet minute. Your hands show what they hold. In a fight, the bar at the bottom is the one you fight and how much is left of them; with several, click it to see them all. Hover over a part for its health, what it holds and what you wear there. List has every part in words, with its health in the color the game gives it, and what your hands hold (✦ marks a summoned item, which is gone when dismissed). Worn has your armor and clothes, in the colors the game gives them. The game reports your health by itself. What you hold is checked silently whenever your hands change, at login and every few minutes (Settings > By itself). What you wear follows what you put on and take off; the button beside the tabs looks you over again ("view me"). Stats has all your stats in the words of the game. Press "This is my usual" once while no spell is on you: from then on, a stat above your usual is green with an arrow up, and one below it is amber with an arrow down. Hover over a stat for what it is good for and what it usually is. Your stats are checked silently at login, every few minutes, and right after a strength spell begins or ends (Settings > By itself); typing "show stats" yourself updates them too. When a part is hurt or stops working, the status bar warns you too. Pin it to keep it in view.',
        helpId: 'toolbar-body',
      },
      {
        title: 'Currency panel',
        description:
          'Two tabs. Convert: type any coins, like "3 rials 5 dinars", "3ri 5dn" or "1 gold sun 2 gr", and see what they are worth in all four currencies; with nothing typed it lists what each coin is worth. Bank: what the tellers last said you have in each bank, when they said it, and what it is worth together. It fills itself in when you ask a teller for your balance ("say balance, teller"), for each character apart. If a teller says you have nothing where you had money, the last balance stays, with a note.',
        helpId: 'toolbar-currency',
      },
      {
        title: 'Babel language trainer',
        description:
          'Says a line in a language every 30 seconds, so you improve in it. Stand by someone who answers in that language: hearing an answer is what teaches you. The Learn tab has the languages you are not fluent in yet; click one to start. While it runs you see how often you improved and who answers, or that nobody has for a while. It stops when you are fluent (100), and when you log in as someone else, and it never starts by itself. The Lines tab holds what it says: any line at random, or only one, which helps when somebody always answers the same words. How often it speaks, and loading lines from a text file, are in the gear menu.',
        helpId: 'toolbar-babel',
      },
      {
        title: 'Timers panel',
        also: 'repeat a command every minute minutes seconds regularly again and again schedule automatic',
        description:
          'A timer does something again and again while you are logged in: every 5 minutes, or every 30 seconds. It shares a panel with aliases and triggers, one tab each. The countdown stands beside the quick buttons, or only in the list if you like. At the end of the list are the ones built in: checking your alignment, refreshing the who list and what you hold, and anti-idle, each with how often. A new timer is for the character you are playing; "Works for" in the editor makes it one for all.',
        helpId: 'toolbar-timers',
      },
      {
        title: 'Macros and the number pad',
        description:
          'Commands on a key. Press + and then the key or keys, like F5, Ctrl+1 or Alt+K, and write what it sends; a script works too. Under them is the number pad with what each key sends: click a key to change it. Macros work wherever the cursor is, once they are saved: closing the panel with one that is not asks first.',
        helpId: 'toolbar-macros',
      },
      {
        title: 'Shared script',
        description:
          'Functions and values that all your scripts can use: write them once here, and call them from any alias, trigger, timer, button or macro. It saves by itself and works from the next script that runs. If there is a mistake in it, the panel says where.',
        helpId: 'toolbar-scripts',
      },
      {
        title: 'Mobile companion',
        also: 'use play on my phone tablet android iphone',
        description:
          "Turn on Settings > On your phone, then point the phone's camera at the code (same Wi-Fi network). The page shows the game with Chat, Map, Who and Counters along the top: tap one to open it above the game, tap it again to close it, and drag the small bar below it to change its height. On an unfolded phone or a tablet two of them stand beside the game, and on a laptop all four (see the next entry). Under the game are your quick buttons; on a narrow screen those that do not fit are behind one with a plus and their number, so put the ones you use most first on the computer. At their right end is a small button while something runs by itself (/autopowercast, a timer, the who refresh): tap it for a list with a Stop button for each. Below those are the command line and, under it, your vitals (tap them to see all with their words, and again for one line; an outlined icon means its lines are hidden on the computer); tap the > for the commands you sent before (the field below them searches them; the line is amber while commands wait for an action to end), and the arrows beside the line for the walking buttons. On the map, drag with one finger, zoom with two, and tap a hex or a room to walk there. The button in its corner lets the map fill the screen; tap it again, or go back, to leave. In leading mode a walk leads your party, step by step. Its search lists your favorites, each with a Go button. Terrain pictures, fog and room labels are as you set them on the computer's map. Behind the three dots: your triggers and aliases, the text size, clearing the screen, and connecting. The speaker is for the sounds: they start with your first tap on the page (browsers keep it silent until then), and how loud they are is the phone's media volume. The screen stays awake while the page is open, it reconnects by itself, and you can add it to your home screen.",
      },
      {
        title: 'The companion on a laptop',
        also: 'mobile companion computer browser work big screen keyboard numpad macro',
        description:
          'Open the same address in the browser of another computer at home. In a wide window all four panels are open: the map and Who on the left of the game, Chat and Counters on the right. Click a name at the top to put one away or bring it back. The number pad walks, your macro keys work, the arrow keys go through what you sent before, and what you type lands on the command line wherever you clicked last. While you are in another tab or window, the name of the tab counts the tells you have not seen. Sounds start with your first click on the page.',
      },
      {
        title: 'Triggers and aliases on your phone',
        also: 'mobile companion edit change new',
        description:
          'Tap the three dots at the top of the phone page, then Triggers or Aliases. The switch turns one on or off, a tap on its name opens it, and + makes a new one. You can change its words, its commands, its sound and its name there. One that runs a script can be switched and renamed, but the script itself is changed on the computer.',
      },
    ],
  },
  {
    key: 'hidden',
    title: 'Hidden powers',
    about: 'right-clicks, drags and more',
    items: [
      {
        title: 'Find a setting',
        description:
          'The front page of Settings says how everything is set now; click a line to change it. Or type in the search box, like "font" or "idle": the settings that match are right there to change.',
        interaction: 'click',
        helpId: 'toolbar-settings',
      },
      {
        title: 'All vitals at once',
        description:
          'The small gear at the end of the vitals (it shows while the mouse is on them) shows all hidden lines or shrinks all vitals at once. Drag a vital to move it.',
        interaction: 'right-click',
        helpId: 'status-bar-gear',
      },
      {
        title: 'Walk anywhere on the map',
        description:
          "Right-click any mapped hex in the Map panel to auto-walk there. Routes prefer easy ground (plains, farmland, woods) and steer around terrain with concentration hits (swamp, hills, mountains, wasteland) unless the detour would be far longer. Routes never lead into water, and known blocked edges are avoided. If your character can light the Star Knights' portals, a portal is taken when that is the only way, or a shorter one. Two moves are kept in flight at a time (as fast as spamming directions yourself) with every step verified against its survey. It stops automatically if something blocks you, or click the × of the button in the bottom left corner to cancel. You can drag the map to look ahead: it follows you again after a few seconds. Rest the cursor on a hex for a moment to see its terrain, landmarks, and visit history.",
        helpId: 'toolbar-map',
        interaction: 'right-click',
      },
      {
        title: 'Ways out of a town',
        description:
          'On a town map, a room with a green outline leads out to the hexes, and the small hex beside it is the one outside, in the color of its terrain. When the way out is a word instead of a direction, like "out", it is written beside the hex. Click the room or the hex to see the place on the world map. Right-click the hex to travel there, from any town. Clicking a town on the world map brings you back to its rooms.',
        helpId: 'toolbar-map',
        interaction: 'right-click',
      },
      {
        title: 'Walk through towns too',
        description:
          'In the town view, right-click any mapped room to auto-walk there, the route follows the exits you have actually used, climbs stairs across floors, and even takes special exits like "back". Doors on the route are handled automatically with the /door sequence (unlock with each key, open, step through, close and lock behind). Steps are verified room by room and the walk stops cleanly at anything unexpected, with the remaining route drawn as a dashed line and a rim around its end (the hex map draws its walks the same way). The floor stepper (F0 ▲▼) browses other levels and snaps back to your floor when you take stairs, or double-click any stair room to follow its staircase: the view moves to the floor it leads to, centered on the room the stairs arrive in (for stairs you have not taken yet, on the nearest mapped room of that floor). Rest the cursor on a room to see its full name (labels are shortened to fit beside their neighbors, and a street says its name once), description, exits, and visit count. The gear menu also holds a legend for the map glyphs, and town rename/delete.',
        helpId: 'toolbar-map',
        interaction: 'right-click',
      },
      {
        title: 'One map for all your characters',
        description:
          'Every character uses the same map: what one explores, names, edits or marks with an icon is there for the others. Only where you stand is your own. Maps from before this were joined the first time you logged in; the old map files are still in your data folder, untouched. Clearing the hex map or deleting a town does it for every character.',
        helpId: 'toolbar-map',
        interaction: 'click',
      },
      {
        title: 'Find a room in any town',
        description:
          'The magnifying glass in the Map panel searches every town map at once, nearest to you first, and says how far each result is. Type a name, or a kind of place: rooms with an icon are found by what it stands for, so "healer" also finds an infirmary. Add a town to look only there ("bank eris"). Click a result to see it on its map, ringed in cyan (other rooms of the same name on that floor get a fainter ring), or press Go to travel there. Up, Down and Enter work too, and Shift+Enter goes there. A dimmed Go means the map does not know a way there yet: press it and the map says which one is missing.',
        helpId: 'map-search',
        interaction: 'click',
      },
      {
        title: 'Travel between towns',
        description:
          'Open any town map (click its gold-rimmed hex, click the name on a town map to pick another, or search for the room) and right-click a room: you walk out of the town you are in, across the hexes, into the other town and on to that room. It works from the wilderness too, and right-clicking a hex while you are in a town walks you out and there. The map learns the way in and out of a town whenever you use it ("enter town", "w"); for places mapped before it did, it works them out from the exits and the landmark, and if it cannot, it asks you to walk through once. If your character can light the Star Knights\' portals, trips go through them whenever that is shorter: DartForge knows once it has seen you light one yourself, and it knows where a portal leads once anyone has gone through it. If one does not open, the trip goes on by foot. The trip stops when anything unexpected happens, when you move yourself, or when you click the × of its button in the bottom-left corner. If it was not you who ended it with the ×, a "Go on to" button stays there for ten minutes and takes up the trip again from where you are (walks inside one map have it too). The button counts the steps left of the whole trip, and a click on the name shows where you are going. Dismount before you travel into a town: the game does not let you ride indoors.',
        helpId: 'toolbar-map',
        interaction: 'right-click',
      },
      {
        title: 'See where a portal leads',
        description:
          'Double-click a portal room on a town map, and the map shows the room on the other side, ringed in cyan. A room with several portals asks which one. The map knows where a portal leads once you have gone through it; hover over the room to see. Double-click a staircase to see the floor it leads to.',
        helpId: 'toolbar-map',
        interaction: 'double-click',
      },
      {
        title: 'Landmark icons on the hex map',
        description:
          'Hexes whose landmarks name a known kind of place get a matching icon instead of the generic landmark diamond (scenery like wisps of smoke gets neither), towns, houses, castles and fortresses, towers, lighthouses, caves and chasms, temples, ruins, graveyards, camps, farms, oases and islands, and boats/ferry landings. Shift+click any hex to pick an icon yourself (portal, mine, danger, treasure, favorite and flag are there too), remove one ("No icon"), or hand it back to auto-detection, an explicit choice is never overwritten. "Clear this hex" in the same menu removes everything on it: the icon, the landmarks, and entrances to towns that are not really there. The hex itself and the town maps stay.',
        helpId: 'toolbar-map',
        interaction: 'click',
      },
      {
        title: 'Edit the town map',
        description:
          'In the town view, click the gear and then "Edit this town\'s map". Drag a room to another square. To move several, drag a box around them on empty space, then drag any one of them (hold Ctrl to add to a selection, or Ctrl+click single rooms). While editing, drag with the right or middle mouse button to move the map. Arrow keys nudge the selection, Ctrl+Z undoes a move (each town keeps its own history while the app is open), and "Reset layout" throws your arrangement away and goes back to the automatic drawing (it asks first, and Ctrl+Z brings it back). Rooms that nothing on the map leads into, named like rooms it does reach, are outlined in red: almost always copies the mapper made when it lost track (the Copies button selects the ones on this floor). Drop a copy onto the room it copies to merge them, links and visits included; with several selected, the room you hold merges alone. If the map has reasons to think they are two rooms (they lead into each other, their exits differ, or the rooms around them do not line up), it says so before you confirm, and then merges only those two. Only rooms with different names never merge. Right-click a room to delete it (never the room you are in). Moving rooms only changes the drawing, never how the mapper finds its way; merges and deletes change the map itself and cannot be undone.',
        helpId: 'map-options',
        interaction: 'drag',
      },
      {
        title: 'Name your own rooms',
        description:
          'Shift+click a room on a town map and type a name of your own, like "My bedchamber". (Typed into the icon search by mistake, press Enter or click "Call this room".) The map shows it in gold instead of the name the game gives the room, and the map search finds it by either. Named rooms and rooms with the Favorite icon are listed as soon as you open the search, so you can press Go right away. Clear the name to go back to the one from the game. All your characters share the map, so they see each other\'s names.',
        helpId: 'toolbar-map',
        interaction: 'click',
      },
      {
        title: 'Demon boxes on the town map',
        description:
          'Rooms where you saw a blue or green demon box get a small square in that color: solid when the box had not been opened at your last visit, an outline when it was already open or is gone. Hover the room to see when you last saw one and how often one was found there. Search for "box", "blue box" or "green box" in the map search to list these rooms, nearest first. Shift+click a room to forget its boxes.',
        helpId: 'toolbar-map',
        interaction: 'hover',
      },
      {
        title: 'Room icons on the town map',
        description:
          "Rooms whose names give them away get an icon by themselves: banks (coin), shops (bag), markets (stall), inns (mug), post offices (envelope), healers (red cross), smithies (anvil), stables (horseshoe), docks (anchor), pet shops (paw), OOC rooms (speech bubble), portals (purple ring) and more, each in its own color. Shift+click any room and type a few letters to find one (Enter picks the first), or choose from all of them, including ones that are only yours to set, like danger, favorite and flag; you can also clear an icon or return it to auto-detection. Hover the room to see the icon's meaning.",
        helpId: 'toolbar-map',
        interaction: 'click',
      },
      {
        title: 'Get around the world map quickly',
        description:
          'The mouse wheel zooms toward the mouse. Zoom out until you see the whole world, point at where you want to go, and zoom back in. You are the bright dot. Clicking the name of a place opens its map, like clicking its hex.',
        helpId: 'toolbar-map',
        interaction: 'hover',
      },
      {
        title: 'Fill gaps in the world map',
        description:
          'Right-click a gap in the world map to set the hex yourself, for example to water where it is plainly sea. When the gap is closed in, "Whole gap" fills all of it at once. After that, hold Shift and drag over other gaps to set them to the same. It is only a drawing: DartForge does not use it to find where you are or to plan a trip, and when you see the hex in the game, what the game shows takes its place. "Back to a gap" in the same menu undoes it.',
        helpId: 'toolbar-map',
        interaction: 'right-click',
      },
      {
        title: 'Clear wrong map marks',
        description:
          'Blue edges mark rivers; light ledges with a shadow mark cliffs (close up only); an amber bar across a river edge marks a bridge (free crossing). Directions the map believes are blocked are not drawn: hover over a hex to see them. If any of these is wrong on a hex, Ctrl+click (or Alt+click) it to clear all its marks, correct ones re-detect the next time you survey there. Blocked marks also heal themselves: successfully walking through a "blocked" edge removes the mark automatically.',
        helpId: 'toolbar-map',
        interaction: 'click',
      },
      {
        title: 'Quick character switch',
        also: 'change to my other second character alt',
        description:
          'In Settings > Characters, one button makes your other character the one you play: "Leave, and come back as" them when you are connected, "Play" them "next" when not. Connected, it logs you out and back in as them. If not, you see their counters, skills, notes and aliases, without connecting. A note says so when it is less than 20 minutes since you played the other one, but you can always switch.',
        interaction: 'click',
      },
      {
        title: 'Shrink or hide a vital',
        description:
          'Click a vital to shrink it to its icon, and again to get its words back. Right-click it to hide the lines the game prints about it, or to show them again. Its icon is filled while they are shown and an outline while they are hidden, and it keeps up either way. When the bar is too narrow, all of them shrink by themselves.',
        helpId: 'status-bar',
        interaction: 'click',
      },
      {
        title: 'Correct a counter',
        description:
          'Click a count on the Counters panel to change it: type a new number, or "+2" or "-1" to nudge it. 0 takes the skill off the list. "Add imps to a skill" under the list adds one that is missing: "parry 2". Cleared a counter by accident? "Undo clear" is under the list for a while, and in the gear menu after that.',
        helpId: 'toolbar-counters',
        interaction: 'click',
      },
      {
        title: 'Reorder and rename counters',
        description:
          "Drag a counter's name on the Counters panel's title line to move it, or double-click it to rename the counter.",
        helpId: 'toolbar-counters',
        interaction: 'drag',
      },
      {
        title: 'Hot and cold skill highlights',
        description:
          'In the Counters panel, a skill that improves fast glows amber, and one that has slowed down glows blue. Settings > Counters says from how many improves in a period; 0 turns that glow off.',
        helpId: 'toolbar-counters',
      },
      {
        title: 'Sort a counter',
        description:
          'Click any column header in the Counters panel (Skill, Now, Imps or the rate) to sort by it. Click the active column again to flip the direction (the arrow shows which way).',
        helpId: 'toolbar-counters',
        interaction: 'click',
      },
      {
        title: 'Mute someone in chat',
        also: 'silence ignore block hide annoying player person',
        description:
          'Click a name in chat (or right-click the message) for its menu: mute them, see only what you two said, give their name another color, copy or delete the message, or change what its language does. Muted people are listed under the gear.',
        interaction: 'hover',
      },
      {
        title: 'Language tags',
        description:
          'Right-click a chat message to silence its language, or to keep that language out of the chat window. "Languages" under the gear in Chat lists every language.',
        helpId: 'chat-options',
        interaction: 'click',
      },
      {
        title: 'Say who sent an unsigned tell',
        description:
          'When you receive a tell from an unknown sender, a "who?" button stands beside it. Click it and say who it was: tells with the same signature show that name from then on.',
        interaction: 'click',
      },
      {
        title: 'Stop a timer',
        description:
          'What runs by itself is at the right end of the quick buttons. Things you started have a colored dot and a ×; refreshers and timers are plain text, with a × when the mouse is on them. Click the × to stop one. The +N button opens a menu for any timers that do not fit.',
        helpId: 'running-chips',
        interaction: 'hover',
      },
      {
        title: 'Command history',
        description:
          'Click the > at the left end of the command line, or press Ctrl+H, for every command you typed. Type to search: any words, in any order. Click a command to put it on the line, or use Up, Down and Enter (Ctrl+Enter sends it right away). The buttons on a row send it right away, pin it to the top, or remove it from the history. Each character has their own.',
        helpId: 'command-input',
        interaction: 'click',
      },
      {
        title: 'Right-click the game screen',
        description:
          'Right-click the terminal for quick actions: copy, gag a line, add a line to triggers, save selected text to notes, search, show line times, and font size controls.',
        interaction: 'right-click',
      },
      {
        title: 'Another calendar on the clock',
        description:
          'The game clock in the bottom-right always shows the hour in the game; right-click it to show or hide the date beside it. Click it to cycle between different reckoning systems (Ferdarchian, Tirachian, etc.).',
        helpId: 'game-clock',
        interaction: 'click',
      },
      {
        title: 'Quick button context menu',
        description:
          'Right-click any quick button to edit, delete, or enable/disable it. Drag and drop buttons to reorder them. Click the "+" button at the end of the row to add a new one.',
        interaction: 'right-click',
      },
      {
        title: 'Toggle buttons',
        description:
          'Create buttons that go round any number of steps. Click "Toggle" in the button editor. Its steps stand at the top as they will look on the bar: click one to edit it, and the + for more than two. Each step has its own label, color, and body. A click goes to the next step and runs it; right-click a button with three or more steps to go straight to one. The number of the current step (0, 1, 2...) is kept in a user variable for your scripts and triggers; it gets a name by itself unless you give it one. A step can also name text from the game that means it is the current one, so the button follows along when things change without a click; * stands for any one word. A button whose script turns a timer on and off (enableTimer, disableTimer) follows that timer by itself, and one with "/movemode walk", "/movemode lead" and so on as its steps follows how you move. One that starts and stops an /auto command ("/autochannel pearl" and "/autochannel off") goes back to off when that ends by itself.',
        interaction: 'click',
      },
    ],
  },
  {
    key: 'shortcuts',
    title: 'Keys',
    about: 'every shortcut',
    items: [
      {
        title: 'Open a panel',
        description:
          'Ctrl plus a digit opens (or closes) the game panels in the order of the top bar: 1 Social, 2 Chat, 3 Counters, 4 Skills, 5 Notes, 6 Map, 7 Allocations, 8 Body, 9 Currency. Hover over a name on the bar to see its key. For a pinned panel the key shows you where it is, and opens it if it is folded.',
        kbd: ['Ctrl + 1-9'],
        helpId: 'toolbar-chat',
      },
      {
        title: 'Open a tool',
        description:
          'Alt plus a letter opens the rest: A Aliases, T Triggers, I Timers, V Variables, M Macros, C Shared script, L Session logs, B Babel, P Look, S Settings, G Guide. Press it again to close.',
        kbd: ['Alt + a letter'],
        helpId: 'toolbar-aliases',
      },
      {
        title: 'Show line times',
        description:
          'Hold Alt+W and the time each line on the game screen arrived slides in from the left; let go and it slides away. It follows the 12-hour or 24-hour choice under the gear in the Chat panel. To keep the times showing, right-click the game screen and pick Show Line Times.',
        kbd: ['Alt', 'W'],
      },
      {
        title: 'Close the open panel',
        description:
          'Escape, or the X in its corner, closes whichever slide-out is open, from anywhere, and puts the cursor back in the command input. With no panel open, Escape clears the input.',
        kbd: ['Esc'],
        helpId: 'command-input',
      },
      {
        title: 'Numpad movement',
        description:
          'Use the numpad for instant directional movement without typing. Numpad 0 = Up, Numpad + = Back.',
        also: 'keypad directions walk',
        kbd: ['Numpad 0-9'],
        helpId: 'command-input',
      },
      {
        title: 'Toggle active counter',
        description:
          'Toggle your active improve counter between running and paused states. The key is * on the number pad; change it at the end of the Macros panel.',
      },
      {
        title: 'Cycle movement mode',
        description:
          'Cycle through movement modes: Normal → Leading → Rowing. The key is - on the number pad; change it at the end of the Macros panel.',
      },
      {
        title: 'Tab completion',
        description:
          'Press Tab to auto-complete from recent terminal output. Press Tab again to cycle through matches.',
        kbd: ['Tab'],
        helpId: 'command-input',
      },
      {
        title: 'Earlier commands',
        also: 'repeat the last command again previous old',
        description:
          'Navigate previous commands. If you type first, history filters to matching prefixes only. History belongs to the active character, so each one recalls only what it typed. To see and search all of it, click the > or press Ctrl+H.',
        kbd: ['\u2191', '\u2193'],
        helpId: 'command-input',
      },
      {
        title: 'Multi-line input',
        description: 'Enter multiple commands at once. Each line is sent separately.',
        kbd: ['Shift', 'Enter'],
      },
      {
        title: 'Copy from terminal',
        description: 'Select text in the terminal, then copy it to clipboard.',
        kbd: ['Ctrl', 'C'],
      },
      {
        title: 'Terminal search',
        description:
          'Search for text in the terminal output. Use Enter / Shift+Enter to jump between matches.',
        kbd: ['Ctrl', 'F'],
      },
      {
        title: 'Terminal font zoom',
        description:
          'Adjust the terminal font size on the fly. Ctrl and + to zoom in, Ctrl and - to zoom out, Ctrl and 0 to reset to default (14px).',
        kbd: ['Ctrl +', 'Ctrl -', 'Ctrl 0'],
      },
      {
        title: 'Screenshot to clipboard',
        description:
          'Capture the visible terminal as a styled PNG with macOS-style window chrome and copy it to your clipboard. Perfect for sharing in Discord.',
        kbd: ['Ctrl', 'Shift', 'S'],
      },
      {
        title: 'Custom macros',
        description:
          'Bind any key combo (Ctrl+1-0, Alt+1-0, F1-F12, etc.) to commands or scripts in the Macros panel. They work wherever the cursor is.',
        helpId: 'toolbar-macros',
      },
      {
        title: 'Companion QR code',
        description:
          'Show a quick dialog with the Mobile Companion QR code and URL. Press again to dismiss.',
        kbd: ['Ctrl', 'Q'],
      },
    ],
  },
  {
    key: 'commands',
    title: 'Commands',
    about: 'everything that starts with /',
    items: [
      {
        title: 'Walk through closed doors',
        description:
          'Turn it on in Settings, under Command line. Then a direction with a closed door or gate in the way, typed or from the number pad, goes right through: it unlocks and opens the door, steps through, then closes and locks it behind you. While you lead, your party comes along. It works in rooms the town map knows. A door that stands open, or that you opened yourself, is left open, and an alias with door commands of its own is sent as you wrote it.',
        also: 'gate locked unlock keypad numpad number pad lead key',
        helpId: 'command-input',
      },
      {
        title: '/door',
        description:
          '"/door <dir>" passes through a (possibly locked) door in one go: unlocks trying each keyring slot (key, key 2, …, how many is in Settings > Command line), opens, steps through (as "lead w", "row w" or "sneak w" when that movement mode is on), then closes and locks behind you. Accepts n/s/e/w/u/d, diagonals, in/out. Gates and trapdoors work as well: where the town map knows the room, its word for the door is used, also when you type "open w door". The town map\'s auto-walk runs the same sequence automatically when a route crosses a known door, but leaves doors as it found them: a door already standing open is walked through and left open, not closed behind you.',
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
          'Go to the next movement mode: Normal → Leading → Rowing, and Sneaking if you have the skill. "/movemode lead" goes straight to one; the others are walk, row and sneak. In one of them, directions get its word in front ("e" becomes "lead e"). The - key on the number pad goes to the next one too. A toggle button with these commands as its steps always shows the one you are in.',
      },
      {
        title: '/apt',
        description:
          'Look up aptitude for a spell or skill. Accepts abbreviations, "/apt lg" expands to "show aptitude:lirrin\'s_glow", and the start of a word in the name, like "/apt multi". Echoes the resolved name so you know what was looked up.',
      },
      {
        title: '/skill',
        description:
          'Show skill details. Accepts abbreviations, "/skill mt" expands to "show skills magic theory". Add <> to see the skills just above and below it too: "/skill mt <>". The start of a word in the name works too when only one skill has it: "/skill multi" is multiple attacks, "/skill split" is split defense. If several do, it names them.',
      },
      {
        title: '/auto commands after a reconnect',
        also: 'lost connection disconnect stops turns off by itself keeps running quit restart',
        description:
          'What runs goes on when you log in again, from where it was, also when DartForge was closed meanwhile. That is so for /autocast, /autoinscribe, /autoconc, /autostudy, /autorefresh, /autopowercast and /autochannel. It takes a few seconds after the login, and a line says what goes on. When you type "quit" in the game they stop for good.',
      },
      {
        title: '/maxaura',
        also: 'full aura maximum aura topped up wait for aura',
        description:
          'Say once which aura you have when it is full: "/maxaura violet". "/autoinscribe aura max", "/autopowercast aura max" and "/autochannel aura max" then wait for it, and when your aura grows you change it in this one place. A command that waits for that same aura already follows it by itself. It is remembered for each character. "/maxaura" alone shows it and who waits for it, "/maxaura off" forgets it.',
      },
      {
        title: '/autoinscribe',
        also: 'scroll inscription aura wait for full aura too much aura',
        description:
          'Practice inscription hands-free. "/autoinscribe yb 250" inscribes the spell on the blank scroll you hold, invokes it once you are only a bit off balance (enough, since invoking takes its concentration at the end), waits until you are bright-eyed, and starts over with the same scroll. Start it with a blank scroll or one you wrote. Start another spell while it runs and it first finishes the scroll under way. It stops when your concentration is broken, the spell critically fails, you fall unconscious, or there is no scroll left. "/autoinscribe yb 250 in spyder" writes the scrolls in spyder; it stops if you don\'t know the language well enough. "/autoinscribe power 300" changes the power, "/autoinscribe language spyder" the language ("none" for magic, the usual one). For a spell that takes too much aura to write without a break, "/autoinscribe aura violet" waits before each scroll until your aura is back at violet or better ("aura max" for the one of /maxaura); it is remembered for your character, and "/autoinscribe aura off" ends it. "/autoinscribe off" stops, "/autoinscribe on" starts the last one again. A blue badge appears while active.',
      },
      {
        title: '/autocast',
        description:
          'Automated spell practice loop with power auto-adjustment and weight mode. "/autocast thh 150" casts thh at 150 over and over, "/autocast thh 150 bat" on the bat. "/autocast off" stops (and returns all weight), "/autocast on" starts the last one again, at the power it had come to. "/autocast" alone shows how it stands, with examples. Casts are judged in batches of 4: 3 or 4 successes make it harder (power down), 2 holds, 0 or 1 make it easier (power up). "/autocast batch 6 5 2" changes the rule: it judges every 6 casts, 5+ successes = harder, 2 or fewer = easier. "/autocast batch 1 1 0" goes back to adjusting after every cast. When power hits the floor (50) and a weight item is configured, enters weight mode: takes weight from a container to make it harder, puts it back to make it easier. "/autocast power 200" changes the power (and restarts the current batch). "/autocast steps 10 5" makes power go up 10 when casts fail and down 5 when they work. "/autocast weight 20" says how much weight you carry now, "/autocast weight 10 5" takes 10 or puts back 5 at a time. "/autocast item tallow" is what to carry, "/autocast container bin" where it is kept ("none" for the ground). If something else is in progress when your concentration is ready, such as a spell a trigger cast, autocast waits for it to finish before casting again, so it never breaks it (needs Action Blocking on). The power steps, weight item, container, weight steps, and batch rule are remembered per character and carry over to the next /autocast and the next session. Green badge when active; amber badge in weight mode.',
      },
      {
        title: '/autoconc',
        description:
          'Auto-execute any command(s) on full concentration (BEBT). "/autoconc ambush ! bat;;hide" starts right away: it does that once your concentration is full, then waits for it to drop and come back before doing it again. Typed while it runs, a new action takes over from the next time. The action supports aliases, /spam, /delay, /echo, /var, and the command separator for multi-command chains. "/autoconc off" stops, "/autoconc on" starts the last action again, also in a later session. "/autoconc" alone shows how it stands. A purple badge appears while active.',
      },
      {
        title: '/autostudy',
        description:
          'Study a spellbook over and over. "/autostudy <spell>" sends "study <spell>", then studies again each time you finish. Hold the book first. Add a number of seconds to wait between studies: "/autostudy lg 5" waits 5 seconds after each one. A second number is how many times: "/autostudy lg 0 20" studies 20 times without waiting, then stops. "/autostudy delay 5" changes the wait (0 for none). It stops on its own when the book vanishes (a teacher\'s book does once it has taught you the spell) or falls apart, when the book is too simple to teach you anything (after that study finishes), when a study is interrupted, or when no study starts at all. "/autostudy off" stops (the study under way still finishes), "/autostudy on" starts the last one again. "/autostudy" alone shows how many studies so far and the wait. If something else is in progress when a study ends, such as a spell a trigger cast, the next study waits for it (needs Action Blocking on). A green badge counts studies while active; click its stop button to stop.',
      },
      {
        title: '/announce',
        description:
          'Auto-broadcast skill improvements via OOC. "/announce on" sends "skillname+", "/announce brief" sends just "+", "/announce verbose" sends "skillname+ (count)". "/announce pet on|brief|verbose" controls pet announcements separately. "/announce off" disables. An orange badge shows when active.',
      },
      {
        title: '/powercast',
        description:
          'Powercast lirrin\'s glow at your spell casting level. "/powercast" casts at (spell_casting_count * 100). "/powercast -5" subtracts 5 from your count before multiplying. Every cast goes in the powercast journal, and "/powercast stats" shows there how each modifier did. "/powercast pause" leaves your casts out of it until "/powercast resume". "/powercast reset" starts it over for a new body, and "/powercast reset undo" brings the older casts back.',
      },
      {
        title: '/autopowercast',
        description:
          'Charge a focus, then spend it on a powercast, over and over. It channels into your focus item a set number of times with a pause between each, then waits for your concentration to come back and discharges the item. Once the game says power came out, it sets your mind to isolated, waits for full concentration again (a discharge costs some), runs /powercast, opens your mind again and waits for your concentration to come back before the next round of channels. After a discharge it goes by the game\'s own messages: concentration drops, and it casts the moment it is full again. The other waits start with a 5 second pause, because the game reports what a cast or channel cost a moment after it ends. "/autopowercast item orb" picks the focus. "/autopowercast container pack" lets the focus live in a pack: channelling works fine while it is in there, and it is only taken out for the discharge and put straight back ("off" switches that back off). "/autopowercast channels 5" is how many channels to store before casting. "/autopowercast power 100" is the power per channel. "/autopowercast delay 3" is the pause between channels. "/autopowercast modifier -5" is the adjustment handed to /powercast. "/autopowercast aura intense violet" names the aura you have when you are topped up; before each round of channels it waits for that as well as your concentration, since channelling is what draws on your aura ("off" switches that back off). It reads both from the same trackers behind the status bar pills, so nothing extra is sent to the game. "/autopowercast student jane" is for casting while you teach: it stops teaching after the last channel, since teaching costs concentration, and teaches Jane again when the powercast is done ("off" for nobody). "/autopowercast on" starts, "/autopowercast off" stops. "/autopowercast pause" holds on, for when you want to cast something else: what is stored stays counted, and "/autopowercast resume" goes on once your concentration and aura are back. "/autopowercast" alone shows progress. Only channels the MUD confirms are counted, and its "You channel power to" lines stay off the game screen while it runs, since the badge shows the count. If your aura runs out partway through a round, it keeps what is stored, waits for some aura to come back and carries on. A channel that stores nothing is tried again, but eight in a row stop the loop, and so does a channel or discharge the game never answers. A powercast that comes back failed, or a focus that turns out to be empty when discharged, does not stop the loop: it recovers and channels a fresh round, but three failures in a row do stop it. Settings are remembered per character. A pink badge shows the channel count while active.',
      },
      {
        title: '/autochannel',
        also: 'store aura pearl focus fill charge scint scints channel channelling how many powercasts left',
        description:
          'Fill a focus with aura and nothing else. "/autochannel pearl" channels into it until you stop, "/autochannel pearl 5" until it holds enough for 5 powercasts. The game never says how much is in there, so DartForge counts what goes in: the chip beside the quick buttons shows about how many powercasts it holds, and point at it for the scints and the time left. What you channel or discharge yourself, or with /autopowercast, is counted too. "/autochannel power 17" is the percent of your aura each channel takes, "/autochannel delay 30" the seconds between, and "/autochannel aura dim violet" waits for that aura before each one. Did somebody else fill it? "/autochannel stored 2.5" sets the count in scints. It stops when the focus seems full. "/autochannel off" stops it, and "/autochannel" alone shows how it stands.',
      },
      {
        title: '/autorefresh',
        description:
          'Cast refresh_other on up to 4 people every time you reach full concentration. The casts go out one at a time, each waiting for the one before it to finish, so they never interrupt each other. Anyone who is not around is skipped. "/autorefresh add jane" adds someone, "/autorefresh add jane 200" with a power just for them. "/autorefresh remove jane" and "/autorefresh clear" edit the list. "/autorefresh power 300" sets the power for everyone without their own. "/autorefresh on" starts, "/autorefresh off" stops, "/autorefresh" alone shows the list. The list and power are remembered per character. A cyan badge appears while active.',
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
          'Set combat allocations from the command line and keep the Allocations panel in step. "/alloc ll d 78 s 95 a 100" sets daring, speed and aim on the lower left hand: name a limb in full or by its initials (ll, ur, llh, or l and r for a two-handed body), then any of b d s a p c with a number. "+1" or "-2" moves a slot from where it is. Slots you leave out keep their numbers, and anything over a limb\'s 300 points is refused before it reaches the game. The change goes to the game, the Live view and the active profile (the one you last applied), so the profile always holds what is set. "/alloc" on its own lists each limb and says whether the active profile matches. "/alloc apply <profile>" applies a saved profile and makes it the active one. "/alloc save" copies what is set now into the active profile ("/alloc save <profile>" for another one). "/alloc undo" puts back what was set before the last change, in the profile too; again, and the newer numbers return. Plain "set combat allocation" commands still only change the Live view.',
      },
    ],
  },
  {
    key: 'aliases',
    title: 'Aliases and triggers',
    about: 'and scripts',
    items: [
      {
        title: 'Aliases',
        description:
          'A short word you type that sends something longer: "gt sword" can send "get sword from corpse". Make one with the + in the Aliases panel. It can work with more words after it ($* is all of them, $1 the first), only on its own, or by a regex. When two have the same word, the list says "2 of these", and the editor says which one runs.',
        helpId: 'toolbar-aliases',
      },
      {
        title: 'Alias variables',
        description:
          '$1-$9 for the words after it, $* for all of them, $- for all but the last, $! for the last, $me for your character, $Me with a capital, $varName for your own variables. "What can I write?" in the editor lists them.',
      },
      {
        title: 'Opposite directions',
        description:
          'Use $opposite1-$9 to get the reverse direction of an argument. Great for "go and come back" aliases.',
      },
      {
        title: 'Speedwalk',
        description:
          'Type "3n2e" to walk north 3 times then east 2 times. Turn it on or off in the gear menu of the Aliases panel.',
      },
      {
        title: 'Triggers',
        also: 'what is a trigger highlight color a word line react automatic',
        description:
          'Does something by itself when a line comes from the game: sends commands, runs a script, plays a sound, colors the line, hides it, or shows other text instead. Say which line by a part of it, all of it, or a regex, and how long it must wait before it goes off again. "Several lines at once" takes everything from one line to another as one, for messages that run over many lines; hiding then hides them all. Right-click a line on the game screen to start a trigger from it.',
        helpId: 'toolbar-triggers',
      },
      {
        title: 'Try it before you save',
        description:
          'The editor shows what an alias, trigger or timer would send, as you write it. Type a line, or pick one the game just sent from the little arrow. It also says when another one gets in the way. A script runs when you click "Run the script". Nothing you try reaches the game.',
      },
      {
        title: 'Groups',
        description:
          'Click a group to fold it. Its switch turns all of it off, and on again only those that were on before. Right-click it to rename it or to turn on every one. If your triggers or timers have a group of the same name, the panel offers to switch that too. Ctrl+click or Shift+click rows to choose several, then move, switch or delete them together. The Delete key works too (press it twice). After a delete, Undo is at the bottom of the panel, or press Ctrl+Z.',
      },
      {
        title: 'What just went off?',
        description:
          'The small pulse in the title of the Aliases, Triggers and Timers panel lists what ran last, newest first, so you can find out what sent something. "Stop all triggers and timers", there and in the Automation menu, stops everything at once, also what is still running, until you start them again.',
      },
      {
        title: 'Temporary aliases, triggers and timers',
        description:
          'Pick "Until I close DartForge" under "Keep" in the editor for something you only need tonight. It works like any other, but it is never saved, so it is gone the next time DartForge opens. Reloading the window, or switching characters for one that is only theirs, also clears it. The list marks it with TEMP.',
      },
      {
        title: 'Gag groups',
        description:
          'Ready-made sets that hide noisy lines, at the end of the Triggers list: Pets, Creatures, Citizens, Trainers, Sparring, Channels, and Quests. Click a dot to turn one on or off, or the name to see which lines it hides.',
      },
      {
        title: 'NPC gag',
        description:
          'Hides everything an NPC says and does, on the game screen and in the chat panel. Add names under "NPCs by name", the last line of the Triggers list.',
      },
      {
        title: 'Anti-spam',
        description:
          'Collapses consecutive identical lines into a single line with a dim repeat count (e.g. "x5"). By default the collapse only kicks in at the 4th identical line, a few repeats are usually legitimate, and the threshold is configurable. Turn it on and set the number in Settings > Game text.',
      },
      {
        title: 'Command chaining',
        also: 'send several multiple two commands at once in one line',
        description:
          'Chain commands with the configured separator (default ";;"), e.g. "kill rat;;loot corpse". Change it in Settings > Command line. Prefix with \\ to use the separator literally.',
      },
      {
        title: 'Script mode',
        description:
          'Triggers and aliases can use JavaScript instead of text expansion. Pick "Script" in the editor to write JS bodies with: send(), echo(), delay(), setVar(), getVar(), spam(), lastUserInputTime() (when you last typed a command or logged in), getSkill/Count/Level/Tier/Next/Group(), getSkillFromNickname("dpd"), readFile(path), writeFile(path, content), playSound(indexOrName), e.g. playSound(1) or playSound("deathAlert"), enableTimer(name), disableTimer(name), enableTrigger(name), disableTrigger(name), enableAlias(name), disableAlias(name), enableTriggerGroup(group), disableTriggerGroup(group), enableAliasGroup(group), disableAliasGroup(group), enableTimerGroup(group), disableTimerGroup(group), getGameTime(), getCounter(name), getMovementMode(), setMovementMode(mode), isMuted(name) (true for names muted in the chat window and gagged NPCs), and capture variables ($0-$9, $line, $me). fetch() asks a web service or a device at home, for an alert on your phone or a light, as an ordinary program does. Functions for all your scripts go in the Shared script. The arrows in the corner of the script box open a large window, where you can try it too. A mistake in the script shows under it while you write. Errors also appear in red in the terminal, and the list marks the one that failed.',
      },
      {
        title: 'Skill functions (text mode)',
        description:
          'Access skill data in text-mode alias/trigger bodies: $skillCount(name) for improve count, $skillLevel(name) for tier name (e.g. "a master"), $skillTier(name) for tier number (1-29), $skillNext(name) for improves until next tier, $skillGroup(name) for category (combat, magic, etc.), $skillName(dpd) for the full name of a nickname. Works with captures, $skillCount($1) resolves $1 first, then looks up the skill.',
      },
      {
        title: 'Skill functions (script mode)',
        description:
          'Access skill data in script-mode bodies: getSkill("parry") returns { level, count, tier, next, group }. Individual accessors: getSkillCount("parry") → number, getSkillLevel("parry") → tier name, getSkillTier("parry") → tier number, getSkillNext("parry") → improves to next tier, getSkillGroup("parry") → category, getSkillFromNickname("dpd") → "delior\'s_pocket_dimension" (empty when no one skill fits).',
      },
    ],
  },
  {
    key: 'chat',
    title: 'Chat and Social',
    about: 'filters, sounds, languages, who is who',
    items: [
      {
        title: 'Social panel',
        description:
          'Two tabs. "Who" lists who is on, with their flags, colors and state. Someone on under a title shows by name once you say who it is: click the title. Someone who flies no flag now still gets the last one you saw them with, as long as they belong there; hover over it to tell. Being on a guild\'s list is not enough: its trial members may not fly the flag yet. "Social" has the four castles and three guilds with everyone in them, and a green dot for those on now. It fills itself in as the game prints things: read the member list at a guild, or the golden plaque in the palace of Soriktos, and the who list adds the rest. Click anyone to see your chat together, set their castle or guild (one of them: a click on another moves them), title or a note yourself (empty the title to clear it), or pick the color of their name. "Add someone" is for people who never show on who. Shared by all your characters, except who is behind a title. The who list refreshes in the background (Settings > By itself).',
        helpId: 'toolbar-who',
      },
      {
        title: 'Chat filters',
        description:
          'Click a kind of chat to see only that; click it again, or All, to go back. Ctrl+click leaves one out and keeps the others. "To me" shows tells, what is said to you, and messages with your name in them.',
        helpId: 'chat-filters',
        interaction: 'click',
      },
      {
        title: 'Sound alerts',
        also: 'play a sound when somebody sends me a tell beep noise chime',
        description:
          'Right-click a filter to turn its sound on or off, or use the switches under the gear. A small crossed-out speaker marks the silent ones.',
        helpId: 'chat-filters',
        interaction: 'right-click',
      },
      {
        title: 'Languages',
        description:
          '"Languages" under the gear in Chat sets which languages make a sound and which are kept out of chat. Turn off "A sound for every language" and only common and magic play a sound; light the speaker on any other language you want to hear, or type one in. Your list is kept while every language has a sound, ready for when you switch back. Languages appear in the list once someone speaks them; hover a typed-in one to delete it. A hidden language is not saved to chat at all, which keeps language practice from filling the window. Speech with no language (Creators, and also animals and NPCs) shows as Say and is not affected; mute a noisy animal by name.',
        helpId: 'chat-options',
        interaction: 'click',
      },
      {
        title: 'Signature mapping',
        description:
          'DartMUD anonymizes some senders. Click "who?" on such a message to say whose signature it is, and their messages show the real name from then on. "Signatures" under the gear lists them.',
      },
      {
        title: 'Search messages',
        description:
          'Click the magnifying glass icon in the chat toolbar to search through message history. Type words from the message, a name, or both: "jane bug". Press Escape to close.',
        interaction: 'click',
      },
      {
        title: 'Taskbar alerts',
        description:
          "DartForge's icon in the taskbar can blink when a message comes in while you are in another window. Settings > Sounds and alerts has a switch for each kind of chat.",
      },
    ],
  },
  {
    key: 'tracking',
    title: 'Skills, counters and data',
    about: 'what DartForge keeps track of',
    items: [
      {
        title: 'Skill auto-tracking',
        description:
          'Skills are tracked automatically as you improve them. View your full skill database in the Skills panel, organized by category with tier progress.',
        helpId: 'toolbar-skills',
      },
      {
        title: 'Backups and where your files are',
        also: 'restore undo lost copy move settings aliases to another other second computer pc data folder location',
        description:
          'DartForge backs up by itself at each start and every hour. Settings > Backups lists them; restoring one backs up what you have now first. Settings > Where it is kept shows the folder with all your files, the session logs too. Put it in Dropbox or the like, and choose the same folder on another computer: both then have the same DartForge.',
      },
      {
        title: 'Alignment tracking',
        description:
          'Asks the game for your alignment every few minutes, without showing the answer on the game screen, and keeps it with the vitals at the bottom. It also keeps you from being logged out for idling. Turn it on in Settings > By itself, under "Your alignment".',
      },
      {
        title: 'Allocation tracking',
        description:
          'Combat and magic allocations auto-parse from "show combat allocation:all" and "show magic allocation" output. The panel also follows allocations you set with commands and aliases.',
        helpId: 'toolbar-alloc',
      },
      {
        title: 'Action blocking',
        description:
          'Prevents interrupting channeled actions (cast, study, hunt, gather, search, etc.) by queueing commands until the action completes. While you are blocked the > is a pause sign, and the right end of the command line says why and which commands wait. Click there for the whole list: drop some of them, drop them all, or send them now. The automatic who, equipment and alignment checks are never queued: they wait for the action to end, then run once without showing their output. Turn it on in Settings > Being blocked.',
        helpId: 'command-input',
      },
      {
        title: 'Anti-idle',
        description:
          'Sends a command (hp, unless you pick another) every few minutes, so the game does not log you out. Turn it on in Settings > By itself, under "Keep me logged in".',
        helpId: 'command-input',
      },
      {
        title: 'Variables',
        description:
          'Values that your commands can use: $target in an alias becomes what the variable target holds. The Variables panel lists them with what uses each one. Click a value to change it, or type "/var target rat".',
        helpId: 'toolbar-variables',
      },
    ],
  },
];

/** What is worth trying first after an update: a line for each, and the item that tells more */
export const NEW_IN = '2.0';
export const NEW_ITEMS: readonly { line: string; title: string }[] = [
  { line: 'Travel to another town with one click', title: 'Travel between towns' },
  { line: 'Find a room in any town', title: 'Find a room in any town' },
  { line: 'See how your body is doing', title: 'Body panel' },
  { line: 'Who is in which castle and guild', title: 'Social panel' },
  { line: 'Try a trigger before you save it', title: 'Try it before you save' },
  { line: 'Buttons with more than two steps', title: 'Toggle buttons' },
  { line: 'Search everything you typed', title: 'Command history' },
  { line: 'Search all your session logs', title: 'Session logs' },
  { line: 'Find your best powercast modifier', title: 'Powercast journal' },
  { line: 'Charts of everything you trained', title: 'Counter charts' },
  { line: 'Chat and the map on your phone', title: 'Mobile companion' },
];

export const QUICK_TOUR_STEPS: SpotlightStep[] = [
  {
    helpId: 'toolbar-help',
    tooltip:
      'This is your Guide. Click it anytime to learn about features, or type in it what you want to do.',
  },
  {
    helpId: 'toolbar-chat',
    tooltip:
      'These are your panel buttons. Click to open, or pin them to either side of the screen for a persistent view. Up to 5 panels per side (on a monitor on its side, 3 on top and 7 beside the game screen).',
  },
  {
    helpId: 'status-bar',
    tooltip:
      'Your status bar shows health, hunger, thirst, and more. Click one to shrink it to its icon, right-click to hide its lines from the game screen.',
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
      'Type commands here. Use arrow keys for history (or click the > to search it), Tab for auto-complete, and numpad for movement. Shift+Enter for multi-line.',
    position: 'above',
  },
];
