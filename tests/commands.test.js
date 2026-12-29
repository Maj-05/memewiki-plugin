import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { seed } from './fixture.js'

async function loadPlugin(t, withData = true, maxLength = 600) {
    const root = mkdtempSync(join(tmpdir(), 'memewiki-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    mkdirSync(join(root, 'lib/plugins'), { recursive: true })
    writeFileSync(join(root, 'package.json'), '{"type":"module"}')
    writeFileSync(join(root, 'lib/plugins/plugin.js'), `
        globalThis.logger = {}
        export default class Plugin {
            constructor({ rule }) { this.rule = rule }
        }
    `)
    const dir = join(root, 'plugins/memewiki-plugin')
    if (withData) seed(dir, [['YYDS'], ['花🌿']])
    for (const file of ['index.js', 'lib']) {
        cpSync(new URL('../' + file, import.meta.url), join(dir, file), { recursive: true })
    }
    const { MemeWiki } = await import(pathToFileURL(join(dir, 'index.js')))
    const plugin = new MemeWiki()
    plugin.config.maxLength = maxLength
    // 按注册顺序分发，处理器返回 false 时继续匹配。
    return async (msg, enabled = true) => {
        plugin.config.enabled = enabled
        for (const { reg, fnc } of plugin.rule) {
            if (!new RegExp(reg).test(msg)) continue
            const result = await plugin[fnc]({ msg, reply: text => text })
            if (result !== false) return result
        }
        return false
    }
}

test('statistics and compact lookups share a cold start', async t => {
    const send = await loadPlugin(t)
    const [stats, first, second] = await Promise.all([
        send('#梗百科统计'), send('#梗百科yyds'), send('#查梗yyds')
    ])
    assert.match(stats, /^梗百科词库\n收录：[1-9]\d* 条\n构建：[^\n/\\]+$/)
    assert.match(first, /YYDS/)
    assert.equal(second, first)
    assert.equal(await send('#梗百科 统计'), await send('#查梗统计'))
})

test('disabled commands stay silent', async t => {
    const send = await loadPlugin(t)
    for (const msg of ['#梗百科统计', '#查梗yyds', '#梗百科yyds']) {
        assert.equal(await send(msg, false), false)
    }
})

test('empty queries ask for a word', async t => {
    const send = await loadPlugin(t)
    for (const msg of ['#梗百科', '#查梗', '#查梗   ']) {
        assert.equal(await send(msg), '要查哪个词')
    }
})

test('missing database gives a path-free status', async t => {
    const send = await loadPlugin(t, false)
    assert.equal(await send('#梗百科统计'), '词库不可用，暂时无法统计')
})

test('commands treat wildcards literally and respect Unicode boundaries', async t => {
    const send = await loadPlugin(t, true, '[梗百科]「花'.length + 1)
    assert.equal(await send('#查梗%'), '词库里没收录「%」')
    assert.equal(await send('#梗百科_'), '词库里没收录「_」')
    assert.equal(await send('#查梗花'), '[梗百科]「花…')
})
