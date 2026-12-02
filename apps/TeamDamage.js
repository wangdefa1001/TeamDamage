/* eslint-disable camelcase */
import plugin from '../../../lib/plugins/plugin.js'
import puppeteer from '../../../lib/puppeteer/puppeteer.js'
import { team } from '../models/core.js'
import { RES_PATH } from '../models/paths.js'
import { HELP_DATA } from '../models/helpData.js'

/** 取被 @ 用户的 UID：优先读常见绑定缓存，再退回运行时接口 */
async function getAtUid (e) {
  if (!e.at) return ''
  let uid = ''
  try {
    uid = (await redis.get(`genshin:id-uid:${e.at}`)) ||
      (await redis.get(`Yz:genshin:mys:qq-uid:${e.at}`)) || ''
  } catch (err) {
    logger.warn(`[TeamDamage] 读取 @${e.at} 的绑定缓存失败：${err}`)
  }
  if (!uid) {
    try {
      const mys = await e.runtime?.getMysInfo?.('all')
      uid = mys?.uid || ''
    } catch (err) {
      logger.warn(`[TeamDamage] 获取 @${e.at} 的 UID 失败：${err}`)
    }
  }
  return String(uid)
}

/** 取当前用户自己的 UID */
async function getSelfUid (e) {
  let uid = e.user?._regUid || e.user?.uid
  if (!uid && typeof e.user?.getUid === 'function') {
    try {
      uid = e.user.getUid('gs')
    } catch (err) {
      logger.warn(`[TeamDamage] 获取绑定 UID 失败：${err}`)
    }
  }
  return uid ? String(uid) : ''
}

const USAGE = [
  '用法：#队伍伤害 角色1,角色2,角色3,角色4',
  '自定义手法：#队伍伤害 钟离,班尼特,香菱,行秋 钟离e,班尼特q,香菱q,行秋q,行秋e',
  '手法里能插等待：#队伍伤害 玛薇卡,班尼特 玛薇卡e,等0.5,q',
  '换装模拟：#队伍伤害 香菱换六命换精5换天赋101313,行秋换讨龙换4千岩',
  '加「详情」出逐条伤害表：#队伍伤害详情 ...',
  '完整说明：#队伍伤害帮助',
].join('\n')

export class TeamDamage extends plugin {
  constructor () {
    super({
      name: '队伍伤害（独立版·含手法与换装）',
      dsc: '提瓦特小助手队伍伤害（自定义手法 + 换装模拟，原模板出图）',
      event: 'message',
      priority: 3141,
      rule: [
        {
          reg: /^\s*#?队伍伤害(帮助|说明|教程|用法|怎么用|怎么玩)\s*$/,
          fnc: 'help'
        },
        {
          reg: /^\s*#?队伍伤害(详情|过程|全图)?\s*(\d{9})?\s*(.*)$/,
          fnc: 'teamDamage'
        }
      ]
    })
  }

  /** #队伍伤害帮助：手法与换装的使用手册图 */
  async help (e) {
    const qq = e.user_id || ''
    const now = new Date()
    const p2 = n => String(n).padStart(2, '0')
    const data = {
      ...HELP_DATA,
      uid: await getSelfUid(e),
      qq,
      qqname: e.sender?.card || e.sender?.nickname || String(qq),
      theme: 'light',
      bgImage: '',
      generatedAt: `${p2(now.getMonth() + 1)}-${p2(now.getDate())} ${p2(now.getHours())}:${p2(now.getMinutes())}`,
      ppath: `${RES_PATH}/`,
      scalePx: 1.4,
      saveId: qq,
      tplFile: `${RES_PATH}/team_damage/team_damage_help.html`
    }
    const img = await puppeteer.screenshot('TeamDamageHelp', data)
    await e.reply(img)
    return true
  }

  async teamDamage (e) {
    const match = e.msg.match(/^\s*#?队伍伤害(详情|过程|全图)?\s*(\d{9})?\s*(.*)$/)
    if (!match) return false

    const detail = !!match[1]
    let uid = match[2] ? match[2] : await getSelfUid(e)
    const body = String(match[3] || '').trim()

    if (!body) {
      await e.reply(USAGE, true)
      return true
    }

    if (e.at) {
      const atUid = await getAtUid(e)
      if (!atUid) {
        await e.reply(`QQ:${e.at} 尚未绑定uid~\n请该用户先【#绑定uid】`)
        return true
      }
      uid = atUid
    }

    if (!uid) {
      await e.reply('尚未绑定uid，请先【#绑定xxx】\n也可直接写：#队伍伤害100000000 钟离,班尼特,香菱,行秋')
      return true
    }

    await team(e, body, uid, detail)
    return true
  }
}
