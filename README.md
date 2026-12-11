# ShootDuck · 打鸭子

微信小游戏：玩法机制 1:1 复刻 FC《打鸭子》，操作改为**点击屏幕开枪**（点哪打哪），
含**好友榜**（开放数据域）与**全服榜**（微信云开发 + 重放校验），横屏适配 19.5:9 ~ 21:9 长屏。

> 美术与音频全部原创（代码生成的像素素材 + 实时合成 8-bit 音频），不使用原作任何 ROM 素材。

## 快速开始

```bash
node tools/build.js           # 导表校验 → 生成 game/src/generated/tables.js → 同步云函数 lib → 打包预览
npm run lint                  # 静态校验（替代 IDE 编译期检查，见下）
npm test                      # 全量单测（8 个文件）
npm run coverage              # 全量单测 + 行覆盖率统计（零依赖，基于 Node 内置 V8 覆盖率）
npm run verify                # build + lint + test 一把跑完
```

单测可单独运行：

| 命令 | 覆盖内容 | 项数 |
|---|---|---|
| `npm run test:logic` | 玩法逻辑、配置表校验、数值表、防作弊重放 | 53 |
| `npm run test:framework` | 固定步长主循环、事件总线、横屏布局换算、云函数 lib、分层约束 | 39 |
| `npm run test:platform` | 平台适配层（wx / web 全接口与降级）、存档、配置加载、随机数 | 155 |
| `npm run test:render` | 像素形状、点阵字体（离屏烘焙缓存）、精灵烘焙与缓存、分层背景、HUD、音频合成、UI 组件 | 161 |
| `npm run test:scene` | 场景栈、标题 / 对局 / 结算 / 排行榜场景、点击→开火→命中集成链路、猎狗叼鸭音效 | 116 |
| `npm run test:rank` | 排行榜数据层、mock 云、开放数据域协议、云函数入口（mock wx-server-sdk） | 95 |
| `npm run test:main` | 组合根：装配、平台接线、启动参数路由、主循环、启动失败兜底 | 39 |
| `npm run test:lint` | lint 自测：注入缺陷验证每条静态校验规则真的能报错 | 46 |

当前行覆盖率：`game/src/` 与 `cloudfunctions/rank/index.js` **4235/4235 = 100%**（`tools/coverage.js` 统计，不含纯数据产物 `generated/tables.js`）。
所有单测均在 Node 中运行：平台能力用 mock（`tools/helpers/fake.js` 提供假画布 / 假 WebAudio / 假 DOM / 假 wx），
**不发真实网络请求、不依赖微信环境**。微信端真机行为仍需在开发者工具中验证（见 `TODO.md`）。

## 没有开发者工具时怎么拦错（`npm run lint`）

官方开发者工具只有 Windows / macOS 版，Linux 环境（含 CI）装不了；`miniprogram-ci` 可脱离 IDE 上传/预览，
但需要代码上传密钥，不适合每次提交都跑。`tools/lint.js` 用零依赖脚本复刻了 IDE「编译」阶段真正会做的检查：

| 检查 | 说明 |
|---|---|
| 语法解析 | `vm.Script` 编译全部 JS（等价 `node --check`，带行列号） |
| 模块解析 | require 目标存在；**主域与开放数据域不得互相 require**（官方限制） |
| ES5 约束 | `game/src/` 与 `game.js` 必须是 ES5（不依赖 IDE 的 es6 降级，保证降级产物与单测行为一致） |
| 包体积 | 只统计 `miniprogramRoot`（`game/`）内的文件，主包上限 4MB |
| 配置文件 | `compileType` 必须为 `minigame`、`miniprogramRoot` 必须存在且含 `game.js`、**云函数目录必须位于 `miniprogramRoot` 之外**、`cloudfunctionRoot` 必须存在、横屏、`disableSetUserStorageFromMiniProgram`、es6/enhance 一致、appid 格式 |
| 开放数据域 API | 只允许官方白名单内的 API（`wx.request`、`wx.getWindowInfo` 等会被拦下） |
| 平台分层 | 业务代码不得直调 `wx.` / `tt.`（必须经 `game/src/platform`） |
| 敏感信息 | GitHub 令牌 / 私钥 / **AppSecret** 不得进仓库（AppID 属公开信息，不拦） |
| 生成产物 | `tables.js`、云函数 `lib/`、预览包必须与源一致（改了源码忘 build 会被拦下） |

`npm run lint:fix` 会自动重写不一致的生成产物。规则本身由 `npm run test:lint` 验证（往副本里注入 40+ 种缺陷，
确认每条规则都能报出来），避免"规则写错但因为仓库干净而一直通过"。

GitHub Actions（`.github/workflows/ci.yml`）在 push / PR 时自动跑 build + lint + 单测 + 覆盖率（要求 ≥ 90%），
并校验生成产物已提交。

- **网页预览**：直接用浏览器打开 `preview/index.html`（纯静态、零依赖；手机横屏体验最佳）。
  调试参数：`?scene=play&mode=A&seed=123`、`?scene=rank`。
- **微信小游戏**：用微信开发者工具导入本目录（`compileType: minigame`）。`project.config.json` 里已填入
  AppID `wx3efb5542079aaead`（AppID 属公开信息，可入库；**AppSecret 绝不能进仓库**，lint 会拦）。
  云开发需开通环境并部署 `cloudfunctions/rank`，环境 ID 填在 `config/rank.json` 的 `cloudEnv`
  （留空则用开发者工具里已选的默认环境）。

## 目录结构

```
project.config.json                        工程配置：miniprogramRoot=game/、cloudfunctionRoot=cloudfunctions/
game/                                      小游戏运行根（miniprogramRoot）
  game.js / game.json                      小游戏入口与配置（横屏、开放数据域、禁止前端写托管数据）
  src/
    core/         固定步长主循环、事件总线、可设种子随机数
    platform/     平台适配层：wx.js（微信）/ web.js（网页 mock），业务层零 wx.* 直调
    layout/       横屏布局：4:3 核心区整数倍缩放 + 四周延展区 + 安全区归一化 + 触摸换算
    config/       配置表加载与校验（构建期与运行期共用）
    gameplay/     玩法逻辑（纯逻辑、零平台依赖）：规则查询、目标飞行、回合机、重放校验
    render/       原创像素素材、点阵字体、背景、HUD
    audio/        8-bit 音频实时合成
    ui/ scene/    UI 组件与场景（标题 / 对局 / 结算 / 排行榜）
    rank/         排行榜数据层（开放数据域桥接、云函数调用、网页 mock）
    openDataContext/  开放数据域独立工程（好友榜绘制）
config/                                     配置表（数值、文案、UI、音频、排行榜）—— 改数值只改这里
cloudfunctions/rank/                       云函数：提交（重放校验 + 写托管数据）/ 查询
tools/         构建、自测脚本与覆盖率统计（helpers/fake.js 为测试用假画布 / 假平台）
preview/       网页预览（index.html + game.bundle.js）
```

> **为什么云函数必须在 `game/` 之外**：未声明 `miniprogramRoot` 时，仓库根就是小游戏运行根，
> 开发者工具会把 `cloudfunctions/` 下的每个文件都当小游戏代码扫一遍，逐个报
> 「文件 X 在 project.config.json 'cloudfunctionRoot' 指定的目录」告警（9 个文件 = 9 条）。
> 这个告警没有任何 setting 开关能屏蔽，只能靠目录结构解决。lint 会守住这条约束。

## 关键设计

| 主题 | 做法 |
|---|---|
| 机制 1:1 | 每轮 10 个目标、每组 3 发、及格线 / 分值 / 完美奖励全部按原作数值进配置表 |
| 点哪打哪 | 触摸坐标与渲染共用同一套换算（`viewport.toCore`），自测覆盖往返误差 < 0.001 逻辑像素 |
| 好友榜 | 开放数据域 + `sharedCanvas`（好友数据无法出域），点开排行榜时才申请好友互动授权 |
| 全服榜 | 云函数 + 云数据库；集合仅云函数可读写；`disableSetUserStorageFromMiniProgram` 禁止前端写托管数据 |
| 防作弊 | 客户端只上报 `seed + 输入事件流`，云函数用同一份玩法核心**确定性重放**得到权威分数，一致才落库 |
| 横屏适配 | 核心区 256×240 按设备像素整数倍缩放并居中；长屏两侧延展背景；安全区归一化 + 胶囊避让；`onWindowResize` 重算 |
| 数值与代码分离 | 代码只出现表 key 与公式；配置表带类型 / 范围 / 引用完整性校验，区间必须连续覆盖 1..99 轮 |

## 合规提示（上线前必须完成）

- 玩法机制不受著作权保护，但**素材、音乐、音效、角色造型必须原创**（本仓库已全部原创）。
- 含排行榜属联机小游戏：需完成**小游戏备案 + 小程序备案**；软著周期长，建议并行申请。
- 好友榜需在 MP 后台《用户隐私保护指引》声明"昵称、头像、好友关系"用途；个人主体无法开通虚拟支付（本项目无内购）。
- 部署云函数前请核对：`storage.setUserStorage` 云调用按文档要求 value 需为含 `wxgame` 字段的 JSON 字符串，
  文档类型标注（number）与该要求不一致，已按字符串实现，**需真机/云端实测确认**。

## 许可

MIT（见 `LICENSE`）。玩法机制致敬经典作品，本仓库不含任何第三方原作资源。
