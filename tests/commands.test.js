import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { seed } from './fixture.js'

async function loadPlugin(t, withData = true, config, warnings = []) {
    const root = mkdtempSync(join(tmpdir(), 'memewiki-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    mkdirSync(join(root, 'lib/plugins'), { recursive: true })
    writeFileSync(join(root, 'package.json'), '{"type":"module"}')
    writeFileSync(join(root, 'lib/plugins/plugin.js'), `
        globalThis.logger = { warn() {} }
        export default class Plugin {
            constructor({ rule }) { this.rule = rule }
        }
    `)
    const dir = join(root, 'plugins/memewiki-plugin')
    if (withData) seed(dir, [['YYDS', null, '示例用法'], ['花🌿']])
    for (const file of ['index.js', 'lib']) {
        cpSync(new URL('../' + file, import.meta.url), join(dir, file), { recursive: true })
    }
    const { MemeWiki } = await import(pathToFileURL(join(dir, 'index.js')))
    if (config !== undefined) {
        mkdirSync(join(dir, 'config'))
        const file = join(dir, 'config/config.yaml')
        if (config === null) mkdirSync(file)
        else writeFileSync(file, config)
    }
    globalThis.logger.warn = message => warnings.push(message)
    const plugin = new MemeWiki()
    // 按注册顺序分发，处理器返回 false 时继续匹配。
    return async msg => {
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
    const send = await loadPlugin(t, true, ' enabled : false  # 关闭')
    for (const msg of ['#梗百科统计', '#查梗yyds', '#梗百科yyds']) {
        assert.equal(await send(msg), false)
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
    const send = await loadPlugin(t, true, 'maxLength: ' + ('[梗百科]「花'.length + 1))
    assert.equal(await send('#查梗%'), '词库里没收录「%」')
    assert.equal(await send('#梗百科_'), '词库里没收录「_」')
    assert.equal(await send('#查梗花'), '[梗百科]「花…')
})

test('boolean settings accept comments and keep missing defaults', async t => {
    const send = await loadPlugin(t, true, '# 示例\r\n enabled : true#开\r\n showUsage : false # 关闭')
    assert.equal((await send('#查梗yyds')).trimEnd(), '[梗百科]「YYDS」')
    const defaults = await loadPlugin(t)
    assert.match(await defaults('#查梗yyds'), /示例用法/)
})

test('both length boundaries work through commands', async t => {
    const short = await loadPlugin(t, true, 'maxLength: 1')
    assert.equal(await short('#查梗yyds'), '[…')
    const long = await loadPlugin(t, true, 'maxLength: 4096')
    assert.match(await long('#查梗yyds'), /示例用法/)
})

for (const [key, values] of [
    ['enabled', ['"false"', 'private-marker', '1', '', 'false\nenabled: true']],
    ['showUsage', ['0', "'false'", 'yes']],
    ['maxLength', ['0', '-1', '1.5', '4097', '9'.repeat(400), 'true', '"600"', '1e3']]
]) {
    test('invalid ' + key + ' disables commands without logging input', async t => {
        for (const value of values) {
            const warnings = []
            const send = await loadPlugin(t, true, key + ': ' + value + ' # private-marker', warnings)
            assert.equal(await send('#查梗yyds'), false)
            assert.equal(await send('#梗百科统计'), false)
            assert.equal(warnings.length, 1)
            assert.doesNotMatch(warnings[0], /private-marker|config\.yaml|[/\\]/)
        }
    })
}

test('read errors, unknown keys and malformed lines fail closed', async t => {
    for (const config of [null, 'enabld: false', 'enabled false']) {
        const warnings = []
        const send = await loadPlugin(t, true, config, warnings)
        assert.equal(await send('#梗百科统计'), false)
        assert.equal(warnings.length, 1)
        assert.doesNotMatch(warnings[0], /enabld|false|config\.yaml|[/\\]/)
    }
})
