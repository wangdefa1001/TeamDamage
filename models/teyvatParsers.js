/**
 * 纯函数解析与转换工具（零宿主 / 零网络依赖，可独立进行单元测试）
 *
 * 包含：
 * - UID → 小助手 server 映射与错误文案提取
 * - 自定义手法词法 / 语法解析（动作码、等待码、连写、重复次数）
 * - 换装描述解析（命座、精炼、天赋、等级、专武/武器、圣遗物套装）
 * - 小助手响应文本的安全解析（总伤提示、饼图、充能、逐条伤害、buff）
 */

/** 等待时长的本地限制（服务端不校验，0 和负数、60 秒都收，只会把结果算成没意义的数） */
export const WAIT_MIN = 0.1
export const WAIT_MAX = 20

const MAX_REPEAT = 20

const CN_NUM = { 零: 0, 〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 }

/**
 * 动作片段匹配表（按优先级，长写法在前）
 * 每项：[正则, (m) => 码数组]
 * - `a1`…`a9` 里的数字是普攻**第几段**（小助手语义），不是次数
 * - `zj` / `q` 后面的数字是**次数**（`重击5` 就是连点 5 次重击）
 * - `e1` 短按 / `e2` 长按
 * - `等0.5` 是**等待秒数**，出来的码是数组 `['==', 0.5]`
 */
const ACTION_PATTERNS = [
  [/^等(?:待)?\s*(\d+(?:\.\d+)?)\s*(?:[sS]|秒)?/, (m) => waitCode(m[1])],
  [/^(?:长按?|大)[eE]/, () => ['e2']],
  [/^(?:短按?|点|小)[eE]/, () => ['e1']],
  [/^(?:重击|蓄力攻击|蓄力|[zZ][jJ])\s*([1-9]\d?)?/, (m) => repeat('zj', m[1])],
  [/^(?:普攻|平[aA]|[aA])\s*([1-9])?/, (m) => [`a${m[1] || 1}`]],
  [/^(?:元素战技|战技)/, () => ['e']],
  [/^[eE]\s*([12])?/, (m) => [m[1] ? `e${m[1]}` : 'e']],
  [/^(?:大招|元素爆发|爆发|[qQ])\s*([1-9]\d?)?/, (m) => repeat('q', m[1])],
]

/** uid → 小助手 server 写法 */
export function teyvatServer (uid) {
  const first = String(uid || '')[0]
  if (first === '5') return 'cn_qd01'
  if (first === '6') return 'us'
  if (first === '7') return 'eur'
  if (first === '8') return 'asia'
  if (first === '9') return 'hk'
  return 'cn_gf01'
}

/**
 * 服务端非 200 时，拒绝原因不一定在 info/tips：
 * 实测 code 300 会把「暂不支持 XXX 的队伍伤害计算，正在全力适配中」塞在 result 字符串里。
 */
export function serverErrorMsg (json) {
  const candidates = [
    json?.info,
    json?.tips,
    json?.msg,
    typeof json?.result === 'string' ? json.result : '',
    json?.result?.zdl_tips1,
    json?.result?.zdl_tips0,
  ]
  return candidates.find(v => typeof v === 'string' && v.trim()) || '提瓦特小助手接口无法访问或返回错误'
}

/** 等待码：`['==', 秒数]`，秒数必须是 number（字符串会被服务端判非法） */
function waitCode (rawSec) {
  const sec = Math.round(Number(rawSec) * 100) / 100
  if (!Number.isFinite(sec) || sec < WAIT_MIN || sec > WAIT_MAX) return null
  return [['==', sec]]
}

/** 是不是等待码 */
export function isWaitCode (code) {
  return Array.isArray(code) && code[0] === '=='
}

function repeat (code, countRaw) {
  const n = countRaw ? Number(countRaw) : 1
  if (!Number.isFinite(n) || n < 1 || n > MAX_REPEAT) return null
  return Array.from({ length: n }, () => code)
}

/**
 * 把一段动作文本拆成技能码序列，非法返回 null
 * 支持：单个动作（`e` / `长E` / `a3` / `重击`）、连写（`eq` / `a1a2` / `ezj`）、
 *      次数（`重击5` / `q2` / `a1*3` / `e2x2` / `q3次`）、等待（`等0.5` / `等待0.5s`）
 * @returns {(string|['==', number])[] | null}
 */
export function expandActionCodes (raw) {
  const text = String(raw || '').trim()
  if (!text) return null

  // 通用重复后缀：*N / xN / ×N / N次（作用于前面整段）
  const rep = text.match(/^(.+?)\s*(?:[*xX×]\s*([1-9]\d?)|([1-9]\d?)\s*次)$/)
  if (rep) {
    const base = expandActionCodes(rep[1])
    const n = Number(rep[2] || rep[3])
    if (!base || n < 1 || n > MAX_REPEAT || base.length * n > MAX_REPEAT * 2) return null
    return Array.from({ length: n }, () => base).flat()
  }

  const codes = []
  let rest = text
  while (rest) {
    let matched = false
    for (const [re, toCodes] of ACTION_PATTERNS) {
      const m = rest.match(re)
      if (!m || !m[0]) continue
      const part = toCodes(m)
      if (!part) return null
      codes.push(...part)
      rest = rest.slice(m[0].length).replace(/^[\s+·、]+/, '')
      matched = true
      break
    }
    if (!matched) return null
  }
  return codes.length ? codes : null
}

/**
 * 规范化单个技能码：兼容大小写与中文写法，非法或含多个动作时返回 ''
 * 合法输出：q / e / e1 / e2 / zj / a1..a9（等待码是数组，不从这里出，走 expandActionCodes）
 */
export function normalizeSkillCode (raw) {
  const codes = expandActionCodes(raw)
  const only = codes?.length === 1 ? codes[0] : ''
  return typeof only === 'string' ? only : ''
}

/** 技能码 → 展示名（本地兜底用，正常走接口返回的 combo_intro） */
export function skillCodeLabel (code) {
  if (isWaitCode(code)) return `等待${code[1]}s`
  if (code === 'q') return 'Q'
  if (code === 'e') return 'E'
  if (code === 'e1') return '短E'
  if (code === 'e2') return '长E'
  if (code === 'zj') return '重击'
  if (/^a\d$/.test(code)) return code.toUpperCase()
  return code
}

/**
 * 解析手法 token 列表
 * 省略角色名时沿用上一个角色（和小程序、图里的写法一致）
 *
 * @param {string[]} tokens
 * @param {{name: string, no: number}[]} team role_data 顺序（no 为 1-based）
 * @param {(name: string) => ({name: string}|null|undefined)} [resolveChar] 可选角色解析器（用于别名）
 * @returns {{combo: (string|number|['==', number])[], actions: string[], error?: string}}
 */
export function parseCombo (tokens, team, resolveChar) {
  const combo = []
  const actions = []
  let cur = 0
  let realActions = 0

  const getChar = typeof resolveChar === 'function'
    ? resolveChar
    : (name) => team.find(t => t.name === name) || null

  const findNo = (name) => {
    const char = getChar(name)
    const std = char?.name || name
    const hit = team.find(t => t.name === std || t.name === name)
    return hit ? hit.no : 0
  }

  for (const token of tokens) {
    const raw = String(token || '').trim()
    if (!raw) continue

    // 先整体当动作试一次（纯 a1 / q / 重击5 / eq / 等0.5 这类）
    let codes = expandActionCodes(raw)
    let roleName = ''
    if (!codes) {
      // 角色名 + 动作：从右往左切，取最长能识别成角色名的前缀
      for (let i = raw.length - 1; i >= 1; i--) {
        const c = expandActionCodes(raw.slice(i))
        if (!c) continue
        const prefix = raw.slice(0, i)
        if (!getChar(prefix) && !findNo(prefix)) continue
        codes = c
        roleName = prefix
        break
      }
    }
    if (!codes) {
      if (/^等(?:待)?\s*\d/.test(raw)) {
        return {
          combo: [],
          actions: [],
          error: `等待时间只能写 ${WAIT_MIN} ~ ${WAIT_MAX} 秒，比如 等0.5`,
        }
      }
      return { combo: [], actions: [], error: `手法里的「${raw}」看不懂` }
    }

    if (roleName) {
      const no = findNo(roleName)
      if (!no) return { combo: [], actions: [], error: `手法里的「${roleName}」不在这支队伍里` }
      if (no !== cur) {
        combo.push(no)
        cur = no
      }
    } else if (!cur) {
      cur = 1
      combo.push(1)
    }
    for (const code of codes) {
      combo.push(code)
      if (!isWaitCode(code)) realActions++
      actions.push(`${team[cur - 1]?.name || ''}${skillCodeLabel(code)}`)
    }
  }

  if (!combo.length) return { combo: [], actions: [] }
  if (!realActions) {
    return { combo: [], actions: [], error: '手法里只有等待，还得写上要放的技能才行' }
  }
  if (actions.length < 2) {
    return { combo: [], actions: [], error: '自定义手法至少要写 2 个动作，只写 1 个的话小助手会忽略' }
  }
  return { combo, actions }
}

const clampTalent = (v) => Math.min(15, Math.max(1, Number(v)))

/**
 * 天赋写法 → [a, e, q]
 * 支持：
 * - 分隔写法：`10-13-13` / `10/13/13` / `9,10,10`
 * - 6 位连写：`101313` → [10, 13, 13]
 * - 3 位连写：`999` → [9, 9, 9]
 * - 1~2 位统一等级：`10` → [10, 10, 10]（需在 1..15 内）
 * 4 位（如 `1013`）和 5 位（如 `91010`）存在歧义，明确返回 null，不再静默误改成错误等级。
 */
export function parseTalent (text) {
  const s = String(text ?? '').replace(/[^\d\-/,，]/g, '')
  const parts = s.split(/[-/,，]+/).filter(Boolean)
  if (parts.length === 3) {
    const vals = parts.map(Number)
    if (vals.some(v => !Number.isFinite(v) || v < 1 || v > 15)) return null
    return vals.map(clampTalent)
  }
  if (parts.length !== 1) return null

  const digits = parts[0]
  if (digits.length === 6) {
    return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 6)].map(clampTalent)
  }
  if (digits.length === 3) {
    return digits.split('').map(clampTalent)
  }
  if (digits.length === 1 || digits.length === 2) {
    const v = Number(digits)
    if (!Number.isFinite(v) || v < 1 || v > 15) return null
    return [v, v, v]
  }
  return null
}

/**
 * '4千岩' / '千岩4' / '2追忆2如雷' / '千岩牢固4' / '绝缘'(不写件数按 4 件) → [{name, num}]
 * @param {string} text
 * @param {(name: string) => ({name?: string}|null|undefined)} resolveArtisSet
 */
export function parseArtisSets (text, resolveArtisSet) {
  const s = String(text || '').trim()
  if (!s || typeof resolveArtisSet !== 'function') return null

  if (!/\d/.test(s)) {
    const only = resolveArtisSet(s)
    return only?.name ? [{ name: only.name, num: 4 }] : null
  }
  const chunks = s.match(/\d+[^\d]+|[^\d]+\d+/g)
  if (!chunks) return null

  const sets = []
  let total = 0
  for (const chunk of chunks) {
    const m = chunk.match(/^(\d+)\s*(.+)$/) || chunk.match(/^(.+?)\s*(\d+)$/)
    if (!m) return null
    const [a, b] = [m[1], m[2]]
    const count = /^\d+$/.test(a) ? Number(a) : Number(b)
    const name = /^\d+$/.test(a) ? b : a
    const set = resolveArtisSet(String(name).trim())
    if (!set?.name) return null
    if (![2, 4, 5].includes(count)) return null
    const normalized = count === 5 ? 4 : count
    sets.push({ name: set.name, num: normalized })
    total += normalized
  }
  if (!sets.length || total > 5) return null
  return sets
}

/**
 * 解析单个角色的换装描述（「换」之后的部分）
 * @param {string[]} list 「换」分段后的描述
 * @param {string} [charName] 角色标准名，用于把裸写的「专武」补成「X专武」
 * @param {{resolveWeapon?: Function, resolveArtisSet?: Function}} [resolvers]
 * @returns {{mods: object, unknown: string[]}}
 */
export function parseLoadoutMods (list, charName = '', resolvers = {}) {
  const resolveWeapon = resolvers.resolveWeapon || (() => null)
  const resolveArtisSet = resolvers.resolveArtisSet || (() => null)
  const mods = {}
  const unknown = []

  for (const rawItem of list) {
    const item = String(rawItem || '').trim()
    if (!item) continue

    // 命座
    let m = item.match(/^(?:命座)?\s*([0-6零〇一二三四五六])\s*命?$/)
    if (m && /命/.test(item)) {
      mods.cons = m[1] in CN_NUM ? CN_NUM[m[1]] : Number(m[1])
      continue
    }
    // 精炼
    m = item.match(/^(?:精炼?|r|R)\s*([1-5])\s*(?:阶|精)?$/) || item.match(/^([1-5])\s*精(?:炼)?$/)
    if (m) {
      mods.affix = Number(m[1])
      continue
    }
    // 天赋
    m = item.match(/^(?:天赋|技能)\s*([\d\-/,，]+)$/)
    if (m) {
      const t = parseTalent(m[1])
      if (t) {
        mods.talent = t
        continue
      }
      unknown.push(`${item}（天赋请写 999 / 101313 / 10-13-13）`)
      continue
    }
    // 等级
    m = item.match(/^(?:等级)?\s*(\d{1,2})\s*级$/)
    if (m) {
      mods.level = Math.min(90, Math.max(1, Number(m[1])))
      continue
    }
    // 专武
    if (/^(?:专武|专属武器|专属)$/.test(item)) {
      const own = charName ? resolveWeapon(`${charName}专武`) : null
      if (own?.name) {
        mods.weapon = own.name
        continue
      }
      unknown.push(charName ? `${item}（没查到${charName}的专武，请直接写武器名）` : item)
      continue
    }
    // 武器（优先于套装解析）
    const weapon = resolveWeapon(item)
    if (weapon?.name) {
      mods.weapon = weapon.name
      continue
    }
    // 圣遗物套装
    const sets = parseArtisSets(item, resolveArtisSet)
    if (sets) {
      mods.artis = sets
      continue
    }
    unknown.push(item)
  }
  return { mods, unknown }
}

/* ────────────────────── 小助手响应安全解析 ────────────────────── */

/** 解析 zdl_tips0 → { tm, total } */
export function parseTips0 (tips0) {
  if (typeof tips0 !== 'string' || !tips0) return { tm: '', total: '' }
  const cleaned = tips0.replace(/你的队伍|，DPS为:/g, '')
  const [tm = '', total = ''] = cleaned.split('秒内造成总伤害')
  return { tm: tm.trim(), total: total.trim() }
}

/** 解析 chart_data → 按伤害降序排列的饼图数据与对应颜色 */
export function parsePieData (chartData) {
  if (!Array.isArray(chartData)) return { pieData: [], pieColor: [] }

  const entries = []
  for (const v of chartData) {
    if (!v || typeof v.name !== 'string') continue
    const [char = '', dmgText = ''] = v.name.split('\n')
    const damage = parseFloat(dmgText.replace(/[Ww万]/g, ''))
    entries.push({
      data: {
        char: char.trim(),
        damage: Number.isFinite(damage) ? damage : 0,
      },
      color: v.label?.color || v.color || '#888',
    })
  }
  entries.sort((a, b) => b.data.damage - a.data.damage)
  return {
    pieData: entries.map(e => e.data),
    pieColor: entries.map(e => e.color),
  }
}

/** 解析 recharge_info 数组 → { [charName]: { pct, same, diff } } */
export function parseRechargeInfo (rechargeInfo) {
  const map = {}
  if (!Array.isArray(rechargeInfo)) return map

  for (const item of rechargeInfo) {
    const text = item?.recharge
    if (typeof text !== 'string' || !text.includes('共获取同色球')) continue
    const [name, tmp = ''] = text.split('共获取同色球')
    if (!name || !tmp.includes('个，异色球')) continue
    const [sameRaw = '', diffRaw = ''] = tmp.split('个，异色球')
    const diffClean = diffRaw.split('个，无色球')[0].replace('个', '')
    const same = parseFloat(sameRaw)
    const diff = parseFloat(diffClean)
    map[name] = {
      pct: item.rate ?? '',
      same: Number.isFinite(same) ? Math.round(same * 10) / 10 : 0,
      diff: Number.isFinite(diff) ? Math.round(diff * 10) / 10 : 0,
    }
  }
  return map
}

/** 解析 advice 数组 → [[time, action, ...dmgs], ...] */
export function parseAdviceDamages (advice, onInvalid) {
  const damages = []
  if (!Array.isArray(advice)) return damages

  for (const step of advice) {
    const content = step?.content
    if (typeof content !== 'string' || !content.trim()) {
      onInvalid?.(step)
      continue
    }
    const spaceIdx = content.indexOf(' ')
    if (spaceIdx === -1) {
      damages.push(['-', content.trim().toUpperCase(), '-', '-', '-'])
      continue
    }
    const t = content.slice(0, spaceIdx)
    const s = content.slice(spaceIdx + 1)
    const parts = s.split('，')
    const a = parts[0] || ''
    let d
    if (parts.length === 1 || !parts[1]) {
      d = ['-', '-', '-']
    } else {
      const dmgs = parts[1].split(',')
      if (dmgs.length === 1) {
        const seg = dmgs[0].split('：')
        d = ['-', '-', seg[seg.length - 1] ?? '-']
      } else {
        d = dmgs.map(dd => {
          const seg = dd.split(':')
          return seg[seg.length - 1] ?? '-'
        })
      }
    }
    damages.push([t.replace('s', ''), a.toUpperCase(), ...d])
  }
  return damages
}

/** 解析 buff 数组 → [[time, buffName, detail], ...] */
export function parseBuffList (buffList, onInvalid) {
  const buffs = []
  if (!Array.isArray(buffList)) return buffs

  for (const buff of buffList) {
    const content = buff?.content
    if (typeof content !== 'string' || !content.trim()) {
      onInvalid?.(buff)
      continue
    }
    const spaceIdx = content.indexOf(' ')
    if (spaceIdx === -1) {
      buffs.push(['-', content.trim().toUpperCase(), ''])
      continue
    }
    const t = content.slice(0, spaceIdx)
    const tmp = content.slice(spaceIdx + 1)
    const [b = '', ...rest] = tmp.split('-')
    buffs.push([t.replace('s', ''), b.toUpperCase(), rest.join('-').toUpperCase()])
  }
  return buffs
}
