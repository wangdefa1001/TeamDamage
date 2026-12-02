/* eslint-disable camelcase */
import _ from 'lodash'
import fs from 'node:fs'
import gsCfg from '../../genshin/model/gsCfg.js'
import { MIAO_META } from './paths.js'

let roleData = {}
const miaoRes = MIAO_META

/** 转换队伍伤害计算请求数据为精简格式
 * @param {Object} raw 由提瓦特小助手 team 接口返回的 result
 * @param {Object} rolesData 键为角色中文名、值为内部面板数据
 * @returns {Object} 精简格式伤害数据
 */
async function simpleTeamDamageRes (raw, rolesData) {
  const [tm, total] = raw.zdl_tips0.replace(/你的队伍|，DPS为:/g, '').split('秒内造成总伤害')
  let pieData = []
  const pieColor = []
  _.each(raw.chart_data, v => {
    const name_split = v.name.split('\n')
    pieData.push({
      char: name_split[0],
      damage: parseFloat(name_split[1].replace('W', ''))
    })
    pieColor.push(v.label?.color || v.color || '#888')
  })
  pieData = _.sortBy(pieData, 'damage').reverse()

  // 寻找伤害最高的角色的元素属性，跳过绽放等伤害来源
  const elem = _.map(_.filter(pieData, i => rolesData[i.char]), v => rolesData[v.char].element)[0]

  const avatars = {}
  _.each(raw.role_list, role => {
    const panelData = rolesData[role.role]
    if (!panelData) return

    const relicSet = _.pickBy(panelData.relicSet, i => i >= 2)
    let relics = _.map(_.filter(panelData.relics, r => _.keys(relicSet).includes(r.setName)), v => _.nth(v.icon.split('_'), -2))
    relics = _.countBy(relics, v => v)
    const sets = {}
    _.each(relics, (r, k) => {
      sets[k] = r < 4 ? 2 : 4
    })

    const skills = []
    _.each(panelData.skills, skill => {
      skills.push({
        icon: getTalentPath(role.role, skill.icon),
        style: skill.style,
        level: skill.level
      })
    })

    const weaponPath = getWeapon(panelData.weapon.icon) || ''
    avatars[role.role] = {
      rarity: role.role_star,
      icon: panelData.icon,
      name: role.role,
      face: getFace(role.role),
      elem: panelData.element,
      cons: role.role_class,
      level: role.role_level.replace('Lv', ''),
      weapon: {
        icon: panelData.weapon.icon,
        level: panelData.weapon.level,
        rarity: panelData.weapon.rarity,
        affix: panelData.weapon.affix,
        imgPath: weaponPath
      },
      relicSet,
      sets,
      cp: _.round(panelData.fightProp['暴击率'], 1),
      cd: _.round(panelData.fightProp['暴击伤害'], 1),
      key_prop: role.key_ability,
      key_value: role.key_value,
      skills
    }
  })

  _.each(raw.recharge_info, rechargeData => {
    const [name, tmp] = rechargeData.recharge.split('共获取同色球')
    let [same, diff] = tmp.split('个，异色球')
    if (diff.split('个，无色球').length === 2) {
      diff = diff.split('个，无色球')[0]
    }
    if (!avatars[name]) return
    avatars[name].recharge = {
      pct: rechargeData.rate,
      same: _.round(parseFloat(same), 1),
      diff: _.round(parseFloat(diff.replace('个', '')), 1)
    }
  })

  const damages = []
  for (const step of raw.advice) {
    if (!step.content) {
      logger.error(`奇怪的伤害：${step}`)
      continue
    }
    const [t, s] = step.content.split(' ')
    const a = s.split('，')[0]
    let d = []
    if (s.split('，').length === 1) {
      d = ['-', '-', '-']
    } else {
      const dmgs = s.split('，')[1]
      if (dmgs.split(',').length === 1) {
        d = ['-', '-', _.last(dmgs.split(',')[0].split('：'))]
      } else {
        d = []
        _.each(dmgs.split(','), dd => {
          d.push(_.last(dd.split(':')))
        })
      }
    }
    damages.push([t.replace('s', ''), _.toUpper(a), ...d])
  }

  const buffs = []
  for (const buff of raw.buff) {
    if (!buff.content) {
      logger.error(`奇怪的伤害：${buff}`)
      continue
    }
    const [t, tmp] = buff.content.split(' ')
    const b = tmp.split('-')[0]
    const bd = _.tail(tmp.split('-')).join('-')
    buffs.push([t.replace('s', ''), _.toUpper(b), _.toUpper(bd)])
  }

  return {
    uid: raw.uid,
    elem,
    rank: raw.zdl_tips2,
    dps: raw.zdl_result,
    tm,
    total,
    pie_data: JSON.stringify(pieData),
    pie_color: JSON.stringify(pieColor),
    pie_data2: pieData,
    pie_color2: pieColor,
    avatars,
    actions: raw.combo_intro.split(','),
    damages,
    buffs
  }
}

function getWeapon (icon) {
  const weaponCfg = gsCfg.getdefSet('weapon', 'data')
  const name = _.findKey(weaponCfg.Icon, v => v === icon)
  if (!name) return false
  return `${roleData.weapon}/${name}`
}

function getTalentPath (role, icon) {
  // 每个角色只读一遍
  if (_.isEmpty(roleData) || roleData.name != role) roleData = readJson(role)

  const weapon = roleData.weapon
  const talentCons = roleData.talentCons
  const type = icon.split('_')[1]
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

function readJson (name) {
  let data = {}
  const file = `${miaoRes}/character/${name}/data.json`
  if (fs.existsSync(file)) {
    data = JSON.parse(fs.readFileSync(file, 'utf8'))
  }
  return data
}

function getFace (role) {
  const miaoPath = `${miaoRes}/character/${role}/imgs/`
  return fs.existsSync(`${miaoPath}face-q.webp`) ? `${miaoPath}face-q.webp` : `${miaoPath}face.webp`
}

export default simpleTeamDamageRes
