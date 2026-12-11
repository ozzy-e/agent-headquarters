# Agent Headquarters

**Your agents have an office. You're the CEO.**

Agent Headquarters gives your Orca agents human-shaped avatars and brings them together
in a living 3D workplace. See who's at their desk, who's waiting for your input, and who's
taking a break. Pick an office, check in on your team, and get back to building.

No meetings required.

![Agent Headquarters showing example agents in the New York office](docs/images/office.png)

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

From GitHub:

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

- Choose from twelve US tech hub offices in **Settings**. Desks stay assigned when you switch.
  Executive offices, meeting tables, and lounges use furnishings and layouts suited to each hub.
- Working agents sit at their desks; agents needing attention are marked in amber or red, with a
  glyph as well as a colour. Their name tag hops when they start waiting. Press **need you** in the
  bar to see the attention queue, oldest first. Select any waiting or blocked agent for details,
  or use **Open in Orca** on a local row to jump directly to it. In the office, **Camera tour**
  glides to the next agent in the queue on each press. Finished agents can stay at their desks,
  relax, or mingle, depending on your settings.
- The CEO wears a business suit and works at a dedicated desk in the former rear workshop bay.
  Select the CEO or the executive desk for details.
  In **Settings → CEO avatar**, choose **Man** or **Woman**. The choice is shared across hubs.
- Selecting a person or desk brings the camera to them; **Back to floor** or Escape returns to the
  whole office. Drag the floor to pan, scroll to zoom, and double-click to reset. Hovering shows
  a compact card with the task, project, branch and wait time.
- Select a person, desk, or roster entry to see details; in the roster, arrow keys, Home and End
  move between agents. Press Escape or use × to close them.
- Use **Office / Roster** to switch between the 3D floor and a full-panel, scrollable roster.
  Headquarters remembers your view, and a panel opened in Roster does not load the 3D scene.
  The **Agents** tab opens the same list temporarily in Office. Search by name or task, filter by
  state, and choose a workspace to show one wing. With more than twelve agents, those without a
  desk hot-desk in the lounge and café while seats last; the roster lists everyone either way. Desk signals and tags
  carry the same state glyphs as the roster.
- A short activity line shows recent joins and state changes.
- When an agent starts needing you, a desktop notification names its task and workspace (switch it
  off in **Settings → Desktop notifications**). **Open in Orca** in the details card jumps to the
  agent's terminal; agents on paired servers live in another Orca, so they have no button.
- Each agent kind has its own colour, shared by its name tag, its desk accent and its person's
  clothes, so Claude Code, Codex and the rest are told apart at a glance.
- Agents react to what happens: a finished task brings a cheer, an agent that needs you
  waves from its desk, and a blocked one throws both arms up now and then.
- Finished agents who pair up at the ping-pong table or table football play rallies with a ball
  between them, and the winner cheers.
- **Settings** controls tags, breaks, camera, skyline, local time of day, lighting, weather,
  Christmas tree, the activity ticker, workspace grouping and battery saver. Each hub has its own
  colour grade: **Local time of day** follows the city's dawn, golden hour and dusk; **Lighting**
  adds fixed golden, overcast and night looks. **Weather** puts rain, snow or bright sun on the
  hub's windows.
- Name tags can show the agent, task, or project, and can be limited to active agents (working or
  waiting) or hidden. A per-project stripe and state glyph keep them readable without relying on
  colour alone.
- People glance at their screens, the door and each other; clothing, posture and hangout
  conversations vary by agent.

The scene is a visual representation of agent state, not evidence that an agent is actually
performing the depicted activity.

## Access and privacy

Agent Headquarters runs a trusted worker and requests `workspace:read`, `agent:read`,
`workspace:write`, `notifications:show` and `storage:own`. It lists workspaces and their agents to
build the roster, including agent tasks and workspace names. The worker shows a desktop
notification when an agent starts needing you and brings a workspace or terminal to the front when
you press **Open in Orca** (`workspace:write`). Your **Open Agent Headquarters** command or shortcut
uses the local Orca CLI to find this copy of the plugin and select its office panel. The worker never
sends commands to terminals. `storage:own` keeps the notification switch. If the all-workspace
snapshot is unavailable, the panel falls back to the focused workspace.

Agents on Orca servers your desktop is paired with (`orca environment list`) don't reach plugins
through Orca's plugin API, so the worker also runs the `orca` command that ships with Orca:
`orca environment list --json`, then `orca agent list --json --environment <server>` for each
server, about every 10 seconds while the panel is open. Both are read-only. Those agents show
up next to local ones; their "for N min" counts from their last update.

Settings are stored in the panel's local storage when available; otherwise they last only
for the current session. Inspect the source and Orca's approval prompt before installing.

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
`docs/images/` holds the README's 900×900 shots.

To release, bump `version` in `orca-plugin.json` in a PR. The **Plugin CI and release tags**
workflow validates and tests the plugin on PRs and on `main`. After the bump lands on `main`
and those checks pass, the workflow pushes the matching `vX.Y.Z` tag. Ordinary merges with
an already-tagged version do not publish anything, and rerunning the workflow never moves
an existing tag.

License notices for all bundled third-party code: [NOTICE.md](NOTICE.md).
