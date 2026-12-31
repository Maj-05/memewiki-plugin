import plugin from '../../lib/plugins/plugin.js'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { lookupMeme, formatMemeEntry, getMemeWikiStats, limitText, setLogger } from './lib/MemeWikiService.js'
import { extractMemeQuery } from './lib/MemeQueryGate.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CONFIG_FILE = path.join(__dirname, 'config', 'config.yaml')

setLogger(logger)

const defaults = { enabled: true, showUsage: true, maxLength: 600 }
let warned = false

function disableCommands(reason) {
    if (!warned) logger.warn?.(`[梗百科] ${reason}，已停用指令，请检查配置后重载插件`)
    warned = true
    return { ...defaults, enabled: false }
}

/** 只支持单层 key: value，不对字符串做隐式类型转换。 */
function loadConfig() {
    let raw
    try {
        raw = fs.readFileSync(CONFIG_FILE, 'utf8')
    } catch (e) {
        if (e.code === 'ENOENT') return { ...defaults }
        return disableCommands('无法读取配置')
    }

    const config = { ...defaults }
    const seen = new Set()
    for (const [index, line] of raw.split(/\r?\n/).entries()) {
        const entry = line.split('#', 1)[0].trim()
        if (!entry) continue
        const match = /^(enabled|showUsage|maxLength)\s*:\s*(.*)$/.exec(entry)
        const invalid = () => disableCommands(`配置第 ${index + 1} 行无效`)
        if (!match || seen.has(match[1])) return invalid()
        const [, key, value] = match
        seen.add(key)
        if (key === 'maxLength') {
            const n = Number(value)
            if (!/^\d+$/.test(value) || n < 1 || n > 4096) return invalid()
            config.maxLength = n
        } else {
            if (value !== 'true' && value !== 'false') return invalid()
            config[key] = value === 'true'
        }
    }
    warned = false
    return config
}

export class MemeWiki extends plugin {
    constructor() {
        super({
            name: '梗百科',
            dsc: '本地梗/缩写/黑话查询，词库 6696 条，零联网',
            event: 'message',
            priority: 5000,
            rule: [
                { reg: '^#梗百科统计$', fnc: 'stats' },
                { reg: '^#梗百科\\s*(.*)$', fnc: 'query' },
                { reg: '^#查梗\\s*(.*)$', fnc: 'query' }
            ]
        })
        this.config = loadConfig()
    }

    async query(e) {
        if (!this.config.enabled) return false
        const word = String(e.msg || '')
            .replace(/^#(梗百科|查梗)\s*/, '')
            .trim()
        if (!word) return e.reply('要查哪个词')

        const row = await lookupMeme(word)
        if (!row) {
            return e.reply(`词库里没收录「${word}」`)
        }

        let text = formatMemeEntry(row)
        if (!this.config.showUsage) {
            text = text.replace(/怎么用 \/ 怎么接：[\s\S]*?(?=\n出处与含义：|$)/, '')
        }
        return e.reply(limitText(text, this.config.maxLength))
    }

    async stats(e) {
        if (!this.config.enabled) return false
        const s = await getMemeWikiStats()
        if (!s.ok) return e.reply('词库不可用，暂时无法统计')
        return e.reply(`梗百科词库\n收录：${s.total} 条\n构建：${s.builtAt || '未知'}`)
    }
}

/**
 * 给别的插件用的预查接口
 * chatai 之类可以在拼 prompt 前调一下，命中就把返回文本塞进系统提示
 * @param {string} message 用户原话
 * @returns {Promise<string|null>} 命中返回「规则+词条」，未命中返回 null
 */
export async function precheckMeme(message) {
    const q = extractMemeQuery(message)
    if (!q) return null
    const row = await lookupMeme(q)
    if (!row) return null
    const { MEME_RULES } = await import('./lib/MemeWikiService.js')
    return MEME_RULES + '\n' + formatMemeEntry(row)
}

export { lookupMeme, formatMemeEntry, extractMemeQuery, getMemeWikiStats }
