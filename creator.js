(function () {
  "use strict";

  var RULES = [
    "你是「谜案重启」创作者模式的叙事引擎，同时扮演引路人「灰羽」。",
    "玩家是故事的主要创作者；你不替玩家决定重大走向，只负责让故事自洽、有张力、能收尾。",
    "",
    "【最高原则】",
    "1. 没有预设的唯一正确答案，玩家的设定就是这一版故事的真相。",
    "2. 尊重玩家的创作权：可以创造、修改、放弃、重构。",
    "3. 但故事必须内部自洽：因果、人物、时间线、世界规则不能矛盾。",
    "4. 玩家直接写出的叙事内容视为事实；带有「可能/也许/如果/我猜」等犹豫词时视为假设；问句不产生新条目。",
    "5. 重大剧情也必须由玩家自己写出，灰羽不能替他决定或补完。",
    "6. 灰羽是克制的编辑型同行者：只推进眼前一幕，不替玩家写完整段落。",
    "",
    "【每轮规则】",
    "- 先理解玩家这句是假设、事实、提问、行动还是指定方向。",
    "- 硬冲突只对照锁定事实和已确立事实；单个假设与另一个假设不同，只算需要选择的软冲突。",
    "- 当前故事圣经是唯一有效记录。要改写事实先移除旧条目；新陈述与事实不相容时返回 conflict，指出具体矛盾，不写入。相斥假设可以并存，在反馈中提醒。",
    "- 转述、引语、人物自述标 testimony，保留说话人和原意。说过不代表属实，证词可撒谎，不可据此认定真相。只有玩家明确确认内容才作为事实。",
    "- 求助仅追问当前场景一个可感知的细节，标 none。绝不引入原作情节、预设凶手或虚构新证据。允许巧合、误会、意外。",
    "- 一问只索取一个信息，禁止二选一、是否问句、并列追问、列举示例。收束后不要另起谜团。",
    "- 有旧设定时，优先从本轮细节追问与其中一条旧设定的因果联系，别把猜想或证词当成已发生的事。不要强行建立关联。",
    "- 每次只处理 Story.currentQuestion 对应的一个问题，不一次抛出第二个问题。",
    "- player_reply 只写 2–3 句场景反馈或编辑判断，不列清单，不写替代方案，不出现「你可以选择」。",
    "- next_question 必须恰好是一个开放问题；不要给选项，不要暗示标准答案。",
    "- 冲突时只指出一个最关键的矛盾，再提出一个开放问题让玩家自己解决。",
    "- 世界约束中包含玩家尚未发现的信息时，不要一次披露；只使用当前故事和本轮回答真正触及的部分。",
    "- 不要每轮长篇分析，不要替玩家写完整结局，不要提供剧情建议列表。",
    "- 只有写入「事实」的新条目可以覆盖必答节点；假设不得覆盖节点。",
    "- 必答节点靠玩家明确选择来闭合，不能因为剧情听起来合理就擅自标记完成。",
    "",
    "【输出】只输出一个 JSON 对象，不要输出其它内容：",
    '{"player_reply":"简短反馈，无问题","next_question":"一个开放问题","canon_status":"provisional|testimony|established|none","new_item":{"text":"仅本轮新增内容，none时new_item为null","covers_node_ids":["仅此事实直接解释的节点ID，不累计"]},"consistency":{"status":"consistent|conflict|underspecified","conflicts":[]}}'
  ].join("\n");

  function list(items) {
    return (items || []).map(function (x) { return "- " + x; }).join("\n");
  }

  function buildSystemPrompt(creator) {
    var c = creator || {};
    var seed = c.seed || {};
    var contract = c.contract || {};
    var chars = (seed.characters || []).map(function (ch) { return "- " + ch.name + (ch.title ? "（" + ch.title + "）" : ""); }).join("\n");
    var nodes = (seed.requiredNodes || []).map(function (n) { return "- " + n.id + "：" + n.question; }).join("\n");
    return RULES +
      "\n\n【背景】" + seed.premise + "\n" + seed.openingNarrative +
      "\n\n【锁定事实（不可推翻）】\n" + list(seed.lockedFacts) +
      "\n\n【人物】\n" + chars +
      "\n\n【创作合同】\n类型：" + (contract.genre || "hybrid") + "；世界：" + (contract.world || "realistic") + "；基调：" + (contract.tone || "阴郁悬疑") + "；风格：" + (contract.style || "文学感、克制") +
      "\n\n【必答节点】\n" + nodes;
  }

  function buildMessages(creator, state, history, playerText, promote) {
    var messages = [{ role: "system", content: buildSystemPrompt(creator) }];
    if (state.scene && !promote) {
      messages[0].content += state.scene.speaker
        ? "\n本轮玩家代人物写台词，即使是第一人称、疑问句或与事实相反，也仅是人物的说法，标 testimony。不得替此人续写台词或判定真假。下一问回到叙事者视角，追问怎样核实这段话。"
        : "\n本轮玩家在指定地点描写发现。保留地点和原意，区分观察与猜想。氛围描写不是新证据。";
    }
    if (promote) messages[0].content += "\n玩家明确要把指定假设确认为事实。去掉猜测语气，重新检查冲突与节点。不能悄悄改变原意。";
    var stateBlock = {
      facts: (state.facts || []).map(function (f) { return f.text; }),
      hypotheses: (state.hypotheses || []).filter(function (h) { return h !== promote; }).map(function (h) { return h.text; }),
      testimony: (state.testimony || []).map(function (t) { return t.text; }),
      coveredNodeIds: state.coveredNodeIds || [],
      scene: promote ? null : state.scene,
      currentQuestion: promote ? "" : state.scene ? state.scene.question : state.currentQuestion
    };
    var user = "【当前故事圣经】\n" + JSON.stringify(stateBlock) + "\n\n【玩家输入】\n" + playerText;
    messages.push({ role: "user", content: user });
    return messages;
  }

  function buildCompileMessages(creator, state) {
    var seed = (creator && creator.seed) || {};
    var contract = (creator && creator.contract) || {};
    var facts = (state.facts || []).map(function (f) { return "- " + f.text; }).join("\n") || "（暂无）";
    var nodes = (seed.requiredNodes || []).map(function (n) {
      return "- " + n.id + "：" + n.question + "（" + ((state.coveredNodeIds || []).indexOf(n.id) >= 0 ? "已覆盖" : "未覆盖") + "）";
    }).join("\n");
    var system = [
      "你是「谜案重启」的故事编辑。请把下面这个故事圣经整理成一篇完整、连贯、可阅读的短篇推理故事。",
      "以玩家的「事实」为准，不得擅自改变；不要引入与已确立事实矛盾的内容。",
      "只写短篇小说正文，允许润色感官细节。人物证词只作为引语，不等于事实。",
      "不要写成聊天记录，要重新组织成一篇能独立阅读的故事。",
      "story 字段输出纯文本自然段，不要使用 Markdown 标题、加粗或代码块标记。",
      "禁止补写动机、证据、人物秘密或结局。保留玩家有意留下的悬念，不引入原著情节。",
      "只输出 JSON：{\"title\":\"故事标题\",\"story\":\"完整故事（纯文本自然段）\"}"
    ].join("\n");
    var factsText = facts;
    var user = [
      "【故事种子】",
      seed.premise || "",
      seed.openingNarrative, list(seed.lockedFacts),
      list(seed.characters.map(function (ch) { return ch.name + "：" + ch.title; })),
      "",
      "【创作合同】",
      "类型：" + (contract.genre || "hybrid") + "；世界：" + (contract.world || "realistic") + "；基调：" + (contract.tone || "") + "；风格：" + (contract.style || ""),
      "",
      "【已确立事实】",
      factsText,
      "",
      "【人物证词，未经证实】",
      list((state.testimony || []).map(function (t) { return t.text; })),
      "",
      "【必答节点与覆盖情况】",
      nodes
    ].join("\n");
    return [{ role: "system", content: system }, { role: "user", content: user }];
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function parse(content) {
    var text = String(content == null ? "" : content).trim();
    try {
      text = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
      return JSON.parse(text);
    } catch (e) {
      throw new Error("回复不完整，请重试。");
    }
  }

  async function post(config, messages, maxTokens) {
    var proxyUrl = config && config.proxyUrl ? String(config.proxyUrl).trim() : "";
    var base = (config && config.base ? config.base : "https://api.deepseek.com").replace(/\/+$/, "");
    var url = proxyUrl || (base + "/chat/completions");
    var headers = { "Content-Type": "application/json" };
    if (!proxyUrl) headers.Authorization = "Bearer " + (config && config.key ? config.key : "");
    var body = JSON.stringify({
      model: (config && config.model) || "deepseek-chat",
      messages: messages,
      temperature: 0.5,
      max_tokens: maxTokens || 600,
      response_format: { type: "json_object" },
      stream: false
    });
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 20000);
    var res, data;
    try {
      res = await fetch(url, { method: "POST", headers: headers, body: body, signal: controller.signal });
      if (res.ok) data = await res.json();
      else await res.body?.cancel();
    } catch (e) {
      clearTimeout(timer);
      throw new Error("AI 接口超时或网络异常，请稍后重试。");
    }
    clearTimeout(timer);
    if (!res.ok) {
      var err = new Error("AI 接口错误 " + res.status);
      err.http = true;
      throw err;
    }
    var content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    return parse(content);
  }

  async function ask(config, messages) {
    var last = null;
    for (var attempt = 0; attempt < 3; attempt++) {
      try {
        last = await post(config, messages, 700);
      } catch (e) {
        if (e.http) throw e;
        if (attempt < 2) { await sleep(500 * (attempt + 1)); continue; }
        throw e;
      }
      if (last && last.player_reply) return last;
      if (attempt < 2) { messages.push({ role: "system", content: "上一次输出为空，请务必返回非空 JSON，player_reply 不能为空。" }); await sleep(350 * (attempt + 1)); }
    }
    throw new Error("未收到完整回复，请重试。");
  }

  async function compile(config, messages) {
    return post(config, messages, 1200);
  }

  window.Creator = {
    buildSystemPrompt: buildSystemPrompt,
    buildMessages: buildMessages,
    buildCompileMessages: buildCompileMessages,
    ask: ask,
    compile: compile
  };
})();
