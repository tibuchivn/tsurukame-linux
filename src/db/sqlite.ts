// `node:sqlite` is a Node 22.5+ builtin that Vite/Vitest do not recognise in their
// builtin list, so the import is resolved through createRequire at runtime.
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

type SqliteModule = typeof import('node:sqlite')

export const { DatabaseSync } = require('node:sqlite') as SqliteModule
export type Database = InstanceType<SqliteModule['DatabaseSync']>
