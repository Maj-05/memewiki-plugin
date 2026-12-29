import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { seed } from './fixture.js'

async function service(t, rows) {
    const dir = mkdtempSync(join(tmpdir(), 'meme-service-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}')
    cpSync(new URL('../lib', import.meta.url), join(dir, 'lib'), { recursive: true })
    if (rows) seed(dir, rows)
    const api = await import(pathToFileURL(join(dir, 'lib/MemeWikiService.js')))
    let warnings = 0, opens = 0
    api.setLogger({ warn() { warnings++ }, debug() { opens++ } })
    return { ...api, dir, counts: () => [warnings, opens] }
}

test('prefix uses literal characters', async t => {
    const { lookupMeme } = await service(t, [['ab'], ['a%字'], ['a_字']])
    for (const q of ['%', '_', '%%', '__']) assert.equal(await lookupMeme(q), null)
    for (const q of ['A%', 'A_']) assert.equal((await lookupMeme(q)).title, q.toLowerCase() + '字')
})

test('match stages and ties are independent of insertion order', async t => {
    const rows = [['catZ', 'pet'], ['catA', 'pet,cat'], ['cat'], ['petal'], ['xxcatAyy'], ['Zfoo'], ['Afoo']]
    for (const order of [rows, rows.slice().reverse()]) {
        const { lookupMeme } = await service(t, order)
        for (const [q, expected] of [
            ['cat', 'cat'], ['PET', 'catA'], ['ca', 'cat'], ['xxcatA', 'xxcatAyy'],
            ['catZcatA', 'catA'], ['foo', 'Afoo'], ['oo', 'Afoo'], ['o', null]
        ]) assert.equal((await lookupMeme(q))?.title ?? null, expected, q)
    }
})

test('missing database warns once and recovers on concurrent requests', async t => {
    const api = await service(t)
    for (let i = 0; i < 3; i++) {
        assert.equal((await api.getMemeWikiStats()).ok, false)
        assert.equal(await api.lookupMeme('yyds'), null)
    }
    assert.deepEqual(api.counts(), [1, 0])
    seed(api.dir)
    const [stats, row] = await Promise.all([api.getMemeWikiStats(), api.lookupMeme('yyds')])
    assert.equal(stats.total, 1)
    assert.equal(row.title, 'YYDS')
    assert.deepEqual(api.counts(), [1, 1])
})

test('field limits preserve surrogate pairs', async t => {
    const { formatMemeEntry } = await service(t)
    const text = formatMemeEntry({ title: '样例', tags: 'a'.repeat(119) + '🌿' })
    assert.ok(text.isWellFormed())
    assert.ok(text.endsWith('…'))
})

test('an incomplete database can be populated after the first open', async t => {
    const api = await service(t)
    mkdirSync(join(api.dir, 'data'))
    writeFileSync(join(api.dir, 'data/memes.db'), '')
    assert.equal((await api.getMemeWikiStats()).ok, false)
    assert.equal(await api.lookupMeme('yyds'), null)
    seed(api.dir)
    assert.equal((await api.lookupMeme('yyds')).title, 'YYDS')
    assert.deepEqual(api.counts(), [1, 1])
})
