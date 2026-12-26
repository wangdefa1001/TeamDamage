/* eslint-disable camelcase */
import _ from 'lodash'
import fs from 'node:fs'
import gsCfg from '../../genshin/model/gsCfg.js'
import { MIAO_META } from './paths.js'
import {
  parseAdviceDamages,
  parseBuffList,
  parsePieData,
  parseRechargeInfo,
  parseTips0,
} from './teyvatParsers.js'

const miaoRes = MIAO_META
const roleMetaCache = new Map()

/** 转换队伍伤害计算请求数据为精简格式
 * @param {Object} raw 由提瓦特小助手 team 接口返回的 result
 * @param {Object} rolesData 键为角色中文名、值为内部面板数据
 * @returns {Object} 精简格式伤害数据
 */
async function simpleTeamDamageRes (raw, rolesData) {
  const { tm, total } = parseTips0(raw.zdl_tips0)
  const { pieData, pieColor } = parsePieData(raw.chart_data)

  // 寻找伤害最高的角色的元素属性，跳过绽放等非角色伤害来源
  const elem = _.map(_.filter(pieData, i => rolesData[i.char]), v => rolesData[v.char].element)[0] || ''

  const avatars = {}
  _.each(raw.role_list, role => {
    const panelData = rolesData[role.role]
    if (!panelData) return

    const roleMeta = readRoleMeta(role.role)
    const relicSet = _.pickBy(panelData.relicSet, i => i >= 2)
    let sets = { ...relicSet }
    if (Array.isArray(panelData.relics)) {
      let relics = _.map(
        _.filter(panelData.relics, r => _.keys(relicSet).includes(r.setName)),
        v => _.nth(String(v.icon || '').split('_'), -2)
      )
      relics = _.countBy(relics, v => v)
      sets = {}
      _.each(relics, (r, k) => {
        sets[k] = r < 4 ? 2 : 4
      })
    }

    const skills = []
    _.each(panelData.skills, skill => {
      skills.push({
        icon: getTalentPath(role.role, skill.icon, roleMeta),
        style: skill.style,
        level: skill.level,
      })
    })

    const weaponPath = panelData.weapon?.imgPath || getWeapon(panelData.weapon?.icon, roleMeta.weapon) || ''
    avatars[role.role] = {
      rarity: role.role_star,
      icon: panelData.icon,
      name: role.role,
      face: getFace(role.role),
      elem: panelData.element,
      cons: role.role_class,
      level: String(role.role_level || '').replace('Lv', ''),
      weapon: {
        icon: panelData.weapon?.icon,
        level: panelData.weapon?.level,
        rarity: panelData.weapon?.rarity,
        affix: panelData.weapon?.affix,
        imgPath: weaponPath,
      },
      relicSet,
      sets,
      cp: _.round(panelData.fightProp?.['暴击率'], 1),
      cd: _.round(panelData.fightProp?.['暴击伤害'], 1),
      key_prop: role.key_ability,
      key_value: role.key_value,
      recharge: { pct: '', same: 0, diff: 0 },
      skills,
    }
  })

  const rechargeMap = parseRechargeInfo(raw.recharge_info)
  for (const [name, info] of Object.entries(rechargeMap)) {
    if (!avatars[name]) continue
    avatars[name].recharge = info
  }

  const damages = parseAdviceDamages(raw.advice, step => logger.error(`奇怪的伤害：${JSON.stringify(step)}`))
  const buffs = parseBuffList(raw.buff, buff => logger.error(`奇怪的伤害：${JSON.stringify(buff)}`))
  const actions = typeof raw.combo_intro === 'string'
    ? raw.combo_intro.split(',').filter(Boolean)
    : []

  return {
    uid: raw.uid,
    elem,
    rank: String(raw.zdl_tips2 || ''),
    dps: raw.zdl_result,
    tm,
    total,
    pie_data: JSON.stringify(pieData),
    pie_color: JSON.stringify(pieColor),
    pie_data2: pieData,
    pie_color2: pieColor,
    avatars,
    actions,
    damages,
    buffs,
  }
}

function getWeapon (icon, weaponType) {
  if (!icon || !weaponType) return ''
  const weaponCfg = gsCfg.getdefSet('weapon', 'data')
  const name = _.findKey(weaponCfg?.Icon, v => v === icon)
  if (!name) return ''
  return `${weaponType}/${name}`
}

function getTalentPath (role, icon, roleMeta) {
  const weapon = roleMeta?.weapon || ''
  const talentCons = roleMeta?.talentCons || {}
  const type = String(icon || '').split('_')[1]
  const talentpath = `meta-gs/character/${role}/icons`

  switch (type) {
    case 'A':
      return `common/item/atk-${weapon}.webp`
    case 'S':
      if (!talentCons.e) return `${talentpath}/talent-e.webp`
      return `${talentpath}/${talentCons.e === 3 ? 'cons-3' : 'cons-5'}.webp`
    case 'E':
      if (!talentCons.q) return `${talentpath}/talent-q.webp`
      return `${talentpath}/${talentCons.q === 5 ? 'cons-5' : 'cons-3'}.webp`
  }
  return '未知'
}

function readRoleMeta (name) {
  if (roleMetaCache.has(name)) return roleMetaCache.get(name)
  let data = {}
  const file = `${miaoRes}/character/${name}/data.json`
  if (fs.existsSync(file)) {
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch (_) {
      data = {}
    }
  }
  roleMetaCache.set(name, data)
  return data
}

function getFace (role) {
  const miaoPath = `${miaoRes}/character/${role}/imgs/`
  return fs.existsSync(`${miaoPath}face-q.webp`) ? `${miaoPath}face-q.webp` : `${miaoPath}face.webp`
}

export default simpleTeamDamageRes
