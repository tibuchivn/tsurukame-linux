// Runs before every test file. A test that logs in with the fake token 'token' must never
// touch the user's desktop state: not the OS keyring, not ~/.config/tsurukame and not the
// real log file. (Tests/offlineSync, settingsAndBrowse and syncProgress call
// Session.login('token'), which saves the token — before this file existed, every `npm test`
// overwrote the real WaniKani token in the keyring with the literal string "token".)
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'tsurukame-test-'))
process.env.TSURUKAME_NO_KEYRING = '1'
// Never let a test reach Mazii: the remote lookup is off unless a test asks for it.
process.env.TSURUKAME_NO_MAZII = '1'
process.env.XDG_CONFIG_HOME = dir
process.env.TSURUKAME_LOG = join(dir, 'server.log')
