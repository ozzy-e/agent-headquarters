// Agents on paired Orca servers. A desktop Orca can be paired with servers (`orca environment
// list`) whose agents its plugin API never reports; the `orca` command reads them with
// `orca agent list --environment <server>`. Read-only: nothing here writes to any Orca.

import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createSourceRoster } from './source-roster.js'

const CLI_TIMEOUT = 8000
const SERVERS_TTL = 60000 // re-read the paired servers this often

// The CLI that ships inside Orca, else whatever `orca` is on PATH.
const cliPath = () => {
  for (const dir of [process.env.ORCA_CLI_BIN_DIR, '/Applications/Orca.app/Contents/Resources/bin']) {
    if (dir && existsSync(join(dir, 'orca'))) return join(dir, 'orca')
  }
  return 'orca'
}

/** Runs `orca <args> --json` and resolves with its `result`; rejects on any failure. */
export function runOrca(args, signal) {
  return new Promise((resolve, reject) => {
    execFile(cliPath(), [...args, '--json'], { timeout: CLI_TIMEOUT, signal, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => {
      if (error) return reject(error)
      try {
        const answer = JSON.parse(stdout)
        if (answer?.ok === false) return reject(new Error(answer.error?.message ?? 'orca failed'))
        resolve(answer?.result ?? answer)
      } catch (parseError) {
        reject(parseError)
      }
    })
  })
}

/**
 * Remembers the paired servers for a while and lists each one's agents as office agents.
 * `run(args, signal)` is runOrca (replaceable in tests); `log` reports per-server failures.
 */
export function createServerReader(run = runOrca, log = () => {}) {
  let servers = []
  let serversAt = -Infinity
  const update = createSourceRoster('server')
  const listServers = async (signal) => {
    if (Date.now() - serversAt < SERVERS_TTL) return servers
    const { environments } = await run(['environment', 'list'], signal)
    signal?.throwIfAborted()
    servers = environments.map((env) => env.name ?? env.id).filter(Boolean)
    serversAt = Date.now()
    return servers
  }
  return async function readServers(signal) {
    let names
    try {
      names = await listServers(signal)
    } catch (error) {
      signal?.throwIfAborted()
      log(`environment list: ${error?.message ?? error}`)
      const roster = update([], false)
      roster.sources.push({ kind: 'server-discovery', id: 'paired', label: 'Paired host discovery', stale: true })
      return { servers, ...roster }
    }
    const perServer = await Promise.all(
      names.map(async (server) => {
        let agents = null
        try {
          const answer = await run(['agent', 'list', '--environment', server], signal)
          agents = answer.agents.filter((agent) => agent.agent).map((agent) => toOfficeAgent(server, agent))
        } catch (error) {
          log(`agent list --environment ${server}: ${error?.message ?? error}`)
        }
        return { id: server, label: server, agents }
      }),
    )
    signal?.throwIfAborted()
    return { servers: names, ...update(perServer, true) }
  }
}

// `orca agent list` rows in the shape agents.list gives the panel. Keys carry the server name so
// two servers (or a server and this Mac) never collide.
function toOfficeAgent(server, agent) {
  return {
    terminalId: `${server}:${agent.paneKey ?? agent.orcaSessionId ?? agent.title}`,
    sessionId: null,
    title: agent.title ?? null,
    agent: agent.agent,
    state: agent.state,
    stateStartedAt: agent.updatedAt ?? Date.now(),
    task: null,
    workspaceId: `${server}:${agent.worktreeId ?? agent.workspace}`,
    workspaceName: agent.workspace ?? '',
    project: agent.repo ?? null,
    branch: null,
    server,
  }
}
