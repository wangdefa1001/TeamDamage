import path from 'node:path'
import { fileURLToPath } from 'node:url'

const cwd = process.cwd().replace(/\\/g, '/')

/** 插件根目录（从本文件位置解析，改文件夹名也不会失效） */
export const PLUGIN_ROOT = path
  .dirname(path.dirname(fileURLToPath(import.meta.url)))
  .replace(/\\/g, '/')

/** 伤害面板模板目录 */
export const RES_PATH = `${PLUGIN_ROOT}/resources/Teyvat`

/** 队伍别名配置目录 */
export const CONFIG_PATH = `${PLUGIN_ROOT}/config`

/** Yunzai / Miao-Yunzai 运行目录 */
export const BOT_ROOT = cwd

/** miao-plugin 资源目录（图片、面板数据仍依赖 miao-plugin） */
export const MIAO_RES = `${cwd}/plugins/miao-plugin/resources/`

/** miao-plugin meta-gs 目录 */
export const MIAO_META = `${cwd}/plugins/miao-plugin/resources/meta-gs`

/** 伤害渲染模板 */
export const TPL_FILE = `${RES_PATH}/html.html`
