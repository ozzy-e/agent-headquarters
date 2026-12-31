# Agent Headquarters

See which AI agents are waiting for you or blocked across Orca workspaces and paired servers.
Select **Need you** to check the oldest request first, then **Open in Orca** to jump to a local terminal.

[<img src="docs/images/install.png" alt="Install in Orca" width="220" height="48">](https://orca.dev/plugins/ozzy-e/agent-headquarters)

On desktop, choose **Open in Orca**, then review the permissions. Orca requires **Full access**
because HQ runs a background worker with your account’s permissions. It reads agent status,
queries paired servers through Orca and can focus a local terminal, but never types into it.
[Review access and privacy](#access-and-privacy) · [Install from GitHub](#install)

![Tour with example agents: open Need you, inspect an approval and a blocked task, then explore the demo office.](docs/images/tour.gif)

**No agents running?** With a workspace open, run **Open Agent Headquarters** from the command
palette. Choose **Explore demo** to try eight sample agents in Office or Roster. Select **Camera Tour**
in Office to visit each agent waiting for help. Samples cannot open terminals or send notifications.
Choose **Exit demo** to leave. HQ also exits automatically when an agent appears or the roster becomes incomplete.

## Share your office

Select **Photo** in Office or Mini. Choose **Cinematic**, **Overhead** or **My camera**, then
**Copy** (where supported) or **Save PNG**. The preview is the 1600 × 1200 image you’ll share.
Use **Retake** to catch a different moment. Nothing is uploaded.

Photos omit the panel UI, name tags, desk screens and live wall boards. Status counts are off by
default; the credit is optional. Demo and incomplete rosters stay labeled. Avatars, desk props and
status lights are still visible, so check the preview before sharing.

<img src="docs/images/photo.png" width="348" alt="Bay Area demo office in Photo mode with optional status counts." />
<img src="docs/images/customize.png" width="245" alt="Customize an agent with a nickname, avatar, outfit color, desk prop and personality." />

Select a Live agent with a terminal or session identity, then **Customize**. Pick an avatar, give
it a nickname, match its outfit tint to its desk, and choose a mug, plant or photo. **Calm** and
**Lively** change walking pace, idle motion and gestures, never the agent’s behavior or status.
Choose **Reset** then **Save** to remove a customization.

Turn on **Settings → View → Team milestones** for a small celebration every five observed changes
to Done today. These are status changes, not verified task completions.

## Check your team at a glance

**Mini** puts a compact top-down office above **Today**. It uses battery saver and hides name tags
without changing your Office preferences. In Office or Roster, select **Today** to see the same dashboard.

<img src="docs/images/mini.png" width="300" alt="Mini view: a top-down office above an example approval request and daily agent totals." />

- **Open oldest waiting** jumps to a Live local agent awaiting input. You can also bind **Open Oldest
  Waiting Local Agent** in Orca’s keyboard shortcuts. The command checks local workspaces first and
  opens HQ if it finds no waiting agent. It skips Blocked agents and paired servers.
- **Today** estimates time per agent in Working, Waiting and Blocked and counts observed changes
  to Done, not completed tasks. Two agents working for a minute count as two agent-minutes.
  Time counts only between matching Live observations at most 90 seconds apart while the panel is
  visible. Hidden periods, missing agents and demo samples are excluded. A short status can go uncounted.
  The dashboard resets at local midnight and shows yesterday’s recap when available.
- **Settings → View** lets you limit desktop notifications to Blocked agents, mute them from 10 pm
  to 8 am local time, hide task and workspace names, or request one five-minute reminder. Reminders
  require the worker to stay running and confirm the same terminal, status and start time in a fresh
  workspace read. Unavailable agents never trigger a reminder.

### Your weekly recap

Open **Today → Weekly recap** (also in Mini) for the last seven days including today. Choose one
of three earlier seven-day periods to review up to four weeks. The report is a snapshot taken when
you open it. A dash means HQ recorded no activity, not that your agents were idle.

<img src="docs/images/weekly.png" width="300" alt="Example weekly recap showing six active days, status totals and a daily breakdown." />

One active day means HQ measured time or a status change in the daily counters. Each period has
four levels at 1, 3, 5 and 7 active days. Levels are cosmetic; they never change agent behavior.

**Copy recap** copies the date range, level, aggregate totals and an explanation of the estimates,
without names, tasks or workspace details. If clipboard access is unavailable, copy the selected
text manually. The recap follows your browser language where supported, with a saved choice of
English, Spanish, French, German, Portuguese or Japanese. The rest of HQ remains in English.

## Take a tour

Twelve tech hubs, twelve different offices. Switch locations whenever your team needs a
change of scenery.

| Bay Area | Seattle |
|---|---|
| ![Example agents in the Bay Area office](docs/images/bay-area.png) | ![Example agents in the Seattle office](docs/images/seattle.png) |
| **Austin** | **Los Angeles** |
| ![Example agents in the Austin office](docs/images/austin.png) | ![Example agents in the Los Angeles office](docs/images/los-angeles.png) |

Make the office yours: choose a hub, customize name tags and the camera, decide how your agents
spend their downtime, and set the lighting and weather outside the windows. Desks pick up small
personal touches from their occupants; wall boards and monitors show your live team state.

![Office and name tag settings](docs/images/settings.png)

Screenshots use example agent data.

## Requirements

- Orca 1.4.248 or later, running the desktop app.
- The 3D **Office** requires WebGPU or WebGL 2. **Roster** does not require graphics support.

## Install

On your **desktop**, open the [Orca listing](https://orca.dev/plugins/ozzy-e/agent-headquarters)
and select **Open in Orca**. This is also where to install if your agents run on a paired server.
Review [why Orca asks for full access](#access-and-privacy) before approving.

Or install from GitHub:

```sh
orca plugin install ozzy-e/agent-headquarters
```

Or from a local copy of this repository:

```sh
orca plugin install /path/to/agent-headquarters
```

Orca shows the access the plugin asks for and prints an approval command ending in
`--approve ap1-…`; review the source and grants, then run that command. The installed version is
pinned to a commit: run the install again to update.

With a workspace open, choose **Open Agent Headquarters** in Orca's command palette. It opens
HQ in the right sidebar even if another tab is selected, without taking OS focus. To assign a
shortcut, search for **Open Agent Headquarters** under **Settings → Keyboard Shortcuts**. There
is no default shortcut.

You can also select **Agent Headquarters** in the right sidebar or run
`orca plugin open ozzy-e.agent-headquarters --panel office` (`orca plugin list` shows the key of
your copy).

If your agents run on an Orca server your desktop is paired with (it appears under
`orca host list` as `orca server <name>`), install the plugin on the desktop: it reads the
server's agents for you (see [Access and privacy](#access-and-privacy)).

## Using the office

- **Office** shows live agents. Click a person or desk to see the task. Drag to pan, scroll
  to zoom, double-click to reset. **Back to floor** or Escape closes the details.
- **Roster** lists everyone, even when the twelve desks and lounge fill up. It works without
  3D. HQ remembers your view and skips loading the scene when you start in Roster.
- **All** or a **status count** opens that list right on the floor, or filters it in Roster.
  Each row shows the workspace above the task, with agent, branch and host below.
  Search by project, task, agent or host, or choose a workspace. Use the arrow keys, Home and End to
  move between rows. Select a row for details or **Open in Orca** to visit a local agent.
- **Need you** shows waiting and blocked agents, oldest first. **Camera tour** visits them in
  that order. For paired servers, the time is the last update, not a measured wait.
- **Not live** means a source couldn't be reached. Its last known agents stay under **All**
  but don't occupy desks, count toward live totals or enter the tour. A successful empty
  response clears them.
- **Office** shows the project under each agent’s name, falling back to the workspace when
  no project is available. Choose **Settings → Name tags → Tag shows → Project** to put the
  project first. Select an agent for its full workspace and branch.
- **Settings** lets you choose a hub, your CEO avatar, name tags, breaks, camera, light,
  weather, skyline, Christmas tree, activity ticker, local notifications and battery saver.

The office illustrates agent status. The gestures and games aren't records of actual activity.

## Access and privacy

Orca labels this plugin **Full access** because its background worker runs with your user
account's permissions. It can read files, access the network and run programs. The five
listed permissions describe what HQ asks Orca to do, not a sandbox around that code.

HQ reads workspaces and agent status (`workspace:read`, `agent:read`). It can show a local
task and workspace in a desktop notification (`notifications:show`); turn this off in
**Settings → View** (`storage:own`). **Open in Orca** focuses a terminal or workspace
(`workspace:write`), never types in it. **Open Agent Headquarters** uses the local Orca
command to find and display this plugin's panel. If the full roster is unavailable, HQ
tries the focused workspace.

Agents on Orca servers your desktop is paired with (`orca environment list`) don't reach plugins
through Orca's plugin API, so the worker also runs the `orca` command that ships with Orca:
`orca environment list --json`, then `orca agent list --json --environment <server>` for each
server, about every 10 seconds while the panel is visible. Both are read-only.

Notification preferences use Orca’s plugin storage. Other settings and the daily counters use
panel local storage when available; otherwise they last only for the current session. The daily
summary keeps only dates, counts and durations for up to 28 local calendar days, not tasks, agent IDs or
workspace names. These totals are not sent anywhere.

Separately, customizing a local agent stores its terminal or session ID, chosen nickname and visual
settings in panel local storage. Demo settings use separate sample IDs. HQ keeps up to 200 profiles.
Paired agent customizations last only for the panel session because remote IDs can include task titles. Inspect the source and Orca's approval prompt before installing.

The office targets 30 frames per second during movement and 15 while idle, and stops drawing
while the panel is off screen. Battery saver halves those targets, disables ambient occlusion,
renders at 1x pixel density and stops the name-tag animations. Ambient occlusion otherwise runs
at half resolution, and idle shadow updates are throttled. If the device keeps falling well
behind the frame rate for several seconds, the office turns ambient occlusion off and then drops
to 1x pixel density for the rest of the session. Actual resource use and frame rates depend on
the device, scene, and number of agents; use battery saver if needed. The office honours the
system's reduced-motion setting: people settle in place instead of walking, and tags stop moving.

## Development

```sh
orca plugin validate .
orca plugin dev watch . --shot .orca/shots
orca plugin dev request . office.snapshot
orca plugin test .
```

The watch command loads code into Orca and may ask for approval; it reloads on changes and
saves panel screenshots while the panel is visible. `office.snapshot` shows the worker's
all-workspace roster. `orca plugin check .` validates the plugin but does not render this
HTML/Three.js panel; use the desktop app to check the actual scene.

| Path | Purpose |
|---|---|
| `worker/main.js`, `panel/agents.js` | Workspace snapshots and live agent roster. |
| `worker/notify.js` | Desktop notifications when an agent needs you, and "Open in Orca". |
| `worker/servers.js` | Agents on paired Orca servers, read with the `orca` command. |
| `worker/open-office.js` | Command palette and shortcut handler for opening this copy's office panel. |
| `panel/main.js`, `panel/index.html`, `panel/tags.js`, `panel/title.js` | Controls, details, name tags, and title cleanup shared with the worker. |
| `panel/office.js`, `panel/people.js` | Scene, camera, picking, avatars, lighting, and movement. |
| `panel/hubs.js`, `panel/hub-interior.js`, `panel/hub-programs.js` | Hub catalog and the eleven offices built in Three.js. |
| `panel/hub-commons.js`, `panel/hub-navigation.js` | Social areas and walking routes. |
| `panel/assets/`, `panel/vendor/three/` | Models, textures, the twelve city skylines, and vendored Three.js. |
| `tools/` | New York office and avatar build scripts and model sources. |
| `test/` | Worker and panel logic tests, run by `orca plugin test .`. |
| `docs/images/` | README screenshots. |

The New York office is built with Blender from `panel/assets/office/layout.json` and
`tools/build_office.py`; the other offices are built in Three.js. To rebuild New York
(Blender 5.3 and Node for glTF Transform):

```sh
tools/fetch_sources.sh
Blender -b -P tools/build_office.py -- preview .orca/shots/preview.png
Blender -b -P tools/build_office.py -- bake 2048 256
```

## Contributing

Want to make the office more fun? Open a pull request. Small, delightful changes are welcome:
new gestures, hangouts, office events (a pizza party, a fire drill), seasonal decor, or ideas for
what agents do while they wait. A good PR keeps these ground rules:

- Run `orca plugin validate .` and `orca plugin test .` before you push.
- Check the scene in the Orca desktop app, not only in a browser: `orca plugin dev watch .`.
- Keep it read-only where you can; ask for a new permission only when a feature needs it, and say
  why in the PR.
- Respect reduced motion and battery saver, and keep new assets free to redistribute (see
  [asset credits](panel/assets/CREDITS.md)).

Open an issue first if you are unsure whether an idea fits.

## Credits and licensing

Agent Headquarters is free software under the [MIT License](LICENSE). Everything it ships is
free to use, change and share, including commercially: the people and motion are Microsoft
Rocketbox (MIT), three.js and meshoptimizer are MIT, the furniture, plants and textures are CC0
(Poly Haven, Innerscene), and the twelve city skylines are original illustrations under this
project's license. See [asset credits](panel/assets/CREDITS.md) for each source.

## Publishing

There is no submission form: the [community directory](https://orca.dev/plugins/add) lists any
public GitHub repository that has the `orca-plugin` topic, a `vX.Y.Z` tag matching the manifest's
version, a LICENSE file and a passing manifest, usually within an hour. Our status page is
[orca.dev/plugins/ozzy-e/agent-headquarters](https://orca.dev/plugins/ozzy-e/agent-headquarters).
The
[listing policy](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-listing-policy.md)
requires a free plugin, the publisher to be the repository owner, no tracking and no obfuscated
code. Listing-ready images live in `docs/listing/` (the manifest's icon, cover and screenshots);
`docs/images/` holds the README screenshots, install button and animated tour.

To release, bump `version` in `orca-plugin.json` in a PR. The **Plugin CI and release tags**
workflow validates and tests the plugin on PRs and on `main`. After the bump lands on `main`
and those checks pass, the workflow pushes the matching `vX.Y.Z` tag. Ordinary merges with
an already-tagged version do not publish anything, and rerunning the workflow never moves
an existing tag.

License notices for all bundled third-party code: [NOTICE.md](NOTICE.md).
