// 创作者模式端到端回归：选关后选模式、单问题推进、无剧情选项、故事门控与生成。
"use strict";

const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const CHROME = process.env.TEST_BROWSER || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9388;
const PROFILE = fs.mkdtempSync(path.join(require("os").tmpdir(), "mystery-creator-"));
const URL = process.env.CREATOR_TEST_URL || "file:///C:/AIproject/index.html";
const OUT = "C:/AIproject/charart_screens/folio-creator.png";
const OUT_MODES = "C:/AIproject/charart_screens/folio-select.png";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const chrome = spawn(CHROME, [
  "--headless=new", "--disable-gpu", "--hide-scrollbars",
  ...(process.env.TEST_AUDIO_GATE ? [] : ["--autoplay-policy=no-user-gesture-required"]),
  "--remote-debugging-port=" + PORT, "--user-data-dir=" + PROFILE,
  "--window-size=1440,960", "--no-first-run", "--no-default-browser-check",
  "about:blank"
], { stdio: "ignore" });

async function getWsUrl() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch("http://127.0.0.1:" + PORT + "/json/list")).json();
      const page = list.find((item) => item.type === "page");
      if (page) return page.webSocketDebuggerUrl;
    } catch (error) {
      // Chrome is still starting.
    }
    await sleep(250);
  }
  throw new Error("Chrome DevTools 未就绪");
}

let ws;
let mid = 0;
const pending = new Map();

function send(method, params = {}) {
  return new Promise((resolve) => {
    const id = ++mid;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const response = await send("Runtime.evaluate", {
    expression,
    userGesture: true,
    returnByValue: true,
    awaitPromise: true
  });
  const exception = response && response.result && response.result.exceptionDetails;
  if (exception) {
    throw new Error(exception.exception && exception.exception.description || exception.text);
  }
  return response && response.result && response.result.result
    ? response.result.result.value
    : undefined;
}

async function click(selector) {
  return evaluate(`(function () {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return "missing";
    el.click();
    return "ok";
  })()`);
}

async function enterPortal() {
  assert(await evaluate(`!!document.querySelector("#manuscript[open]")`), "缺少门户");
  await evaluate(`document.querySelector("#manuscript div").shadowRoot.querySelector("a").click()`);
}

async function capture(name) {
  await sleep(500);
  const shot = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(path.dirname(OUT), "folio-" + name + ".png"), Buffer.from(shot.result.data, "base64"));
}

function assert(value, message) {
  if (!value) throw new Error(message);
}

async function sendTurn(input, reply) {
  await evaluate(`window.Creator.ask = async function () { return ${JSON.stringify(reply)}; }`);
  await evaluate(`document.getElementById("creatorInput").value = ${JSON.stringify(input)}`);
  assert(await click('[data-action="creator-send"]') === "ok", "发送按钮缺失");
  await sleep(250);
}

async function main() {
  ws = new WebSocket(await getWsUrl());
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", reject);
  });
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  });

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setEmulatedMedia", {features:[{name:"prefers-reduced-motion", value:"reduce"}]});
  await send("Page.addScriptToEvaluateOnNewDocument", {source:`{
    localStorage.murder_restart_settings_v1 ||= JSON.stringify({motion:"system"});
    const originalStart=OscillatorNode.prototype.start;
    window.chimes=0;
    const raf=window.requestAnimationFrame;
    window.portalPending=false;
    window.requestAnimationFrame=fn=>{
      if(fn.name!=="draw") return raf(fn);
      window.portalPending=true;
      return raf(now=>{window.portalPending=false;fn(now)});
    };
    OscillatorNode.prototype.start=function(...args){if(this.context.state==="running" && [349.23,880,1174.66].some(hz=>Math.abs(hz-this.frequency.value)<.01)) window.chimes++;return originalStart.apply(this,args)};
  }`});
  await send("Page.navigate", { url: URL });
  await sleep(1200);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  assert(await evaluate(`!document.querySelector("#manuscript div").shadowRoot.querySelector("button")`), "开屏仍有播放按钮");
  for(let i=0;i<80 && await evaluate("window.portalPending");i++) await sleep(200);
  assert(await evaluate("!window.portalPending"), "减少动态效果时开场未停下");
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  assert(await evaluate(`document.querySelector("#manuscript div").shadowRoot.querySelector("a").getBoundingClientRect().bottom<=innerHeight && document.querySelector("#manuscript").scrollWidth<=390`), "移动端开屏溢出");
  await send("Emulation.clearDeviceMetricsOverride");
  await capture("portal");
  assert(await evaluate(process.env.TEST_AUDIO_GATE ? "chimes===0" : "chimes===4"), "开屏音频状态异常");
  await send("Input.dispatchMouseEvent",{type:"mousePressed",x:100,y:100,button:"left",clickCount:1});
  await send("Input.dispatchMouseEvent",{type:"mouseReleased",x:100,y:100,button:"left",clickCount:1});
  await sleep(250);
  assert(await evaluate(process.env.TEST_AUDIO_GATE ? "chimes===4" : "chimes===8"), "首次交互未调度完整开屏音效");
  await evaluate(`window.bookCanvas=document.querySelector("#manuscript div").shadowRoot.querySelector("canvas");
    window.beforeMove=bookCanvas.toDataURL()`);
  await send("Input.dispatchMouseEvent", {type:"mouseMoved",x:800,y:300});
  await sleep(400);
  assert(await evaluate("bookCanvas.toDataURL()!==beforeMove"), "成书后鼠标移动未重绘粒子");
  await send("Emulation.setEmulatedMedia", {features:[{name:"prefers-reduced-motion", value:"no-preference"}]});
  await enterPortal();
  assert(await evaluate("!welcomeScreen.hidden"), "首访引导未打开");
  await send("Emulation.setDeviceMetricsOverride",{width:1280,height:720,deviceScaleFactor:1,mobile:false});
  await capture("guide");
  assert(await evaluate("welcomeBtn.getBoundingClientRect().bottom<=innerHeight"), "首访操作超出屏幕");
  await send("Emulation.clearDeviceMetricsOverride");
  await click('[data-action="welcome-continue"]');
  await send("Page.reload");
  await sleep(1200);
  await enterPortal();
  assert(await evaluate("welcomeScreen.hidden && document.querySelectorAll('.bindings button').length===7"), "回访或选书异常");
  await click("#achToggle");
  assert(await evaluate(`document.querySelectorAll(".ach-item").length===14 && !document.querySelector(".ach-reward,.ach-viewer,#backgroundGallery,#backgroundGalleryOpen") && document.querySelectorAll("[data-theme-choice]").length===4`), "成就、主题或图库移除异常");
  await click('.ach-dialog [data-ach="close"]');
  await capture("library");
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send("Page.reload");
  await sleep(1200);
  await enterPortal();
  await sleep(650);
  await capture("mobile");
  assert(await evaluate("document.documentElement.scrollWidth<=390"), "手机书架溢出");
  await send("Emulation.clearDeviceMetricsOverride");
  await click(".book-nav button:last-child");
  assert(await evaluate(`document.querySelector(".front strong").textContent==="失窃的信"`), "切换书籍异常");
  await click(".book-nav button:first-child");
  await evaluate("window.confirm = function () { return true; }");

  assert(await click('.bindings .front') === "ok", "无法选择猎犬案");
  await sleep(1500);
  assert(await evaluate(`!!document.querySelector(".moor-film[open]")`),"猎犬序章缺失");
  await capture("prologue");
  await click(".moor-film button");
  const setMotion = value => evaluate(`document.querySelector("#motion").value="${value}";
    document.querySelector("#motion").dispatchEvent(new Event("change",{bubbles:true}))`);
  await setMotion("reduce");
  await click('[data-action="replay-prologue"]');
  assert(await evaluate(`getComputedStyle(document.querySelector(".moor-film[open] .mist")).animationName==="none"`),"静态序章异常");
  await sleep(3800);
  assert(await evaluate(`!document.querySelector(".moor-film[open]")`),"序章未自动结束");
  await setMotion("system");
  assert(await evaluate("!!document.querySelector('[data-action=\"start-live\"]')"), "实时推理模式入口缺失");
  assert(await evaluate("!!document.querySelector('[data-action=\"start-creator\"]')"), "创作者模式入口缺失");
  assert(await evaluate("!document.querySelector('[data-vn=\"skip\"]')"), "选择模式前不应提前播放案件");
  assert(await evaluate("getComputedStyle(document.getElementById('hintToggle')).display === 'none'"), "模式选择时不应显示原著答案提示");
  fs.mkdirSync(path.dirname(OUT_MODES), { recursive: true });
  const modesShot = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(OUT_MODES, Buffer.from(modesShot.result.data, "base64"));

  assert(await click('[data-action="start-live"]') === "ok", "无法进入实时推理");
  await sleep(350);
  assert(await click('[data-vn="skip"]') === "ok", "实时推理无法跳过开场");
  await sleep(350);
  assert(await evaluate("(document.querySelector('[data-action=\"investigate\"]') || {}).textContent === '开始调查'"), "实时推理入口文案错误");
  await click('[data-action="investigate"]');
  await capture("live");
  await evaluate(`Coach.ask = async () => { throw Error("offline") }; immerseInput.value="调查草稿"`);
  await click('[data-action="immerse-send"]');
  assert(await evaluate(`immerseInput.value==="调查草稿" && !immerseInput.disabled`), "推理失败没有保留输入");
  await evaluate(`Coach.ask = async () => ({ reply:"调查已保存", unlockedDeductionIds:["bad"] })`);
  await click('[data-action="immerse-send"]');
  await evaluate(`Coach.ask = () => new Promise(resolve => window.late = resolve); immerseInput.value="未完成"`);
  await click('[data-action="immerse-send"]');
  await click('[data-action="menu"]');
  await sleep(350);

  assert(await click('[data-action="select"][data-id="hound_01"]') === "ok", "无法重新选择猎犬案");
  await sleep(250);
  assert(await click(".moor-film[open] button")==="ok","调查存档阻止播放序章");
  assert(await click('[data-action="start-creator"]') === "ok", "无法进入创作者模式");
  await evaluate(`late({reply:"旧回复"})`);
  await sleep(350);

  assert(await evaluate("!!document.getElementById('creatorInput')"), "创作者输入框未渲染");
  assert(await evaluate("(document.querySelector('.creator-question h3') || {}).textContent.length > 0"), "当前问题未显示");
  assert(await evaluate("(document.getElementById('creatorChat').innerText || '').includes('查尔斯')"), "开场叙述未显示");
  assert(await evaluate("document.querySelectorAll('.creator-question button').length === 0"), "当前问题中不应出现选项按钮");
  assert(await evaluate("!document.querySelector('.creator-known-list')"), "不应一次性展示全部锁定事实");
  assert(await evaluate("!document.querySelector('.creator-node')"), "不应一次性展示必答节点");
  assert(await evaluate("!document.querySelector('[data-action=\"creator-help\"]')"), "不应提供可点选帮助方向");
  assert(await evaluate("getComputedStyle(document.getElementById('hintToggle')).display === 'none'"), "创作者模式不应显示原著答案提示");
  assert(await evaluate("!window.Creator.buildHelpMessages"), "提示词接口仍保留旧帮助选项");
  assert(await evaluate("window.Creator.buildSystemPrompt(window.SCRIPTS[0].creator).includes('next_question')"), "新提示词缺少单问题字段");
  assert(await evaluate("!window.Creator.buildSystemPrompt(window.SCRIPTS[0].creator).includes('hooks')"), "旧剧情选项字段仍在提示词中");

  await evaluate(`creatorInput.value="雾里";creatorInput.dispatchEvent(new Event("input",{bubbles:true}))`);
  await click('[data-action="creator-spark"]');
  assert(await evaluate(`document.querySelector(".creator-question").innerText.includes("犬吠") && creatorInput.value==="雾里"`),"首轮灵感或草稿异常");
  await evaluate(`Creator.ask=async()=>({player_reply:"假如雾里有回声。",canon_status:"established",new_item:{text:"回声",covers_node_ids:["N1"]}})`);
  await click('[data-action="creator-spark"]');
  await sleep(100);
  assert(await evaluate(`!document.querySelector(".creator-item,.story-thread") && creatorInput.value==="雾里" && document.querySelector(".creator-question").innerText.includes("回声")`),"灵感误写入故事");
  for (const input of ["我没头绪","还是想不到"]) {
    await sendTurn(input, {player_reply:"先听一听雾里的声音。",next_question:"",canon_status:"none",consistency:{status:"consistent"}});
  }
  assert(await evaluate(`document.querySelector(".creator-question").innerText.includes("灵感") && !document.querySelector(".creator-item")`),"连续未推进时没有提供灵感");
  await sendTurn("管家可能是在保护某个人。", {
    player_reply: "管家那束烛光因此多了一层含义：它可能不是背叛，而是一次被迫的联络。",
    next_question: "他想保护的那个人，为什么不能出现在庄园里？",
    canon_status: "provisional",
    new_item: { text: "管家在保护一个不能公开露面的人。", covers_node_ids: ["N3"] },
    consistency: { status: "consistent", conflicts: [] }
  });
  assert(await evaluate("document.querySelectorAll('.creator-list .creator-item').length") === 1, "假设未写入故事");
  assert(await evaluate(`!document.querySelector(".creator-question,.story-thread")`), "顺畅创作时仍强制追问");
  async function focusScene(name) {
    await evaluate(`creatorScene.value=${JSON.stringify(name)};creatorScene.dispatchEvent(new Event("change",{bubbles:true}))`);
  }
  await focusScene("巴里摩尔");
  await evaluate(`creatorInput.value="我没离开过房间。";creatorInput.dispatchEvent(new Event("input",{bubbles:true}))`);
  await focusScene("爵士的书房");
  assert(await evaluate(`!!document.querySelector(".panorama-study")`), "创作场景错误");
  assert(await evaluate(`!creatorInput.value && document.querySelector(".creator-question").innerText.includes("书房")`), "跨场景草稿串写");
  await sendTurn("桌上有一枚银扣。", {
    player_reply:"银扣的来历仍是个谜。",next_question:"银扣上刻着什么？",canon_status:"established",
    new_item:{text:"桌上有一枚银扣。",covers_node_ids:[]},consistency:{status:"consistent"}
  });
  assert(await evaluate(`document.querySelector(".creator-right").innerText.includes("【爵士的书房】") && creatorScene.value===""`), "地点来源或叙述恢复失败");
  await click('.creator-item:has([data-kind="fact"]) [data-action="creator-focus"]');
  assert(await evaluate(`document.querySelector(".creator-question").innerText.includes("银扣")`),"无法细看自创物件");
  await focusScene("巴里摩尔");
  assert(await evaluate(`creatorInput.value==="我没离开过房间。"`), "丢失人物草稿");
  await sendTurn("我没离开过房间。", {
    player_reply:"这只是他的说法。",next_question:"怎么核实这段话？",canon_status:"established",
    new_item:{text:"他没有离开。",covers_node_ids:["N1","N2","N3","N4","N5"]},consistency:{status:"consistent"}
  });
  assert(await evaluate(`document.querySelector(".creator-right").innerText.includes("巴里摩尔：「我没离开过房间。」") && !document.querySelector(".creator-finish")`), "证词被误判为事实");
  await click('[data-action="creator-del"][data-kind="testimony"]');
  await click('[data-action="creator-del"][data-kind="fact"]');

  await sendTurn("管家说：我被威胁了，但我不能让亨利知道。", {
    player_reply: "这句话把管家的沉默变成了主动隐瞒，也把威胁者推到了故事背后。",
    next_question: "谁最需要管家保持沉默？",
    canon_status: "established",
    new_item: { text: "管家受到威胁，因此隐瞒了沼地联络的真正原因。", covers_node_ids: [] },
    consistency: { status: "conflict", conflicts: ["管家既说不能让亨利知道，又说要向亨利求助"], repair_options: ["让管家改口", "让亨利早已知道"] }
  });
  assert(await evaluate("!!document.querySelector('.creator-conflict')"), "冲突提示未显示");
  assert(await evaluate("!document.querySelector('.creator-conflict').innerText.includes('让管家改口')"), "冲突区不应显示修复选项");
  assert(await evaluate(`document.querySelectorAll(".creator-item").length===1 && creatorInput.value.includes("管家说")`), "冲突写入事实或丢失输入");
  await sendTurn("管家说他没有离开过。", {
    player_reply:"管家给出了证词。", next_question:"他是说谎还是说真话？",
    canon_status:"testimony", new_item:{text:"管家声称没有离开。",covers_node_ids:["N1"]}, consistency:{status:"consistent"}
  });
  assert(await evaluate(`!!document.querySelector('[data-kind="testimony"]') && !document.querySelector(".creator-question")`), "证词或开放问题异常");
  await evaluate(`Creator.ask = async () => ({player_reply:"已确认。",next_question:"他保护了谁？",canon_status:"established",new_item:{text:"管家在保护一个人。",covers_node_ids:["N3"]},consistency:{status:"consistent"}})`);
  await click('[data-action="creator-move"][data-kind="hyp"]');
  assert(await evaluate(`!!document.querySelector('[data-kind="fact"]')`), "假设转正失败");
  await click('[data-action="creator-move"][data-kind="fact"]');
  await click('[data-action="creator-del"][data-kind="hyp"]');

  await sendTurn("每次犬吠都让爵士倒退一天。为再见到女儿，他主动走进雾里，把身体留在了小径上。", {
    player_reply:"他的时间永远停在了那一天。", canon_status:"established",
    new_item:{text:"爵士追随犬吠逆转时间去见女儿，身体却留在了小径。",covers_node_ids:[]},consistency:{status:"consistent"}
  });
  await evaluate(`Creator.review=async()=>({ready:true,evidence:[1]})`);
  await click('[data-action="creator-review"]');
  await sleep(250);
  assert(await evaluate(`!document.querySelector(".creator-finish").disabled`),"奇幻主线复核通过后仍要求五节点");
  await click('[data-action="creator-del"][data-kind="fact"]');
  assert(await evaluate(`!document.querySelector(".creator-finish")`),"删除事实后仍沿用复核结果");
  const nodes = [
    ["N1", "查尔斯爵士死于被猎犬惊吓引发的心脏衰竭。"],
    ["N2", "猎犬是涂了磷光涂料的巨犬。"],
    ["N3", "斯台普顿为夺取爵位设计了这一切。"],
    ["N4", "他用旧靴子训练猎犬并留下磷光痕迹。"],
    ["N5", "爵士下葬那天，亨利最后一次播放唱片，荒原归于寂静。"]
  ];
  for (const [id, text] of nodes) {
    if (id==="N5") {
      assert(await evaluate(`document.querySelector(".story-thread").innerText.includes("故事的尾声") && document.querySelector(".creator-finish").disabled`), "尚缺结局时没有正确提示");
      await evaluate(`window.reviewCount=0;Creator.review=async()=>{reviewCount++;throw Error("offline")}`);
    }
    await sendTurn(text, {
      player_reply: "这条设定已经接入目前的故事线。",
      next_question: "接下来，哪条关系最值得被推到明面上？",
      canon_status: "established",
      new_item: { text, covers_node_ids: id === "N5" ? [] : [id] },
      consistency: { status: "consistent", conflicts: [] }
    });
  }
  assert(await evaluate(`reviewCount===1 && document.querySelector(".creator-finish").disabled`),"漏标后应自动复核一次，失败时不放行");
  await send("Page.reload");
  await sleep(1200);
  await enterPortal();
  await evaluate("window.confirm=()=>true");
  assert(await evaluate(`!document.querySelector('[data-action="creator-ending"]')`),"不应允许手工补标尾声");
  await evaluate(`Creator.review = async () => ({ready:true,evidence:[99]})`);
  assert(await click('[data-action="creator-review"]')==="ok","旧档缺少复核入口");
  await sleep(250);
  assert(await evaluate(`document.querySelector(".creator-finish").disabled`),"不存在的事实不应解锁成书");
  await evaluate(`Creator.review = async () => ({ready:true,evidence:[1,3,4,5]})`);
  await click('[data-action="creator-review"]');
  await sleep(250);
  assert(await evaluate("document.querySelector('[data-action=\"creator-finish\"]').classList.contains('primary')"), "故事骨架完成后未高亮整理按钮");
  assert(await evaluate(`!document.querySelector(".story-thread").innerText.includes("4 / 5")`), "已通过复核仍显示缺项");
  const ending = nodes[4][1];
  await evaluate(`Creator.review=async()=>({ready:false,evidence:[],gap:"尚不清楚声音与爵士有什么关联。"})`);
  const repeatEnding = ids => sendTurn(ending, { player_reply:"荒原重归安静。", canon_status:"established",
    new_item:{text:ending,covers_node_ids:ids}, consistency:{status:"consistent"} });
  await click('.creator-item:last-child [data-action="creator-del"][data-kind="fact"]');
  assert(await evaluate(`document.querySelector(".creator-finish").disabled`),"删除尾声后仍可成书");
  await repeatEnding([]);
  await repeatEnding(["N5"]);
  assert(await evaluate(`!document.querySelector(".creator-finish").disabled && document.querySelectorAll('[data-kind="fact"][data-action="creator-del"]').length===5`),"重复事实未补标或出现重复记录");
  await click('.creator-item:last-child [data-action="creator-del"][data-kind="fact"]');
  await repeatEnding([]);
  assert(await evaluate(`document.querySelector(".creator-finish").disabled && document.querySelector(".creator-finish-hint").textContent.includes("声音")`),"未成线时没有给出缺口");
  await evaluate(`Creator.review=async()=>({ready:true,evidence:[1,4,5]})`);
  await click('[data-action="creator-review"]');
  await sleep(250);
  assert(await evaluate(`!document.querySelector(".creator-finish").disabled`),"整体复核通过后未解锁");

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const screenshot = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(OUT, Buffer.from(screenshot.result.data, "base64"));

  await evaluate(`window.Creator.compile = async () => {throw Error("模拟中断")}`);
  await click('[data-action="creator-finish"]');
  assert(await evaluate(`!document.querySelector(".binding-desk[open]") && !document.querySelector(".creator-finish").disabled`),"成书失败后未恢复");
  await evaluate(`window.Creator.compile = () => new Promise(resolve => window.bindStory=resolve)`);
  await click('[data-action="creator-finish"]');
  assert(await evaluate(`!!document.querySelector(".binding-desk i")`),"未显示装订过程");
  await evaluate(`bindStory({ title: "测试故事", story: "这是根据玩家设定整理出的完整测试故事。" })`);
  await capture("binding");
  assert(await evaluate(`!!document.querySelector(".binding-desk[open] .binding-pages")`),"快速响应跳过成书");
  await sleep(2800);
  await capture("bound");
  assert(await evaluate(`!!document.querySelector(".binding-desk[open] .edition")`),"未展示装订封面");
  await click(".binding-desk .btn");
  await sleep(250);
  assert(await evaluate("(document.querySelector('.creator-story') || {}).innerText === '这是根据玩家设定整理出的完整测试故事。'"), "故事生成结果未显示");
  await evaluate(`workAuthor.value="试写者";workAuthor.dispatchEvent(new Event("input",{bubbles:true}))`);
  assert(await evaluate(`document.querySelector(".edition span").textContent==="试写者"`),"封面署名没有更新");
  await send("Emulation.setEmulatedMedia", {features:[{name:"prefers-reduced-motion", value:"reduce"}]});
  await click('[data-action="replay-binding"]');
  await sleep(100);
  assert(await evaluate(`getComputedStyle(document.querySelector(".binding-pages i")).animationName==="typeset"`),"主动播放未生效");
  await sleep(2500);
  assert(await evaluate(`document.querySelector(".binding-desk .edition span").textContent==="试写者"`),"减少动效时重看失败");
  await click(".binding-desk .btn");
  await send("Emulation.setEmulatedMedia", {features:[]});
  await sleep(600);
  await capture("edition");
  await click('[data-action="save-work"]');
  await click('[data-action="save-work"]');
  await evaluate(`creatorInput.value="创作草稿";creatorInput.dispatchEvent(new Event("input",{bubbles:true}))`);
  await send("Page.reload");
  await sleep(900);
  await enterPortal();
  assert(await evaluate(`creatorInput.value==="创作草稿" && !!document.querySelector(".creator-story")`), "刷新未恢复作品和草稿");
  await evaluate("window.confirm=()=>true");
  await click('[data-action="creator-restart"]');
  await click('[data-action="menu"]');
  assert(await evaluate(`document.querySelectorAll('[data-action="read-work"]').length===1`), "作品重复或丢失");
  await click('[data-action="read-work"]');
  assert(await evaluate(`document.querySelector("dialog[open]").innerText.includes("试写者")`), "阅读页缺失署名");
  await evaluate(`HTMLAnchorElement.prototype.click=function(){window.exportText=fetch(this.href).then(r=>r.text())};document.querySelector("dialog button").click()`);
  assert(await evaluate(`exportText.then(t=>t.includes("试写者") && t.includes("完整测试故事"))`), "导出文本异常");
  await evaluate(`document.querySelector("dialog").close()`);
  await click('[data-action="select"][data-id="hound_01"]');
  assert(await click(".moor-film[open] button")==="ok","双存档阻止播放序章");
  await setMotion("full");
  await click('[data-action="replay-prologue"]');
  assert(await evaluate(`document.querySelector(".moor-film[open] .mist").getAnimations().length>0 && JSON.parse(localStorage.murder_restart_settings_v1).motion==="full"`),"完整动效未覆盖系统偏好或未保存");
  await click(".moor-film[open] button");
  await click('[data-action="resume-live"]');
  assert(await evaluate(`immerseInput.value==="未完成" && !immerseInput.disabled && immerseChat.innerText.includes("调查已保存") && !immerseChat.innerText.includes("旧回复")`), "模式隔离或迟到响应异常");
  await click('[data-action="act"][data-act="a3"]');
  await sleep(300);
  await click('[data-vn="skip"]');
  await sleep(300);
  await evaluate(`Coach.askCharacter = async () => {
    const r=SCRIPTS[0].interrogables[0].hitRules[0];
    return {reply:"盘问已保存",hit:r.id,unlockedClueIds:[r.unlock,r.unlock,"bad"]};
  }; interrogateInput.value="旧靴子"`);
  await click('[data-action="interrogate-send"]');
  await send("Page.reload");
  await sleep(1000);
  await enterPortal();
  assert(await evaluate(`interrogateChat.innerText.includes("盘问已保存") && immerseInput.value==="未完成" && (() => {
    const clues=JSON.parse(localStorage.murder_restart_save_v3).runs['hound_01:live'].collected;
    return clues.filter(x=>x==="k10").length===1 && !clues.includes("bad");
  })()`), "盘问恢复、草稿隔离或线索去重失败");

  async function act(id) {
    assert(await evaluate(`!!document.querySelector('[data-act="${id}"]:not(:disabled)')`), "不可调查：" + id);
    await click(`[data-act="${id}"]`);
    assert(await click('[data-vn="skip"]') === "ok", "对白缺失：" + id);
    await sleep(60);
  }
  const tab = type => click(`[data-tab="${type}"]`);
  const slot = "JSON.parse(localStorage.murder_restart_save_v3).runs['hound_01:live']";
  assert(await evaluate(`!document.querySelector('[data-act="a6"]')`), "劳拉过早出现");
  await tab("place");
  assert(await evaluate(`!document.querySelector('[data-act="hut"]')`), "小屋过早出现");
  await act("a9");
  await act("hut");
  assert(await evaluate(`!!document.querySelector(".panorama-hut")`), "小屋场景错误");
  assert(await evaluate(`${slot}.collected.length===1`), "进入小屋直接得物证");
  await act("boot");
  await send("Page.reload");
  await sleep(900);
  await enterPortal();
  assert(await evaluate(`!!document.querySelector('.site-finds [data-act="boot"].done')`), "现场未恢复");
  await tab("object");
  await act("boot");
  await act("tin");
  await tab("place");
  await act("hall");
  assert(await evaluate(`document.querySelector('[data-act="a8"]').disabled`), "未见博物学家就能辨认画像");
  for (const id of ["a2","ash","tracks","study","a5"]) await act(id);
  await tab("talk");
  await act("a1");
  for (const id of ["a4","a6","a7"]) {
    await act(id);
    await evaluate(`Coach.askCharacter = async (_,messages) => {
      window.lastProof = messages.at(-1).content;
      const r=SCRIPTS[0].interrogables.find(i=>i.unlockAction==="${id}").hitRules[0];
      return {reply:"证词",hit:r.id,unlockedClueIds:[r.unlock]};
    }`);
    if (id === "a4") {
      await click('[data-action="attach-clue"][data-id="k4"]');
      await click('[data-action="interrogate-send"]');
      assert(await evaluate(`lastProof.includes("烧剩的信") && !${slot}.collected.includes("k5b")`), "无关证据触发解锁");
    }
    const clue = { a4: "k5", a6: "k4", a7: "k9" }[id];
    await click(`[data-action="attach-clue"][data-id="${clue}"]`);
    assert(await evaluate(`evidenceSelect.value==="${clue}"`), "未附上证据");
    if (id === "a7") await evaluate(`interrogateInput.value="你当时到底在哪里？"`);
    await click('[data-action="interrogate-send"]');
    assert(await evaluate(`evidenceSelect.value==="" && interrogateChat.innerText.includes("【出示：")`), "证据留痕或清除异常");
  }
  await tab("object");
  await act("a8");
  assert(await evaluate(`${slot}.collected.length===12 && new Set(${slot}.collected).size===12`), "未集齐 12 条独立线索");
  await evaluate(`const oldSave=JSON.parse(localStorage.murder_restart_save_v3);
    const live=oldSave.runs['hound_01:live'];
    delete live.investigationTab; delete live.locationId;
    live.doneActions=live.doneActions.filter(id=>/^a\\d$/.test(id));
    localStorage.murder_restart_save_v3=JSON.stringify(oldSave)`);
  await send("Page.reload");
  await sleep(900);
  await enterPortal();
  await tab("object");
  assert(await evaluate(`document.querySelectorAll(".action.done").length===6 && ${slot}.collected.length===12`), "旧档迁移失败");
  assert(await evaluate(`!document.querySelector(".constellation .lit")`), "无效推理点亮了星图");
  await evaluate(`Coach.ask=async()=>({reply:"推理已成立",unlockedDeductionIds:SCRIPTS[0].coach.deductions.map(d=>d.id)});immerseInput.value="推理测试"`);
  await click('[data-action="immerse-send"]');
  await evaluate(`document.querySelector(".constellation").scrollIntoView({block:"center"})`);
  await capture("stars");
  assert(await evaluate(`document.querySelectorAll(".constellation .lit").length===SCRIPTS[0].coach.deductions.length`), "星图与推理不一致");
  await click('[data-action="immerse-closing"]');
  await evaluate(`for(const slot of SCRIPTS[0].closing.slots){
    Array.from(document.querySelectorAll("[data-frag]")).find(b=>b.dataset.frag===slot.answer).click();
    Array.from(document.querySelectorAll("[data-slot]")).find(b=>b.dataset.slot===String(slot.id)).click();
  }`);
  await click('[data-action="closing-check"]');
  await click('[data-vn="skip"]');
  await capture("solved");
  assert(await evaluate(`!!document.querySelector(".case-seal")?.offsetWidth`), "结案印章未显示");
  await click('[data-action="menu"]');
  await click('[data-action="select"][data-id="letter_01"]');
  await click('[data-action="start-live"]');
  await click('[data-vn="skip"]');
  await sleep(350);
  await click('[data-action="investigate"]');
  assert(await evaluate(`!document.querySelector(".investigation-tabs") && document.querySelectorAll("[data-act]").length===8`), "旧案布局异常");
  console.log("PASS: 创作、续玩、分层探索、12 条线索、旧档迁移、失窃的信");
  ws.close();
  chrome.kill();
}

main().catch((error) => {
  console.error("FAIL:", error.message);
  try { chrome.kill(); } catch (ignored) { /* ignore */ }
  process.exit(1);
});
