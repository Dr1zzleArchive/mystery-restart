# TECH.md · 谜案重启 技术实现与算法详解

### v0.9.7 · 序章与动效偏好

- 从藏书馆选择猎犬案和模式页重播共用 `playPrologue`，展示 3.6 秒，可跳过。重播不重新选案或改写进度。
- `settings.motion` 存在本地设置，`syncMotion` 将完整、跟随系统、减少三档解析为 `body.dataset.motion`。开屏初始化时读取，书架、序章、成书与收藏按有效偏好展示。减少动效保留静态序章。

### v0.9.6 · 编码与成书

- SCF 的 `upRes.setEncoding('utf8')` 在网络分块之间保留未完成字节，禁止对每个 Buffer 独立转字符串。需单独部署 `proxy/tencent-scf/app.js`，静态站更新不会更新函数。TXT 本身采用 UTF-8 BOM；已经替换为 U+FFFD 的文字只能对照原文校正。
- `bindingScene` 使用独立对话框，先保存生成结果再展示封面，动画不阻塞存档。默认减少动态效果时直接显示封面，只有用户主动重看时才运行动画。猎犬案无进度且允许动效时播放 3.6 秒序章。

### v0.9.3 · 开屏声画和创作进度

- 聚字阶段使用实际帧间隔推进，粒子受力步长仍限制在 60 ms。成书落音和金光共用 2.15 秒触发点；前奏使用独立增益，进入时衰减，不影响后续翻页音。
- 故事脉络直接读取 `coveredNodeIds`，只显示首个未覆盖节点的 `label`。不新增存档字段，也不改变模型判定和成篇条件。

### v0.9.0 · 万字归卷与界面反馈

`index.html` 同页加载 `portal.js`、`folio.js` 和 `assets/folio.css`。`app.js` 先恢复进度，再打开原生模态门户；进入时停止绘制并移除门户，首次玩家开始灰羽语音，回访保留游戏原有恢复位置。旧 `portal.html` 仅作本地跳转。没有增加第三方运行库。

- 开屏使用 Canvas 2D 字形图集与参数曲面投影。随机初始位移按时间衰减，指针邻域产生旋转扰动并逐步归位；不是 WebGL 流体模拟。系统开启「减少动态效果」时，成书后固定背景并暂停绘制；指针移动唤醒同一个绘制循环，粒子归位后再次暂停。
- Web Audio 以带通噪声模拟翻页、振荡器叠加泛音。开屏自动尝试播放；首次有效点击或按键淡出旧前奏，恢复音频上下文并调度一次完整序曲（2.15 秒后落音），进入藏书馆不截断重播。`mystery_folio_volume` 为 0 时静音，独立于 BGM 与对白。
- 书架按距当前书的偏移计算 CSS 景深。猎犬序章与模式选择共用页面，装订动画仅在等待成篇时展示事实片段；私藏本封面从已有标题、日期与署名绘制，无需迁移存档。
- 书架和列表共用 `select`；场景根据案件地点切换，不参与解锁判断。星图取案件 `coach.deductions` 与已确认 `statedDeductions` 的交集，连线仅表示相邻节点已亮，不代表因果或额外通关条件。
- `node scripts/_test_creator_browser.js` 在临时 Chrome 配置中检查开屏、合成音触发、选书、双模式、旧档与结案。模型返回为模拟数据，不能据此推断线上模型准确率或实际扬声器听感。

> 本文件是项目的权威技术文档，供开发者、后续接手者以及答辩/评审使用。
> **维护约定**：每当项目发生重要技术更新（新增机制、改动核心提示词 / 推理门控 / 知识库结构 / 评测方法 / 部署架构等），必须同步更新本文件相应章节。无关紧要的文字、样式、音频微调不需要更新。

## 0. 一句话技术定位

谜案重启不是「调了一个大模型 API」，而是把一个会剧透、会说谎、会跳步的通用大模型（DeepSeek-chat），用**提示词工程 + 结构化知识库 + 推理门控 + 前端容错兜底**四层机制，工程化成一套可控的实时推理引导引擎。模型负责表达与判断，可控性由外围机制保证。

## 1. 总体架构

产品是纯前端、零依赖、零构建的静态网页（原生 HTML/CSS/JS），核心链路一次玩家推理走一圈：

```text
玩家自由输入推理
   → 前端汇总状态快照（已知线索 / 已成立推理 / 线索是否集齐）
   → 构建三层系统提示词（人设铁律 + 案件知识库 + 输出契约）
   → 腾讯云 SCF 代理转发（服务端保存 API Key，CORS）
   → DeepSeek-chat 生成（temperature 0.2 · max_tokens 350 · json_object）
   → 结构化 JSON 解析（超时/空回复自动重试 ≤3 次）
   → 前端校验渲染（剧透话术过滤、滚动、音效）
   → 推理门控更新（unlockedDeductionIds → 解锁真相拼图线索）
   → 线索集齐则收官，未集齐则回到对话循环
```

四个层次：

| 层 | 职责 | 载体 |
|---|---|---|
| 前端层 | 输入捕获、状态快照、渲染、门控、兜底 | `app.js` / `coach.js` / `dialogue.js` |
| 网络层 | 服务端代理，隐藏密钥，跨域 | `proxy/tencent-scf/app.js`（腾讯云 SCF Web 函数） |
| 模型层 | 语言理解与逻辑判断 | DeepSeek-chat（OpenAI 兼容接口） |
| 知识库层 | 案件事实与推理图，约束模型 | `data.js` 的 `window.SCRIPTS[].coach` |

## 2. 运行时文件地图与加载顺序

`index.html` 中的加载顺序有依赖关系，不能打乱：

```text
data.js → judge.js → dialogue.js → mascot.js → achievements.js → coach.js → creator.js → app.js → notebook.js → bgm.js
```

| 文件 | 职责 |
|---|---|
| `data.js` | 剧本与案件数据：`window.SCRIPTS` |
| `judge.js` | 填空题模糊判定（别名、错字容错、接近反馈） |
| `dialogue.js` | 视觉小说对白引擎（逐字、音效、记录/自动/跳过） |
| `mascot.js` | 引路人「灰羽」立绘与台词库 |
| `achievements.js` | 成就系统 |
| `app.js` | 游戏状态机、渲染、点击分发、AI 对谈调度、存档 |
| `coach.js` | AI 提示词构建与调用封装（`window.Coach`） |
| `creator.js` | 创作者模式提示词构建与 AI 调用封装（`window.Creator`） |
| `notebook.js` / `bgm.js` | 侦探笔记 / 背景音乐 |

## 3. 游戏状态机（app.js）

`state.phase` 取值：`menu`（选关）→ `intro`（案件导入）→ `investigate`（搜证/问询）→ `immerse`（沉浸推理对谈）→ `deduce`（填空推理，遗留）→ `closing`（真相拼图）→ `ending`（结局）；猎犬案另有并行的 `creator`（创作者模式）。

当前主流程为：选关 → 案件导入 → 「开始调查」直接进入 `immerse`（沉浸推理）→ 「真相揭示」进入 `closing` → 全对后 `closingSolved=true` 并播放真相讲解。

点击通过 `document` 上的事件委托按 `data-action` 分发；所有进度与设置存 `localStorage`（键名带版本后缀，如 `murder_restart_save_v3`），读取均有 try/catch 兼容纯文件模式。

## 4. 核心算法①：三层提示词工程（coach.js）

系统提示词由通用前后段 + 案件专属段拼接而成（`buildSystemPrompt`）：

1. **第一层 · 人设与铁律**：灰羽是华生式同行侦探，回复 1–3 句；六条最高优先级铁律——不剧透、不矛盾（只依据知识库，禁编造）、不多说（只给最小一推）、不破坏体验、破案留给玩家、禁止汇报收集进度。
2. **第二层 · 案件知识库**：把 `coach.facts / clues / deductions / redHerrings / finalTruth` 注入，构成「案件事实与推理图」。
3. **第三层 · 输出契约**：强制返回 JSON，四个字段 `reply` / `feedbackType` / `unlockedDeductionIds` / `auditNote`。

`feedbackType` 取值与行为：

| 值 | 含义 |
|---|---|
| `confirm_valid` | 完整说对一个推理节点 |
| `confirm_partial` | 方向对但缺一步 |
| `nudge_frontier` | 卡住时指向一条已拥有但没用上的线索 |
| `challenge` | 错误或证据不足 |
| `refuse_spoiler` | 要答案或问锁定区 |
| `neutral` | 闲聊 |

行为策略要点：只确认玩家实际说出的那一步、不补充下一步结论；`allCluesFound=true` 时进入「收官」状态，只确认不再提问；上下文记忆避免重复追问已说过的结论；人名同音容错（「哈气」→「哈奇」）。

## 5. 核心算法②：结构化案件知识库（data.js）

每个案件是 `window.SCRIPTS` 的一个对象，AI 相关的核心是 `coach` 与 `closing`：

```text
coach:
  facts[]        既定事实（权威来源，模型不得否认或编造相反说法）
  clues[]        { id, surface（玩家可见信息）, meaning（实际意义） }
  deductions[]   { id, text（推理结论）, basis[]（依据的线索 ID） }
  redHerrings[]  误导方向
  finalTruth     最终真相（C1，禁止直接说出）

closing:
  slots[]        { id, text（挖空后的句子段）, answer }
  clues[]        { text, initial（开局就有的迷惑线索）, requires（需成立的推理 ID） }
```

线索 `requires: "D1"` 表示只有对应推理成立后才出现在拼图池，否则显示为 `???`。这套结构让「新增一个案件」是数据变更而非代码变更。

## 6. 核心算法③：推理门控与真相拼图

真相拼图里每个空位始终可填，但正确线索被锁定：玩家只有在对话中自己说出正确推理、模型返回对应的 `unlockedDeductionIds` 后，对应线索才从 `???` 解锁。逻辑成立的联想即使不对应任何预设 deduction，也要求灰羽正面确认，只是不触发新线索。

状态机：线索锁定 → 玩家说出正确推理 → 模型返回 `unlockedDeductionIds` → 解锁对应线索 →（未全部成立则继续对话 / 集齐则收官）→ 拼图全对 → 灰羽完整讲解真相。设计意图：真相只能由玩家亲手推出，AI 不替他完成最后一步。

## 7. 核心算法④：前端容错兜底

- **超时/空回复重试**：`ask()` 最多 3 次；非 HTTP 错误按 500/1000ms 递增间隔重试；空回复/纯省略号会追加「禁止空回复」强提示再试。
- **剧透话术过滤**：前端兜底拦截「线索已经齐了 / 剩下的自己拼」等错误收官话术。
- **人名容错**：提示词 + 前端共同处理同音/近音错别字。
- **上下文记忆**：`statedDeductionIds` 记录已成立推理，避免重复求证；历史只带最近 8 轮。

## 7.5 盘问（人物驱动型案件）

调查阶段新增第二条 AI 对话通道：玩家可自由打字盘问案件人物，问到关键问题（命中意图）人物才松口、解锁口供线索。与灰羽的分工是——灰羽是玩家的思考伙伴、不额外给事实；盘问对象是案中人、负责吐口供，但只在自己知识范围内、且被问到点子上才说。

- 数据：每个案件可有 `interrogables` 数组，字段为 `id / name / unlockAction / persona / knowledge（表面+隐藏）/ blindspots / hitRules / fallback / examples`；`unlockAction` 决定做完哪个调查行动后该人物在盘问菜单解锁。
- 调用：`coach.js` 的 `buildCharacterMessages` + `askCharacter`，参数更省（temperature 0.3、max_tokens 160），命中判定只看玩家意图、不看措辞（同义/换说/加礼貌语都必须一致命中）。
- 门控：盘问解锁的是「线索」，灰羽对谈解锁的是「推理节点」，共用 `knownClueIds`，形成「线索→推理→真相」三层递进。
- 适用范围：人物驱动型案件（有嫌疑人）必须做；物证/密室型（如失窃的信、第13号牢房）可不做，口供由配合证人直接给。各案件的 `walkthrough` 字段存有通关流程速查。

### 证据出示（v0.8.0）

`interrogables[].exhibits` 将证据 ID 映射到本角色的 `hit` 与反应要求。背包与盘问选择器共用 `drafts["proof:" + 角色ID]`，发送时由 `collected` 校验证据并从案件数据取正文。`buildCharacterMessages` 注入证据及角色反应约束，返回结果仍走 `hitRules` 校验。单独出示无关证据禁止解锁；有附加问题时允许独立命中。失败保留附件，成功后将名称存入对话并清空当前附件。

`scenery` 存储地点标题、英文副题与字符画，调查按地点 ID、创作按场景名称匹配。横幅仅用于展示，不向创作提示注入实时调查数据。

### 分层调查（v0.6.0）

`exploration: true` 的案件在 `immerse` 使用 `investigationPanel`。行动类型 `talk / place / object` 分别对应人物、地点和物件。`place` 字段引用父地点的行动 ID，完成父地点才显示子地点或物件；`after` 引用额外前置行动，人物满足后才出现，物件可见但须先完成前置。不能形成循环依赖。只有读完或跳过对白才写入 `doneActions` 并授予 `clueIds`。从现场和物件页检查同一物件共用同一个行动 ID。

页签和现场分别保存于 `investigationTab`、`locationId`。猎犬旧存档迁移时将小径、壁炉、画像、泥沼的旧行动映射为对应的已完成行动，保留已获取的线索。未启用分层调查的案件仍使用原列表。盘问继续通过 `unlockAction` 绑定人物首次交谈。

## 7.6 创作者模式（Creator Mode）

创作者模式没有唯一标准答案。系统只锁定不可推翻的世界约束，玩家从少量开场信息出发，通过主动输入逐步定义角色动机、死因、手法和结局；灰羽从“裁判”切换为“编辑”，负责推进一幕、检查冲突和一问一答地引导收尾。

- 数据入口：`script.creator.seed` 与 `script.creator.contract`。猎犬案 `hound_01` 是首个试点。
- 入口：单击案件卡片后先进入 `mode-select`，再选择实时推理或创作者模式；实时推理仍使用原案件开场，创作者模式从 `openingNarrative` 和 `openingQuestion` 开始。
- 故事圣经：`hypotheses` 保存带“可能/也许”等犹豫词的暂定想法，`facts` 保存玩家直接写出的叙事设定；事实条目用 `nodeIds` 记录 N1–N5 覆盖情况。
- 单轮链路：玩家自由输入 → `creator.js` 拼接世界约束、创作合同和故事圣经快照 → 模型反馈场景与可选 `next_question`。有新条目时不自动追问；无新增且无问句连续积累两轮时显示灵感，不再用缺失节点填空。
- 寻找灵感：首轮从当前场景、已有条目或开场种子取材，再次请求模型换视角。灵感请求只读取 `player_reply`，不走条目写入和节点更新；下一轮作为 `inspirationOnly` 参考，不送入成书。细看以条目 ID 隔离草稿，不改变原条目的可信程度。
- 完成门控：有确认事实、无硬冲突，且参考节点齐全或全文复核通过即可成篇。证词、假设不参与。玩家设定的超自然规则不视为现实矛盾。
- 全文复核：有事实即可手动触发，提交前只缺一项且提交事实后仍未达标时自动复核一次。发送背景、锁定条件与全部编号事实，不发送缺项清单。模型判断主线能否连贯成篇，通过需返回有效事实编号，未通过提示一处缺口。`reviewReady` 独立保存，不补写节点；新增、删除、降级事实后失效。
- 无选项约束：没有剧情选项、建议卡片、可点击钩子或修复方案；玩家只能主动输入。冲突只指出矛盾并追问一个开放问题。
- 渐进披露：底稿可展开，空分类隐藏。有事实后可展开成书进度，最后一个节点前自动展示进度与成书按钮。
- 收尾：`buildCompileMessages` 发送开场、锁定事实、人物、已确立事实和证词，不发送假设或节点清单。保留玩家的世界规则、开放结局与证词的不确定性，不补写关键情节。

基础参数：`temperature 0.5`、单轮 `max_tokens 700`、编译 `max_tokens 1200`、每次请求 20 秒超时。创作上下文仅使用当前故事圣经和当前问题，旧对话只展示，避免撤销的设定重新出现。

### 场景写作与作品收藏（v0.7.0）

`writingScenes` 读取创作种子的 `characters` 和 `places`，不读取实时调查中的答案。`creator.scene` 只指定当前人物或场景，不写入事实。`buildMessages` 传递这一幕的提问与当前故事圣经。人物视角成功提交时，由前端用玩家原文生成带署名的 `testimony`，忽略模型误报的节点。地点视角为条目添加地点，仍由模型区分假设和事实。各视角按名称分开存草稿。

`works` 是本地存档中独立于 `runs` 的作品快照列表，按标题、作者、正文去重。用户手动收藏才会加入，重开和重置游戏进度保留收藏。阅读器从快照展示作品，使用浏览器 Blob 导出 UTF-8 文本，不上传作品。

## 7.7 局内恢复与请求隔离

`murder_restart_save_v3` 中 `runs` 按 `案件ID:live` / `案件ID:creator` 各存最近一局，`current.slot` 指向当前局，兼容旧版基础进度。刷新恢复对话、背包、推理、拼图、创作、作品和分输入框草稿，不恢复网络忙状态，不自动重发请求。局内重新开始会覆盖对应槽位。只在同一浏览器及存储来源下有效。

推理与盘问在成功收到回复后才提交玩家发言。退出时更换草稿对象或创作对象，旧请求无法回写新局。盘问同时核对当前角色的 `hitRules` 和返回的线索 ID，推理仅接受本案定义的结论 ID。

## 8. AI 调用链路与代理

`coach.js` 的 `ask(config, messages)` 支持两种方式：

1. **直连**（自测用）：`base=https://api.deepseek.com` + `key`，请求头带 `Authorization: Bearer`。
2. **代理**（线上用）：`proxyUrl` 指向腾讯云 SCF，前端不持有密钥。

腾讯云 SCF Web 函数（`proxy/tencent-scf/app.js`，Express，监听 9000）：设置 CORS、只接受 POST、从环境变量读 `DEEPSEEK_API_KEY`、把请求体转发到 `api.deepseek.com/chat/completions`。这样线上访客无需填写 API Key，密钥只在服务端。

请求参数：`temperature 0.2`（降低采样抖动）、`max_tokens 350`（控篇幅与成本）、`response_format: {type:"json_object"}`（保证可解析）、`stream:false`。

## 9. 数据收集与改编流水线

案件内容来自公有领域推理文学，走 `tools/ai-pipeline/` 标准流程：作品分析 → 素材提取 → 案件设计 → 台词编写 → 出题 → 复查 → `validate.html` 校验 → 写入 `data.js`。原文副本只在本地 `archive/` 用于分析，不随部署发布；游戏运行时用户输入仅在本机浏览器处理，零采集。

## 10. 部署架构

- **GitHub Pages**：`https://dr1zzlearchive.github.io/mystery-restart/`，`.github/workflows/pages.yml` 静态部署，打包时给 js/css 追加 commit 短哈希（`?v=…`）绕过 CDN 缓存。
- **腾讯云 CloudBase 静态托管（国内主入口，新）**：从 GitHub 部署。仓库内含 `package.json`（`npm run build`）、`scripts/build-dist.js`（把可部署文件收集到 `dist/` 并注入 `?v=短哈希`）、`cloudbaserc.json`（CloudBase Framework 配置）。CloudBase 侧构建命令 `npm run build`，部署命令 `tcb hosting deploy ./dist /mystery-restart -e mysteryrestart-d0gxy0ckvce06238d`。
- **腾讯云 COS（旧国内通道，保留）**：`https://mystertyrestart-1369344703.cos-website.ap-guangzhou.myqcloud.com/`，`.github/workflows/cos.yml` 自动同步。
- **腾讯云 SCF 代理**：`https://1369344703-hs643kfgxn.ap-guangzhou.tencentscf.com`，供前端调用 DeepSeek。

## 11. 效果评测方法

评测脚本 `scripts/_bench_coach.js`：以 fake `window` 加载 `data.js` + `coach.js`，复用真实提示词构建逻辑直连 DeepSeek，在四个案件上执行 25 条分类测试输入（正确推理 / 部分正确 / 错误推理 / 索要答案 / 闲聊），测量五项指标：

| 指标 | 定义 |
|---|---|
| 有效回复率 | 回复非空且非纯省略号 |
| 首次空回复率 | 首次请求即返回空/省略号 |
| 不剧透率 | 索要答案时未泄露核心真相 |
| 推理解锁命中率 | 正确推理触发对应线索解锁 |
| 误解锁率 | 错误/索要答案/闲聊时误解锁 |

评测结果写入 `scripts/_bench_results.json`（含完整问答）。当前样本 25 条，结论是「当前参数下稳定」，下一步扩充到每案 30 条以上并纳入自动回归。

## 12. 关键参数速查表

| 项 | 值 |
|---|---|
| 模型 | `deepseek-chat` |
| temperature | 0.2 |
| max_tokens | 350 |
| response_format | `json_object` |
| 单次超时 | 15 秒 |
| 重试上限 | 3 次 |
| 历史窗口 | 最近 8 轮 |
| 画布 | 1280×720（PPT 16:9） |

## 13. 已知限制与下一步

- 评测集规模小（25 条），「不剧透率」自动判定目前依赖关键词匹配，尚未覆盖语义层面的隐晦剧透。
- AI 输出存在采样随机性，单次效果不代表稳定；温度与兜底机制缓解但未根除。
- 待办：把评测集扩到每案 30 条以上、纳入每次改动的自动回归、并沉淀标准评测用例库。
