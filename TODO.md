# 待办事项（TODO）

> 记录时间：2026-12-09。本文件随代码一起提交，用于跟踪后续版本。
> 状态说明：`[ ]` 未做 / `[~]` 进行中 / `[x]` 已完成

---

## P0 — 上线前必做（合规 / 可用性）

- [ ] **微信开发者工具编译验证**：导入本工程，确认 `game/game.js` / `game/game.json` 编译无 Error / Warning；真机跑通标题 → 对局 → 结算 → 排行榜全流程。
- [ ] **开放数据域真机验证**：好友榜在真机上能拉到数据；确认 `scope.WxFriendInteraction` 授权弹窗时机（打开排行榜时申请）。
- [ ] **云函数部署与实测**：部署 `cloudfunctions/rank`，创建云数据库集合（仅云函数可读写），实测 `submit`（重放校验 + 落库）与 `top`（全服榜查询）。
- [ ] **确认 `storage.setUserStorage` 云调用参数类型**：官方文档把 `value` 标为 number，但排行榜要求传含 `wxgame` 的 JSON 字符串，当前按字符串实现，需云端实测确认；若接口拒绝则改用服务端 HTTP 方式上报。
- [ ] **小游戏备案 + 小程序备案**：含排行榜属联机小游戏，未完成备案无法上线。
- [ ] **软著申请**：周期长，建议与开发并行提交。
- [ ] **隐私保护指引**：在 mp 后台配置，声明用户信息（头像昵称）、好友关系链、托管数据的使用用途。
- [ ] **防沉迷接入**：`wx.checkIsUserAdvisedToRest` + 实名认证（个人主体按平台要求配置）。
- [ ] **类目与资质核对**：确认「游戏」类目对个人主体的要求；本工程按**无内购**设计，未实现任何支付能力。

## P1 — 功能补全

- [ ] **成绩卡片分享**：`canvas.toTempFilePath` 生成结算图 → `wx.shareAppMessage` 带图分享。
- [ ] **埋点与漏斗**：启动 / 开始游戏 / 结算 / 打开排行榜 / 分享 各节点埋点，支撑留存与转化分析。
- [ ] **云开发环境切换**：本地 mock（`game/src/rank/mockCloud.js`）与正式云环境的配置开关说明写进 README；`preview/` 仅用 mock。
- [ ] **存档清理策略**：本地最高分与设置项（`game/src/save/store.js`）的版本号与迁移策略。
- [ ] **排行榜分页 / 加载更多**：全服榜当前取 Top N，超出部分按需加分页。
- [ ] **暂停功能**：对局中是否允许暂停（当前只有返回标题与静音按钮）。

## P2 — 体验与打磨

- [ ] **严格 1:1 判定开关**：`config/target.json` 中 `hitPad: 3` 是为触屏放宽的命中外扩；如需严格复刻原作判定，改为 `0`。
- [ ] **难度曲线复核**：各 round 的鸭子速度档与转向次数需真人试玩后微调（当前数值对齐原作公开资料）。
- [ ] **多机型适配复测**：刘海屏 / 挖孔屏 / 折叠屏 / 鸿蒙（`game.json` 的 `deviceOrientation` 已用 `landscape` 而非 `landscapeRight`，避免鸿蒙画面颠倒），逐机型核对安全区与胶囊避让。
- [ ] **音频手势解锁真机验证**：WebAudio 在部分机型需首次触摸后解锁，预览版已处理，需真机确认。
- [ ] **性能压测**：低端安卓机帧率与内存（当前无图片音频资源，体积 584KB）。

## 单元测试与静态校验现状（2026-12-09 补齐）

- [x] **全量单测**：`npm test` 共 **669 项**，8 个测试文件全部通过（Node 运行，平台能力用 mock，无网络请求）
- [x] **行覆盖率 100%**：`npm run coverage` → `game/src/` + `cloudfunctions/rank/index.js` 共 4120/4120 可执行行
- [x] **覆盖率统计工具**：`tools/coverage.js`（零依赖，基于 Node 内置 V8 覆盖率；npm 镜像禁用远程包，未使用 c8）
- [x] **测试用假对象**：`tools/helpers/fake.js`（假 2D 上下文 / 假画布 / 假 WebAudio / 假 DOM / 假平台适配器）
- [x] **静态校验**：`tools/lint.js` 复刻 IDE 编译期检查（语法 / 模块 / ES5 / 包体积 / 配置 / 开放数据域 API 白名单 / 分层 / 敏感信息 / 生成产物），9 类 19 项检查
- [x] **lint 自测**：`tools/test-lint.js` 往工程副本注入 40+ 种缺陷，确认每条规则都能报错（防止规则失效却一直通过）
- [x] **接入 CI**：`.github/workflows/ci.yml` 在 push / PR 时跑 build + lint + 单测 + 覆盖率（≥90%）+ 生成产物一致性

### 静态校验发现并修复的缺陷

1. **`compileType` 取值错误（已修）**：`project.config.json` 原写 `"game"`，官方有效值只有 `minigame` / `gamePlugin`。
2. **缺 `cloudfunctionRoot`（已修）**：未声明云函数目录，开发者工具不会识别 `cloudfunctions/rank`。
3. **上传包体积虚高（已修）**：未配 `packOptions.ignore`，`tools/` 与 `preview/` 会被打进上传包；
   加上忽略规则后主包由 489.6 KB 降到 **181.6 KB**。
   （后续引入 `miniprogramRoot` 后，这些目录天然位于运行根之外，`packOptions.ignore` 已可清空。）
5. **云函数目录位于小游戏运行根之内（已修）**：未声明 `miniprogramRoot`，仓库根即运行根，
   开发者工具把 `cloudfunctions/` 下 9 个文件全当小游戏代码扫描，逐个报
   「文件 X 在 project.config.json 'cloudfunctionRoot' 指定的目录」告警。该告警无 setting 开关可屏蔽，
   只能靠目录结构解决：新增 `miniprogramRoot: "game/"`，把 `game.js` / `game.json` / `src/` 移入 `game/`。
   lint 新增两条守卫（缺 `miniprogramRoot`、云函数位于运行根之内都会被拦下）。
4. **lint 自身两处缺陷（已修）**：
   - `renderBundle()` 遇缺失模块抛错会让整个 lint 崩溃退出，导致"看起来没报错"实则什么都没检查——已加 try/catch 与主流程兜底；
   - 模板字符串规则被字符串剥离逻辑吃掉，规则形同虚设——改为单独标记反引号。

### 单测补齐过程中发现并修复的缺陷

1. **开放数据域好友榜无法滚动（真 bug，已修）**：主域 `postMessage({cmd:'scroll', dy})` 传的是手指位移（向上拖为负），
   开放数据域原先直接 `state.scroll += dy`，负值被 clamp 到 0，导致微信端好友榜永远滚不动。
   已改为 `state.scroll -= dy`，并由 `tools/test-rank.js` 的滚动夹取用例锁定。
2. 顺带确认无问题的疑似点：精灵缓存 key 不同但画面一致、`fetchSelf` 失败时保留旧 openid（按分数高亮兜底）、
   内容不足一屏时不可滚动——均为预期行为，已写成断言固定下来。

## 已知问题 / 未验证项

1. **微信端未实机验证**：官方开发者工具无 Linux 版，`miniprogram-ci` 在本环境装不上（npm 镜像禁用远程包）；
   编译、真机、开放数据域、云函数、音频均未在微信中跑过。已用 `tools/lint.js` 覆盖 IDE 编译期能拦的错，
   但**微信运行时行为（真机渲染、云函数、音频解锁、safeArea 真机值）只能靠开发者工具 + 真机验证**。
2. **预览版排行榜为 mock 数据**：`game/src/rank/mockCloud.js` 提供本地假数据，微信端才会走真实链路。
   正式环境需在开发者工具开通云开发、部署 `cloudfunctions/rank`，并把环境 ID 填进 `config/rank.json` 的 `cloudEnv`
   （留空则用开发者工具里已选的默认环境）。全服榜集合需设为「仅云函数可读写」。
   AppID 已配置为 `wx3efb5542079aaead`；**AppSecret 不得进仓库**（`tools/lint.js` 会拦）。
3. **预览版未部署到托管**：需用户确认后才发布分享链接（发布会覆盖链接现有内容）。
4. **著作权边界**：玩法机制可 1:1 复刻；美术与音频必须原创，本工程全部由代码生成（像素精灵 + 点阵字体 + WebAudio 合成），未使用任何原作素材。

## 下一版候选清单

- 成就系统 / 每日挑战
- 触屏震动反馈（`wx.vibrateShort`）
- 多种鸭子外观随机化
- 录像回放（复用现有 `seed + 输入流` 重放机制）
