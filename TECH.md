# TECH.md · 谜案重启 技术实现与算法详解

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
data.js → judge.js → dialogue.js → mascot.js → achievements.js → app.js → notebook.js → bgm.js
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
| `notebook.js` / `bgm.js` | 侦探笔记 / 背景音乐 |

## 3. 游戏状态机（app.js）

`state.phase` 取值：`menu`（选关）→ `intro`（案件导入）→ `investigate`（搜证/问询）→ `immerse`（沉浸推理对谈）→ `deduce`（填空推理，遗留）→ `closing`（真相拼图）→ `ending`（结局）。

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
