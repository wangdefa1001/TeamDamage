/**
 * 提瓦特小助手「队伍伤害」计算封装
 *
 * 数据源：api.lelaer.com/ys/getTeamResult.php（微信小程序「提瓦特小助手」的伤害计算接口）
 * 面板数据来自 miao-plugin 的角色面板缓存（用户需先 #更新面板）。
 *
 * ── 接口实测结论（都是抓不到文档、只能试出来的，改动前先看这里）──────────────
 *
 * 1) 请求体：{ uid, server, role_data: [...] }，server 用小助手自己的写法
 *    （cn_gf01 / cn_qd01 / us / eur / asia / hk），见 teyvatServer()。
 *
 * 2) 服务端会拿 role_data **自己重算面板**，并不是照搬我们传的数值：
 *    - `attack` 完全被忽略；真正参与计算的是 `base_attack` + 圣遗物词条明细
 *      + 武器被动。传 attack=9999 结果一模一样。
 *    - `base_attack` 生效（改 1000→2000 面板攻击 1975→3225）。
 *    - `hp` / `defend` / `element` / `crit` / `crit_dmg` / `recharge` 是最终值，直接采用。
 *    - `weapon`（武器名）只用来查**被动**，武器白值与副词条服务端不算：
 *      换成不存在的武器名和换成白缨枪结果相同（都退化成“无被动”）。
 *      → 所以本地换武器必须自己修正 base_attack 与副词条，见 applyLoadoutMods()。
 *    - `weapon_class`（'精炼N阶'）生效，服务端按精炼档位套被动数值。
 *    - `role_class`（命座）、`ability1/2/3`（天赋等级）、`level` 均生效。
 *    - `artifacts`（如 '千岩牢固4' / 'A2+B2'）生效，服务端会套用 2/4 件套效果；
 *      名字不认识就当没有套装效果，但 artifacts_detail 里的词条照算。
 *    - `artifacts_detail[].maintips` 要用短名（'生命值'/'攻击力'/'火'/'暴击率'…），
 *      写 '火元素伤害加成' 这类长名不生效。
 *
 * 3) 自定义手法：顶层字段 `custom_combo`，格式是**扁平序列数组**：
 *      [角色序号, 技能码, 技能码, 角色序号, 技能码, ...]
 *    - 角色序号 = role_data 里的下标 + 1（1-based，字符串数字也认）；
 *      省略则沿用上一个角色，所以 [1,'e','q'] 表示 1 号角色 E 接 Q。
 *    - 技能码：`q`、`e`（默认 E）、`e1` 短按 E、`e2` 长按 E、`zj` 重击、
 *      `a1`…`aN` 普攻第 N 段（N 上限见返回的 custom[].skill 里 combo_num）。
 *    - **等待动作是嵌套数组** `['==', 秒数]`（不是字符串码）：`[1,'e',['==',0.5],'q']`
 *      → combo_intro 回 `玛薇卡E,等待0.5s,Q`。踩过的坑（都实测过）：
 *        · 秒数必须是 **number**，写成字符串 '0.5' 会被判成非法值 → 「暂不支持该队伍伤害计算」；
 *        · 所有角色都能等，不是玛薇卡专属（虽然只有它的 custom 面板里声明了「等」这个技能）；
 *        · 服务端不校验范围：0 / 负数 / 60 秒都收，等待会拉长轴长把 DPS 稀释，所以范围在本地卡；
 *        · 时长只在轴上按档位生效，0.1 与 0.5 有时算出同一个数；
 *        · 可以放在开头、可以连着写、跨角色后归属新角色；数组第三个元素被忽略。
 *    - 弓系角色的重击码：custom 面板里声明成 `gzj`（如夜兰），但**实际传 `gzj` 会被拒**，
 *      照常传 `zj` 才算得出来 —— 别照着面板字段改。
 *    - 非法码（'a' 裸写 / 'A' 大写 / 'zj2' / 'e9' / 'wait'）会让服务端 500 且返回**空 body**，
 *      所以这里在本地先把码规范化 + 校验，见 normalizeSkillCode()。
 *    - 只传 1 个动作时服务端会忽略自定义、回落默认手法，需要 ≥2 个动作。
 *    - 不传 custom_combo 就是服务端自带的推荐手法（返回 combo_intro 里）。
 *
 * 4) 返回 result 关键字段：zdl_result(DPS) / zdl_tips0(总伤与轴长文案) /
 *    zdl_tips2(评级 ACE/S/A/B) / zdl_tips3(超过百分比) / role_list(每人面板摘要) /
 *    chart_data + chart_color(输出占比饼图) / recharge_info(充能与球数) /
 *    advice(逐条伤害) / buff(逐条 buff) / combo_intro(手法文本) / custom(可选技能面板)。
 */

import fetch from 'node-fetch'
import { Character, Weapon, ArtifactSet } from '../../miao-plugin/models/index.js'
import {
  WAIT_MAX,
  WAIT_MIN,
  expandActionCodes,
  isWaitCode,
  normalizeSkillCode,
  parseArtisSets as parseArtisSetsPure,
  parseCombo as parseComboPure,
  parseLoadoutMods as parseLoadoutModsPure,
  parseTalent,
  serverErrorMsg,
  skillCodeLabel,
  teyvatServer,
} from './teyvatParsers.js'

export {
  WAIT_MAX,
  WAIT_MIN,
  expandActionCodes,
  isWaitCode,
  normalizeSkillCode,
  parseTalent,
  serverErrorMsg,
  skillCodeLabel,
  teyvatServer,
}

/** 小助手请求头（照小程序，缺 referer 会被拒） */
const TEYVAT_HEADERS = {
  'Content-Type': 'application/json',
  referer: 'https://servicewechat.com/wx2ac9dce11213c3a8/192/page-frame.html',
  'user-agent':
    'Mozilla/5.0 (Linux; Android 12; SM-G977N Build/SP1A.210812.016; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/86.0.4240.99 XWEB/4375 MMWEBSDK/20221011 Mobile Safari/537.36 MMWEBID/4357 MicroMessenger/8.0.30.2244(0x28001E44) WeChat/arm64 Weixin GPVersion/1 NetType/WIFI Language/zh_CN ABI/arm64 MiniProgramEnv/android',
}

const TEAM_API = 'https://api.lelaer.com/ys/getTeamResult.php'

/** miao 属性 key → 小助手/词条中文短名 */
const ATTR_CN = {
  hp: '生命值',
  hpPlus: '生命值',
  atk: '攻击力',
  atkPlus: '攻击力',
  def: '防御力',
  defPlus: '防御力',
  mastery: '元素精通',
  recharge: '元素充能效率',
  cpct: '暴击率',
  cdmg: '暴击伤害',
  heal: '治疗加成',
  pyro: '火',
  hydro: '水',
  cryo: '冰',
  electro: '雷',
  anemo: '风',
  geo: '岩',
  dendro: '草',
  phy: '物理',
}

/** 小助手元素伤害字段 → miao 元素 key */
const DMG_FIELDS = {
  fire_dmg: 'pyro',
  water_dmg: 'hydro',
  ice_dmg: 'cryo',
  thunder_dmg: 'electro',
  wind_dmg: 'anemo',
  rock_dmg: 'geo',
  grass_dmg: 'dendro',
  physical_dmg: 'phy',
}

/** 圣遗物部位顺序（小助手要中文部位名） */
const ARTI_POS = ['生之花', '死之羽', '时之沙', '空之杯', '理之冠']

/** 元素 key → 中文（模板里按中文选背景） */
export const ELEM_CN = {
  pyro: '火',
  hydro: '水',
  cryo: '冰',
  electro: '雷',
  anemo: '风',
  geo: '岩',
  dendro: '草',
}

/** 武器类型 → 中文（提示用，别把 catalyst 这种英文丢给用户看） */
const WEAPON_TYPE_CN = {
  sword: '单手剑',
  claymore: '双手剑',
  polearm: '长柄武器',
  bow: '弓',
  catalyst: '法器',
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const int = (v) => String(Math.round(num(v)))
const pct = (v) => `${Math.round(num(v) * 10) / 10}%`
const unpct = (v) => num(String(v ?? '').replace('%', ''))

/**
 * 统一的 POST 请求封装（复用 timeout / JSON 解析 / 错误码提取逻辑）
 */
async function postTeamDamage (body, timeout, opts) {
  const {
    networkErrMsg,
    parseErrMsg,
    emptyBodyMsg,
    checkZdlResult,
  } = opts

  let text = ''
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    const res = await fetch(TEAM_API, {
      method: 'POST',
      headers: TEYVAT_HEADERS,
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    text = await res.text()
  } catch (_) {
    return { ok: false, msg: networkErrMsg }
  } finally {
    clearTimeout(timer)
  }

  if (emptyBodyMsg && !text.trim()) {
    return { ok: false, msg: emptyBodyMsg }
  }

  let json
  try {
    json = JSON.parse(text)
  } catch (_) {
    return { ok: false, msg: parseErrMsg }
  }

  if (json.code !== 200 || !json.result) {
    return { ok: false, msg: serverErrorMsg(json) }
  }

  const r = json.result
  if (checkZdlResult) {
    if (!r.zdl_result && r.zdl_tips1) return { ok: false, msg: r.zdl_tips1 }
    if (!r.zdl_result) return { ok: false, msg: '小助手没能算出这套队伍的伤害' }
  }
  return { ok: true, result: r }
}

/**
 * 请求队伍伤害（自定义手法模式）
 * @param {object} body { uid, server, role_data, custom_combo? }
 * @param {number} [timeout] 毫秒
 * @returns {Promise<{ok: boolean, result?: object, msg?: string}>}
 */
export async function requestTeamDamage (body, timeout = 20000) {
  return postTeamDamage(body, timeout, {
    networkErrMsg: '提瓦特小助手请求失败，请稍后重试',
    parseErrMsg: '提瓦特小助手返回异常，请稍后重试',
    // 手法里出现服务端不支持的动作时，PHP 直接崩掉、返回空 body
    emptyBodyMsg: '小助手拒绝了这套手法（可能某个动作该角色用不了，比如普攻段数超了）',
    checkZdlResult: true,
  })
}

/**
 * FanSky_Qs 原版请求判定：code 200 + result 存在就算成功，
 * 不再把 zdl_tips1 当成「队伍不支持」主动拦截，交由上层尝试 buildAutoCombo 兜底。
 */
export async function requestTeamDamageFanSky (body, timeout = 20000) {
  return postTeamDamage(body, timeout, {
    networkErrMsg: '提瓦特小助手接口无法访问或返回错误',
    parseErrMsg: '提瓦特小助手接口无法访问或返回错误',
    emptyBodyMsg: '',
    checkZdlResult: false,
  })
}

/* ──────────────────────── 技能码 / 手法 / 换装（绑定 miao 模型） ──────────────────────── */

export function parseCombo (tokens, team) {
  return parseComboPure(tokens, team, (name) => Character.get(name))
}

export function parseArtisSets (text) {
  return parseArtisSetsPure(text, (name) => ArtifactSet.get(name))
}

export function parseLoadoutMods (list, charName = '') {
  return parseLoadoutModsPure(list, charName, {
    resolveWeapon: (name) => Weapon.get(name),
    resolveArtisSet: (name) => ArtifactSet.get(name),
  })
}

/** 武器副词条 key → 作用到 role_data 的方式 */
function applyWeaponBonus (roleData, key, value, sign) {
  const v = num(value) * sign
  if (!v) return
  switch (key) {
    case 'atkPct':
      // 服务端只认 base_attack，攻击% 折算成固定攻击（近似，对班尼特/九条等吃白值的拐位会有误差）
      roleData.base_attack = int(num(roleData.base_attack) * (1 + v / 100))
      break
    case 'hpPct':
      roleData.hp = int(num(roleData.hp) + num(roleData.base_hp) * (v / 100))
      break
    case 'defPct':
      roleData.defend = int(num(roleData.defend) + num(roleData.base_defend) * (v / 100))
      break
    case 'cpct':
      roleData.crit = pct(unpct(roleData.crit) + v)
      break
    case 'cdmg':
      roleData.crit_dmg = pct(unpct(roleData.crit_dmg) + v)
      break
    case 'mastery':
      roleData.element = int(num(roleData.element) + v)
      break
    case 'recharge':
      roleData.recharge = pct(unpct(roleData.recharge) + v)
      break
    case 'phy':
      roleData.physical_dmg = pct(unpct(roleData.physical_dmg) + v)
      break
    default:
      break
  }
}

/**
 * 武器等级上限。
 * 口径跟 miao 保持一致（1~2 星封顶 70，3 星及以上 90）。
 */
const weaponMaxLevel = (star) => (num(star) <= 2 ? 70 : 90)

/**
 * 把换装应用到 role_data（同时更新渲染用的 panel）
 * @returns {{labels: string[], warns: string[]}} labels 用于出图标注
 */
export function applyLoadoutMods (roleData, panel, mods, profile) {
  const labels = []
  const warns = []
  if (!mods || !Object.keys(mods).length) return { labels, warns }

  if (mods.cons !== undefined) {
    roleData.role_class = mods.cons
    if (panel) panel.cons = mods.cons
    labels.push(`${mods.cons}命`)
  }

  if (mods.level !== undefined) {
    roleData.level = mods.level
    if (panel) panel.level = mods.level
    labels.push(`Lv${mods.level}`)
  }

  if (mods.talent) {
    const [a, e, q] = mods.talent
    roleData.ability1 = a
    roleData.ability2 = e
    roleData.ability3 = q
    if (panel?.skills) {
      panel.skills.a.level = a
      panel.skills.e.level = e
      panel.skills.q.level = q
      panel.skills.a.style = a > (panel.skills.a.originLvl || 0) ? 'extra' : ''
      panel.skills.e.style = e > (panel.skills.e.originLvl || 0) ? 'extra' : ''
      panel.skills.q.style = q > (panel.skills.q.originLvl || 0) ? 'extra' : ''
    }
    labels.push(`天赋${a}/${e}/${q}`)
  }

  if (mods.weapon) {
    const newW = Weapon.get(mods.weapon)
    const oldW = Weapon.get(profile?.weapon?.name || roleData.weapon)
    if (!newW?.name) {
      warns.push(`没找到武器「${mods.weapon}」`)
    } else if (newW.type && profile?.weapon?.type && newW.type !== profile.weapon.type) {
      warns.push(`「${newW.name}」是${WEAPON_TYPE_CN[newW.type] || newW.type}，${roleData.role}用不了`)
    } else {
      const oldLevel = num(roleData.weapon_level) || 90
      const newLevel = Math.min(oldLevel, weaponMaxLevel(newW.star))
      const oldAttr = oldW?.calcAttr?.(oldLevel)
      const newAttr = newW.calcAttr?.(newLevel)
      if (oldAttr?.atkBase && newAttr?.atkBase) {
        roleData.base_attack = int(num(roleData.base_attack) - oldAttr.atkBase + newAttr.atkBase)
      }
      if (oldAttr?.attr?.key) applyWeaponBonus(roleData, oldAttr.attr.key, oldAttr.attr.value, -1)
      if (newAttr?.attr?.key) applyWeaponBonus(roleData, newAttr.attr.key, newAttr.attr.value, 1)

      roleData.weapon = newW.name
      roleData.weapon_level = newLevel
      if (panel?.weapon) {
        panel.weapon.name = newW.name
        panel.weapon.rarity = newW.star
        panel.weapon.level = newLevel
        panel.weapon.imgPath = `${newW.type}/${newW.name}`
      }
      labels.push(newW.name)
    }
  }

  if (mods.affix !== undefined) {
    roleData.weapon_class = `精炼${mods.affix}阶`
    if (panel?.weapon) panel.weapon.affix = mods.affix
    labels.push(`精${mods.affix}`)
  }

  if (mods.artis) {
    roleData.artifacts = mods.artis.map(s => `${s.name}${s.num}`).join('+')
    if (panel) {
      panel.relicSet = {}
      for (const s of mods.artis) panel.relicSet[s.name] = s.num
    }
    labels.push(mods.artis.map(s => `${s.num}${s.name}`).join('+'))
  }

  return { labels, warns }
}

/* ────────────────────────── miao 面板 → 小助手 role_data ────────────────────────── */

/** getArtisMark() 偶尔会因面板数据缺字段抛错，兜一下 */
function safeArtisMark (profile) {
  try {
    return profile.getArtisMark() || {}
  } catch (_) {
    return {}
  }
}

/** 构造 artifacts 字符串与 artifacts_detail 明细（两条口径共用） */
function buildArtifactsPayload (profile, artisMark) {
  const artifacts = Object.entries(artisMark.sets || {})
    .map(([name, cnt]) => `${name}${cnt}`)
    .join('+')

  const detail = []
  const artis = profile.artis?.artis || {}
  let idx = 0
  for (const key of Object.keys(artis)) {
    const arti = artis[key]
    if (!arti) continue
    const mark = artisMark.artis?.[key] || {}
    const item = {
      artifacts_name: arti.name || '',
      artifacts_type: ARTI_POS[idx] || '',
      level: num(arti.level),
      maintips: ATTR_CN[arti.main?.key] || '',
      mainvalue: String(mark.main?.value ?? '').replace(/,/g, ''),
    }
    const attrs = arti.attrs || {}
    let t = 0
    for (const attKey of Object.keys(attrs)) {
      t++
      const sub = attrs[attKey] || {}
      const value = String(mark.attrs?.[attKey]?.value ?? '').replace(/,/g, '')
      item[`tips${t}`] = `${ATTR_CN[sub.key] || ''}+${value}`
    }
    detail.push(item)
    idx++
  }
  return { artifacts, detail }
}

/**
 * miao profile → 小助手 role_data 项（xhh 自定义手法口径）
 */
export function profileToRoleData (profile, uid) {
  const attr = profile.attr || {}
  const base = profile.base || {}
  const artisMark = safeArtisMark(profile)
  const { artifacts, detail } = buildArtifactsPayload(profile, artisMark)

  const data = {
    uid: String(uid),
    role: profile.char?.name || profile.name,
    role_class: num(profile.cons),
    level: num(profile.level),
    weapon: profile.weapon?.name || '',
    weapon_level: num(profile.weapon?.level) || 90,
    weapon_class: `精炼${num(profile.weapon?.affix) || 1}阶`,

    hp: int(attr.hp),
    base_hp: int(base.hp),
    attack: int(attr.atk),
    base_attack: int(base.atk),
    defend: int(attr.def),
    base_defend: int(base.def),
    element: int(attr.mastery),

    crit: pct(attr.cpct),
    crit_dmg: pct(attr.cdmg),
    heal: pct(attr.heal),
    recharge: pct(attr.recharge),

    ability1: num(profile.talent?.a?.level) || 1,
    ability2: num(profile.talent?.e?.level) || 1,
    ability3: num(profile.talent?.q?.level) || 1,
    artifacts,
    artifacts_detail: detail,
  }

  for (const [field, key] of Object.entries(DMG_FIELDS)) {
    if (field === 'physical_dmg') continue
    data[field] = pct(profile.elem === key ? attr.dmg : 0)
  }
  data.physical_dmg = pct(attr.phy)
  return data
}

/**
 * miao profile → 出图用的角色面板
 */
export function profileToPanel (profile) {
  const attr = profile.attr || {}
  const artisMark = safeArtisMark(profile)
  const talent = profile.talent || {}

  const mkSkill = (key, iconPrefix) => {
    const t = talent[key] || {}
    return {
      icon: `${iconPrefix}_${profile.char?.name}`,
      level: num(t.level) || 1,
      originLvl: num(t.original) || 0,
      style: num(t.level) > num(t.original) ? 'extra' : '',
    }
  }

  return {
    id: profile.char?.id,
    name: profile.char?.name,
    star: profile.char?.star || 5,
    element: ELEM_CN[profile.elem] || '',
    elemKey: profile.elem,
    cons: num(profile.cons),
    level: num(profile.level),
    weapon: {
      name: profile.weapon?.name || '',
      rarity: num(profile.weapon?.star) || 4,
      affix: num(profile.weapon?.affix) || 1,
      level: num(profile.weapon?.level) || 90,
      type: profile.weapon?.type || '',
      imgPath: `${profile.weapon?.type || ''}/${profile.weapon?.name || ''}`,
    },
    fightProp: {
      暴击率: num(attr.cpct),
      暴击伤害: num(attr.cdmg),
      生命值: num(attr.hp),
      攻击力: num(attr.atk),
      防御力: num(attr.def),
      元素精通: num(attr.mastery),
      治疗加成: num(attr.heal),
      元素充能效率: num(attr.recharge),
    },
    skills: {
      a: mkSkill('a', 'Skill_A'),
      e: mkSkill('e', 'Skill_S'),
      q: mkSkill('q', 'Skill_E'),
    },
    relicSet: artisMark.sets || {},
  }
}

/* ───────────── FanSky_Qs 原版面板转换（无自定义手法时使用） ───────────── */

// 严格照搬 miao 的 Format：
// Format.int   = parseInt(d)（截断，不是四舍五入）
// Format.comma = parseFloat((num*1).toFixed(fix)) 后再插千分位
// Format.pct   = (num*1).toFixed(fix) + '%'（miao 的 attr 已是百分数，别再 ×100）
const fanInt = (v) => parseInt(v)
const fanComma = (v, fix = 0) => {
  const n = parseFloat((num(v) * 1).toFixed(fix))
  let [integer, decimal] = String.prototype.split.call(n, '.')
  integer = integer.replace(/\d(?=(\d{3})+$)/g, '$&,')
  return `${integer}${fix > 0 ? '.' + (decimal || '0'.repeat(fix)) : ''}`
}
const fanPct = (v) => `${(num(v) * 1).toFixed(1)}%`

/**
 * 照搬 FanSky_Qs 的 covProfileTeyvatData。
 * 无自定义手法时走这条路径，字段口径与原版完全一致。
 */
export function profileToRoleDataFanSky (profile, uid) {
  const a = profile.attr || {}
  const base = profile.base || {}
  const artisMark = safeArtisMark(profile)
  const { artifacts, detail } = buildArtifactsPayload(profile, artisMark)

  const attr = {}
  for (const key of ['hp', 'def', 'atk', 'mastery']) {
    const d = key === 'hp' ? 0 : 1
    attr[key] = fanComma(a[key], d)
    attr[`${key}Base`] = fanComma(base[key], d)
  }
  for (const key of ['cpct', 'cdmg', 'recharge']) {
    attr[key] = fanPct(a[key])
  }

  const data = {
    uid: String(uid),
    role: profile.char?.name || profile.name,
    role_class: profile.cons,
    level: profile.level,
    weapon: profile.weapon?.name || '',
    weapon_level: profile.weapon?.level,
    weapon_class: `精炼${profile.weapon?.affix}阶`,
    hp: fanInt(String(attr.hp ?? '').replace(/,/g, '')),
    base_hp: fanInt(String(attr.hpBase ?? '').replace(/,/g, '')),
    attack: fanInt(String(attr.atk ?? '').replace(/,/g, '')),
    base_attack: fanInt(String(attr.atkBase ?? '').replace(/,/g, '')),
    defend: fanInt(String(attr.def ?? '').replace(/,/g, '')),
    base_defend: fanInt(String(attr.defBase ?? '').replace(/,/g, '')),
    element: fanInt(String(attr.mastery ?? '').replace(/,/g, '')),
    crit: attr.cpct,
    crit_dmg: attr.cdmg,
    heal: fanPct(a.heal),
    recharge: attr.recharge,
    ability1: profile.talent?.a?.level,
    ability2: profile.talent?.e?.level,
    ability3: profile.talent?.q?.level,
    artifacts,
    artifacts_detail: detail,
  }

  // 原版这里直接用 a.dmg（不做物理回退），避免把物理伤害百分比灌进元素加成字段
  for (const [field, key] of Object.entries(DMG_FIELDS)) {
    data[field] = profile.elem === key ? fanPct(a.dmg) : fanPct(0)
  }
  data.physical_dmg = fanPct(a.phy)
  return data
}

/**
 * 小助手没给推荐轴（zdl_result 为空）时，用返回里的 custom[].skill 自动组一条默认轴。
 * 服务端对 custom_combo 的容忍度远高于内置推荐轴库，这样用户不写手法也能出图。
 * 若 custom 字段缺失或凑不到 2 个动作，则兜底给每位角色补一条 E+Q。
 */
export function buildAutoCombo (result, count = 4) {
  const customs = Array.isArray(result?.custom) ? result.custom : []
  const combo = []
  for (let i = 1; i <= Math.min(count, 4); i++) {
    const entry = customs.find(c => Number(c.role_no) === i) || customs[i - 1] || {}
    const skills = Array.isArray(entry.skill) ? entry.skill : []
    const pick = (re) => {
      const s = skills.find(skill => /^(e|e1|e2|q)$/.test(skill.skill_code) && re.test(skill.skill_code))
      return s ? s.skill_code : ''
    }
    const e = pick(/^e/)
    const q = pick(/^q/)
    if (e) combo.push(i, e)
    if (q) combo.push(i, q)
  }
  const actions = combo.filter(v => typeof v === 'string')
  if (actions.length < 2) {
    const generic = []
    for (let i = 1; i <= Math.min(count, 4); i++) generic.push(i, 'e', i, 'q')
    return generic
  }
  return combo
}
