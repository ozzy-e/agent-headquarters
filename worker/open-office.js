import { basename, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runOrca } from './servers.js'

const PLUGIN_ID = 'agent-headquarters'
const PANEL_ID = 'office'
const REPOSITORY = 'https://github.com/ozzy-e/agent-headquarters'

export async function openOffice(signal, run = runOrca, moduleUrl = import.meta.url) {
  try {
    signal?.throwIfAborted()
    const root = dirname(dirname(fileURLToPath(moduleUrl)))
    const keyDir = dirname(root)
    const hash = basename(root)
    // Orca loads managed installs from plugins/<qualified key>/<content hash>.
    // Development checkouts use the manifest publisher, which defaults to "local" here.
    const managed = basename(dirname(keyDir)) === 'plugins' && /^(?:[a-f0-9]{32}|[a-f0-9]{64})$/.test(hash)
    const key = managed ? basename(keyDir) : `local.${PLUGIN_ID}`
    const { plugins } = await run(['plugin', 'list', '--environment', 'local'], signal)
    const matches = Array.isArray(plugins) ? plugins.filter((entry) => entry?.pluginKey === key) : []
    const [plugin] = matches
    const sameInstall = managed
      ? plugin?.isDev === false && plugin.source?.contentHash === hash
      : plugin?.isDev === true && plugin.repository === REPOSITORY
    if (matches.length !== 1 || !key.endsWith(`.${PLUGIN_ID}`) || !sameInstall ||
        !Array.isArray(plugin.panels) || !plugin.panels.some((panel) => panel?.id === PANEL_ID)) {
      throw new Error('The local Orca plugin list could not verify this copy.')
    }
    // Unlike toggling the sidebar, this selects the exact tab and does not take OS focus.
    signal?.throwIfAborted()
    await run(['plugin', 'open', key, '--panel', PANEL_ID, '--environment', 'local'], signal)
  } catch (error) {
    throw new Error(`Could not open Agent Headquarters: ${error?.message ?? error}`, { cause: error })
  }
}
