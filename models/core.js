/**
 * 队伍伤害核心流程
 *
 * 计算/换装/手法逻辑移植自 xhh-TL-modules 的 team_damage 模块；
 * 出图仍走本插件原来的 resources/Teyvat/html.html 模板。
 */
import _ from 'lodash'
import { Character, Player } from '../../miao-plugin/models/index.js'
import puppeteer from '../../../lib/puppeteer/puppeteer.js'
import simpleTeamDamageRes from './simpleTeamDamageRes.js'
import { ReturnTeamArr } from './ReturnTeamArr.js'
import { BOT_ROOT, MIAO_RES, RES_PATH, TPL_FILE } from './paths.js'
import {
  applyLoadoutMods,
  buildAutoCombo,
  expandActionCodes,
  parseCombo,
  parseLoadoutMods,
  profileToPanel,
  profileToRoleData,
  profileToRoleDataFanSky,
  requestTeamDamage,
  requestTeamDamageFanSky,
  teyvatServer,
} from './teyvatDamage.js'

const TRAVELER = ['旅行者', '空', '荧', '萤']

/* ─────────────────────────── 输入解析（移植自 xhh） ─────────────────────────── */

/** 这个 token 是不是动作（手法）而不是队员 */
function isActionToken (token) {
  const raw = String(token || '').trim()
  if (!raw) return false
  if (expandActionCodes(raw)) return true
  for (let i = raw.length - 1; i >= 1; i--) {
    if (!expandActionCodes(raw.slice(i))) continue
    if (Character.get(raw.slice(0, i))) return true
  }
  return false
}

/** 把指令正文切成「队伍」与「手法」两段 */
function splitInput (text) {
  const raw = String(text || '')
    .split(/[\s,，、。|]+/)
    .map(s => s.trim())
    .filter(s => s && !s.startsWith('@'))

  // 「a1 3次」按空白切开后，把孤立的「N次」并回前一个 token
  const tokens = []
  for (const t of raw) {
    if (/^\d+\s*次$/.test(t) && tokens.length) {
      tokens[tokens.length - 1] += ` ${t}`
      continue
    }
    tokens.push(t)
  }

  const team = []
  const combo = []
  for (const token of tokens) {
    if (!combo.length && !isActionToken(token)) {
      team.push(token)
      continue
    }
    combo.push(token)
  }
  return { teamTokens: team, comboTokens: combo }
}

/** 队员 token → { name, mods, unknown }，token 形如「丝柯克换六命换精5」 */
function parseMember (token) {
  const parts = String(token || '')
    .split('换')
    .map(s => s.trim())
    .filter(Boolean)
  const name = parts.shift() || ''
  const stdName = Character.get(name)?.name || name
  const { mods, unknown } = parseLoadoutMods(parts, stdName)
  return { name, mods, unknown }
}

/* ─────────────────────────── 主流程 ─────────────────────────── */

/**
 * @param e 事件
 * @param {string} body 指令正文（队伍 + 可选手法）
 * @param {string} uid 查询 UID
 * @param {boolean} detail 是否展示伤害过程
 */
export async function team (e, body, uid, detail) {
  const { teamTokens, comboTokens } = splitInput(body)
  if (!teamTokens.length) {
    await e.reply('没认出队伍，写法：#队伍伤害 钟离,班尼特,香菱,行秋')
    return true
  }
  if (teamTokens.length > 4) {
    await e.reply('一支队伍最多 4 个人哦~')
    return true
  }

  // 保留原插件的队伍别名（如「神鹤万心」），单个 token 且无换装时才展开
  if (teamTokens.length === 1 && !teamTokens[0].includes('换')) {
    const alias = await ReturnTeamArr(teamTokens[0])
    if (alias?.length) teamTokens.splice(0, 1, ...alias.slice(0, 4))
  }

  const members = []
  for (const token of teamTokens) {
    const { name, mods, unknown } = parseMember(token)
    const char = Character.get(name)
    if (!char || char.game !== 'gs') {
      await e.reply(`认不出角色「${name}」，写全名或常用别名试试`)
      return true
    }
    if (TRAVELER.includes(char.name)) {
      await e.reply('旅行者的伤害小助手算不了~')
      return true
    }
    if (unknown.length) {
      await e.reply(
        `${char.name} 的「换${unknown.join('换')}」看不懂\n` +
          '支持：换武器名（讨龙 / 息灾 / 专武）/ 换4千岩 / 换绝缘 / 换2追忆2如雷 / 换六命 / 换精5 / 换天赋101313 / 换90级',
        true
      )
      return true
    }
    if (members.some(m => m.char.id === char.id)) {
      await e.reply(`队伍里重复出现了「${char.name}」`)
      return true
    }
    members.push({ char, mods })
  }

  // 有没有手法决定用哪套面板转换：
  // 无手法 → FanSky_Qs 原版 role_data 口径（服务端推荐轴）
  // 有手法 → xhh 口径（配合 custom_combo）
  const useFanSky = comboTokens.length === 0
  const roleOrder = members.map((m, idx) => ({ name: m.char.name, no: idx + 1 }))
  let custom = null
  if (!useFanSky) {
    const parsed = parseCombo(comboTokens, roleOrder)
    if (parsed.error) {
      await e.reply(
        `${parsed.error}\n` +
          '手法写法：角色名+动作，动作可写 e / 长e / 短e / q / 重击(zj) / a1~a6（普攻第N段）\n' +
          '同一角色连招可省略名字，也能连写或带次数：班尼特eq、重击5、a1*3\n' +
          '要等一下再放技能就写 等0.5（也可写 等待0.5s）',
        true
      )
      return true
    }
    custom = parsed.combo
  }

  const player = Player.create(String(uid))
  const roleData = []
  const panels = {}
  const modLabels = {}
  const warns = []
  const missing = []

  for (const member of members) {
    const profile = player.getProfile(member.char.id)
    if (!profile?.hasData) {
      missing.push(member.char.name)
      continue
    }
    const item = useFanSky
      ? profileToRoleDataFanSky(profile, uid)
      : profileToRoleData(profile, uid)
    const panel = profileToPanel(profile)
    const { labels, warns: modWarns } = applyLoadoutMods(item, panel, member.mods, profile)
    roleData.push(item)
    panels[member.char.name] = panel
    if (labels.length) modLabels[member.char.name] = labels
    warns.push(...modWarns)
  }

  if (missing.length) {
    await e.reply(`UID${uid} 缺少 ${missing.join('|')} 的面板\n请先 #更新面板 再来~`)
    return true
  }

  const modSummary = Object.entries(modLabels).map(([name, labels]) => `${name}：${labels.join(' / ')}`)
  const tips = [`UID${uid}：${members.map(m => m.char.name).join('|')}`]
  if (modSummary.length) tips.push(`换装：${modSummary.join('；')}`)
  if (warns.length) tips.push(`注意：${warns.join('；')}`)
  await e.reply(tips.join('\n'))

  const requestBody = { uid: String(uid), server: teyvatServer(uid), role_data: roleData }
  if (custom?.length) requestBody.custom_combo = custom

  logger.info(
    `[TeamDamage/${useFanSky ? 'fanSky' : 'xhh'}] UID${uid} ${members.map(m => m.char.name).join('|')}` +
      (custom ? ` 手法:${custom.map(c => (Array.isArray(c) ? `等${c[1]}s` : c)).join(' ')}` : '')
  )

  let res = useFanSky
    ? await requestTeamDamageFanSky(requestBody, 20000)
    : await requestTeamDamage(requestBody, 20000)

  // 无手法时服务端偶尔只给 tips 不给推荐轴：用返回的角色技能表自动补一条轴重试，
  // 用户依然不用写手法也能出图。这是 FanSky_Qs 原版没有的兜底，只在失败时触发。
  let autoCombo = null
  if (useFanSky && res.ok && !res.result?.zdl_result) {
    logger.warn(`[TeamDamage/no-axis] UID${uid} ${members.map(m => m.char.name).join('|')}`)
    logger.warn(`[TeamDamage/request] ${JSON.stringify(requestBody)}`)
    const fallback = buildAutoCombo(res.result, members.length)
    if (fallback) {
      const retry = await requestTeamDamageFanSky({ ...requestBody, custom_combo: fallback }, 20000)
      if (retry.ok && retry.result?.zdl_result) {
        res = retry
        autoCombo = fallback
      }
    }
  }
  if (!res.ok) {
    await e.reply(`提瓦特小助手：${res.msg}`, true)
    return true
  }
  // 自动兜底也失败才如实回传服务端文案，不再误导用户「换个输出位」。
  if (!res.result.zdl_result) {
    await e.reply(
      `提瓦特小助手：${res.result.zdl_tips1 || res.result.zdl_tips0 || '这套队伍没算出伤害'}\n` +
        '如果小助手没收录这套队的推荐轴，可以在队伍后补一段自定义手法再试，写法见 #队伍伤害帮助',
      true
    )
    return true
  }
  if (autoCombo) {
    await e.reply('小助手没收录这套队的推荐轴，已自动套用默认轴出图；想更精确就补一段自定义手法')
  }

  // 用原插件的转换函数生成原模板需要的数据结构
  const data = await simpleTeamDamageRes(res.result, panels)
  for (const key in panels) {
    if (data.avatars?.[key] && panels[key].weapon?.imgPath) {
      data.avatars[key].weapon.imgPath = panels[key].weapon.imgPath
    }
  }

  const ScreenData = screenData(e, data, detail)
  const img = await puppeteer.screenshot('TeamDamage', ScreenData)
  await e.reply(img)
  return true
}

function screenData (e, data, detail) {
  const RoleData = JSON.parse(data.pie_data)
  const DamageMap = RoleData.map(item => item.damage)
  const total = DamageMap.reduce((prev, cur) => prev + cur, 0)
  const percent = DamageMap.map(item => (item / total).toFixed(2))
  const RoleColor = JSON.parse(data.pie_color)
  const NameChar = RoleData.map(item => item.char)
  const Result = { percent, RoleColor, NameChar }
  const Result2 = RoleData.reduce((acc, d, i) => {
    acc[d.char] = { name: d.char, damage: d.damage, color: RoleColor[i] }
    return acc
  }, {})

  return {
    version: 'standalone+xhh',
    YunzaiName: 'TeamDamage',
    YunzaiVersion: 'standalone+xhh',
    result: Result2,
    RoleData,
    quality: 100,
    AcgBg: '',
    Bing: Result,
    detail,
    data,
    cwd: BOT_ROOT,
    saveId: e.user_id,
    miaoRes: MIAO_RES,
    tplFile: TPL_FILE,
    pluResPath: `${RES_PATH}/`
  }
}
