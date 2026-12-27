# TeamDamage

[![Yunzai-Bot](https://img.shields.io/badge/Yunzai--Bot-Plugin-4c1?style=flat-square)](https://github.com/yunzai-bot/Yunzai-Bot)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![JavaScript](https://img.shields.io/badge/JavaScript-ESM-f7df1e?style=flat-square&logo=javascript&logoColor=black)](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript)

一个独立的 Yunzai 插件，用 **提瓦特小助手** 的接口计算原神队伍伤害，并用 FanSky_Qs 的原版模板出图。

从 [FanSky_Qs](https://gitee.com/FanSky_Qs/FanSky_Qs) 抽取队伍伤害功能独立而来，整合了 [xhh-TL-modules](https://gitee.com/longhengmu/xhh-TL-modules) 的**自定义手法**与**换装模拟**能力。

## 特性

- **双模式计算**：不写手法时走 FanSky_Qs 原版面板口径与服务端推荐轴；写了手法时切到 xhh 口径并附带 `custom_combo`，不会把「没收录推荐轴」误报成「换个输出位」。
- **自定义手法**：支持 E / 长按 E / Q / 重击 / 普攻段位 / 次数 / 等待，可连写、可省略角色名。
- **换装模拟**：换命座、精炼、天赋、等级、武器、圣遗物套装，结果同步到出图面板。
- **原版出图**：饼图、角色面板、逐条伤害表沿用 FanSky_Qs 的 `resources/Teyvat/html.html`。
- **帮助图**：独立的图文手册，深色金色风格，写法定位于 `resources/Teyvat/team_damage/`。

## 指令

| 指令 | 说明 |
| --- | --- |
| `#队伍伤害 钟离,班尼特,香菱,行秋` | 基础计算，走服务端推荐轴 |
| `#队伍伤害神鹤万心` | 使用 `config/default_SimpleTeamArr.yaml` 里的队伍别名 |
| `#队伍伤害117556563 钟离,班尼特` | 指定 UID |
| `#队伍伤害详情 钟离,班尼特,香菱,行秋` | 额外展示逐条伤害；`过程` / `全图` 同样触发 |
| `#队伍伤害 @某人 钟离,班尼特` | 查询被 @ 用户绑定的 UID |
| `#队伍伤害 钟离,班尼特 钟离长e,班尼特q` | 自定义手法 |
| `#队伍伤害 香菱换六命换精5,行秋换讨龙换4千岩` | 换装模拟 |
| `#队伍伤害帮助` | 图文手册；`说明` / `教程` / `用法` / `怎么用` 同样触发 |

队伍 1～4 人，角色名之间用逗号或空格分隔。

## 安装

1. 将本仓库放到机器人的 `plugins/TeamDamage/` 目录。
2. 在插件目录执行：

   ```bash
   pnpm install
   ```

   依赖：`lodash`、`node-fetch`、`yaml`。
3. 安装 [miao-plugin](https://github.com/yoimiya-kokomi/miao-plugin)，并给队里每个角色执行一次 `#更新面板`。
4. 重启机器人，发送 `#队伍伤害帮助` 验证。

## 前置依赖

| 依赖 | 用途 |
| --- | --- |
| miao-plugin | 角色面板缓存、角色/武器/圣遗物别名、角色图片 |
| `genshin/model/gsCfg.js` | 武器图标与角色元数据（机器人自带） |
| puppeteer | 渲染伤害图与帮助图（机器人自带） |

面板来自 miao-plugin 的缓存，不使用 Enka；角色没更新面板会提示缺谁。伤害数值由 `api.lelaer.com` 的服务端计算，插件只负责组装请求与出图。

## 手法写法

手法写在队伍后面，用空格或逗号隔开。

| 写法 | 含义 |
| --- | --- |
| `e` / `长e` / `短e` | 元素战技 / 长按 / 短按（也写 `e2` / `e1`） |
| `q` | 元素爆发 |
| `重击` / `zj` | 重击 |
| `a1`～`a6` | 普攻第 N 段（N 是段位，不是次数） |
| `重击5` / `q2` / `a1*3` | 次数 |
| `等0.5` | 等待 0.5 秒（范围 0.1～20 秒） |

- 省略角色名时沿用上一个角色：`班尼特q,e` = 班尼特 Q 接 E。
- 同一角色可连写：`班尼特eq`。
- 至少写 2 个动作，否则服务端会忽略自定义手法。

## 换装模拟

接在角色名后，可叠加：`换六命`、`换精5`、`换天赋101313`（也支持 `换天赋10-13-13`、`换天赋999`、`换天赋10`；4 位或 5 位歧义连写会报错提醒）、`换90级`、`换讨龙`、`换专武`、`换4千岩`、`换2追忆2如雷` 等。

换武器会按 miao 的武器数据修正白值与副词条；换套装只替换套装效果，词条沿用当前面板，因此结果是估算而非重新刷圣遗物。

## 开发与测试

```bash
npm run check   # JS 语法检查
npm test        # 纯函数解析器单元测试（使用 Node 内置 node:test，无需安装依赖）
```

## 配置

队伍别名在 `config/default_SimpleTeamArr.yaml`。需要自定义时复制为同目录下的 `config/SimpleTeamArr.yaml` 再修改，不会被插件更新覆盖。

## 常见问题

**Q：提示「提瓦特小助手接口无法访问或返回错误」？**
服务端可能临时不可用，稍后重试。插件不做本地兜底计算。

**Q：提示某角色缺少面板？**
先在机器人里对该角色执行 `#更新面板`，再重新查询。

**Q：算不出来的配队一定是不支持吗？**
不一定。服务端没收录推荐轴时也会回「暂不支持该队伍」，在队伍后补一段自定义手法通常就能算；插件现在不再一律提示「换输出位」。

**Q：帮助图字体不对？**
帮助图使用 `resources/fonts/HYWH-65W.ttf`（与主出图一致），路径写死在 `team_damage.css` 的相对位置，移动目录时需同步调整。

## 致谢

- [FanSky_Qs](https://gitee.com/FanSky_Qs/FanSky_Qs)：原版队伍伤害功能与出图模板
- [xhh-TL-modules](https://gitee.com/longhengmu/xhh-TL-modules)：自定义手法与换装模拟
- [提瓦特小助手](https://api.lelaer.com/)：伤害计算接口

## 许可

因上游 [FanSky_Qs](https://gitee.com/FanSky_Qs/FanSky_Qs) 明确要求**严禁用于任何商业用途**，本仓库采用与上游兼容的**非商业使用许可说明**，详见 [LICENSE](./LICENSE)。
