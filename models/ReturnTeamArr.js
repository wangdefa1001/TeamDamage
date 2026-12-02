import YAML from 'yaml'
import fs from 'node:fs'
import { CONFIG_PATH } from './paths.js'

const defaultFile = `${CONFIG_PATH}/default_SimpleTeamArr.yaml`
const customFile = `${CONFIG_PATH}/SimpleTeamArr.yaml`

/** 根据队伍别名返回角色列表
 * @param {string} teamName 用户输入的单个词
 * @returns {string[]} 角色名数组
 */
export async function ReturnTeamArr (teamName) {
  if (typeof teamName !== 'string') return []
  const file = fs.existsSync(customFile) ? customFile : defaultFile
  const teamlist = YAML.parse(fs.readFileSync(file, 'utf8'))

  let result = []
  Object.keys(teamlist).forEach(key => {
    const entry = teamlist[key]
    if (teamName === key) {
      result = Array.isArray(entry) ? entry : entry.chars || []
    } else if (entry && entry.alias && entry.alias.includes(teamName)) {
      result = entry.chars || []
    }
  })
  return result
}
