// 书页摩擦与泛音独立于对白、音乐，音量为 0 时不创建音频上下文。
window.FolioSound = (function () {
  const volume = document.getElementById("folioVolume");
  const key = "mystery_folio_volume";
  let context, master, overture;
  let replayed = false;
  try { volume.value = localStorage.getItem(key) ?? volume.value; } catch (_) {}
  function unlock() {
    if (!window.AudioContext || !Number(volume.value)) return;
    try {
      if (!context) {
        context = new AudioContext();
        master = context.createGain();
        master.connect(context.destination);
      }
      master.gain.value = volume.value / 100;
      if (context.state === "suspended") context.resume().catch(() => {});
    } catch (_) { return; }
  }
  function update() {
    if (master) master.gain.value = volume.value / 100;
    try { localStorage.setItem(key, volume.value); } catch (_) {}
  }
  function startIntro() {
    unlock();
    if (!master || !Number(volume.value)) return;
    function replay(e) {
      if (!e.isTrusted || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      document.removeEventListener("click", replay, true);
      document.removeEventListener("keydown", replay, true);
      replayed = true;
      if (overture) {
        overture.gain.setTargetAtTime(0, context.currentTime, .04);
        overture = null;
      }
      unlock();
      function start() {
        if (context.state !== "running") return;
        context.removeEventListener("statechange", start);
        play("gather");
        play("formed", 2.15);
      }
      if (context.state === "running") start();
      else context.addEventListener("statechange", start);
    }
    document.addEventListener("click", replay, true);
    document.addEventListener("keydown", replay, true);
    if (context.state === "running") return play("gather");
    const started = performance.now();
    function ready() {
      if (context.state !== "running") return;
      context.removeEventListener("statechange", ready);
      if (!replayed && performance.now() - started < 400 && document.querySelector("#manuscript[open]")) play("gather");
    }
    context.addEventListener("statechange", ready);
  }
  function play(event, offset = 0) {
    if (replayed && event === "formed" && !offset) return;
    if (!Number(volume.value)) return;
    if (event !== "rustle" || !context) unlock();
    if (!master) return;
    // 自动播放被拦截时不积压开场音，避免点击进入后所有音效同时响起。
    if (context.state !== "running" && ["gather", "formed", "rustle"].includes(event)) return;
    const now = context.currentTime + offset;
    const intro = event === "gather" || event === "formed";
    if (intro && !overture) {
      overture = context.createGain();
      overture.connect(master);
    }
    if (event === "open" && overture && !replayed) {
      overture.gain.setTargetAtTime(0, now, .065);
      overture = null;
    }
    function envelope(node, delay, duration, peak, attack) {
      const gain = context.createGain();
      gain.gain.setValueAtTime(0, now + delay);
      gain.gain.linearRampToValueAtTime(peak, now + delay + attack);
      gain.gain.exponentialRampToValueAtTime(.0001, now + delay + duration);
      node.connect(gain).connect(intro ? overture : master);
    }
    function bell(hz, delay, strength, duration, attack = .025, pan = 0) {
      const tone = context.createOscillator();
      tone.frequency.value = hz;
      let output = tone;
      if (pan && context.createStereoPanner) {
        output = context.createStereoPanner();
        output.pan.value = pan;
        tone.connect(output);
      }
      envelope(output, delay, duration, strength, attack);
      tone.start(now + delay);
      tone.stop(now + delay + duration);
    }
    if (["gather", "rustle", "open", "page", "moor"].includes(event)) {
      const length = { gather: 2.7, open: .72, page: .32, rustle: .22, moor: 3.5 }[event];
      const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * length), context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const noise = context.createBufferSource();
      noise.buffer = buffer;
      const filter = context.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(event === "gather" ? 180 : event === "moor" ? 940 : 3200, now);
      filter.frequency.exponentialRampToValueAtTime(event === "gather" ? 1850 : 450, now + length * .8);
      noise.connect(filter);
      envelope(filter, 0, length, event === "rustle" ? .045 : .23, event === "gather" ? 2 : event === "moor" ? 1.25 : .06);
      noise.start();
    }
    if (event === "moor") {
      bell(146.83, 0, .12, 3.4, .55);
      bell(220, .18, .082, 3.1, .65, -.4);
      bell(311.13, .58, .046, 2.8, .6, .4);
    }
    if (event === "gather") {
      // 低音渐起，纸页两侧依次回应，最后半拍留给书脊落定。
      bell(146.83, 0, .16, 2.45, .78);
      bell(220, .17, .095, 2.2, .8);
      [293.66, 440, 523.25, 659.25].forEach((hz, i) =>
        bell(hz, [.24,.84,1.28,1.59][i], .084, 1.25, .018, i%2 ? .45 : -.45));
    }
    if (event === "formed") {
      const strike = context.createOscillator();
      strike.frequency.setValueAtTime(165, now);
      strike.frequency.exponentialRampToValueAtTime(73.42, now + .18);
      envelope(strike, 0, .95, .29, .012);
      strike.start(now);
      strike.stop(now + .95);
      bell(146.83, 0, .17, 2.5);
      bell(349.23, .04, .095, 2.8, .18, -.3);
      bell(440, .07, .105, 2.7, .12, .3);
      bell(880, .16, .065, 2.2);
      bell(1174.66, .36, .045, 2.6, .012, -.35);
      bell(1174.66, .67, .016, 2, .04, .4);
    }
    if (event === "open") {
      bell(146.83, 0, .22, 1.4);
      bell(440, .04, .12, 1.35);
      bell(587.33, .19, .095, 1.7);
    }
    if (["found", "solved"].includes(event)) {
      [440, 659.25, 880].forEach((hz, i) => bell(hz, i * .09, .105 / (i + 1), 1.5));
      if (event === "solved") bell(1108.73, .4, .055, 2);
    }
  }
  volume.oninput = update;
  volume.onchange = () => play("page");
  return { play, startIntro };
})();

// 烫金书票：统一的圆形版心，每卷独立线刻。
const plates = {
  hound_01: ["#193846","M14 73H86M25 73V46L33 30L41 46V73M59 73V46L67 30L75 46V73M41 56L50 42L59 56M46 73V64A4 4 0 0 1 54 64V73M31 52H35M65 52H69M56 19A12 12 0 1 0 68 30A14 14 0 0 1 56 19Z"],
  letter_01: ["#632733","M17 37H83V74H17ZM17 37L50 60L83 37M17 74L40 53M60 53L83 74M43 57A7 7 0 1 0 57 57A7 7 0 1 0 43 57M28 31L69 21L72 31M34 31L63 25"],
  sxy_01: ["#164438","M50 65L11 41Q50 3 89 41ZM50 65L22 32M50 65L35 26M50 65V22M50 65L65 26M50 65L78 32M50 65V72M45 77L50 71L55 77L50 85Z"],
  cell13_01: ["#324151","M23 78V41A27 27 0 0 1 77 41V78ZM34 78V20M45 78V15M56 78V15M67 78V20M23 43H77M23 48H77M20 82H80"],
  whitewoman_s1: ["#444862","M30 79L37 39Q50 3 63 39L70 79Q52 66 30 79ZM37 39L50 29L63 39M50 29L44 74M56 36L61 73M15 65H32M68 65H85M20 59H34M66 59H80"],
  muzan_01: ["#65402c","M10 55Q50 20 90 55M10 60Q50 25 90 60M26 45V63M74 45V63M19 67H60M43 73H80M30 79H68M39 31A11 11 0 1 1 61 31Z"],
  whitewoman_m1: ["#483350","M20 77H80M26 71H74V77H26ZM33 71V40A17 17 0 1 1 67 40V71M44 43H56M50 37V52M42 59H58M38 64H62"]
};
window.bookArt = function (id) {
  const art = document.createElement("span");
  art.className = "book-art";
  art.setAttribute("aria-hidden", "true");
  const [color, path] = plates[id] || plates.hound_01;
  art.style.setProperty("--cloth", color);
  art.innerHTML = '<svg viewBox="0 0 100 100" fill="none" stroke="currentColor"><circle cx="50" cy="50" r="47"/><circle cx="50" cy="50" r="43" stroke-dasharray="1 3"/><path stroke-width="1.6" d="' + path + '"/></svg>';
  return art;
};

window.mountLibrary = function (host, scripts, current, select, describe) {
  host.innerHTML = '<div class="bindings"></div><div class="book-nav"><button aria-label="上一本">‹</button><div aria-live="polite"><strong></strong><p></p></div><button aria-label="下一本">›</button></div><button class="btn primary">翻开此书</button>';
  const row = host.firstChild, nav = row.nextSibling, open = host.lastChild;
  const count = scripts.length;
  const books = scripts.map((s, i) => {
    const book = document.createElement("button");
    const art = window.bookArt(s.id);
    book.style.setProperty("--cloth", art.style.getPropertyValue("--cloth"));
    const title = document.createElement("strong");
    title.textContent = s.title;
    const number = document.createElement("small");
    number.textContent = String(i + 1).padStart(2, "0");
    book.append(number, art, title);
    book.onclick = () => i === current ? open.click() : show(i);
    row.append(book);
    return book;
  });
  function show(i) {
    if (i !== current) window.FolioSound.play("page");
    current = (i + count) % count;
    books.forEach((book, index) => {
      let offset = (index - current + count) % count;
      if (offset > count / 2) offset -= count;
      book.style.order = offset;
      book.style.setProperty("--depth", Math.abs(offset));
      book.style.setProperty("--side", Math.sign(offset));
      book.style.setProperty("--yaw", -Math.sign(offset) * (46 + Math.abs(offset)*4) + "deg");
      book.style.zIndex = count - Math.abs(offset);
      book.className = offset === 0 ? "front" : Math.abs(offset) > 1 ? "outer" : "";
      book.setAttribute("aria-label", (offset ? "查看" : "翻开") + scripts[index].title);
    });
    nav.querySelector("strong").textContent = scripts[current].title;
    nav.querySelector("p").textContent = describe(current);
    open.textContent = scripts[current].locked ? "制作中" : "翻开此书";
    open.disabled = !!scripts[current].locked;
  }
  open.onclick = () => {
    const book = books[current];
    if (!book.animate || document.body.dataset.motion === "reduce") return select(scripts[current].id);
    const move = book.animate([{}, {transform:"translateZ(230px) rotateY(-24deg)",opacity:0}],{duration:340,easing:"cubic-bezier(.5,0,.8,.5)"});
    move.onfinish = () => { if (host.isConnected && books[current] === book) select(scripts[current].id); };
  };
  nav.firstChild.onclick = () => show(current - 1);
  nav.lastChild.onclick = () => show(current + 1);
  host.onkeydown = e => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    show(current + (e.key === "ArrowRight" ? 1 : -1));
    books[current].focus();
  };
  let start, last = -500;
  row.ontouchstart = e => { start = e.touches[0].clientX; };
  row.ontouchend = e => {
    const delta = start - e.changedTouches[0].clientX;
    if (Math.abs(delta) > 45) show(current + Math.sign(delta));
  };
  let dragX;
  row.onpointerdown = e => {
    if (e.pointerType === "mouse" && e.button === 0) dragX = e.clientX;
  };
  row.onpointerleave = row.onpointercancel = () => { dragX = undefined; };
  row.addEventListener("click", e => {
    const delta = dragX - e.clientX;
    dragX = undefined;
    if (e.detail && Math.abs(delta) > 40) {
      e.stopPropagation();
      show(current + Math.sign(delta));
    }
  }, true);
  row.onwheel = e => {
    if (e.ctrlKey || e.shiftKey) return;
    const delta = e.deltaX || e.deltaY;
    if (performance.now() - last < 450 || Math.abs(delta) < 8) return;
    last = performance.now();
    show(current + Math.sign(delta));
  };
  show(current);
};

window.starChart = function (deductions, stated) {
  if (!deductions.length) return "";
  const active = deductions.map(d => stated.includes(d.id));
  const label = "已成立 " + active.filter(Boolean).length + " / " + active.length;
  const stars = active.map((lit, i) => {
    const x = 14 + 292 * i / Math.max(1, active.length - 1);
    const y = [31, 12, 34, 22, 37, 15][i % 6];
    return { x, y, lit };
  });
  return '<div class="constellation"><svg viewBox="0 0 320 50" aria-hidden="true">' +
    stars.map(({ x, y, lit }, i) => {
      const next = stars[i + 1];
      return (next ? `<line x1="${x}" y1="${y}" x2="${next.x}" y2="${next.y}" stroke="currentColor" opacity="${lit && next.lit ? 1 : .32}"/>` : "") +
        `<g transform="translate(${x} ${y})" class="${lit ? "lit" : ""}"><circle r="8" stroke="currentColor" fill="var(--panel)"/><path d="M0-7L2-2 7 0 2 2 0 7-2 2-7 0-2-2Z" fill="currentColor"/></g>`;
    }).join("") + '</svg><small>' + label + '</small></div>';
};

window.evidencePrint = function (id) {
  const drawing = {
    k1:"M7 25Q4 21 11 16Q16 10 22 17Q29 26 21 25Q16 22 11 25ZM4 10a2 3 0 1 0 4 0a2 3 0 1 0-4 0M10 6a2 3 0 1 0 4 0a2 3 0 1 0-4 0M18 6a2 3 0 1 0 4 0a2 3 0 1 0-4 0M24 11a2 3 0 1 0 4 0a2 3 0 1 0-4 0",
    k4:"M3 8H29V24H3ZM3 8L16 18L29 8M3 24L12 15M29 24L20 15",
    k5:"M12 27V13H20V27M6 27H26M16 11Q9 9 17 2Q23 10 16 11Z",
    k6:"M11 4H21V8H11ZM13 8V12L7 16V28H25V16L19 12V8M7 19H25M12 23H20",
    k7:"M5 4H18L17 15Q17 19 26 21L28 26H5ZM5 8H18M5 23H27M12 12H17M12 15H17",
    k8:"M4 2H28V30H4ZM7 5H25V27H7ZM12 12a4 5 0 1 0 8 0a4 5 0 1 0-8 0M8 25Q16 11 24 25"
  }[id];
  return drawing ? `<svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.5"><path d="${drawing}"/></svg>` : "";
};

// 场景只画环境，不在调查前陈列证物。
window.scenePrint = function (id) {
  if (id === "manor") return '<img class="scene-print" alt="" src="assets/backgrounds/moor-study.svg">';
  const interior = id === "study" || id === "hall";
  const trees = Array.from({length:8}, (_, i) => {
    const k = 1 - i * .102;
    return [1,-1].map(sign => `<path fill="#101e27" transform="translate(${338 + sign * 198 * k} ${104 + 76*k}) scale(${k})" d="M-6 0L-4-67Q-50-70-33-124Q-27-200 0-243Q30-177 34-112Q47-68 6-65L9 0Z"/>`).join("");
  }).join("");
  const windows = [150,255,360,465].map(x =>
    `<g transform="translate(${x} 0)" stroke="#191b25" stroke-width="5"><path d="M0 134V56Q0 27 36 8Q72 27 72 56V134Z" fill="#92a5b0"/><path d="M36 8V134M0 64H72M0 98H72M0 134H72"/></g>`).join("");
  const art = {
    a2: `<path d="M320 107L178 180H494L345 107Z" fill="#99a294"/>${trees}`,
    a9: '<path fill="#72969b" d="M95 126H600V172H100ZM350 116L508 104L439 127Z"/><path fill="#213c44" d="M69 134L391 139L221 152L443 170L509 152L424 147L600 132V180H0Z"/><path fill="#efdeb0" d="M382 130H492L409 135L476 137L392 142L448 137L399 135L458 131Z"/>',
    hut: '<path d="M273 136V77L366 31L459 77V136ZM252 79L366 20L482 79L366 38Z" fill="#18202c"/><path fill="#060f18" d="M349 132V90H385V132ZM412 89H441V112H412ZM288 89H317V112H288Z"/><path d="M161 165L331 131L395 133L600 159V180H160Z" fill="#101b25"/>',
    hall: windows + '<path d="M0 175H600M0 161H600M138 147H556" stroke="#9b7553" stroke-width="6"/><path fill="#251d1b" d="M240 0H255V153H240ZM343 0H358V153H343ZM446 0H461V153H446Z"/>',
    study: windows + '<path fill="#201717" d="M99 0H317V150H99ZM0 129H600V180H0Z"/><path stroke="#866044" stroke-width="2" d="M104 40H317M104 82H317M104 124H317"/><path stroke="#956e52" stroke-dasharray="5 3 11 2" stroke-width="30" d="M170 24H310M177 65H310M171 107H302"/><path fill="#f9d189" d="M372 120H442L424 92H390ZM404 119H411V143H404Z"/>'
  };
  return `<svg aria-hidden="true" class="scene-print" viewBox="0 0 600 180" preserveAspectRatio="xMidYMid slice">
    <defs><radialGradient id="sky"><stop stop-color="${interior?"#bc8758":"#91aeb3"}"/><stop offset="1" stop-color="${interior?"#302222":"#22384a"}"/></radialGradient></defs>
    <rect width="600" height="180" fill="url(#sky)"/>
    <circle cx="434" cy="55" r="35" fill="#e8dfc5"/>
    <path fill="#385162" d="M0 135L204 94L282 107L419 81L507 99L600 65V180H0Z"/>
    <path fill="#1c333e" d="M0 119L108 96L364 113L600 87V180H0Z"/>
    ${art[id] || ""}</svg>`;
};
