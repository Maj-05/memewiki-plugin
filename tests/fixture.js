import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

export function seed(dir, rows = [['YYDS']]) {
    mkdirSync(join(dir, 'data'), { recursive: true })
    const db = new DatabaseSync(join(dir, 'data/memes.db'))
    try {
        db.exec('CREATE TABLE memes(title TEXT PRIMARY KEY, aliases TEXT, usage TEXT)')
        const insert = db.prepare('INSERT INTO memes VALUES (?, ?, ?)')
        for (const [title, aliases = null, usage = null] of rows) insert.run(title, aliases, usage)
    } finally {
        db.close()
    }
}
