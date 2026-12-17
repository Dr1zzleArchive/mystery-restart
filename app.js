(function () {
  "use strict";

  const SCRIPTS = window.SCRIPTS || [];
  const MASCOT = window.MASCOT || { expressions: {}, reactions: {} };
  const STORAGE_KEY = "murder_restart_save_v3";
  const SETTINGS_KEY = "murder_restart_settings_v1";
  const WELCOME_KEY = "murder_restart_welcome_seen_v1";

  const app = document.getElementById("app");
  const mascotImg = document.getElementById("mascotImg");
  const guideFullbody = document.getElementById("guideFullbody");
  const bubble = document.getElementById("guideBubble");
  const welcomeScreen = document.getElementById("welcomeScreen");
  const welcomeLine = document.getElementById("welcomeLine");
  const welcomeGuide = document.getElementById("welcomeGuide");
  const welcomeVoice = document.getElementById("welcomeVoice");
  const welcomeBtn = document.getElementById("welcomeBtn");
  const settingsPanel = document.getElementById("settingsPanel");
  const uiSize = document.getElementById("uiSize");
  const fontStyle = document.getElementById("fontStyle");
  const textSpeed = document.getElementById("textSpeed");
  const voiceToggle = document.getElementById("voiceToggle");
  const voiceStyle = document.getElementById("voiceStyle");
  const voiceVolume = document.getElementById("voiceVolume");
  const voiceVolumeLabel = document.getElementById("voiceVolumeLabel");
  const homeTrigger = document.getElementById("homeTrigger");

  const MAX_ATTEMPTS = 3;
  const FILL_LINES = {
    correct: ["对。这个答案，证据会站在你这边。", "没错。看来你没把线索当装饰品。", "正确。继续保持这个状态。"],
    close: ["很接近了。是不是哪个字打错了？", "方向对了，再检查一下写法。", "差一点点。我不扣你机会，再看一眼。"],
    wrong: ["不对。回去翻翻线索背包。", "这个答案，证据不太同意。", "嗯……再想想。别和直觉私奔。"]
  };

  // mode: "easy" = multiple choice, "hard" = fill in the blank with fuzzy checking (judge.js).
  const state = {
    scriptId: null,
    phase: "menu",
    mode: "easy",
    collected: [],
    doneActions: [],
    investigationTab: "talk",
    locationId: null,
    answers: {},
    attempts: {},
    hints: {},
    results: {},
    score: 0,
    drafts: {},
    aiChat: [],
    statedDeductions: [],
    interrogating: null,
    interrogateChats: {},
    interrogateMisses: {},
    closingPlaced: {},
    closingSelected: null,
    closingChecked: false,
    closingSolved: false,
    creator: {
      facts: [],
      hypotheses: [],
      coveredNodeIds: [],
      chat: [],
      currentQuestion: "",
      phase: "setup",
      mainConflict: "",
      completionReady: false,
      compiled: "",
      compiledTitle: "",
      busy: false,
      conflict: null
    }
  };

  const savedCompleted = new Set();
  const completedHard = new Set();
  const settings = {
    uiSize: "normal",
    fontStyle: "sans",
    theme: "ink",
    textSpeed: "normal",
    motion: "full",
    achSound: true,
    voice: true,
    voiceStyle: "beep",
    voiceVolume: 60,
    aiBase: "https://api.deepseek.com",
    aiKey: "",
    aiModel: "deepseek-chat",
    proxyUrl: "https://1369344703-hs643kfgxn.ap-guangzhou.tencentscf.com"
  };

  const lastLine = {};
  let mascotClicks = 0;
  let mascotClickTimer = null;
  let aiBusy = false;
  let runs = {};
  let works = [];
  let storageFailed = false;
  let welcomeStep = 0;
  let welcomeFinish = null;

  const WELCOME_LINES = [
    "欢迎来到谜案重启，我是灰羽。",
    "在这里，你可以沉浸于每一桩案件，亲自追寻线索，揭开隐藏在真相背后的谜团。",
    "而我会陪伴在你身边，作为你的助手，协助你完成每一次调查与推理。"
  ];

  function script() {
    return SCRIPTS.find(function (s) { return s.id === state.scriptId; });
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function setExpression(expr) {
    mascotImg.src = MASCOT.expressions[expr] || MASCOT.expressions.neutral || "";
    mascotImg.dataset.expr = expr || "neutral";
  }

  function setFullbody(pose) {
    const src = MASCOT.fullbodies && MASCOT.fullbodies[pose];
    if (!src || !guideFullbody) return;
    guideFullbody.src = src;
    guideFullbody.dataset.pose = pose || "idle";
    if (MASCOT.portraits) {
      mascotImg.dataset.pose = pose || "idle";
      mascotImg.src = MASCOT.portraits[pose] || MASCOT.portraits.idle;
    }
  }

  function guide(text, expr, pose) {
    // Typed out with the guide's voice, like every other line of text in the game.
    if (bubble.dataset.text !== text) {
      bubble.dataset.text = text;
      window.Dialogue.typeInto(bubble, text, { voice: "guide" });
    }
    setExpression(expr || "neutral");
    setFullbody(pose || "idle");
  }

  function pickLine(key, lines) {
    // Avoid repeating the same line twice in a row.
    let index = Math.floor(Math.random() * lines.length);
    if (lines.length > 1 && index === lastLine[key]) index = (index + 1) % lines.length;
    lastLine[key] = index;
    return lines[index];
  }

  function bounceGuide() {
    const portrait = guideFullbody && guideFullbody.parentElement;
    if (!portrait) return;
    portrait.classList.remove("poked");
    void portrait.offsetWidth;
    portrait.classList.add("poked");
  }

  function pokeMascot() {
    // Clicking repeatedly within a short window escalates the reaction.
    mascotClicks++;
    window.clearTimeout(mascotClickTimer);
    mascotClickTimer = window.setTimeout(function () { mascotClicks = 0; }, 2500);
    bounceGuide();
    if (mascotClicks >= 6) window.Achievements.unlock("poke");
    if (mascotClicks >= 6 && MASCOT.reactions.mascot_spam) react("mascot_spam");
    else if (mascotClicks >= 3 && MASCOT.reactions.mascot_annoyed) react("mascot_annoyed");
    else react("mascot");
  }

  function react(key) {
    const r = MASCOT.reactions[key];
    if (!r || !r.lines || !r.lines.length) return;
    const line = pickLine(key, r.lines);
    const poseByReaction = {
      menu: "idle",
      mascot: "unimpressed",
      mascot_annoyed: "unimpressed",
      mascot_spam: "thinking",
      intro: "idle",
      investigate: "investigate",
      talk: "idle",
      search: "investigate",
      clue_found: "investigate",
      deduce: "thinking",
      answer: "unimpressed",
      ending_perfect: "idle",
      ending_close: "thinking",
      ending_fail: "unimpressed"
    };
    guide(line, r.expr || "neutral", r.fullbody || poseByReaction[key] || "idle");
  }

  function load() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    } catch (e) {
      return {};
    }
  }

  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
      settings.uiSize = saved.uiSize || settings.uiSize;
      settings.fontStyle = saved.fontStyle || settings.fontStyle;
      settings.theme = saved.theme || settings.theme;
      settings.textSpeed = saved.textSpeed || settings.textSpeed;
      if (["full", "system", "reduce"].includes(saved.motion)) settings.motion = saved.motion;
      if (typeof saved.voice === "boolean") settings.voice = saved.voice;
      if (typeof saved.achSound === "boolean") settings.achSound = saved.achSound;
      if (saved.voiceStyle && window.Dialogue.sounds[saved.voiceStyle]) settings.voiceStyle = saved.voiceStyle;
      if (typeof saved.voiceVolume === "number") settings.voiceVolume = Math.min(100, Math.max(0, saved.voiceVolume));
      if (typeof saved.aiBase === "string") settings.aiBase = saved.aiBase;
      if (typeof saved.aiKey === "string") settings.aiKey = saved.aiKey;
      if (typeof saved.aiModel === "string") settings.aiModel = saved.aiModel;
      if (typeof saved.proxyUrl === "string" && saved.proxyUrl.trim()) settings.proxyUrl = saved.proxyUrl.trim();
    } catch (e) {
      // Local file mode can disable storage in some browsers.
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (e) {
      // Local file mode can disable storage in some browsers.
    }
  }

  const motionMedia = window.matchMedia("(prefers-reduced-motion: reduce)");
  function syncMotion() {
    document.body.dataset.motion = settings.motion === "system"
      ? (motionMedia.matches ? "reduce" : "full") : settings.motion;
  }
  motionMedia.addEventListener("change", syncMotion);

  function applySettings() {
    syncMotion();
    document.getElementById("motion").value = settings.motion;
    document.body.dataset.uiSize = settings.uiSize;
    document.body.dataset.fontStyle = settings.fontStyle;
    document.body.dataset.theme = settings.theme;
    if (uiSize) uiSize.value = settings.uiSize;
    if (fontStyle) fontStyle.value = settings.fontStyle;
    if (textSpeed) textSpeed.value = settings.textSpeed;
    if (voiceToggle) voiceToggle.checked = settings.voice;
    if (voiceStyle) {
      voiceStyle.value = settings.voiceStyle;
      voiceStyle.disabled = !settings.voice;
    }
    if (voiceVolume) {
      voiceVolume.value = settings.voiceVolume;
      voiceVolume.disabled = !settings.voice;
      voiceVolumeLabel.textContent = settings.voiceVolume + "%";
    }
    const achSound = document.getElementById("achSound");
    if (achSound) achSound.checked = settings.achSound;
    const aiBase = document.getElementById("aiBase");
    const aiKey = document.getElementById("aiKey");
    const aiModel = document.getElementById("aiModel");
    const proxyUrl = document.getElementById("proxyUrl");
    if (aiBase) aiBase.value = settings.aiBase;
    if (aiKey) aiKey.value = settings.aiKey;
    if (aiModel) aiModel.value = settings.aiModel;
    if (proxyUrl) proxyUrl.value = settings.proxyUrl;
    window.Achievements.configure({ sound: settings.achSound });
    window.Dialogue.configure({
      speed: settings.textSpeed,
      sound: settings.voice,
      soundStyle: settings.voiceStyle,
      volume: settings.voiceVolume / 100
    });
    document.querySelectorAll("[data-theme-choice]").forEach(function (button) {
      button.classList.toggle("selected", button.dataset.themeChoice === settings.theme);
      button.setAttribute("aria-checked", button.dataset.themeChoice === settings.theme ? "true" : "false");
    });
  }

  function showSettings() {
    settingsPanel.hidden = false;
    settingsPanel.classList.remove("closing");
    requestAnimationFrame(function () {
      settingsPanel.classList.add("visible");
    });
  }

  function closeSettings() {
    if (settingsPanel.hidden) return;
    settingsPanel.classList.remove("visible");
    settingsPanel.classList.add("closing");
    window.setTimeout(function () {
      settingsPanel.hidden = true;
      settingsPanel.classList.remove("closing");
    }, 180);
  }

  function openHint() {
    const s = script();
    if (!s) return;
    if (!confirm("确认查看答案？")) return;
    const text = document.getElementById("hintText");
    if (text) text.textContent = s.walkthrough || "（暂无通关流程）";
    const panel = document.getElementById("hintPanel");
    panel.hidden = false;
    document.body.classList.add("hint-open");
  }

  function closeHint() {
    const panel = document.getElementById("hintPanel");
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    document.body.classList.remove("hint-open");
  }

  function showWelcome() {
    let hasSeen = false;
    try {
      hasSeen = localStorage.getItem(WELCOME_KEY) === "1";
    } catch (e) {
      // Local file mode can disable storage in some browsers.
    }
    if (!welcomeScreen || hasSeen) return;
    welcomeScreen.hidden = false;
    window.setTimeout(function () {
      welcomeScreen.classList.add("visible");
    }, 30);
  }

  function closeWelcome() {
    if (!welcomeScreen || welcomeScreen.hidden) return;
    welcomeFinish = null;
    if (welcomeLine && welcomeLine._typeTimer) {
      window.clearTimeout(welcomeLine._typeTimer);
      welcomeLine._typeTimer = null;
    }
    try {
      localStorage.setItem(WELCOME_KEY, "1");
    } catch (e) {
      // Local file mode can disable storage in some browsers.
    }
    if (welcomeVoice) {
      try { welcomeVoice.pause(); } catch (e) { /* ignore */ }
    }
    welcomeScreen.classList.remove("visible");
    welcomeScreen.classList.add("closing");
    window.setTimeout(function () {
      welcomeScreen.hidden = true;
      welcomeScreen.classList.remove("closing");
    }, 360);
  }

  function beginWelcome() {
    const lede = document.querySelector(".welcome-lede");
    const dialogue = document.querySelector(".welcome-dialogue");
    if (lede) lede.hidden = false;
    if (dialogue) dialogue.hidden = false;
    if (welcomeLine) welcomeLine.textContent = "";
    welcomeStep = 0;
    playWelcomeVoice(0);
    typeWelcomeLine(0);
    if (welcomeBtn) {
      welcomeBtn.textContent = "下一句";
      welcomeBtn.dataset.action = "welcome-next";
    }
  }

  function playWelcomeVoice(i) {
    if (!welcomeVoice) return;
    try {
      welcomeVoice.src = "assets/voice/welcome_cut" + (i + 1) + ".mp3";
      welcomeVoice.currentTime = 0;
      welcomeVoice.play();
    } catch (e) {
      // Autoplay can be blocked until user gesture; this click counts as a gesture.
    }
  }

  function typeWelcomeLine(i) {
    welcomeFinish = window.Dialogue.typeInto(welcomeLine, WELCOME_LINES[i], {
      voice: "guide",
      onDone: function () { welcomeFinish = null; }
    });
  }

  function welcomeNext() {
    welcomeStep++;
    if (welcomeStep < WELCOME_LINES.length) {
      playWelcomeVoice(welcomeStep);
      typeWelcomeLine(welcomeStep);
      if (welcomeStep === WELCOME_LINES.length - 1 && welcomeBtn) {
        welcomeBtn.textContent = "进入游戏";
        welcomeBtn.dataset.action = "welcome-continue";
      }
    } else if (welcomeBtn) {
      welcomeBtn.textContent = "进入游戏";
      welcomeBtn.dataset.action = "welcome-continue";
    }
  }

  function save() {
    const current = state.scriptId ? { ...state, creator: state.phase === "creator" ? { ...state.creator, busy: false } : null } : null;
    const slot = current && ["creator", "immerse", "closing"].includes(state.phase)
      ? state.scriptId + (state.phase === "creator" ? ":creator" : ":live") : null;
    if (slot) runs[slot] = current;
    const payload = {
      completed: Array.from(savedCompleted),
      completedHard: Array.from(completedHard),
      runs,
      works,
      current: slot ? { slot } : current
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      storageFailed = false;
    } catch (e) {
      if (!storageFailed) guide("浏览器无法保存进度，请先复制重要内容再离开。", "thinking", "thinking");
      storageFailed = true;
    }
  }

  function resetCase() {
    aiBusy = false;
    state.drafts = {};
    state.collected = [];
    state.doneActions = [];
    state.investigationTab = "talk";
    state.locationId = null;
    state.answers = {};
    state.attempts = {};
    state.hints = {};
    state.results = {};
    state.score = 0;
    state.aiChat = [];
    state.statedDeductions = [];
    state.interrogating = null;
    state.interrogateChats = {};
    state.interrogateMisses = {};
    state.closingPlaced = {};
    state.closingSelected = null;
    state.closingChecked = false;
    state.closingSolved = false;
    state.creator = { facts: [], hypotheses: [], coveredNodeIds: [], chat: [], currentQuestion: "", phase: "setup", mainConflict: "", completionReady: false, compiled: "", compiledTitle: "", busy: false, conflict: null };
  }

  function resetAnswers() {
    state.answers = {};
    state.attempts = {};
    state.hints = {};
    state.results = {};
  }

  function setPhase(phase) {
    if (phase !== "immerse") aiBusy = false;
    state.phase = phase;
    save();
    render();
    window.scrollTo({ top: 0 });
  }

  function speakerPortrait(line) {
    // Only the guide has artwork; other speakers get an initial badge.
    if (line.s !== "guide") return null;
    return MASCOT.portraits[line.pose || "idle"] || MASCOT.portraits.idle;
  }

  function playLines(lines, onDone) {
    const host = document.getElementById("vnHost");
    if (!host || !lines || !lines.length) {
      if (onDone) onDone();
      return;
    }
    window.Dialogue.play(host, lines, {
      speakers: script().speakers,
      portrait: speakerPortrait,
      onLine: function (line) {
        if (line.s === "guide" && line.pose) setFullbody(line.pose);
      },
      onDone: onDone
    });
  }

  function render() {
    window.Dialogue.stop();
    document.body.dataset.phase = state.phase;
    if (state.phase === "menu") renderMenu();
    else if (state.phase === "mode-select") renderModeSelect();
    else if (state.phase === "intro") renderIntro();
    else if (state.phase === "investigate") renderInvestigate();
    else if (state.phase === "deduce") renderDeduce();
    else if (state.phase === "ending") renderEnding();
    else if (state.phase === "immerse") renderImmerse();
    else if (state.phase === "creator") renderCreator();
    else if (state.phase === "closing") {
      if (state.closingSolved) renderClosingTruth();
      else renderClosing();
    }
    if (homeTrigger) homeTrigger.hidden = state.phase === "menu";
    document.body.classList.toggle("case-active", state.phase !== "menu");
    document.body.classList.toggle("creator-active", state.phase === "creator" || state.phase === "mode-select");
    if (state.phase === "creator" || state.phase === "mode-select") closeHint();
    // Lets the notebook know which case's notes to show.
    document.body.dataset.caseId = state.scriptId || "";
    document.dispatchEvent(new CustomEvent("game:render"));
  }

  let shelfIndex = 0;
  function renderMenu() {
    react("menu");
    const cards = SCRIPTS.map(function (s) {
      const completed = savedCompleted.has(s.id);
      const locked = !!s.locked;
      return "" +
        '<button class="card' + (locked ? ' locked' : '') + '" data-action="select" data-id="' + escapeHtml(s.id) + '"' + (locked ? ' aria-disabled="true"' : '') + '>' +
          '<div class="card-cover">' + escapeHtml(s.cover) + '</div>' +
          '<div class="card-body">' +
            '<div class="card-title">' + escapeHtml(s.title) + '</div>' +
            '<div class="card-sub">' + escapeHtml(s.subtitle) + '</div>' +
            '<div class="card-meta">难度：' + escapeHtml(s.difficulty) + ' · ' + escapeHtml(s.source) + '</div>' +
            '<div class="card-time">预计游玩 ' + estimatePlaytime(s) + '</div>' +
            (completed ? '<span class="badge ok">已破案</span>' : '') +
            (completedHard.has(s.id) ? '<span class="badge hard">困难通关</span>' : '') +
            (locked ? '<span class="badge muted-badge">制作中</span>' : '') +
          '</div>' +
        '</button>';
    }).join("");
    app.innerHTML =
      '<header class="screen-header">' +
        '<p class="eyebrow">MYSTERY RESTART　 /　 THE LIBRARY</p>' +
        '<h1>私人藏书馆</h1>' +
        '<p class="tagline">一桩谜案，两种身份。发现真相，也可以创造真相。</p>' +
      '</header>' +
      '<section class="library" aria-label="选书"></section>' +
      (works.length ? '<details class="panel work-shelf"><summary>我的作品 · ' + works.length + '</summary>' +
        '<div class="edition-row">' + works.map(function (w, i) {
          return edition(w.title, w.author, w.date, i);
        }).join("") + '</div></details>' : '') +
      '<details class="catalog"><summary>全部案件 · ' + SCRIPTS.length + '</summary><div class="card-grid">' + cards + '</div></details>';
    const shelf = app.querySelector(".library");
    window.mountLibrary(shelf, SCRIPTS, shelfIndex, select, function (i) {
      shelfIndex = i;
      const s = SCRIPTS[i];
      return [s.difficulty, estimatePlaytime(s), s.source, savedCompleted.has(s.id) ? "已破案" : ""].filter(Boolean).join("　·　");
    });
  }

  function estimatePlaytime(s) {
    function chars(list) { return (list || []).reduce(function (n, x) { return n + (x && x.t ? String(x.t).length : 0); }, 0); }
    let textLen = (s.summary || "").length + chars(s.scenes && s.scenes.intro) + chars(s.scenes && s.scenes.truth);
    (s.actions || []).forEach(function (a) { textLen += chars(a.lines); });
    const reading = textLen / 240;
    const actions = (s.actions || []).length * 18 / 60;
    const interrogates = (s.interrogables || []).length * 40 / 60;
    const deductions = ((s.coach && s.coach.deductions) || []).length * 28 / 60;
    const slots = ((s.closing && s.closing.slots) || []).length * 8 / 60;
    const questions = (s.questions || []).length * 25 / 60;
    const total = 1.2 + reading + actions + interrogates + deductions + slots + questions;
    const lo = Math.max(4, Math.round(total * 0.8));
    const hi = Math.max(lo + 1, Math.round(total * 1.2));
    return lo + "–" + hi + " 分钟";
  }

  function select(id) {
    const s = SCRIPTS.find(function (x) { return x.id === id; });
    if (!s) return;
    if (s.locked) {
      guide("这个本子还在制作中。先玩能破案的那个，比较不容易尴尬。", "unimpressed", "unimpressed");
      return;
    }
    state.scriptId = id;
    window.FolioSound.play("page");
    shelfIndex = SCRIPTS.indexOf(s);
    if (!s.immersive && state.mode === "immerse") state.mode = "easy";
    resetCase();
    setPhase("mode-select");
    if (id === "hound_01") playPrologue();
  }

  function playPrologue() {
    const s = script();
    if (s.id === "hound_01" && !document.querySelector(".moor-film[open]")) {
      const film = document.createElement("dialog");
      film.className = "moor-film";
      film.innerHTML = '<div class="mist"></div><div class="titles">' + app.querySelector(".moor-cover").innerHTML +
        '</div><button class="btn">跳过序章</button>';
      film.setAttribute("aria-label", s.title + " · 序章");
      document.body.append(film);
      film.showModal();
      window.FolioSound.play("moor");
      const timer = setTimeout(() => film.close(), 3600);
      film.querySelector("button").onclick = () => film.close();
      film.onclose = () => { clearTimeout(timer); film.remove(); };
    }
  }

  function sceneBanner(s, id, caption) {
    const scene = s.scenery[id] || s.scenery.manor;
    return '<header class="case-panorama panorama-' + escapeHtml(id) + '">' +
      window.scenePrint(id) +
      '<div><small>1889　/　' + escapeHtml(scene[1]) + '</small><h2>' + escapeHtml(scene[0]) +
      '</h2><span>' + escapeHtml(caption) + '</span></div></header>';
  }

  function renderModeSelect() {
    const s = script();
    if (!s) return;
    const live = runs[s.id + ":live"];
    const creator = runs[s.id + ":creator"];
    app.innerHTML =
      (s.scenery ? sceneBanner(s, "manor", s.title + "　·　选择游玩方式") :
        '<header class="screen-header"><p class="eyebrow">选择游玩方式</p><h2>' + escapeHtml(s.title) + '</h2>' +
        '<p class="muted">调查与创作进度会分别保存在本浏览器。</p></header>') +
      '<div class="actions">' +
        (live ? '<button class="btn primary" data-action="resume-live">' + (live.closingSolved ? "回顾真相" : "继续调查") + '</button>' : '') +
        (creator && s.creator ? '<button class="btn primary" data-action="resume-creator">继续创作</button>' : '') + '</div>' +
      '<div class="mode-grid entry-modes">' +
        '<button class="mode entry-mode" type="button" data-action="start-live">' +
          '<strong>实时推理' + (live ? " · 重新开始" : "") + '</strong><span>收集线索，和灰羽一起还原真相。</span></button>' +
        (s.creator ? '<button class="mode entry-mode" type="button" data-action="start-creator">' +
          '<strong>创作者模式' + (creator ? " · 重新开始" : "") + '</strong><span>从一个疑点开始。你的猜想，会把故事带向哪里？</span></button>' : '') +
      '</div>' +
      '<div class="actions"><button class="btn" data-action="menu">返回选关</button>' +
      (s.id === "hound_01" ? '<button class="btn" data-action="replay-prologue">重播序章</button>' : '') + '</div>';
    if (s.id === "hound_01") {
      const cover = app.querySelector("header");
      cover.className = "moor-cover";
      cover.innerHTML = '<small>1889　 /　 英格兰 · 德文郡</small><h2>' + escapeHtml(s.title) +
        '</h2><span>' + CASE_EN[s.id] + '</span>';
      app.querySelector('[data-action="start-creator"] span').textContent = "从同一桩谜案出发，写下你的真相。";
      const marks = ["M17 17L27 27M20 12A8 8 0 1 1 4 12A8 8 0 1 1 20 12M8 12Q8 8 12 8",
        "M4 28L23 8M9 23Q6 5 28 4Q28 13 24 16L18 16L21 18Q17 23 9 23Z"];
      app.querySelectorAll(".entry-mode").forEach((button, i) => {
        button.insertAdjacentHTML("afterbegin", `<svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.5"><path d="${marks[i]}"/></svg>`);
      });
    } else {
      app.querySelector("header").prepend(window.bookArt(s.id));
    }
  }

  function modeButton(mode, title, text) {
    const selected = state.mode === mode;
    return '<button type="button" class="mode' + (selected ? ' selected' : '') + '" data-action="mode" data-mode="' + mode + '" aria-pressed="' + selected + '">' +
      '<strong>' + title + '</strong><span>' + text + '</span></button>';
  }

  const CASE_EN = {
    hound_01: "THE HOUND OF THE BASKERVILLES",
    letter_01: "THE PURLOINED LETTER",
    sxy_01: "THE CORAL PENDANT",
    cell13_01: "THE PROBLEM OF CELL 13",
    whitewoman_s1: "THE WOMAN IN WHITE",
    muzan_01: "THE NAMELESS CORPSE",
    whitewoman_m1: "THE NAME ON THE GRAVE"
  };

  function asciiBox(title) {
    const t = String(title || "CASE FILE");
    const inner = Math.max(t.length + 4, 22);
    const pad = " ".repeat(Math.max(inner - t.length - 4, 0));
    return "╔" + "═".repeat(inner) + "╗\n" +
      "║  " + t + pad + "  ║\n" +
      "╚" + "═".repeat(inner) + "╝";
  }

  function archiveHeaderHtml(title) {
    const rule = "─────────────────────────────────────";
    return "✦ " + rule + " ✦\n          档 案 · " + escapeHtml(title) + "\n✦ " + rule + " ✦";
  }

  function clueGlyph(c) {
    if (script().id === "hound_01") {
      const glyph = window.evidencePrint(c.id);
      if (glyph) return glyph;
    }
    const n = (c.name || "") + (c.text || "");
    if (/爪印|足迹|脚印/.test(n)) return "◦◦";
    if (/烟灰|灰烬|烟/.test(n)) return "﹏﹏";
    if (/书信|文件|档案|记录|登记|纸条|布条|信/.test(n)) return "▭…";
    if (/烛|灯|火焰|光/.test(n)) return "┃✦";
    if (/涂料|磷光|荧光|发光|酸|毒|药/.test(n)) return "◈";
    if (/靴|鞋|衣|袜|衬衫|布料|纤维/.test(n)) return "◣◢";
    if (/画像|肖像|相貌/.test(n)) return "╭◉╮";
    if (/证词|供|口供|证言/.test(n)) return "❝";
    if (/时间|日期|钟|巡查/.test(n)) return "◷";
    if (/地点|现场|小屋|沼泽|教堂|牢房|河岸|墓地/.test(n)) return "⌖";
    if (/钥匙|机关|锁|窗|栏杆/.test(n)) return "⚿";
    if (/钱|遗产|爵位|财产|金币/.test(n)) return "⬡";
    return "◈";
  }

  function clueEntryHtml(c, got) {
    if (!got) {
      return '<li class="char-clue locked"><span class="char-clue-head"><span class="char-glyph">?</span> ??? 未收集</span></li>';
    }
    return '<li class="char-clue">' +
      '<div class="char-clue-head"><span class="char-glyph">' + clueGlyph(c) + '</span><strong>' + escapeHtml(c.name) + '</strong>' +
        (script().exploration && state.interrogating ? '<button class="btn small" data-action="attach-clue" data-id="' + escapeHtml(c.id) + '">出示</button>' : '') +
        '<button type="button" class="clue-note" data-nb-note="' + escapeHtml("【线索】" + c.name + "：" + c.text) + '" title="记入笔记" aria-label="把线索“' + escapeHtml(c.name) + '”记入笔记">＋笔记</button></div>' +
      '<div class="char-clue-desc">' + escapeHtml(c.text) + '</div>' +
    '</li>';
  }

  function renderIntro() {
    const s = script();
    const chars = s.characters.map(function (c) {
      return '<div class="char">' +
        '<div class="char-name">' + escapeHtml(c.name) + '</div>' +
        '<div class="char-meta">' + escapeHtml(c.title) + ' · 动机：' + escapeHtml(c.motive) + '</div>' +
        '<div class="char-meta muted">不在场证明：' + escapeHtml(c.alibi) + '</div>' +
      '</div>';
    }).join("");
    app.innerHTML =
      '<header class="screen-header"><p class="eyebrow">案件导入</p><p class="muted">' + escapeHtml(s.source) + '</p></header>' +
      '<pre class="char-art char-archive-head" role="heading" aria-level="2">' + archiveHeaderHtml(s.title) + '</pre>' +
      '<div id="vnHost" class="vn-host"></div>' +
      '<div id="afterScene" class="reveal" hidden>' +
        '<div class="char-stamps" aria-hidden="true">' +
          '<pre class="char-art char-cover">' + asciiBox(CASE_EN[s.id] || "CASE FILE") + '</pre>' +
          '<pre class="char-art char-seal">' + asciiBox("CASE FILE") + '</pre>' +
        '</div>' +
        '<section class="panel"><h3>案件概要</h3><p class="story">' + escapeHtml(s.summary) + '</p>' +
          '<p class="victim">被害人：<strong>' + escapeHtml(s.victim) + '</strong></p></section>' +
        '<section class="panel"><h3>嫌疑人</h3><div class="char-grid">' + chars + '</div></section>' +
        '<div class="actions"><button class="btn primary" data-action="investigate">开始调查</button><button class="btn" data-action="intro">重看开场</button><button class="btn" data-action="menu">返回选关</button></div>' +
      '</div>';
    playLines(s.scenes.intro, function () {
      document.getElementById("afterScene").hidden = false;
      react("intro");
    });
  }

  function enterCreator() {
    const s = script();
    if (!s || !s.creator) return;
    const seed = s.creator.seed;
    state.creator = {
      testimony: [],
      facts: [],
      hypotheses: [],
      coveredNodeIds: [],
      chat: [{ role: "assistant", content: seed.openingNarrative || seed.premise || "" }],
      currentQuestion: seed.openingQuestion || "你准备从哪里开始追查？",
      phase: "setup",
      mainConflict: "",
      completionReady: false,
      compiled: "",
      compiledTitle: "",
      busy: false,
      conflict: null
    };
    state.drafts = {};
    setPhase("creator");
  }

  function nextCreatorId(prefix) {
    return prefix + "_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
  }

  function creatorNodeIds(value) {
    return Array.isArray(value) ? value.map(function (id) { return String(id || "").trim().toUpperCase(); }).filter(Boolean) : [];
  }

  function addCoverage(fact, ids) {
    fact.nodeIds = [...new Set(creatorNodeIds(fact.nodeIds).concat(creatorNodeIds(ids)))];
  }

  async function reviewCreator() {
    const c = state.creator;
    if (c.busy || c.conflict || c.completionReady || !c.facts.length) return;
    const seed = script().creator.seed;
    c.busy = true;
    renderCreator();
    const hint = app.querySelector(".creator-finish-hint");
    if (hint.closest("details")) hint.closest("details").open = true;
    hint.textContent = "正在复核全部事实…";
    let note = "";
    try {
      const result = await window.Creator.review({ base: settings.aiBase, key: settings.aiKey, model: settings.aiModel, proxyUrl: settings.proxyUrl }, seed, c);
      if (state.creator !== c || state.phase !== "creator") return;
      if (typeof result?.ready !== "boolean" || !Array.isArray(result.evidence) ||
          (result.ready && (!result.evidence.length || !result.evidence.every(i => Number.isInteger(i) && c.facts[i - 1])))) {
        throw new Error("复核结果不完整");
      }
      c.reviewReady = result.ready;
      syncCreatorReadiness(c, seed);
      if (!c.completionReady) note = String(result.gap || "还需要把已有的细节连成一件事。");
    } catch {
      note = "复核失败，已保留原进度。请稍后重试。";
    } finally {
      c.busy = false;
      if (state.creator === c && state.phase === "creator") {
        renderCreator();
        if (note) {
          const hint = app.querySelector(".creator-finish-hint");
          if (hint.closest("details")) hint.closest("details").open = true;
          hint.textContent = note;
        }
      }
    }
  }

  function syncCreatorReadiness(c, seed) {
    const required = (seed.requiredNodes || []).map(function (n) { return n.id; });
    const covered = [];
    c.facts.forEach(function (f) {
      creatorNodeIds(f.nodeIds).forEach(function (id) {
        if (required.indexOf(id) >= 0 && covered.indexOf(id) < 0) covered.push(id);
      });
    });
    c.coveredNodeIds = required.filter(function (id) { return covered.indexOf(id) >= 0; });
    c.completionReady = c.facts.length > 0 &&
      (c.reviewReady === true || (required.length > 0 && c.coveredNodeIds.length === required.length)) &&
      !(c.conflict && c.conflict.status === "conflict");
  }

  function writingScenes(seed) {
    return seed.characters.map(function (ch) {
      return { name: ch.name, speaker: true, mood: ch.title + " · " + ch.name + "在你面前停下，开口说道——",
        question: "这时，" + ch.name + "说了什么？" };
    }).concat(seed.places);
  }

  function scenePicker(c, seed) {
    if (!c.scene && !c.spark && !c.facts.length && !c.hypotheses.length && !c.testimony.length) return "";
    const options = writingScenes(seed).map(function (scene) {
      return '<option value="' + escapeHtml(scene.name) + '"' + (c.scene && c.scene.name === scene.name ? " selected" : "") + '>' +
        (scene.speaker ? "人物 · " : "地点 · ") + escapeHtml(scene.name) + '</option>';
    }).join("");
    return '<label class="scene-picker">这一笔<select id="creatorScene"' + (c.busy ? " disabled" : "") +
      '><option value="">继续叙述</option>' + (c.scene?.focusId ? '<option selected value="focus">细看这一笔</option>' : '') + options + '</select></label>';
  }

  function edition(title, author, date, index) {
    const action = index == null ? 'data-action="preview-work"' : 'data-action="read-work" data-index="' + index + '"';
    return '<button type="button" class="edition" ' + action + '><small>私 藏 本　·　' + escapeHtml(date || "") +
      '</small><strong>' + escapeHtml(title || "无题") + '</strong><span>' +
      escapeHtml((author || "").trim() || "匿名侦探") + '</span></button>';
  }

  function openWork(w) {
    const dialog = document.createElement("dialog");
    dialog.className = "work-reader";
    const byline = w.author + " · " + w.date + " · " + w.source + " · 灰羽协作";
    dialog.innerHTML = '<div class="actions"><button class="btn small">导出 TXT</button><button class="btn small">关闭</button></div>' +
      '<h2>' + escapeHtml(w.title) + '</h2><p class="muted">' + escapeHtml(byline) + '</p><article>' + escapeHtml(w.story) + '</article>';
    const article = dialog.querySelector("article");
    if (w.story.includes("\uFFFD")) {
      const note = document.createElement("p");
      note.textContent = "旧稿含损坏字符，可在下方手动校正后导出。原收藏不会被覆盖。";
      article.before(note);
      article.contentEditable = "plaintext-only";
    }
    dialog.querySelector("button").onclick = function () {
      const story = article.isContentEditable ? article.innerText : w.story;
      if (story.includes("\uFFFD") && !confirm("正文中仍有损坏字符，仍要导出吗？")) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob(["\uFEFF", w.title, "\n", byline, "\n\n", story], { type: "text/plain;charset=utf-8" }));
      link.download = w.title.replace(/[\\/:*?"<>|]/g, "_") + ".txt";
      link.click();
      setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
    };
    dialog.querySelector("button:last-child").onclick = function () { dialog.close(); };
    dialog.onclose = function () { dialog.remove(); };
    document.body.appendChild(dialog);
    dialog.showModal();
  }

  function renderCreator(compiling = false) {
    const s = script();
    if (!s || !s.creator) return;
    const c = state.creator;
    save();
    const chatHtml = c.chat.map(function (m) {
      const who = m.role === "user" ? escapeHtml(m.scene || "你") : "灰羽";
      return '<div class="immerse-msg ' + (m.role === "user" ? "user" : "guide") + '"><span class="immerse-who">' + who + '</span><p>' + escapeHtml(m.content) + '</p></div>';
    }).join("");
    const thinking = c.busy ? '<div class="immerse-msg guide thinking"><span class="immerse-who">灰羽</span><p><em>……我在想。</em></p></div>' : "";
    const conflict = c.conflict && c.conflict.status === "conflict"
      ? '<div class="creator-conflict"><strong>这里出现了一个需要你决定的矛盾：</strong>' + escapeHtml((c.conflict.conflicts || []).join("；")) + '</div>'
      : "";
    const hypHtml = c.hypotheses.map(function (h) {
      return '<li class="creator-item"><span>' + escapeHtml(h.text) + '</span><span class="creator-item-actions">' +
        '<button class="btn small" data-action="creator-focus" data-id="' + h.id + '">细看</button>' +
        '<button type="button" class="btn small" data-action="creator-move" data-kind="hyp" data-id="' + h.id + '" data-to="fact">定为事实</button>' +
        '<button type="button" class="btn small" data-action="creator-del" data-kind="hyp" data-id="' + h.id + '">删除</button></span></li>';
    }).join("");
    const factHtml = c.facts.map(function (f) {
      return '<li class="creator-item"><span>' + escapeHtml(f.text) + '</span><span class="creator-item-actions">' +
        '<button class="btn small" data-action="creator-focus" data-id="' + f.id + '">细看</button>' +
        '<button type="button" class="btn small" data-action="creator-move" data-kind="fact" data-id="' + f.id + '" data-to="hyp">改为假设</button>' +
        '<button type="button" class="btn small" data-action="creator-del" data-kind="fact" data-id="' + f.id + '">删除</button></span></li>';
    }).join("");
    const compiled = c.compiled
      ? '<section class="panel finished-work">' + edition(c.compiledTitle, c.author, c.date) + '<div><h3>你的故事</h3>' +
          '<div class="work-tools"><input aria-label="作品署名" id="workAuthor" maxlength="30" placeholder="署名（默认匿名侦探）" value="' + escapeHtml(c.author || "") + '">' +
          '<button class="btn" data-action="preview-work">阅读与导出</button><button class="btn primary" data-action="save-work">收藏到我的作品</button>' +
          '<button class="btn" data-action="replay-binding">重看成书动画</button></div></div>' +
          '<div class="creator-story">' + escapeHtml(c.compiled) + '</div></section>'
      : "";
    const nodes = s.creator.seed.requiredNodes;
    const missing = nodes.find(n => !c.coveredNodeIds.includes(n.id));
    const finishHint = compiling ? "灰羽正在把你的手稿整理成篇，请稍候。"
      : conflict ? "请先处理对话中提示的矛盾。"
      : c.completionReady ? "故事脉络已完整，可以成篇。"
      : !c.facts.length ? "只有已确认的事实才能推进故事。"
      : c.scene?.speaker ? "人物说的话只记作证词。回到叙述者视角，写下你认定的事实。"
      : "可再想想 · " + (missing.label || missing.question);
    const nearFinish = c.completionReady || c.coveredNodeIds.length >= nodes.length - 1;
    const progress = '<div class="story-thread" role="status">' +
      (c.completionReady ? '' : '<strong>参考脉络　' +
      c.coveredNodeIds.length + ' / ' + nodes.length + '</strong><div aria-hidden="true">' +
      nodes.map(n => '<i class="' + (c.coveredNodeIds.includes(n.id) ? "inked" : "") + '"></i>').join("") +
      '</div>') + '<p class="creator-finish-hint">' + escapeHtml(finishHint) + '</p>' +
      (!conflict && !c.completionReady ? '<button class="btn small" data-action="creator-review"' + (c.busy ? " disabled" : "") + '>复核全部事实</button>' : '') + '</div>';
    const cue = c.spark || c.scene?.question || c.currentQuestion;
    const sceneId = s.scenery && c.scene && Object.keys(s.scenery).find(function (id) { return s.scenery[id][0] === c.scene.name; });
    app.innerHTML =
      (s.scenery ? sceneBanner(s, sceneId || (c.chat.length === 1 ? "a2" : "manor"), "创作者模式　·　" + (c.scene?.speaker ? c.scene.name : "和灰羽一起写")) :
        '<header class="screen-header"><h2>写出你的版本</h2></header>') +
      '<div class="creator-cols">' +
        '<div class="creator-left">' + conflict +
          '<section class="panel immerse-panel"><div class="scene-heading"><h3>和灰羽一起写</h3>' + scenePicker(c, s.creator.seed) + '</div>' +
            '<div id="creatorChat" class="immerse-chat">' + chatHtml + thinking + '</div>' +
            (cue ? '<div class="creator-question"><span class="eyebrow">' + (c.spark ? "灵感 · 未写入故事" : c.scene ? escapeHtml(c.scene.name) : "灰羽的观察") + '</span>' +
              (c.scene ? '<p>' + escapeHtml(c.scene.mood) + '</p>' : '') +
              '<h3>' + escapeHtml(cue) + '</h3></div>' : '') +
            '<div class="immerse-input"><textarea id="creatorInput" rows="4" placeholder="' +
              (c.scene && c.scene.speaker ? "直接写下人物的原话，保留为未经证实的证词。" : "写下你注意到的细节，几个字的猜想也行……") + '"' + (c.busy ? " disabled" : "") + '></textarea>' +
              '<div class="immerse-actions"><button class="btn small" data-action="creator-spark"' + (c.busy ? " disabled" : "") + '>' + (c.spark ? "换个角度" : "寻找灵感") + '</button>' +
              '<button class="btn primary" type="button" data-action="creator-send"' + (c.busy ? " disabled" : "") + '>写下去</button></div>' +
            '</div>' +
          '</section>' +
        '</div>' +
        '<div class="creator-right">' +
          '<section class="panel"><h3>故事圣经</h3>' +
            '<details><summary>故事底稿</summary>' + s.creator.seed.lockedFacts.map(x => '<p>' + escapeHtml(x) + '</p>').join("") + '</details>' +
            (!hypHtml && !factHtml && !c.testimony.length ? '<p class="muted">你的第一笔会记在这里。</p>' : '') +
            (c.facts.length ? (nearFinish ? progress : '<details><summary>查看成书进度</summary>' + progress + '</details>') : '') +
            (nearFinish ? '<button class="btn' + (c.completionReady ? " primary" : "") + ' creator-finish" type="button" data-action="creator-finish"' + (c.busy || !c.completionReady ? " disabled" : "") + '>' + (compiling ? "正在整理手稿…" : "整理成故事") + '</button>' : "") +
            (hypHtml ? '<h4>假设（' + c.hypotheses.length + '）</h4><ul class="creator-list">' + hypHtml + '</ul>' : '') +
            (c.testimony.length ? '<h4>证词 · 尚未证实</h4><ul class="creator-list">' + c.testimony.map(function (t) {
              return '<li class="creator-item"><span>' + escapeHtml(t.text) + '</span><button class="btn small" data-action="creator-del" data-kind="testimony" data-id="' + t.id + '">删除</button></li>';
            }).join("") + '</ul>' : '') +
            (factHtml ? '<h4>事实（' + c.facts.length + '）</h4><ul class="creator-list">' + factHtml + '</ul>' : '') +
          '</section>' +
        '</div>' +
      '</div>' + compiled +
      '<div class="actions"><button class="btn" data-action="creator-restart">重新开始创作</button><button class="btn" data-action="menu">返回选关</button></div>';
    const chat = document.getElementById("creatorChat");
    const input = document.getElementById("creatorInput");
    input.value = state.drafts[draftKey(input)] || "";
    if (c.busy) app.querySelectorAll(".creator-item button").forEach(function (b) { b.disabled = true; });
    if (chat) chat.scrollTop = chat.scrollHeight;
  }

  function resetInspiration(c) {
    c.spark = "";
    c.helpRound = 0;
    c.stalled = 0;
  }

  function firstSpark(c) {
    const last = c.hypotheses.concat(c.facts, c.testimony).sort((a,b) => b.id.localeCompare(a.id))[0];
    return c.scene?.speaker ? "把你自己放在对方的位置。开口之前，哪句话最难说出口？"
      : c.scene ? "先别急着解释。凑近一点，什么地方有过被人碰触的痕迹？"
      : last ? "回到你写的「" + last.text.slice(0, 60) + "」。把镜头拉近，最先映入眼帘的是什么？"
      : script().creator.seed.spark;
  }

  function submitCreator(promote, inspire = false) {
    const c = state.creator;
    if (c.busy) return;
    const input = document.getElementById("creatorInput");
    if (inspire && !c.helpRound) {
      c.helpRound = 1;
      c.spark = firstSpark(c);
      renderCreator();
      return;
    }
    const text = inspire ? "换个角度寻找灵感" : promote ? promote.text : input.value.trim();
    if (!text) return;
    if (!promote && !inspire) state.drafts[draftKey(input)] = text;
    c.busy = true;
    renderCreator();
    const messages = window.Creator.buildMessages(script().creator, c, [], text, promote, inspire);
    window.Creator.ask({ base: settings.aiBase, key: settings.aiKey, model: settings.aiModel, proxyUrl: settings.proxyUrl }, messages)
      .then(function (parsed) {
        if (state.creator !== c) return;
        if (!inspire) return handleCreatorReply(parsed, text, promote);
        const spark = String(parsed.player_reply || "").trim();
        if (!spark || /还是|或者|①|②|[A-C1-3][.、：]|[？?].+/.test(spark)) throw new Error("没找到合适的灵感，再试一次吧。");
        c.spark = spark;
        c.helpRound++;
        c.busy = false;
        renderCreator();
      })
      .catch(function (err) {
        if (state.creator !== c) return;
        c.busy = false;
        c.chat.push({ role: "assistant", content: "（出错了）" + (err && err.message ? err.message : "请检查 AI 配置。") });
        renderCreator();
      });
  }

  function handleCreatorReply(parsed, text, promote) {
    const c = state.creator;
    c.busy = false;
    const reply = typeof parsed.player_reply === "string" && parsed.player_reply.trim();
    const check = parsed.consistency;
    if (!reply || !check || !["consistent", "underspecified", "conflict"].includes(check.status)) throw new Error("回复不完整，请重试。");
    if (check.status === "conflict") {
      resetInspiration(c);
      c.conflict = { status: "conflict", conflicts: [Array.isArray(check.conflicts) && check.conflicts[0] || "这条设定与前文冲突，尚未写入。"] };
      c.currentQuestion = "怎样改写这一处，才能和前文对得上？";
      syncCreatorReadiness(c, script().creator.seed);
      renderCreator();
      return;
    }
    const scene = !promote && c.scene;
    const status = scene && scene.speaker ? "testimony" : parsed.canon_status;
    let item = parsed.new_item && parsed.new_item.text ? String(parsed.new_item.text).trim() : "";
    if (scene && scene.speaker) item = scene.name + "：「" + text + "」";
    else if (scene && !scene.focusId && item) item = "【" + scene.name + "】" + item;
    if (!["established","provisional","testimony","none"].includes(status) ||
        (status !== "none" && !item) || (promote && status !== "established")) throw new Error("这次没有确认设定，请重试。");
    let added = false;
    if (status !== "none") {
      const list = status === "established" ? c.facts : status === "testimony" ? c.testimony : c.hypotheses;
      const existing = list.find(x => x.text === item);
      if (existing && list === c.facts) addCoverage(existing, parsed.new_item.covers_node_ids);
      if (!existing) {
        if (list === c.facts) delete c.reviewReady;
        added = true;
        list.push({ id: nextCreatorId("entry"), text: item, nodeIds: list === c.facts ? creatorNodeIds(parsed.new_item.covers_node_ids) : [] });
      }
      if (promote) c.hypotheses.splice(c.hypotheses.indexOf(promote), 1);
      c.compiled = "";
    }
    if (!promote) {
      delete state.drafts[draftKey(document.getElementById("creatorInput"))];
      if (status !== "none") c.scene = null;
    }
    c.chat.push({ role: "user", scene: scene && scene.name, content: promote ? "确认：" + item : text });
    const options = /还是|或是|或者|是否|是不是|有没有|你可以|[①②]|(?:^|\n)\s*[A-C1-3][.、：]/;
    const feedback = reply.split(/(?<=[。！!?？])/).filter(line => !/[?？]/.test(line) && !options.test(line)).join("").trim();
    c.chat.push({ role: "assistant", content: feedback || "我们先把目光留在这一幕。" });
    const nextQuestion = String(parsed.next_question || "").trim();
    c.currentQuestion = /^[^?？\n]+[?？]$/.test(nextQuestion) && !options.test(nextQuestion) &&
      !/(谁|什么|哪里|如何|为何|怎么|为什么).*(谁|什么|哪里|如何|为何|怎么|为什么)/.test(nextQuestion)
      ? nextQuestion : "";
    c.conflict = null;
    const previouslyMissingOne = c.coveredNodeIds.length === script().creator.seed.requiredNodes.length - 1;
    syncCreatorReadiness(c, script().creator.seed);
    const stalled = added ? 0 : (c.stalled || 0) + 1;
    resetInspiration(c);
    c.stalled = stalled;
    if (added || c.completionReady) c.currentQuestion = "";
    if (stalled >= 2 && !c.currentQuestion && !c.completionReady) {
      c.spark = firstSpark(c);
      c.helpRound = 1;
    }
    if (previouslyMissingOne && status === "established" && !c.completionReady) return reviewCreator();
    renderCreator();
  }

  function creatorMove(kind, id, to) {
    const c = state.creator;
    const from = kind === "hyp" ? c.hypotheses : c.facts;
    const idx = from.findIndex(function (x) { return x.id === id; });
    if (idx < 0) return;
    if (to === "fact") return submitCreator(from[idx]);
    const item = from.splice(idx, 1)[0];
    c.hypotheses.push({ ...item, nodeIds: [] });
    delete c.reviewReady;
    refreshEditedStory(c);
  }

  function refreshEditedStory(c) {
    c.conflict = null;
    c.compiled = "";
    resetInspiration(c);
    if (c.scene?.focusId) c.scene = null;
    c.currentQuestion = c.facts.length || c.hypotheses.length || c.testimony.length ? "" : script().creator.seed.openingQuestion;
    syncCreatorReadiness(c, script().creator.seed);
    renderCreator();
  }

  function creatorDelete(kind, id) {
    const c = state.creator;
    const list = kind === "testimony" ? c.testimony : kind === "hyp" ? c.hypotheses : c.facts;
    const idx = list.findIndex(function (x) { return x.id === id; });
    if (idx >= 0) list.splice(idx, 1);
    if (list === c.facts) delete c.reviewReady;
    refreshEditedStory(c);
  }

  function bindingScene(c, replay = false) {
    const scene = document.createElement("dialog");
    scene.className = replay ? "binding-desk replay" : "binding-desk";
    scene.setAttribute("aria-label", "万字成书");
    scene.innerHTML = '<small>谜案重启　 /　 私人藏书馆</small><h2>万字成书</h2>' +
      '<div class="binding-pages" aria-hidden="true">' + c.facts.slice(0,6).map((f,i) =>
        '<i style="--n:' + i + '">' + escapeHtml(Array.from(f.text).slice(0,8).join("")) + '</i>').join("") +
      '</div><p role="status">灰羽正在整理你的手稿…</p><button class="btn">收起，继续等待</button>';
    const close = scene.querySelector("button");
    close.onclick = () => scene.close();
    scene.onclose = () => {
      scene.remove();
      if (state.creator === c && !c.busy) app.querySelector(".finished-work .edition")?.scrollIntoView({block:"center"});
    };
    document.body.append(scene);
    scene.showModal();
    const start = performance.now();
    function reveal() {
      if (!scene.open) return;
      if (!replay) {
        scene.querySelector("p").textContent = "手稿已完成，正在装订…";
        close.textContent = "跳过";
      }
      const reduced = !replay && document.body.dataset.motion === "reduce";
      setTimeout(() => {
        if (!scene.open || state.creator !== c || !c.compiled) return;
        const pages = scene.querySelector(".binding-pages");
        pages.insertAdjacentHTML("afterend", edition(c.compiledTitle,c.author,c.date));
        pages.remove();
        const book = scene.querySelector(".edition");
        book.removeAttribute("data-action");
        book.onclick = close.onclick;
        scene.querySelector("p").textContent = "你的故事，已装订成册。";
        close.textContent = "翻开手稿";
        window.FolioSound.play("solved");
      }, reduced ? 0 : Math.max(0, 2400 - (performance.now() - start)));
    }
    if (replay) {
      close.textContent = "跳过";
      scene.querySelector("p").textContent = "一字一句，汇入书页。";
      reveal();
    }
    return { scene, reveal };
  }

  function creatorFinish() {
    const c = state.creator;
    if (c.busy) return;
    if (!c.completionReady) return;
    c.busy = true;
    renderCreator(true);
    const binding = bindingScene(c);
    const messages = window.Creator.buildCompileMessages(script().creator, c);
    window.Creator.compile({ base: settings.aiBase, key: settings.aiKey, model: settings.aiModel, proxyUrl: settings.proxyUrl }, messages)
      .then(function (parsed) {
        if (state.creator !== c || state.phase !== "creator") { binding.scene.close(); return; }
        if (typeof parsed.story !== "string" || !parsed.story.trim()) throw new Error("没有收到完整故事，请重试。");
        c.busy = false;
        c.compiledTitle = String(parsed.title || "").trim();
        c.date = new Date().toLocaleDateString("zh-CN");
        c.compiled = String(parsed.story || "").trim() || "（生成失败，请重试）";
        renderCreator();
        binding.reveal();
        app.querySelector(".finished-work .edition").scrollIntoView({ block: "center" });
      })
      .catch(function (err) {
        binding.scene.close();
        if (state.creator !== c || state.phase !== "creator") return;
        c.busy = false;
        c.chat.push({ role: "assistant", content: "（生成失败）" + (err && err.message ? err.message : "请检查 AI 配置。") });
        renderCreator();
        app.querySelector("#creatorChat").scrollIntoView({block:"center"});
      });
  }

  function immersePose(type) {
    if (type === "challenge" || type === "refuse_spoiler") return { expr: "unimpressed", pose: "unimpressed" };
    if (type === "confirm_partial" || type === "nudge_frontier") return { expr: "thinking", pose: "thinking" };
    return { expr: "neutral", pose: "idle" };
  }

  function discovered(a) {
    if (a.place && !state.doneActions.includes(a.place)) return false;
    return a.type === "object" || !a.after || state.doneActions.includes(a.after);
  }

  function investigationPanel(s) {
    const visible = s.exploration ? s.actions.filter(discovered) : s.actions;
    function card(a) {
      const done = state.doneActions.indexOf(a.id) >= 0;
      const locked = a.after && !state.doneActions.includes(a.after);
      const parent = s.actions.find(function (p) { return p.id === a.place; });
      const verb = { talk: "对话", place: "前往", object: "检查" }[a.type] || "搜证";
      const hint = locked ? "先" + s.actions.find(function (p) { return p.id === a.after; }).label :
        verb + (parent ? " · " + parent.label : "");
      return '<button class="action' + (done ? ' done' : '') + '" data-action="act" data-act="' + escapeHtml(a.id) + '"' + (locked ? " disabled" : "") + '>' +
        '<span>' + (done ? '✓ ' : '') + escapeHtml(a.label) + '</span>' +
        '<small>' + escapeHtml(hint) + '</small>' +
      '</button>';
    }
    function grid(items) {
      return '<div class="action-grid">' + items.map(card).join("") + '</div>';
    }
    if (!s.exploration) return grid(visible);
    const names = { talk: "人物", place: "地点", object: "物件" };
    const tab = state.investigationTab;
    const tabs = Object.keys(names).map(function (type) {
      const count = visible.filter(function (a) { return a.type === type && !state.doneActions.includes(a.id); }).length;
      return '<button type="button" data-action="investigation-tab" data-tab="' + type + '" aria-pressed="' + (tab === type) + '">' +
        names[type] + (count ? '<small> · ' + count + '</small>' : '') + '</button>';
    }).join("");
    const here = visible.find(function (a) { return a.id === state.locationId; });
    const nearby = tab === "place" && here ? visible.filter(function (a) { return a.place === here.id; }) : [];
    const items = visible.filter(function (a) { return a.type === tab && !nearby.includes(a); });
    return '<div class="investigation-tabs" role="group" aria-label="调查分类，数字为未调查数量">' + tabs + '</div>' +
      (nearby.length ? '<div class="site-finds"><strong>现场 · ' + escapeHtml(here.label) + '</strong>' + grid(nearby) + '</div>' : '') +
      (items.length ? grid(items) : '<p class="muted">到地点走一走，发现的物件会记录在这里。</p>');
  }

  function renderImmerse(previewLocation) {
    save();
    const s = script();

    const collected = s.clues.filter(function (c) { return state.collected.indexOf(c.id) >= 0; });
    const clueItems = collected.map(function (c) { return clueEntryHtml(c, true); }).join("");
    const clueBody = collected.length
      ? '<ul class="clue-list">' + clueItems + '</ul>'
      : '<p class="muted">还没有线索。先去调查行动里问一问、查一查。</p>';

    const deductions = (s.coach && s.coach.deductions) || [];
    const established = deductions.filter(function (d) { return state.statedDeductions.indexOf(d.id) >= 0; });
    const establishedHtml = established.length
      ? '<ul class="clue-list">' + established.map(function (d) { return '<li class="got"><span>✦ ' + escapeHtml(d.text) + '</span></li>'; }).join("") + '</ul>'
      : '<p class="muted">还没有成立的推理。把你的判断告诉灰羽，他会帮你确认，或指出还差哪一步。</p>';

    const chatHtml = state.aiChat.map(function (m) {
      const who = m.role === "user" ? "你" : "灰羽";
      return '<div class="immerse-msg ' + (m.role === "user" ? "user" : "guide") + '"><span class="immerse-who">' + who + '</span><p>' + escapeHtml(m.content) + '</p></div>';
    }).join("");
    const empty = (!state.aiChat.length && !aiBusy)
      ? '<p class="muted">先去和人物对话、勘察现场，把线索收进背包；想清楚后，可以把两条线索放在一起联想，或者把你的推理写给我。</p>'
      : "";
    const thinking = aiBusy === "immerseInput" ? '<div class="immerse-msg guide thinking"><span class="immerse-who">灰羽</span><p><em>……我在想。</em></p></div>' : "";
    app.innerHTML =
      (s.scenery ? sceneBanner(s, previewLocation || state.locationId || "manor", "实时推理　·　已收集线索 " + state.collected.length + " / " + s.clues.length) :
        '<header class="screen-header"><p class="eyebrow">沉浸推理 · ' + escapeHtml(s.title) + '</p><h2>搜证、对话、推理</h2>' +
        '<p class="muted">已收集线索：' + state.collected.length + '/' + s.clues.length + '</p></header>') +
      '<div id="vnHost" class="vn-host"></div>' +
      '<div class="immerse-cols">' +
        '<div class="immerse-left">' +
          '<section class="panel"><h3>调查行动</h3>' + investigationPanel(s) + '</section>' +
          '<section class="panel"><h3>线索背包（' + collected.length + '）</h3>' + clueBody + '</section>' +
        '</div>' +
        '<div class="immerse-right">' +
          '<section class="panel"><h3>推理进度</h3>' +
            window.starChart(deductions, state.statedDeductions) +
            '<p class="muted">把你的推理告诉灰羽。推理成立后，真相拼图里对应的空缺才会解锁。</p>' +
            establishedHtml +
          '</section>' +
          interrogateHtml() +
          '<section class="panel immerse-panel"><h3>推理对谈</h3>' +
            '<div id="immerseChat" class="immerse-chat" aria-live="polite">' + empty + chatHtml + thinking + '</div>' +
            '<div class="immerse-input">' +
              '<textarea id="immerseInput" rows="3" placeholder="写下你的推理或疑问……（Enter 发送，Shift+Enter 换行）"></textarea>' +
              '<div class="immerse-actions">' +
                '<button class="btn primary" type="button" data-action="immerse-send"' + (aiBusy ? " disabled" : "") + '>和灰羽讨论</button>' +
                '<button class="btn" type="button" data-action="immerse-closing"' + (aiBusy ? " disabled" : "") + '>真相揭示</button>' +
              '</div>' +
            '</div>' +
          '</section>' +
        '</div>' +
      '</div>' +
      '<div class="actions"><button class="btn" data-action="intro">重看开场</button><button class="btn" data-action="menu">返回选关</button></div>';
    const chat = document.getElementById("immerseChat");
    app.querySelectorAll("textarea").forEach(function (el) {
      el.value = state.drafts[draftKey(el)] || "";
      el.disabled = !!aiBusy;
    });
    if (aiBusy) app.querySelectorAll('#interrogateSelect,#evidenceSelect,[data-action="attach-clue"],[data-action="act"],[data-action="investigation-tab"],[data-action="interrogate-end"],[data-action="interrogate-send"]').forEach(function (el) { el.disabled = true; });
    if (chat) chat.scrollTop = chat.scrollHeight;
    const ichat = document.getElementById("interrogateChat");
    if (ichat) ichat.scrollTop = ichat.scrollHeight;
  }

  function shuffle(arr) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = out[i]; out[i] = out[j]; out[j] = tmp;
    }
    return out;
  }

  function closingClues(c) {
    if (c.clues) return c.clues;
    return (c.fragments || []).map(function (f) { return { id: f, text: f, initial: true }; });
  }

  function availableClosingClues(s) {
    const c = s.closing;
    if (!c) return [];
    return closingClues(c).filter(function (cl) {
      if (!cl.requires) return !!cl.initial;
      return state.statedDeductions.indexOf(cl.requires) >= 0;
    });
  }

  function renderClosing() {
    save();
    const s = script();
    const c = s.closing;
    if (!c) { setPhase("immerse"); return; }
    const wrongSet = {};
    if (state.closingChecked) {
      c.slots.forEach(function (slot) {
        if (state.closingPlaced[slot.id] !== slot.answer) wrongSet[slot.id] = true;
      });
    }
    const segHtml = c.segments.map(function (seg) {
      if (seg.slot != null) {
        const placed = state.closingPlaced[seg.slot];
        let cls = "closing-slot";
        if (placed) cls += " filled";
        if (state.closingChecked && placed) cls += wrongSet[seg.slot] ? " wrong" : " correct";
        return '<button class="' + cls + '" type="button" data-slot="' + seg.slot + '">' + (placed ? escapeHtml(placed) : "＿＿") + '</button>';
      }
      return '<span class="closing-text">' + escapeHtml(seg.text) + '</span>';
    }).join("");

    const allClues = closingClues(c);
    const available = availableClosingClues(s);
    const hiddenCount = allClues.length - available.length;
    const used = {};
    Object.keys(state.closingPlaced).forEach(function (k) { used[state.closingPlaced[k]] = true; });
    const trayClues = available.filter(function (cl) { return !used[cl.text]; });
    const frags = shuffle(trayClues).map(function (cl) {
      const selected = state.closingSelected === cl.text ? " selected" : "";
      return '<button class="closing-frag' + selected + '" type="button" draggable="true" data-frag="' + escapeHtml(cl.text) + '">' + escapeHtml(cl.text) + '</button>';
    }).join("");
    let unknown = "";
    for (let i = 0; i < hiddenCount; i++) unknown += '<span class="closing-unknown">???</span>';
    const unknownHint = hiddenCount
      ? '<p class="muted">还有 ' + hiddenCount + ' 条线索未发现。和灰羽把推理聊出来，它们才会出现。</p>'
      : "";

    app.innerHTML =
      '<header class="screen-header"><p class="eyebrow">真相揭示 · ' + escapeHtml(s.title) + '</p><h2>拼出真相</h2>' +
        '<p class="muted">' + escapeHtml(c.intro || "把真相的关键拼起来。") + '</p></header>' +
      '<section class="panel"><h3>真相还原</h3>' + unknownHint + '<p class="closing-sentence">' + segHtml + '</p>' +
        '<p class="closing-tray-label muted">线索：点击选中，再点缺口放入；也可以直接拖动。</p>' +
        '<div class="closing-tray">' + frags + unknown + '</div></section>' +
      '<div class="actions"><button class="btn primary" data-action="closing-check">检查真相</button><button class="btn" data-action="closing-back">返回对谈</button><button class="btn" data-action="menu">返回选关</button></div>';
  }

  function renderClosingTruth() {
    const s = script();
    app.innerHTML =
      '<header class="screen-header"><p class="eyebrow">真相揭示 · 破案</p><h2>你亲自拼出了真相</h2>' +
        '<p class="muted">' + escapeHtml(s.title) + '</p></header>' +
      '<div id="vnHost" class="vn-host"></div>' +
      '<div id="afterScene" class="reveal" hidden>' +
        '<div class="case-seal">结案 <small>ARCHIVED</small></div>' +
        '<section class="panel"><h3>真相一句话</h3><p class="story">' + escapeHtml(s.solution) + '</p></section>' +
        '<div class="actions"><button class="btn primary" data-action="menu">返回选关</button><button class="btn" data-action="retry">重开本案</button><button class="btn" data-action="replay-truth">重看真相</button></div>' +
      '</div>';
    playLines(s.scenes.truth, function (skipped) {
      if (!skipped) window.Achievements.unlock("read_truth");
      document.getElementById("afterScene").hidden = false;
      react("ending_perfect");
      guide("漂亮。这一局，是你自己把真相拼出来的。", "neutral", "idle");
    });
  }

  function openClosing() {
    state.closingPlaced = {};
    state.closingSelected = null;
    state.closingChecked = false;
    state.closingSolved = false;
    setPhase("closing");
  }

  function selectFragment(text) {
    if (state.closingSelected === text) state.closingSelected = null;
    else state.closingSelected = text;
    state.closingChecked = false;
    renderClosing();
  }

  function placeFragment(slotId, text) {
    if (text == null || text === "") return;
    state.closingPlaced[slotId] = text;
    state.closingSelected = null;
    state.closingChecked = false;
    renderClosing();
  }

  function clearSlot(slotId) {
    delete state.closingPlaced[slotId];
    state.closingChecked = false;
    renderClosing();
  }

  function tapSlot(slotId) {
    if (state.closingPlaced[slotId]) { clearSlot(slotId); return; }
    if (state.closingSelected) placeFragment(slotId, state.closingSelected);
  }

  function checkClosing() {
    const s = script();
    const c = s.closing;
    if (!c) return;
    const allFilled = c.slots.every(function (slot) { return state.closingPlaced[slot.id]; });
    if (!allFilled) {
      guide("还有空没填。把所有线索都放进去，再检查。", "thinking", "thinking");
      return;
    }
    const ok = c.slots.every(function (slot) { return state.closingPlaced[slot.id] === slot.answer; });
    state.closingChecked = true;
    if (ok) {
      state.closingSolved = true;
      window.FolioSound.play("solved");
      savedCompleted.add(s.id);
      window.Achievements.unlock("first_case");
      save();
      setPhase("closing");
    } else {
      renderClosing();
      guide("有几处还不对。没关系，换一下线索再试一次。", "unimpressed", "unimpressed");
    }
  }

  function draftKey(el) {
    if (el.id === "creatorInput" && state.creator.scene) return "creatorInput:" + (state.creator.scene.focusId || state.creator.scene.name);
    return el.id === "interrogateInput" ? el.id + ":" + state.interrogating : el.id;
  }

  function requestLive(input, text, chat, request, accept, evidence) {
    const key = draftKey(input);
    const drafts = state.drafts;
    drafts[key] = text;
    aiBusy = key;
    renderImmerse();
    request.then(function (parsed) {
      if (drafts !== state.drafts || aiBusy !== key || state.phase !== "immerse") return;
      if (typeof parsed.reply !== "string" || !parsed.reply.trim() || /^[…。.\s~]+$/.test(parsed.reply)) throw new Error("未收到回复");
      delete drafts[key];
      chat.push({ role: "user", content: evidence ? "【出示：" + evidence.name + "】" + text : text });
      if (evidence) delete drafts["proof:" + state.interrogating];
      accept(parsed);
    }).catch(function () {
      if (drafts !== state.drafts || aiBusy !== key) return;
      aiBusy = false;
      renderImmerse();
      guide("没收到完整回复。输入已保留，请重新发送。", "thinking", "thinking");
    });
  }

  function submitImmerse() {
    if (aiBusy) return;
    if (!script().immersive) return;
    const input = document.getElementById("immerseInput");
    const text = (input && input.value ? input.value : "").trim();
    if (!text) return;
    const history = state.aiChat.slice();
    const messages = window.Coach.buildMessages(
      script().id,
      script().coach,
      history,
      state.collected.slice(),
      state.statedDeductions,
      text,
      state.collected.length >= script().clues.length
    );
    requestLive(input, text, state.aiChat, window.Coach.ask({ base: settings.aiBase, key: settings.aiKey, model: settings.aiModel, proxyUrl: settings.proxyUrl }, messages), handleImmerseReply);
  }

  // Only allow “all clues found” wording when every clue is actually collected.
  function sanitizeAllCluesClaim(text) {
    if (state.collected.length >= script().clues.length) return text;
    const bad = /线索[^。！？!?]{0,12}(齐|够|全)|真相就在眼前|可以.{0,10}(拼|解)|剩下.{0,8}(拼|解)|该收网|该推理|该总结/;
    if (!bad.test(text)) return text;
    const parts = text.split(/([。！？!?])/);
    let kept = "";
    for (let i = 0; i < parts.length; i += 2) {
      const sentence = parts[i] + (parts[i + 1] || "");
      if (!bad.test(sentence)) kept += sentence;
    }
    kept = kept.trim();
    return kept || "还差几条线索没找到，先别急着收网，把你手里的线索再对一对。";
  }

  function handleImmerseReply(parsed) {
    let reply = String(parsed.reply == null ? "" : parsed.reply).trim();
    aiBusy = false;
    if (!reply || /^[\u2026\u3002.\u22ef\u30fb\uff5e~]+$/.test(reply)) {
      renderImmerse();
      guide("……我刚才没接上话。你换个说法，或者说得更具体一点，我再陪你推。", "unimpressed", "unimpressed");
      return;
    }
    reply = sanitizeAllCluesClaim(reply);
    state.aiChat.push({ role: "assistant", content: reply });
    const newIds = Array.from(new Set(parsed.unlockedDeductionIds || [])).filter(function (id) {
      return script().coach.deductions.some(function (d) { return d.id === id; }) && state.statedDeductions.indexOf(id) < 0;
    });
    newIds.forEach(function (id) { state.statedDeductions.push(id); });
    if (newIds.length) window.FolioSound.play("found");
    renderImmerse();
    const pose = immersePose(parsed.feedbackType);
    guide(reply, pose.expr, pose.pose);
    const input = document.getElementById("immerseInput");
    if (input) input.focus();
  }

  function interrogateHtml() {
    const list = (script().interrogables || []);
    if (!list.length) return "";
    const options = list.map(function (inter) {
      const unlocked = state.doneActions.indexOf(inter.unlockAction) >= 0;
      const label = escapeHtml(inter.name) + (unlocked ? "" : "（未解锁）");
      const sel = state.interrogating === inter.id ? " selected" : "";
      return '<option value="' + escapeHtml(inter.id) + '"' + (unlocked ? "" : " disabled") + sel + '>' + label + '</option>';
    }).join("");
    let chatBody = "";
    if (state.interrogating) {
      const inter = list.find(function (x) { return x.id === state.interrogating; });
      if (inter) {
        const msgs = (state.interrogateChats[state.interrogating] || []).map(function (m) {
          const who = m.role === "user" ? "你" : (m.role === "hint" ? "灰羽（小声）" : inter.name);
          const cls = m.role === "user" ? "user" : "guide";
          return '<div class="immerse-msg ' + cls + '"><span class="immerse-who">' + who + '</span><p>' + escapeHtml(m.content) + '</p></div>';
        }).join("");
        const thinking = aiBusy === "interrogateInput:" + inter.id ? '<div class="immerse-msg guide thinking"><span class="immerse-who">' + escapeHtml(inter.name) + '</span><p><em>……我在想。</em></p></div>' : "";
        const ch = (script().characters || []).find(function (x) { return x.id === inter.id; });
        const sub = ch ? (ch.title + " · " + ch.alibi) : "盘问对象";
        const tag = '<pre class="char-art char-tag" aria-hidden="true">' +
          "◇ " + escapeHtml(inter.name) + "\n" +
          "│ " + escapeHtml(sub) + "\n" +
          "└──────────────────────────" +
          '</pre>';
        const proof = state.drafts["proof:" + inter.id];
        const evidencePicker = inter.exhibits && state.collected.length ?
          '<label class="proof-picker">出示给' + escapeHtml(inter.name) + '<select id="evidenceSelect"><option value="">不附证据</option>' +
          script().clues.filter(function (c) { return state.collected.includes(c.id); }).map(function (c) {
            return '<option value="' + escapeHtml(c.id) + '"' + (proof === c.id ? " selected" : "") + '>' + escapeHtml(c.name) + '</option>';
          }).join("") + '</select></label>' : "";
        chatBody = tag +
          '<div id="interrogateChat" class="immerse-chat" aria-live="polite">' + msgs + thinking + '</div>' +
          evidencePicker +
          '<div class="immerse-input">' +
            '<textarea id="interrogateInput" rows="2" placeholder="向' + escapeHtml(inter.name) + '提问……（Enter 发送）"></textarea>' +
            '<div class="immerse-actions">' +
              '<button class="btn primary" type="button" data-action="interrogate-send">' + (proof ? "出示并追问" : "追问") + '</button>' +
              '<button class="btn" type="button" data-action="interrogate-end">结束盘问</button>' +
            '</div>' +
          '</div>';
      }
    } else {
      chatBody = '<p class="muted">先完成对应人物的调查行动，再在这里选择人物进行盘问。</p>';
    }
    return '<section class="panel immerse-panel"><h3>盘问</h3>' +
      '<select id="interrogateSelect" class="interrogate-select" aria-label="选择盘问对象">' +
        '<option value="">选择盘问对象…</option>' + options +
      '</select>' +
      chatBody +
      '</section>';
  }

  function submitInterrogate() {
    if (aiBusy || !state.interrogating) return;
    const input = document.getElementById("interrogateInput");
    const text = (input && input.value ? input.value : "").trim();
    const inter = (script().interrogables || []).find(function (x) { return x.id === state.interrogating; });
    if (!inter) return;
    const evidence = inter.exhibits && script().clues.find(function (c) {
      return c.id === state.drafts["proof:" + inter.id] && state.collected.includes(c.id);
    });
    if (!text && !evidence) return;
    if (!state.interrogateChats[state.interrogating]) state.interrogateChats[state.interrogating] = [];
    const history = state.interrogateChats[state.interrogating].slice();
    const messages = window.Coach.buildCharacterMessages(inter, state.collected.slice(), history, text || "（只出示证据）", evidence);
    const request = window.Coach.askCharacter({ base: settings.aiBase, key: settings.aiKey, model: settings.aiModel, proxyUrl: settings.proxyUrl }, messages);
    requestLive(input, text, state.interrogateChats[inter.id], request, function (parsed) {
      if (evidence && !text && !inter.exhibits[evidence.id] && (parsed.hit || parsed.unlockedClueIds?.length)) {
        parsed = { reply: "这件事，我恐怕没法给您解释。", unlockedClueIds: [] };
      }
      handleInterrogateReply(parsed);
    }, evidence);
  }

  function handleInterrogateReply(parsed) {
    aiBusy = false;
    const chat = state.interrogateChats[state.interrogating] || [];
    let reply = String(parsed.reply == null ? "" : parsed.reply).trim();
    if (!reply || /^[\u2026\u3002.\u22ef\u30fb\uff5e~]+$/.test(reply)) {
      renderImmerse();
      return;
    }
    chat.push({ role: "assistant", content: reply });
    const inter = script().interrogables.find(function (i) { return i.id === state.interrogating; });
    const unlocked = Array.from(new Set(parsed.unlockedClueIds || [])).filter(function (cid) {
      return inter.hitRules.some(function (r) { return r.unlock === cid && r.id === parsed.hit; }) && !state.collected.includes(cid);
    });
    if (unlocked.length) {
      window.FolioSound.play("found");
      state.interrogateMisses[state.interrogating] = 0;
      unlocked.forEach(function (cid) { state.collected.push(cid); });
      save();
      if (state.collected.length) window.Achievements.unlock("first_clue");
      if (state.collected.length >= script().clues.length) {
        window.Achievements.unlock("all_clues");
        guide("……真相渐渐清晰了。线索都齐了，是时候把它们拼起来了。", "talk", "idle");
      }
    } else if (!parsed.hit) {
      const cur = (state.interrogateMisses[state.interrogating] || 0) + 1;
      state.interrogateMisses[state.interrogating] = cur;
      if (cur >= 3) {
        state.interrogateMisses[state.interrogating] = 0;
        chat.push({ role: "hint", content: "（灰羽低声道）换个更直接的说法再问一次。" });
      }
    }
    renderImmerse();
    const input = document.getElementById("interrogateInput");
    if (input) input.focus();
  }

  function renderInvestigate() {
    const s = script();
    const actionBtns = s.actions.map(function (a) {
      const done = state.doneActions.indexOf(a.id) >= 0;
      return '<button class="action' + (done ? ' done' : '') + '" data-action="act" data-act="' + escapeHtml(a.id) + '">' +
        '<span>' + (done ? '✓ ' : '') + escapeHtml(a.label) + '</span>' +
        '<small>' + (a.type === "talk" ? "对话" : "搜证") + '</small>' +
      '</button>';
    }).join("");
    const clueItems = s.clues.map(function (c) {
      return clueEntryHtml(c, state.collected.indexOf(c.id) >= 0);
    }).join("");
    app.innerHTML =
      '<header class="screen-header"><p class="eyebrow">调查阶段 · ' + modeName() + '</p><h2>搜证与问询</h2>' +
        '<p class="muted">已收集线索：' + state.collected.length + '/' + s.clues.length + '</p></header>' +
      '<div id="vnHost" class="vn-host"></div>' +
      '<section class="panel"><h3>调查行动</h3><div class="action-grid">' + actionBtns + '</div></section>' +
      '<section class="panel"><h3>线索背包</h3><ul class="clue-list">' + clueItems + '</ul></section>' +
      '<div class="actions"><button class="btn primary" data-action="deduce">进入推理</button><button class="btn" data-action="intro">重看开场</button><button class="btn" data-action="menu">返回选关</button></div>';
  }

  function doAction(actId) {
    const s = script();
    const a = s.actions.find(function (x) { return x.id === actId; });
    if (!a || aiBusy || (s.exploration && (!discovered(a) || (a.after && !state.doneActions.includes(a.after))))) return;
    const newClues = a.clueIds.filter(function (cid) { return state.collected.indexOf(cid) < 0; });
    renderImmerse(a.type === "place" ? a.id : a.place);
    document.getElementById("vnHost").scrollIntoView({ behavior: "smooth", block: "nearest" });
    // Clues are handed over once the scene has been read (or skipped).
    playLines(a.lines, function () {
      if (a.type === "place") state.locationId = a.id;
      if (a.type === "object") state.locationId = a.place;
      if (state.doneActions.indexOf(a.id) < 0) state.doneActions.push(a.id);
      newClues.forEach(function (cid) { state.collected.push(cid); });
      if (newClues.length) window.FolioSound.play("found");
      save();
      if (state.collected.length) window.Achievements.unlock("first_clue");
      if (state.collected.length >= s.clues.length) window.Achievements.unlock("all_clues");
      const linked = (script().interrogables || []).find(function (i) { return i.unlockAction === a.id; });
      if (linked) {
        state.interrogating = linked.id;
        if (!state.interrogateChats[linked.id]) state.interrogateChats[linked.id] = [];
        if (state.interrogateMisses[linked.id] == null) state.interrogateMisses[linked.id] = 0;
        renderImmerse();
        return;
      }
      renderImmerse();
      const names = newClues.map(function (cid) {
        return "「" + s.clues.find(function (c) { return c.id === cid; }).name + "」";
      });
      if (state.collected.length >= s.clues.length && s.clues.length > 0) {
        guide("……真相渐渐清晰了。线索都齐了，是时候把它们拼起来了。", "talk", "idle");
      } else if (names.length) guide("新线索入袋：" + names.join("") + "。别只收藏，想想它指向谁。", "talk", "investigate");
      else if (a.type === "place") guide("到了" + a.label + "。看看现场有什么值得细查的。", "thinking", "investigate");
      else react(a.type === "talk" ? "talk" : "search");
    });
    if (s.exploration && window.Dialogue.isPlaying()) {
      app.querySelectorAll(".immerse-cols button, .immerse-cols select, .immerse-cols textarea").forEach(function (el) { el.disabled = true; });
    }
  }

  function modeName() {
    if (state.mode === "hard") return "困难";
    if (state.mode === "immerse") return "沉浸";
    return "简单";
  }

  function optionLabel(q, oid) {
    const s = script();
    if (q.kind === "character") {
      const c = s.characters.find(function (x) { return x.id === oid; });
      return { label: c ? c.name : oid, locked: false };
    }
    const c = s.clues.find(function (x) { return x.id === oid; });
    if (!c) return { label: oid, locked: false };
    if (state.collected.indexOf(oid) < 0) return { label: "??? 未发现线索", locked: true };
    return { label: c.name, locked: false };
  }

  // Wrong suspects' names: an answer that also names them is not accepted.
  function forbiddenFor(q) {
    if (q.kind !== "character") return [];
    return script().characters.filter(function (c) { return c.id !== q.choice.answer; }).reduce(function (all, c) {
      return all.concat([c.name], c.aliases || []);
    }, []);
  }

  function renderChoice(q, head) {
    const opts = q.choice.options.map(function (oid) {
      const o = optionLabel(q, oid);
      const selected = state.answers[q.id] === oid ? " selected" : "";
      return '<button class="opt' + selected + (o.locked ? " locked" : "") + '" data-action="answer" data-q="' + escapeHtml(q.id) + '" data-opt="' + escapeHtml(oid) + '">' + escapeHtml(o.label) + '</button>';
    }).join("");
    return '<div class="question"><h3>' + head + '</h3><div class="opt-grid">' + opts + '</div></div>';
  }

  function renderFill(q, head, index) {
    const answer = q.fill.answers[0];
    const chars = Array.from(answer.text);
    const result = state.results[q.id];
    const left = MAX_ATTEMPTS - (state.attempts[q.id] || 0);
    const solved = result === "correct";
    const finished = solved || left <= 0;
    const input = '<input class="fill-input" type="text" maxlength="30" autocomplete="off" data-q="' + escapeHtml(q.id) + '"' +
      ' value="' + escapeHtml(state.answers[q.id] || "") + '" aria-label="第 ' + (index + 1) + ' 题答案"' + (finished ? " disabled" : "") +
      ' style="--chars:' + Math.max(5, chars.length + 2) + '" />';
    const parts = (q.fill.sentence || "{{0}}").split("{{0}}");
    let feedback = "";
    if (solved) feedback = '<p class="fill-feedback ok">✓ 正确。标准答案：' + escapeHtml(answer.text) + '</p>';
    else if (left <= 0) feedback = '<p class="fill-feedback bad">× 机会用完。正确答案：' + escapeHtml(answer.text) + '</p>';
    else if (result === "wrong") feedback = '<p class="fill-feedback bad">× 不对，还剩 ' + left + ' 次机会。</p>';
    else if (result === "close") feedback = '<p class="fill-feedback close">很接近了，检查一下有没有错字。这次不扣机会。</p>';
    const hint = state.hints[q.id] && !finished
      ? '<p class="fill-hint">提示：标准答案 ' + chars.length + ' 个字，第一个字是「' + escapeHtml(chars[0]) + '」。</p>'
      : "";
    const buttons = finished ? "" :
      '<div class="fill-actions">' +
        '<button type="button" class="btn small primary" data-action="check" data-q="' + escapeHtml(q.id) + '">确认</button>' +
        (state.hints[q.id] ? "" : '<button type="button" class="btn small" data-action="hint" data-q="' + escapeHtml(q.id) + '">要提示</button>') +
        '<span class="muted">剩余 ' + left + ' 次</span>' +
      '</div>';
    return '<div class="question fill' + (solved ? " solved" : (left <= 0 ? " failed" : "")) + '"><h3>' + head + '</h3>' +
      '<p class="fill-sentence">' + escapeHtml(parts[0]) + input + escapeHtml(parts[1] || "") + '</p>' +
      hint + feedback + buttons + '</div>';
  }

  function renderDeduce() {
    const s = script();
    const hard = state.mode === "hard";
    const questions = s.questions.map(function (q, index) {
      const head = '<span class="q-num">' + (index + 1) + '</span>' + escapeHtml(q.prompt);
      return hard ? renderFill(q, head, index) : renderChoice(q, head);
    }).join("");
    app.innerHTML =
      '<header class="screen-header"><p class="eyebrow">推理阶段 · ' + modeName() + '</p><h2>提交你的结论</h2>' +
        '<p class="muted">' + (hard
          ? "直接写出答案。写成一句话也行，只要包含答案；错一两个字也会被宽容。"
          : "根据收集到的线索选择答案。没收集到的线索无法选择。") + '</p></header>' +
      '<div id="vnHost" class="vn-host"></div>' +
      questions +
      '<div class="actions"><button class="btn primary" data-action="submit">提交推理</button><button class="btn" data-action="investigate">返回调查</button><button class="btn" data-action="menu">返回选关</button></div>';
  }

  function answer(qid, opt) {
    state.answers[qid] = opt;
    save();
    render();
    react("answer");
  }

  function checkFill(qid) {
    const q = script().questions.find(function (x) { return x.id === qid; });
    const input = app.querySelector('.fill-input[data-q="' + qid + '"]');
    if (!q || !input || input.disabled) return;
    state.answers[qid] = input.value;
    const verdict = window.Judge.check(input.value, q.fill.answers[0], forbiddenFor(q));
    if (verdict === "empty") {
      guide("空着可不行。哪怕猜一个，也比交白卷像侦探。", "unimpressed", "unimpressed");
      input.focus();
      return;
    }
    state.results[qid] = verdict;
    if (verdict === "close") window.Achievements.unlock("close_call");
    if (verdict !== "close") state.attempts[qid] = (state.attempts[qid] || 0) + 1;
    save();
    renderDeduce();
    if (verdict === "correct") guide(pickLine("fill_correct", FILL_LINES.correct), "talk", "idle");
    else if (verdict === "close") guide(pickLine("fill_close", FILL_LINES.close), "hint", "thinking");
    else guide(pickLine("fill_wrong", FILL_LINES.wrong), "unimpressed", "unimpressed");
    const same = app.querySelector('.fill-input[data-q="' + qid + '"]:not([disabled])');
    const next = same || app.querySelector(".fill-input:not([disabled])");
    if (next) next.focus();
  }

  function isCorrect(q) {
    if (state.mode === "hard") return state.results[q.id] === "correct";
    return state.answers[q.id] === q.choice.answer;
  }

  function submit() {
    const s = script();
    const hard = state.mode === "hard";
    if (!hard && s.questions.some(function (q) { return !state.answers[q.id]; })) {
      guide("还有题没选。空着提交，看起来不像侦探，像交白卷。", "unimpressed", "unimpressed");
      return;
    }
    const pending = hard && s.questions.some(function (q) {
      return state.results[q.id] !== "correct" && (state.attempts[q.id] || 0) < MAX_ATTEMPTS;
    });
    if (pending && !confirm("还有题目没答对，而且还有机会。确定现在提交吗？")) return;
    let correct = 0;
    s.questions.forEach(function (q) { if (isCorrect(q)) correct++; });
    state.score = correct;
    savedCompleted.add(s.id);
    if (hard && correct === s.questions.length) completedHard.add(s.id);
    setPhase("ending");
    // Unlocked after the ending screen is up, so the toast doesn't fight the page change.
    const perfect = correct === s.questions.length;
    window.Achievements.unlock("first_case");
    if (perfect && !hard) window.Achievements.unlock("perfect_easy");
    if (perfect && hard) window.Achievements.unlock("perfect_hard");
    if (perfect && hard && !Object.keys(state.hints).length) window.Achievements.unlock("no_hint");
    if (correct < s.questions.length - 1) window.Achievements.unlock("fail");
  }

  function nameOf(id) {
    const s = script();
    const c = s.characters.find(function (x) { return x.id === id; }) || s.clues.find(function (x) { return x.id === id; });
    return c ? c.name : id;
  }

  function renderEnding() {
    const s = script();
    const hard = state.mode === "hard";
    const total = s.questions.length;
    const verdict = state.score === total ? "完美推理" : (state.score >= total - 1 ? "接近真相" : "推理失败");
    const answersHtml = s.questions.map(function (q) {
      const right = isCorrect(q);
      const given = hard ? (state.answers[q.id] || "未作答") : (state.answers[q.id] ? nameOf(state.answers[q.id]) : "未作答");
      const expected = hard ? q.fill.answers[0].text : nameOf(q.choice.answer);
      return '<li>' + (right ? '✓' : '×') + ' ' + escapeHtml(q.prompt) +
        ' 你的答案：' + escapeHtml(given) + (right ? '' : '，正确：' + escapeHtml(expected)) + '</li>';
    }).join("");
    const modeNote = hard
      ? "困难模式 · 用了 " + Object.keys(state.hints).length + " 次提示"
      : "简单模式 · 想挑战的话，下次试试困难模式";
    app.innerHTML =
      '<header class="screen-header"><p class="eyebrow">案件复盘</p><h2>' + verdict + '</h2>' +
        '<p class="muted">得分：' + state.score + '/' + total + ' · ' + modeNote + '</p></header>' +
      '<section class="panel"><h3>你的推理</h3><ul class="clue-list">' + answersHtml + '</ul></section>' +
      '<div id="vnHost" class="vn-host"></div>' +
      '<div id="afterScene" class="reveal" hidden>' +
        '<section class="panel"><h3>真相一句话</h3><p class="story">' + escapeHtml(s.solution) + '</p></section>' +
        '<div class="actions"><button class="btn primary" data-action="menu">返回选关</button><button class="btn" data-action="retry">重开本案</button><button class="btn" data-action="replay-truth">重看真相</button></div>' +
      '</div>';
    playLines(s.scenes.truth, function (skipped) {
      if (!skipped) window.Achievements.unlock("read_truth");
      document.getElementById("afterScene").hidden = false;
      if (state.score === total) react("ending_perfect");
      else if (state.score >= total - 1) react("ending_close");
      else react("ending_fail");
    });
  }

  document.addEventListener("click", function (e) {
    const el = e.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;
    if (["start-live", "start-creator", "attach-clue", "act", "creator-move", "save-work"].includes(action)) window.FolioSound.play("page");

    if (action === "select") {
      select(el.dataset.id);
    } else if (action === "replay-prologue") {
      playPrologue();
    } else if (action === "settings") {
      showSettings();
    } else if (action === "close-settings") {
      closeSettings();
    } else if (action === "hint") {
      openHint();
    } else if (action === "close-hint") {
      closeHint();
    } else if (action === "welcome-begin") {
      beginWelcome();
    } else if (action === "welcome-next") {
      welcomeNext();
    } else if (action === "welcome-continue") {
      closeWelcome();
    } else if (action === "mascot") {
      pokeMascot();
    } else if (action === "voice-preview") {
      window.Dialogue.preview();
    } else if (action === "intro") {
      if (aiBusy) return;
      setPhase("intro");
    } else if (action === "resume-live" || action === "resume-creator") {
      restore(runs[state.scriptId + (action === "resume-live" ? ":live" : ":creator")]);
      setPhase(state.phase);
    } else if (action === "start-live") {
      if (runs[state.scriptId + ":live"] && !confirm("开始新调查将覆盖本案之前的调查存档，继续吗？")) return;
      state.mode = "immerse";
      setPhase("intro");
    } else if (action === "start-creator") {
      if (runs[state.scriptId + ":creator"] && !confirm("开始新创作将覆盖本案之前的创作存档，继续吗？")) return;
      enterCreator();
    } else if (action === "mode") {
      if (state.mode !== el.dataset.mode) {
        resetAnswers();
        state.aiChat = [];
        state.statedDeductions = [];
        state.closingPlaced = {};
        state.closingSelected = null;
        state.closingChecked = false;
        state.closingSolved = false;
      }
      state.mode = el.dataset.mode;
      save();
      app.querySelectorAll(".mode").forEach(function (button) {
        const on = button.dataset.mode === state.mode;
        button.classList.toggle("selected", on);
        button.setAttribute("aria-pressed", String(on));
      });
      const startBtn = document.getElementById("startCaseBtn");
      if (startBtn) startBtn.textContent = state.mode === "immerse" ? "进入沉浸推理" : "开始调查";
      if (state.mode === "hard") guide("困难模式。答案要你自己写出来，不过错一两个字我不计较。", "hint", "thinking");
      else if (state.mode === "immerse") guide("沉浸模式。把你的想法直接写给我，我来陪你推——放心，我不剧透。", "talk", "thinking");
      else guide("简单模式。选择题，但选项不会替你思考。", "talk", "idle");
    } else if (action === "investigate") {
      setPhase("immerse");
      guide("先把能问的问一遍、能查的查一遍。线索到手，我们再聊推理。", "talk", "thinking");
    } else if (action === "replay-binding") {
      bindingScene(state.creator, true);
    } else if (action === "read-work") {
      openWork(works[Number(el.dataset.index)]);
    } else if (action === "preview-work" || action === "save-work") {
      const c = state.creator;
      const work = { title: c.compiledTitle || "无题", story: c.compiled, author: (c.author || "").trim() || "匿名侦探",
        date: c.date || new Date().toLocaleDateString("zh-CN"), source: script().title };
      if (action === "save-work") {
        if (!works.some(function (w) { return w.story === work.story && w.author === work.author && w.title === work.title; })) {
          works.unshift(work);
          save();
          if (storageFailed) { works.shift(); return; }
        }
        el.textContent = "已收藏 · 选关页查看";
        const cover = app.querySelector(".finished-work .edition");
        if (cover.animate && document.body.dataset.motion === "full") {
          cover.animate([{transform:"none"},{transform:"translateY(-12px) rotateY(-25deg)"},{transform:"none"}],
            {duration:750,easing:"cubic-bezier(.22,1,.36,1)"});
        }
      } else openWork(work);
    } else if (action === "creator-spark") {
      submitCreator(null, true);
    } else if (action === "creator-focus") {
      const c = state.creator;
      const item = c.facts.concat(c.hypotheses).find(x => x.id === el.dataset.id);
      if (!item || c.busy) return;
      resetInspiration(c);
      c.scene = { focusId: item.id, name: "细看这一笔", mood: item.text, question: "靠近一点，你注意到了什么？" };
      renderCreator();
      document.getElementById("creatorInput").focus();
    } else if (action === "creator-send") {
      submitCreator();
    } else if (action === "creator-move") {
      creatorMove(el.dataset.kind, el.dataset.id, el.dataset.to);
    } else if (action === "creator-del") {
      creatorDelete(el.dataset.kind, el.dataset.id);
    } else if (action === "creator-restart") {
      if (!confirm("重新开始会清空这次创作，确定吗？")) return;
      enterCreator();
    } else if (action === "creator-review") {
      reviewCreator();
    } else if (action === "creator-finish") {
      creatorFinish();
    } else if (action === "immerse-send") {
      submitImmerse();
    } else if (action === "immerse-closing") {
      openClosing();
    } else if (action === "closing-check") {
      checkClosing();
    } else if (action === "closing-back") {
      setPhase("immerse");
    } else if (action === "attach-clue") {
      const picker = document.getElementById("evidenceSelect");
      if (picker && !aiBusy) {
        picker.value = el.dataset.id;
        picker.dispatchEvent(new Event("change", { bubbles: true }));
      }
    } else if (action === "interrogate-send") {
      submitInterrogate();
    } else if (action === "interrogate-end") {
      state.interrogating = null;
      renderImmerse();
    } else if (action === "investigation-tab") {
      state.investigationTab = el.dataset.tab;
      renderImmerse();
    } else if (action === "act") {
      doAction(el.dataset.act);
    } else if (action === "deduce") {
      const s = script();
      if (state.collected.length < s.clues.length && !confirm("还有线索未收集，确定进入推理吗？")) return;
      setPhase("deduce");
      playLines(s.scenes.deduce, function () {
        document.getElementById("vnHost").innerHTML = "";
        react("deduce");
        const first = app.querySelector(".fill-input:not([disabled])");
        if (first) first.focus();
      });
    } else if (action === "answer") {
      if (!el.classList.contains("locked")) answer(el.dataset.q, el.dataset.opt);
    } else if (action === "check") {
      checkFill(el.dataset.q);
    } else if (action === "hint") {
      state.hints[el.dataset.q] = true;
      save();
      renderDeduce();
      guide("只给开头。剩下的，靠你自己。", "hint", "thinking");
    } else if (action === "submit") {
      submit();
    } else if (action === "replay-truth") {
      render();
    } else if (action === "retry") {
      const scriptId = state.scriptId;
      const mode = state.mode;
      select(scriptId);
      state.mode = mode;
      save();
      setPhase("intro");
    } else if (action === "menu") {
      const hasProgress = state.scriptId && (state.phase === "investigate" || state.phase === "deduce");
      if (hasProgress && !confirm("返回选关会清空当前案件的调查进度，确定吗？")) return;
      state.scriptId = null;
      resetCase();
      setPhase("menu");
    } else if (action === "reset-progress") {
      if (!confirm("确定要重置所有进度吗？这将清除：\n• 所有游戏进度和存档\n• 所有成就和解锁\n• 所有笔记本内容\n\n设置和已收藏的作品会保留。")) return;
      if (!confirm("最后确认：真的要重置所有进度吗？此操作无法撤销。")) return;
      resetAllProgress();
    }
  });

  document.addEventListener("keydown", function (e) {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") {
      closeSettings();
    }
    if (e.key === "Enter" && e.target.classList && e.target.classList.contains("fill-input")) {
      e.preventDefault();
      checkFill(e.target.dataset.q);
    }
    if (e.key === "Enter" && !e.shiftKey && e.target.id === "immerseInput") {
      e.preventDefault();
      submitImmerse();
    }
    if (e.key === "Enter" && !e.shiftKey && e.target.id === "interrogateInput") {
      e.preventDefault();
      submitInterrogate();
    }
    if (e.key === "Enter" && !e.shiftKey && e.target.id === "creatorInput") {
      e.preventDefault();
      submitCreator();
    }
  });

  document.addEventListener("change", function (e) {
    if (e.target.id === "evidenceSelect") {
      state.drafts["proof:" + state.interrogating] = e.target.value;
      renderImmerse();
      document.getElementById("interrogateInput").focus();
    }
    if (e.target.id === "creatorScene") {
      resetInspiration(state.creator);
      state.creator.scene = writingScenes(script().creator.seed).find(function (x) { return x.name === e.target.value; }) || null;
      renderCreator();
      document.getElementById("creatorInput").focus();
    }
    if (e.target.id === "interrogateSelect") {
      state.interrogating = e.target.value || null;
      if (state.interrogating && !state.interrogateChats[state.interrogating]) state.interrogateChats[state.interrogating] = [];
      if (state.interrogating && state.interrogateMisses[state.interrogating] == null) state.interrogateMisses[state.interrogating] = 0;
      renderImmerse();
      const input = document.getElementById("interrogateInput");
      if (input) input.focus();
    }
  });

  document.addEventListener("input", function (e) {
    if (e.target.id === "workAuthor") {
      state.creator.author = e.target.value;
      app.querySelector(".finished-work .edition span").textContent = e.target.value.trim() || "匿名侦探";
      app.querySelector('[data-action="save-work"]').textContent = "收藏到我的作品";
      save();
    }
    if (["creatorInput", "interrogateInput", "immerseInput"].includes(e.target.id)) {
      state.drafts[draftKey(e.target)] = e.target.value;
      save();
    }
    if (e.target.classList && e.target.classList.contains("fill-input")) {
      state.answers[e.target.dataset.q] = e.target.value;
    }
  });

  function resetAllProgress() {
    runs = {};
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem("murder_restart_achievements_v1");
      localStorage.removeItem("murder_restart_notes_v1");
      localStorage.removeItem("murder_restart_notes_open_v1");
      localStorage.removeItem("murder_restart_welcome_seen_v1");
    } catch (e) {
      // Local file mode can disable storage.
    }
    state.scriptId = null;
    state.phase = "menu";
    state.mode = "easy";
    resetCase();
    savedCompleted.clear();
    completedHard.clear();
    if (window.Achievements && window.Achievements.reset) window.Achievements.reset();
    if (window.Notebook && window.Notebook.reset) window.Notebook.reset();
    saveSettings();
    closeSettings();
    applySettings();
    setPhase("menu");
    guide("所有进度已重置。重新开始吧，这次也别偷懒。", "unimpressed", "unimpressed");
  }

  function updateSetting(target) {
    const key = target.dataset.setting;
    if (!key) return;
    if (target.type === "checkbox") settings[key] = target.checked;
    else if (target.type === "range") settings[key] = Number(target.value);
    else settings[key] = target.value;
    applySettings();
    saveSettings();
  }

  document.addEventListener("change", function (e) {
    updateSetting(e.target);
    if (e.target.dataset.setting === "voiceStyle" || (e.target.dataset.setting === "voice" && e.target.checked)) {
      window.Dialogue.preview();
    }
  });

  // Range sliders update live while dragging.
  document.addEventListener("input", function (e) {
    if (e.target.type === "range" && e.target.dataset.setting) updateSetting(e.target);
  });

  document.addEventListener("click", function (e) {
    const themeButton = e.target.closest("[data-theme-choice]");
    if (!themeButton) return;
    settings.theme = themeButton.dataset.themeChoice;
    applySettings();
    saveSettings();
  });

  document.addEventListener("click", function (e) {
    const frag = e.target.closest(".closing-frag");
    if (frag) { selectFragment(frag.dataset.frag); return; }
    const slot = e.target.closest(".closing-slot");
    if (slot) tapSlot(slot.dataset.slot);
  });

  document.addEventListener("dragstart", function (e) {
    const frag = e.target.closest(".closing-frag");
    if (!frag) return;
    e.dataTransfer.setData("text/plain", frag.dataset.frag);
    e.dataTransfer.effectAllowed = "move";
  });

  document.addEventListener("dragover", function (e) {
    const slot = e.target.closest(".closing-slot");
    if (!slot) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  });

  document.addEventListener("drop", function (e) {
    const slot = e.target.closest(".closing-slot");
    if (!slot) return;
    e.preventDefault();
    const text = e.dataTransfer.getData("text/plain");
    if (text) placeFragment(slot.dataset.slot, text);
  });

  function preloadMascot() {
    // Pose switches would otherwise flash while each large PNG loads.
    [MASCOT.fullbodies, MASCOT.portraits].forEach(function (group) {
      Object.keys(group || {}).forEach(function (key) {
        new Image().src = group[key];
      });
    });
  }

  function restore(saved) {
    if (!saved || !SCRIPTS.some(function (s) { return s.id === saved.scriptId && !s.locked; })) return;
    resetCase();
    const snapshot = JSON.parse(JSON.stringify(saved));
    // Earlier versions awarded bundled evidence in one visit.
    if (saved.scriptId === "hound_01" && !snapshot.investigationTab && snapshot.doneActions) {
      const split = { a2: ["ash", "tracks"], a5: ["study"], a8: ["hall"], a9: ["hut", "tin", "boot"] };
      snapshot.doneActions = Array.from(new Set(snapshot.doneActions.flatMap(function (id) { return [id].concat(split[id] || []); })));
    }
    Object.keys(state).forEach(function (k) {
      if (snapshot[k] != null) state[k] = snapshot[k];
    });
    if (state.phase === "creator") {
      if (!script().creator || !snapshot.creator) { state.phase = "mode-select"; return; }
      state.creator.busy = false;
      syncCreatorReadiness(state.creator, script().creator.seed);
    }
  }

  function init() {
    loadSettings();
    applySettings();
    const payload = load();
    (payload.completed || []).forEach(function (id) { savedCompleted.add(id); });
    (payload.completedHard || []).forEach(function (id) { completedHard.add(id); });
    runs = payload.runs || {};
    works = payload.works || [];
    const saved = payload.current;
    restore(saved && saved.slot ? runs[saved.slot] : saved);
    render();
    function enter() {
      showWelcome();
      if (!welcomeScreen.hidden) beginWelcome();
    }
    if (window.openManuscript && window.FolioSound && typeof HTMLDialogElement !== "undefined") window.openManuscript(enter);
    else showWelcome();
    preloadMascot();
  }

  init();
})();
