import test from 'node:test'
import assert from 'node:assert/strict'
import { getMemeWikiStats, lookupMeme } from '../lib/MemeWikiService.js'

test('cold-start queries wait for the same SQLite connection', async () => {
    const [first, entry, second] = await Promise.all([
        getMemeWikiStats(),
        lookupMeme('yyds'),
        getMemeWikiStats()
    ])
    assert.equal(first.ok, true)
    assert.equal(second.ok, true)
    assert.equal(second.total, first.total)
    assert.equal(entry?.title, 'YYDS')
})
