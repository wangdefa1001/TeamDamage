# TeamDamage — 队伍伤害（独立版）

从 [FanSky_Qs](https://gitee.com/FanSky_Qs/FanSky_Qs) 抽取队伍伤害功能做成独立插件，并整合了 [xhh-TL-modules](https://gitee.com/longhengmu/xhh-TL-modules) 中 `team_damage` 模块的两个增强：**自定义手法**和**换装模拟**。出图仍使用原来 FanSky_Qs 的 `resources/Teyvat/html.html` 模板。

## 指令

```
#队伍伤害 钟离,班尼特,香菱,行秋              # 基础
#队伍伤害神鹤万心                            # 队伍别名
#队伍伤害117556563 钟离,班尼特,香菱,行秋      # 指定 UID
#队伍伤害详情 钟离,班尼特,香菱,行秋           # 展示逐条伤害（详情/过程/全图都认）
#队伍伤害 @某人 钟离,班尼特,香菱,行秋         # 查被 @ 的用户
#队伍伤害 钟离,班尼特,香菱,行秋 钟离长e,班尼特q,香菱q,e   # 自定义手法
#队伍伤害 玛薇卡,班尼特 玛薇卡e,等0.5,q       # 手法里插等待
#队伍伤害 香菱换六命换精5换天赋101313,行秋换讨龙换4千岩  # 换装模拟
#队伍伤害帮助                              # 出一张手法+换装使用手册图（说明/教程/用法同样触发）
```

手法规则（与 xhh 模块一致）：
- 动作码：`e` / `长e`(e2) / `短e`(e1) / `q` / `重击`(zj) / `a1`~`a6`（普攻第 N 段）
- 同一角色可省略名字：`班尼特q,e` = 班尼特 Q 接 E；也可连写 `班尼特eq`
- 次数：`重击5`、`q2`、`a1*3`、`a1 3次`
- 等待：`等0.5` / `等待0.5s`（0.1~20 秒，必须是小数写法）
- 至少 2 个动作，否则服务端会忽略自定义手法

换装规则：`换六命`、`换精5`、`换天赋101313`、`换90级`、`换讨龙`、`换专武`、`换4千岩`、`换2追忆2如雷` 等，可叠加。

别名表在 `config/default_SimpleTeamArr.yaml`，可复制为 `config/SimpleTeamArr.yaml` 自行增改。

## 安装

1. 把整个 `TeamDamage` 文件夹放到机器人的 `plugins/` 目录。
2. 在该目录执行 `pnpm install`（或 `npm install`）安装 `lodash`、`node-fetch`、`yaml`。
3. 必须已安装 **miao-plugin**，并先给队里每个角色执行过 `#更新面板`。
4. 重启机器人。

## 整合说明

- 保留 FanSky_Qs 的原模板、原 `simpleTeamDamageRes` 数据转换和原出图流程（`puppeteer.screenshot('TeamDamage', ...)`）。
- 从 xhh 模块引入 `teyvatDamage.js`：手法解析、换装模拟、面板→小助手 `role_data` 转换、请求封装（含空 body / 超时 / 不支持配队的错误处理）。
- 面板转换改用 xhh 的 `profileToRoleData` + `profileToPanel`（词条短名、圣遗物部位顺序更严谨），换装会同步改动出图用的面板数据。
- 修复原 `_.each(async ...)` 竞态：现在顺序 `await` 读取每个角色的面板再发请求。
- `#队伍伤害帮助` 的帮助图模板、样式和字体已搬过来，走本插件自己的 puppeteer 渲染；只去掉 xhh 的模块管理与背景/字体 data-url 逻辑，不依赖 xhh 的模块核心。

## 文件构成

```
TeamDamage/
├── index.js                       # 加载入口
├── apps/TeamDamage.js             # 指令解析入口
├── models/
│   ├── core.js                    # 队伍/手法/换装解析 + 请求 + 原模板渲染
│   ├── teyvatDamage.js            # xhh 移植：接口封装、手法、换装、面板转换
│   ├── simpleTeamDamageRes.js     # 接口结果转原模板需要的数据结构
│   ├── ReturnTeamArr.js           # 队伍别名解析
│   ├── helpData.js                # 帮助图文案（xhh 移植）
│   ├── getServer.js               # UID 转服务器（保留兼容）
│   └── paths.js                   # 路径解析
├── config/default_SimpleTeamArr.yaml
└── resources/Teyvat/{html.html,style.css,g2plot.min.js}
    resources/Teyvat/team_damage/{team_damage_help.html,team_damage.css}
    resources/Teyvat/font/NotoSansCJKsc-Regular.ttf
    resources/fonts/{HYWH-65W.ttf,tttgbnumber.ttf}
```
