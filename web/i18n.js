/* SPDX-License-Identifier: Apache-2.0 */

/* Simplified Chinese support for the web pages of both firmwares.
 *
 * Every page sets window.I18N_PAGE and loads this file (embedded in the
 * firmware and served at /i18n.js). The page text stays English in the HTML
 * and in the scripts; this file translates the rendered text and the
 * attributes at load time, keeps the text translated while the page updates
 * (MutationObserver), and offers a switch between English and Chinese.
 *
 * The dictionaries are keyed by the English text as it appears on the page
 * (whitespace-normalized). Rules (regular expressions) handle the texts the
 * scripts compose, e.g. "Firmware v4.5.145 · updating...". The language is
 * kept in localStorage ("airplay_lang"); ?lang=zh / ?lang=en overrides it
 * once for tests and links.
 *
 * The data tables at the end of this file are generated/kept in sync with
 * the pages; the runtime above only reads them. */

(function () {
  'use strict';

  var STORE_KEY = 'airplay_lang';
  var PAGE = window.I18N_PAGE || '';
  var DATA = window.AIRPLAY_I18N_DATA || {};
  var RULES = window.AIRPLAY_I18N_RULES || {};

  /* Pages that include shared scripts (player.js, rew.js, radio.js): their
   * strings are translated with the page's dictionary. */
  var EXTRA = {
    speakers: ['player', 'rew', 'radio'],
    roomeq: ['rew'],
    pins: []
  };

  var DICT = {};
  var RULE_LIST = [];
  var BLOCKS = {};

  function addDict(obj) {
    if (!obj) return;
    for (var k in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, k)) DICT[k] = obj[k];
    }
  }

  function addRules(list) {
    if (!list) return;
    for (var i = 0; i < list.length; i++) {
      try {
        var r = list[i][0];
        RULE_LIST.push([r instanceof RegExp ? r : new RegExp(r), list[i][1]]);
      } catch (e) { /* a bad rule is ignored */ }
    }
  }


  /* ---- language ---- */

  function readLang() {
    var m = /[?&]lang=(zh|en)(?:&|$)/.exec(location.search);
    if (m) return m[1];
    try {
      var l = localStorage.getItem(STORE_KEY);
      if (l === 'zh' || l === 'en') return l;
    } catch (e) {}
    var nav = '';
    try { nav = (navigator.language || navigator.userLanguage || '').toLowerCase(); } catch (e) {}
    return nav.indexOf('zh') === 0 ? 'zh' : 'en';
  }

  var LANG = readLang();

  function saveLang(lang) {
    try { localStorage.setItem(STORE_KEY, lang); } catch (e) {}
  }

  /* ---- translating one string ---- */

  function normalize(s) {
    return String(s).replace(/\s+/g, ' ').trim();
  }

  function exact(s) {
    if (Object.prototype.hasOwnProperty.call(DICT, s)) return DICT[s];
    return null;
  }

  function applyRules(s) {
    for (var i = 0; i < RULE_LIST.length; i++) {
      var r = RULE_LIST[i][0];
      if (r.test(s)) {
        r.lastIndex = 0;
        var repl = RULE_LIST[i][1];
        if (typeof repl !== 'function') return s.replace(r, repl);
        /* The rules are written as function (match, groups): the groups
         * are handed over as an array. */
        return s.replace(r, function () {
          var args = Array.prototype.slice.call(arguments);
          return repl(args[0], args.slice(1, args.length - 2));
        });
      }
    }
    return null;
  }

  /* Dictionary keys by length: the longest one wins when a text starts or
   * ends with one, so "Firmware v4.5.145" becomes "固件 v4.5.145". */
  var KEYS = null;
  function keys() {
    if (KEYS) return KEYS;
    KEYS = [];
    for (var k in DICT) {
      if (Object.prototype.hasOwnProperty.call(DICT, k) && k.length >= 3) KEYS.push(k);
    }
    KEYS.sort(function (a, b) { return b.length - a.length; });
    return KEYS;
  }

  function isWordChar(c) { return /[A-Za-z0-9]/.test(c); }

  /* A text that starts or ends with a known phrase, a value appended to it:
   * "Firmware v4.5.145", "5.1.2 · Buffered", "Wi-Fi -67 dBm". */
  function edgeTranslate(core, depth) {
    var list = keys();
    for (var i = 0; i < list.length; i++) {
      var k = list[i];
      if (k.length >= core.length) continue;
      var z = DICT[k];
      if (z === k) continue;
      if (core.slice(0, k.length) === k && !isWordChar(core.charAt(k.length))) {
        var rest = core.slice(k.length);
        var lead = rest.match(/^\s*/)[0];
        var rz = translateCore(rest.slice(lead.length), depth + 1);
        if (rz === null) rz = rest.slice(lead.length);
        return z + lead + rz;
      }
      var at = core.length - k.length;
      if (core.slice(at) === k && !isWordChar(core.charAt(at - 1))) {
        var before = core.slice(0, at);
        var trail = before.match(/\s*$/)[0];
        var lz = translateCore(before.slice(0, before.length - trail.length), depth + 1);
        if (lz === null) lz = before.slice(0, before.length - trail.length);
        return lz + trail + z;
      }
    }
    return null;
  }

  /* Text nodes with a label and a value keep the value:
   * "Signal: -67 dBm" is split at the separators the pages use. */
  var SEP = [' · ', ' — ', ' – ', ' - ', ': ', ' | '];
  var SEP_ZH = { ' · ': ' · ', ' — ': ' — ', ' – ': ' – ', ' - ': ' - ', ': ': '：', ' | ': ' | ' };

  function translateCore(core, depth) {
    var hit = exact(core);
    if (hit !== null) return hit;
    hit = applyRules(core);
    if (hit !== null) return hit;
    if (depth >= 2) return null;
    /* A phrase that starts or ends the text first: its key may contain the
     * separator ("Last calibration:") that the segment split would cut. */
    hit = edgeTranslate(core, depth);
    if (hit !== null) return hit;
    for (var i = 0; i < SEP.length; i++) {
      var sep = SEP[i];
      if (core.indexOf(sep) < 0) continue;
      var parts = core.split(sep);
      var changed = false;
      var out = [];
      for (var j = 0; j < parts.length; j++) {
        var p = parts[j];
        var z = p ? translateCore(p, depth + 1) : null;
        if (z !== null) { changed = true; out.push(z); }
        else out.push(p);
      }
      if (changed) return out.join(SEP_ZH[sep]);
    }
    return null;
  }

  function translateText(raw) {
    var lead = raw.match(/^\s*/)[0];
    var trail = raw.match(/\s*$/)[0];
    var core = raw.slice(lead.length, raw.length - trail.length);
    var prefix = '';
    /* A sentence the HTML splits at a <b>: the text node starts with the
     * punctuation after the bold word. */
    var pm = /^([.,;:!?])\s+(.+)$/.exec(core);
    if (pm) {
      prefix = { '.': '。', ',': '，', ';': '；', ':': '：', '!': '！', '?': '？' }[pm[1]];
      core = pm[2];
    }
    if (!core) return null;
    var key = normalize(core);
    if (key !== core) {
      var z0 = translateCore(key, 0);
      if (z0 !== null) return lead + prefix + z0 + trail;
      return null;
    }
    var z = translateCore(core, 0);
    return z === null ? null : lead + prefix + z + trail;
  }

  /* The translation function for the pages' own scripts (window.TR). */
  function TR(s) {
    if (LANG !== 'zh' || s === undefined || s === null) return s;
    s = String(s);
    var z = translateCore(normalize(s), 0);
    return z === null ? s : z;
  }

  /* ---- DOM translation ---- */

  var ATTRS = ['title', 'placeholder', 'aria-label', 'aria-description', 'alt'];
  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, CODE: 1, PRE: 1, TEMPLATE: 1 };
  var SKIP_IDS = { log: 1 };

  function skipElement(el) {
    if (!el || el.nodeType !== 1) return false;
    if (SKIP_TAGS[el.tagName]) return true;
    if (el.id && SKIP_IDS[el.id]) return true;
    if (el.classList && (el.classList.contains('i18n-skip') || el.classList.contains('no-i18n'))) return true;
    if (el.hasAttribute && el.hasAttribute('data-i18n-skip')) return true;
    return false;
  }

  function skipNode(node) {
    var p = node.parentNode;
    while (p) {
      if (p.nodeType === 1 && skipElement(p)) return true;
      p = p.parentNode;
    }
    return false;
  }

  function trAttrs(el) {
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i];
      if (!el.hasAttribute || !el.hasAttribute(a)) continue;
      var v = el.getAttribute(a);
      if (!v) continue;
      var z = translateText(v);
      if (z !== null) el.setAttribute(a, z);
    }
    if (el.tagName === 'INPUT' && (el.type === 'button' || el.type === 'submit') && el.value) {
      var zv = translateText(el.value);
      if (zv !== null) el.setAttribute('value', zv);
    }
  }

  function trNode(node, deep) {
    if (node.nodeType === 3) {
      if (skipNode(node)) return;
      var z = translateText(node.nodeValue);
      if (z !== null) node.nodeValue = z;
      return;
    }
    if (node.nodeType !== 1) return;
    if (skipElement(node)) return;
    trAttrs(node);
    if (deep) {
      var kids = node.childNodes;
      for (var i = 0; i < kids.length; i++) trNode(kids[i], true);
    }
  }

  var observer = null;

  function startObserver() {
    if (observer || !window.MutationObserver) return;
    observer = new MutationObserver(function (records) {
      observer.takeRecords();
      for (var i = 0; i < records.length; i++) {
        var r = records[i];
        if (r.type === 'childList') {
          for (var j = 0; j < r.addedNodes.length; j++) trNode(r.addedNodes[j], true);
        } else if (r.type === 'characterData') {
          trNode(r.target, false);
        } else if (r.type === 'attributes') {
          if (r.target.nodeType === 1 && !skipElement(r.target)) trAttrs(r.target);
        }
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRS,
      subtree: true
    });
  }

  /* A whole paragraph whose text is split by <b> tags around technical terms:
   * its Chinese version is kept as one HTML block instead of fragments. */
  function applyBlocks() {
    var list = BLOCKS[PAGE] || [];
    for (var i = 0; i < list.length; i++) {
      var nodes = document.querySelectorAll(list[i][0]);
      for (var j = 0; j < nodes.length; j++) {
        var el = nodes[j];
        if (el.getAttribute('data-i18n-block') === '1') continue;
        el.setAttribute('data-i18n-skip', '1');
        el.setAttribute('data-i18n-block', '1');
        el.innerHTML = list[i][1];
      }
    }
  }

  function translateDocument() {
    if (LANG !== 'zh') return;
    var title = document.querySelector('title');
    if (title) trNode(title, true);
    if (document.body) trNode(document.body, true);
    applyBlocks();
    startObserver();
  }

  /* ---- the English / Chinese switch ---- */

  var CSS = [
    '.i18n-switch{position:fixed;right:12px;top:12px;z-index:2147483000;display:flex;gap:2px;',
    'padding:2px;border-radius:999px;border:1px solid var(--line2,rgba(255,255,255,.16));',
    'background:rgba(10,10,11,.78);backdrop-filter:blur(9px);-webkit-backdrop-filter:blur(9px);',
    'box-shadow:0 6px 18px rgba(0,0,0,.35);font:12px/1 -apple-system,system-ui,sans-serif}',
    '.i18n-switch button{border:0;margin:0;padding:6px 11px;border-radius:999px;background:transparent;',
    'color:var(--muted,#9a9aa2);font:inherit;font-weight:600;cursor:pointer;letter-spacing:.2px}',
    '.i18n-switch button[aria-pressed=true]{background:#fff;color:#000}',
    '.i18n-switch button:focus-visible{outline:2px solid var(--accent,#8b7cff);outline-offset:1px}'
  ].join('');

  function addSwitch() {
    if (document.querySelector('.i18n-switch')) return;
    var st = document.createElement('style');
    /* The log and speedtest pages have a link at the top right: leave room
     * for the switch instead of covering it. */
    st.textContent = CSS +
        (PAGE === 'logs' ? 'body>header:first-of-type{padding-right:104px}' : '') +
        (PAGE === 'speedtest' ? '@media(max-width:760px){header{padding-right:104px}}' : '');
    document.head.appendChild(st);
    var box = document.createElement('div');
    box.className = 'i18n-switch';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', LANG === 'zh' ? '语言' : 'Language');
    var zh = document.createElement('button');
    zh.type = 'button';
    zh.textContent = '中文';
    zh.setAttribute('data-lang', 'zh');
    zh.setAttribute('aria-pressed', String(LANG === 'zh'));
    var en = document.createElement('button');
    en.type = 'button';
    en.textContent = 'EN';
    en.setAttribute('data-lang', 'en');
    en.setAttribute('aria-pressed', String(LANG === 'en'));
    [zh, en].forEach(function (b) {
      b.onclick = function () {
        var lang = b.getAttribute('data-lang');
        if (lang === LANG) return;
        saveLang(lang);
        location.reload();
      };
    });
    box.appendChild(zh);
    box.appendChild(en);
    document.body.appendChild(box);
  }

  /* ---- alert / confirm / prompt ---- */

  function wrapDialog(name) {
    var orig = window[name];
    if (typeof orig !== 'function') return;
    window[name] = function (message) {
      if (LANG === 'zh' && message !== undefined) {
        var z = translateCore(normalize(String(message)), 0);
        if (z !== null) message = z;
      }
      return arguments.length > 1 ? orig.call(window, message, arguments[1]) : orig.call(window, message);
    };
  }

  /* ---- start ---- */

  function buildDictionaries() {
    /* The data block is below this runtime in the file: read it now. */
    DATA = window.AIRPLAY_I18N_DATA || {};
    RULES = window.AIRPLAY_I18N_RULES || {};
    BLOCKS = window.AIRPLAY_I18N_BLOCKS || {};
    addDict(DATA.common);
    addDict(DATA[PAGE]);
    (EXTRA[PAGE] || []).forEach(function (p) { addDict(DATA[p]); });
    addRules(RULES.common);
    addRules(RULES[PAGE]);
    (EXTRA[PAGE] || []).forEach(function (p) { addRules(RULES[p]); });
  }

  function init() {
    buildDictionaries();
    try { document.documentElement.lang = LANG === 'zh' ? 'zh-CN' : 'en'; } catch (e) {}
    addSwitch();
    if (LANG === 'zh') translateDocument();
    wrapDialog('alert');
    wrapDialog('confirm');
    wrapDialog('prompt');
  }

  window.AIRPLAY_I18N = {
    lang: LANG,
    t: TR,
    setLang: function (lang) { saveLang(lang); location.reload(); }
  };
  window.TR = TR;
  window.APS_I18N_T = TR;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

/* ---- data ---- */

window.AIRPLAY_I18N_DATA = {
/* @@DATA-BEGIN@@ */
  common: {
    "(FAULT pin low)": "（FAULT 引脚为低）",
    "(build)": "（编译值）",
    "(corrected)": "（已修正）",
    "(idle)": "（空闲）",
    "Active HIGH": "高电平有效",
    "Active LOW": "低电平有效",
    "AirPlay Surround": "AirPlay 环绕",
    "Applied and saved on the speaker.": "已在音箱上应用并保存。",
    "Apply": "应用",
    "Apply & Save": "应用并保存",
    "Audio EQ": "音频 EQ",
    "Back": "返回",
    "Browse web radio stations": "浏览网络电台",
    "Buffering…": "缓冲中…",
    "Calibrate keeps its timing to the fronts": "校准会保持其与前置的时序",
    "Calibration & Room EQ": "校准与房间 EQ",
    "Centre": "中置",
    "Close": "关闭",
    "Close ✕": "关闭 ✕",
    "Colours": "配色",
    "Connected": "已连接",
    "Crossover": "分频",
    "DC": "直流",
    "Default": "默认",
    "Delay": "延迟",
    "Delete": "删除",
    "EQ off": "EQ 关",
    "EQ on": "EQ 开",
    "Enter": "进入",
    "Error": "错误",
    "Firmware": "固件",
    "Front L / R": "前置左 / 右",
    "Front Left": "前置左",
    "Front Right": "前置右",
    "Front speakers": "前置音箱",
    "Full range": "全频",
    "Gain (dB)": "增益 (dB)",
    "Graphs, sweep": "图表、扫频",
    "Left": "左",
    "Level": "电平",
    "Loading...": "加载中...",
    "Loading…": "加载中…",
    "Mic": "麦克风",
    "Microphone": "麦克风",
    "Microphone not tested": "麦克风未测试",
    "Mono": "单声道",
    "Mono mix": "单声道混音",
    "Next": "下一首",
    "No speaker": "无音箱",
    "No speaker connected.": "未连接音箱。",
    "None": "无",
    "Not applied:": "未应用：",
    "Not saved": "未保存",
    "Now playing": "正在播放",
    "Off": "关",
    "Open": "打开",
    "PVDD over": "PVDD 过压",
    "PVDD under": "PVDD 欠压",
    "Page": "页面",
    "Pause": "暂停",
    "Pin Definitions": "引脚定义",
    "Pins in use": "使用中的引脚",
    "Play": "播放",
    "Polarity": "极性",
    "Polarity:": "极性：",
    "Previous": "上一首",
    "Radio": "电台",
    "Reserved pins": "保留引脚",
    "Restart Device": "重启设备",
    "Restart the device?": "重启设备？",
    "Right": "右",
    "Save": "保存",
    "Sending…": "正在发送…",
    "Set amplifier": "设置功放",
    "Set up with REW": "用 REW 设置",
    "Settings": "设置",
    "Speaker": "音箱",
    "Speakers": "音箱",
    "Starting": "启动中",
    "Starting…": "正在启动…",
    "Stereo": "立体声",
    "Stop": "停止",
    "Stopping…": "正在停止…",
    "Streamer": "串流主机",
    "Subwoofer": "低音炮",
    "Surround L / R": "环绕左 / 右",
    "Surround Left": "环绕左",
    "Surround Right": "环绕右",
    "Surround Speakers": "环绕音箱",
    "System Logs": "系统日志",
    "Top L / R": "顶置左 / 右",
    "Top Left": "顶置左",
    "Top Right": "顶置右",
    "Try again": "重试",
    "Tweeter": "高音单元",
    "Type": "类型",
    "USB Drive": "USB 存储",
    "Violet": "紫色",
    "Volume": "音量",
    "Warm": "暖色",
    "WiFi Speedtest": "Wi-Fi 测速",
    "Woofer": "低音单元",
    "aligned": "已对齐",
    "and": "和",
    "both outputs": "两个输出",
    "brownout": "电压跌落",
    "calibrated": "已校准",
    "clock": "时钟",
    "crossover": "分频",
    "deepsleep": "深度睡眠",
    "each,": "每个，",
    "external": "外部复位",
    "fair": "一般",
    "fault": "故障",
    "full range": "全频段",
    "good": "良好",
    "graphs, sweep": "图表、扫频",
    "idle": "空闲",
    "int_wdt": "中断看门狗",
    "measurements kept in this browser only": "测量仅保存在此浏览器",
    "measurements kept on the Streamer": "测量保存在串流主机上",
    "microphone at position 1, the seat": "麦克风位于位置 1（座位处）",
    "microphone not tested": "麦克风未测试",
    "no faults": "无故障",
    "other_wdt": "看门狗",
    "over-current": "过流",
    "over-temperature": "过温",
    "panic": "异常重启",
    "playing": "播放中",
    "poweron": "上电",
    "sdio": "SDIO",
    "see the log": "见日志",
    "sleep": "休眠",
    "software": "软件重启",
    "standby": "待机",
    "strong": "强",
    "task_wdt": "任务看门狗",
    "temperature warning": "温度警告",
    "today": "今天",
    "unknown": "未知",
    "weak": "弱",
    "with the high-pass": "使用高通",
    "yesterday": "昨天",
    "· EQ off": "· EQ 关",
  },
  index: {
    "(1 uF + 47k, bias 100k/100k). AirPlay stops for a few seconds during the test (like the WiFi scan) and restarts by itself. Default:": "（1 uF + 47k，偏置 100k/100k）。测试期间 AirPlay 会暂停几秒（与 Wi-Fi 扫描一样）并自动恢复。默认：",
    "100 % is the loudest clean output PVDD allows. A new level changes this speaker's loudness like turning a pot: run Calibrate on the Streamer again afterwards. The Streamer's test signals scale with it too.": "100 % 是 PVDD 允许的最响无失真输出。新的电平会像转动电位器一样改变此音箱的响度：之后请在串流主机上重新运行校准。串流主机的测试信号也会随之缩放。",
    "1SPW (lower idle power)": "1SPW（空闲功耗更低）",
    "? The speaker restarts.": "？音箱将重启。",
    "Add this surround system as one speaker in Apple Home, with artwork and playback controls.": "在 Apple 家庭中把此环绕系统作为一个音箱添加，支持封面和播放控制。",
    "Address by name": "按名称访问",
    "Advanced": "高级",
    "AirPlay Device Name": "AirPlay 设备名称",
    "AirPlay Formats": "AirPlay 格式",
    "All (up to 5.1.2)": "全部（最高 5.1.2）",
    "Amplifier": "功放",
    "Amplifier fault:": "功放故障：",
    "Apple Home": "Apple 家庭",
    "Are the outputs wired in parallel on this board? The speaker restarts in PBTL.": "本板输出是否已并联接线？音箱将重启为 PBTL 模式。",
    "Audible (switch the amplifier on during the test)": "可听（测试时打开功放）",
    "BD (default)": "BD（默认）",
    "BTL: two channels (woofer + tweeter)": "BTL：两通道（低音单元 + 高音单元）",
    "Back to BTL (two channels)? The speaker restarts.": "返回 BTL（两通道）？音箱将重启。",
    "Back to default": "已恢复默认",
    "Build value": "构建值",
    "Changing this setting disconnects the current AirPlay session.": "更改此设置会断开当前 AirPlay 会话。",
    "Chirp level": "扫频电平",
    "Chirp level (dBFS peak, -40 to -12)": "Chirp 电平（dBFS 峰值，-40 至 -12）",
    "Chirp level -40 to -12 dBFS": "Chirp 电平 -40 至 -12 dBFS",
    "Choose File": "选择文件",
    "Clear faults": "清除故障",
    "Clears HomeKit pairing and restarts the Streamer. Wi-Fi, speaker assignments and audio settings are kept.": "清除 HomeKit 配对并重启串流主机。Wi-Fi、音箱分配和音频设置会保留。",
    "Command sent.": "命令已发送。",
    "Configuration & Diagnostics": "配置与诊断",
    "Connect to WiFi": "连接 Wi-Fi",
    "Delay of the hardware after the ESP (DAC, DSP). The ESP plays this much earlier so multiroom stays in sync. Typical: PCM5102A 0.45 ms; DSP with FIR = half the filter length.": "ESP 之后硬件的延迟（DAC、DSP）。ESP 会提前这么多播放，以保持多房间同步。典型值：PCM5102A 0.45 ms；带 FIR 的 DSP 为滤波器长度的一半。",
    "Device Name": "设备名称",
    "Device Settings": "设备设置",
    "Enter a name": "请输入名称",
    "Enter a number": "请输入数字",
    "Enter network name": "请输入网络名称",
    "Enter or select network": "输入或选择网络",
    "Enter password": "请输入密码",
    "Faults": "故障",
    "Faults cleared": "故障已清除",
    "Filters and preamp for each output, loudness and this speaker's channel.": "各输出的滤波器与前级、响度以及此音箱的声道。",
    "Firmware Update": "固件更新",
    "Firmware and web interface updated. Rebooting...": "固件和 Web 界面已更新。正在重启...",
    "Free Memory": "可用内存",
    "GPIO assignments of this speaker's firmware: I2S, amplifier enable, LED, latency loopback and the pins to avoid.": "此音箱固件的 GPIO 分配：I2S、功放使能、LED、延迟回环以及需避开的引脚。",
    "HomeKit reset complete. The Streamer is restarting. Remove the old speaker from Apple Home, then add it again.": "HomeKit 重置完成。串流主机正在重启。请从 Apple 家庭中移除旧音箱，然后重新添加。",
    "HomeKit reset failed.": "HomeKit 重置失败。",
    "I2C address": "I2C 地址",
    "I2S DAC + amplifier": "I2S DAC + 功放",
    "I2S DAC + amplifier (TPA, MAX98357A…)": "I2S DAC + 功放（TPA、MAX98357A…）",
    "IP Address": "IP 地址",
    "Install the C6 firmware this Streamer carries on its Wi-Fi chip now? The Streamer restarts after it, in about 15 s.": "现在把此串流主机携带的 C6 固件安装到其 Wi-Fi 芯片上？安装后串流主机将重启，约需 15 秒。",
    "Last reset": "上次复位",
    "Latency (ms)": "延迟（ms）",
    "Level set. Run Calibrate on the Streamer again.": "电平已设置。请在串流主机上重新运行校准。",
    "Live ESP log output via WebSocket": "通过 WebSocket 实时输出 ESP 日志",
    "Louder by": "响度提高",
    "MAC Address": "MAC 地址",
    "Maximum AirPlay surround format": "最大 AirPlay 环绕格式",
    "Measure (wired loopback)": "测量（有线回环）",
    "Measure latency and throughput to this device": "测量到本设备的延迟与吞吐量",
    "Measured": "实测",
    "Measurement failed:": "测量失败：",
    "Measuring... AirPlay is paused for a few seconds": "正在测量... AirPlay 会暂停几秒",
    "Modulation": "调制方式",
    "Name": "名称",
    "Network Name (SSID)": "网络名称（SSID）",
    "No file selected": "未选择文件",
    "No networks found": "未找到网络",
    "Not connected - Configure WiFi below": "未连接 - 请在下方配置 Wi-Fi",
    "Not found": "未找到",
    "Open Audio EQ": "打开音频 EQ",
    "Open Firmware": "打开固件",
    "Open Log Viewer": "打开日志查看器",
    "Open Pin Definitions": "打开引脚定义",
    "Open Speakers": "打开音箱",
    "Open Speedtest": "打开测速",
    "Opens this page by name instead of the IP address (Mac, iPhone, Windows, Linux; on some Android phones only the IP works). A new name takes effect after a restart.": "通过该名称（而非 IP 地址）打开本页（Mac、iPhone、Windows、Linux；部分 Android 手机只能使用 IP 地址）。新名称重启后生效。",
    "Output Latency": "输出延迟",
    "Outputs": "输出",
    "PBTL: one channel, outputs in parallel (subwoofer)": "PBTL：单通道，输出并联（低音炮）",
    "PVDD from the build": "PVDD 采用编译值",
    "PVDD of this board (V)": "本板 PVDD（V）",
    "PVDD saved": "PVDD 已保存",
    "Password": "密码",
    "Play/Pause": "播放/暂停",
    "Playback": "播放",
    "Reset HomeKit": "重置 HomeKit",
    "Reset HomeKit pairing? Playback on all surround speakers will stop and the Streamer will restart. Wi-Fi, speaker assignments and audio settings will be kept.": "重置 HomeKit 配对？所有环绕音箱的播放都将停止，串流主机将重启。Wi-Fi、音箱分配和音频设置会保留。",
    "Resetting HomeKit...": "正在重置 HomeKit...",
    "Role, level and delay of each speaker that follows this Streamer.": "跟随此串流主机的每个音箱的角色、电平与延迟。",
    "Save Name": "保存名称",
    "Save PVDD": "保存 PVDD",
    "Saved and applied": "已保存并应用",
    "Saved! Restart to apply.": "已保存！重启后生效。",
    "Saved! Restarting...": "已保存！正在重启...",
    "Saved.": "已保存。",
    "Saved. The speaker restarts…": "已保存。音箱将重启…",
    "Saving…": "保存中…",
    "Scan Networks": "扫描网络",
    "Scan failed": "扫描失败",
    "Scanning...": "扫描中...",
    "Sending...": "发送中...",
    "Since boot:": "自启动以来：",
    "Speaker Name": "音箱名称",
    "Speaker impedance (Ω), for the power shown": "音箱阻抗（Ω），用于功率显示",
    "Start AirPlay to use these buttons.": "开始 AirPlay 后才能使用这些按钮。",
    "State": "状态",
    "Surround Speaker": "环绕音箱",
    "Surround Streamer": "环绕串流主机",
    "System": "系统",
    "TAS5805M did not answer after 3 attempts. If this speaker has a DAC + amplifier, choose it here.": "TAS5805M 尝试 3 次后仍无响应。如果此音箱使用 DAC + 功放，请在此选择。",
    "The Streamer and its speakers update together on the home page, in the Firmware panel. A single speaker can also be updated on its own page.": "串流主机与其音箱在首页的固件面板中一起更新。单个音箱也可以在其自己的页面上更新。",
    "The amplifier of this speaker. With a TAS5805M its level works like the level pot of an amplifier: set once, the phone's volume works below it.": "此音箱的功放。使用 TAS5805M 时，其电平如同功放上的音量电位器：设置一次后，手机音量在其下方调节。",
    "The firmware .bin includes the web interface. Both update together.": "固件 .bin 包含 Web 界面，两者一起更新。",
    "This speaker follows the Surround Streamer; it is not an AirPlay receiver of its own. Its role, level and delay are set on the Streamer's Speakers page, its EQ here.": "此音箱跟随环绕串流主机，本身不是 AirPlay 接收器。其角色、电平和延迟在串流主机的“音箱”页面设置，EQ 在此设置。",
    "Trying again…": "正在重试…",
    "Trying the TAS5805M again…": "正在重试 TAS5805M…",
    "Up to 5.1": "最高 5.1",
    "Update": "更新",
    "Update not confirmed. Reload the page and check the firmware version.": "更新未确认。请刷新页面并检查固件版本。",
    "Upload Firmware": "上传固件",
    "Uploading...": "上传中...",
    "Uptime": "运行时间",
    "Use": "使用",
    "Volume +": "音量 +",
    "Volume −": "音量 −",
    "W into": "W 接入",
    "Wi-Fi chip (ESP32-C6)": "Wi-Fi 芯片（ESP32-C6）",
    "WiFi Channel": "WiFi 信道",
    "WiFi Network": "WiFi 网络",
    "Wire from DAC/DSP line output to GPIO": "从 DAC/DSP 线路输出接到 GPIO",
    "bursts)": "次脉冲）",
    "checking…": "检查中…",
    "ms (spread": "ms（离散",
    "no answer from the C6": "C6 无响应",
    "on this speaker? It restarts.": "在此音箱上？音箱将重启。",
    "· up to date": "· 已是最新",
  },
  speakers: {
    "(paused)": "（暂停）",
    "180° when the bass around the crossover sounds thin: the subwoofer stands farther away than the fronts, or its amplifier is late. Keep the one that sounds fuller from your seat.": "分频点附近的低音听起来单薄时使用 180°：低音炮比前置音箱摆得更远，或其功放延迟。请保留从你的座位听起来更饱满的那个。",
    "180° when the subwoofer and the fronts cancel around the crossover. Remove a low-pass from the subwoofer's own EQ when you use it, or the bass is cut twice.": "低音炮与前置音箱在分频点附近相互抵消时使用 180°。使用时请移除低音炮自身 EQ 中的低通，否则低音会被衰减两次。",
    "5.1/5.1.2 mix their LFE channel 10 dB low and a receiver adds the 10 dB back; +10 dB is the standard, stereo is never boosted. A limiter keeps boosted peaks from clipping at high volume. Set the subwoofer's level with music so it matches the other speakers. The": "5.1/5.1.2 在混音时把 LFE 声道压低 10 dB，接收机再加回这 10 dB；+10 dB 是标准做法，立体声从不提升。限幅器可避免提升后的峰值在大音量下削波。播放音乐时设置低音炮电平，使其与其他音箱一致。",
    "AirPlay Streamer": "AirPlay 串流主机",
    "AirPlay artwork": "AirPlay 封面",
    "All up to date": "全部为最新",
    "Amplifier problem: the speaker is silent": "功放故障：音箱无声",
    "Amplifier: temperature warning": "功放：温度警告",
    "An Apple device is connected and paused.": "已连接一台 Apple 设备并处于暂停状态。",
    "An Apple device plays to the speakers. The buttons below go to it.": "Apple 设备正在向音箱播放。下方按钮用于控制它。",
    "Another build than": "编译版本不同于",
    "Another speaker has the same role.": "另一台音箱使用了相同角色。",
    "Audio sources": "音频源",
    "Bass": "低音",
    "Browse music on the USB drive": "浏览 USB 存储中的音乐",
    "Browse music on the network": "浏览网络中的音乐",
    "Buffer": "缓冲",
    "Buffered": "已缓冲",
    "Centre (C)": "中置（C）",
    "Choose .bin": "选择 .bin",
    "Choose an audio source below, or select the Streamer from an Apple device.": "在下方选择音源，或从 Apple 设备中选择串流主机。",
    "Crossover (stereo)": "分频 (立体声)",
    "Crossover Off: the front speakers play full range.": "分频关闭：前置音箱以全频段播放。",
    "Crossover:": "分频：",
    "Current source": "当前音源",
    "Delay (ms)": "延迟（ms）",
    "Delay:": "延迟：",
    "Device details": "设备详情",
    "EQ saved on": "EQ 已保存：",
    "Enter numbers": "请输入数字",
    "Front Left (L)": "前置左 (L)",
    "Front Right (R)": "前置右 (R)",
    "Front speakers (stereo)": "前置音箱 (立体声)",
    "Full range (5.1/5.1.2)": "全频段 (5.1/5.1.2)",
    "High-pass": "高通",
    "High-pass at crossover": "分频点高通",
    "How the subwoofer and the front speakers share the bass. Save applies it at once, also while music plays.": "低音炮与前置音箱如何分担低音。保存会立即生效，播放音乐时也一样。",
    "Hz (24 dB/octave). Pick about 1.5 times the lowest frequency your fronts play well.": "Hz（24 dB/octave）。请取前置音箱能良好重放的最低频率的约 1.5 倍。",
    "Hz high-pass and add up flat with the subwoofer. They play full range again while the subwoofer is offline, and with 5.1/5.1.2.": "Hz 高通，并与低音炮平直叠加。低音炮离线时以及使用 5.1/5.1.2 时，它们会恢复全频播放。",
    "Idle": "空闲",
    "Installing on": "正在安装到",
    "Installing the firmware from the Streamer failed three times: update this speaker on its own page.": "从串流主机安装固件已失败三次：请在此音箱自己的页面上更新。",
    "LFE direct, no crossover": "LFE 直通，无分频",
    "LFE gain (5.1/5.1.2)": "LFE 增益 (5.1/5.1.2)",
    "LFE gain:": "LFE 增益：",
    "Level (dB)": "电平（dB）",
    "Level:": "电平：",
    "Low-pass": "低通",
    "Mono mix:": "单声道混音：",
    "No crossover": "无分频",
    "No speaker connected": "未连接音箱",
    "No speaker firmware stored": "未存储音箱固件",
    "No status yet": "暂无状态",
    "Not a firmware of this project.": "不是本项目的固件。",
    "Nothing plays": "未在播放",
    "Off: the subwoofer plays the whole mix. For a subwoofer whose own amplifier has a low-pass.": "关闭：低音炮播放完整混音。适用于自身功放带低通的低音炮。",
    "Play or pause": "播放或暂停",
    "Playback error": "播放错误",
    "Playing": "播放中",
    "Plays": "播放",
    "Plays the mix": "播放混音",
    "Plays the mono mix": "播放单声道混音",
    "Realtime": "实时",
    "Role": "角色",
    "Role, level and delay of every speaker.": "每台音箱的角色、电平与延迟。",
    "Room": "房间",
    "Saved": "已保存",
    "Saving this ends the subwoofer's alignment from Room EQ: align it again there afterwards.": "保存此项会结束房间 EQ 对低音炮的对齐：之后请在那里重新对齐。",
    "Saving...": "正在保存...",
    "Silent": "无声",
    "Silent in stereo": "立体声下静音",
    "Silent: no": "无声：无",
    "Speakers find the Streamer by themselves on the same Wi-Fi.": "音箱在同一 Wi-Fi 下会自动找到串流主机。",
    "Stored": "已存储",
    "Streamer firmware: choose it in the Streamer row": "串流主机固件：请在串流主机一行中选择",
    "Streamer fw": "串流主机固件",
    "Streamer restarting…": "串流主机重启中…",
    "Streamer update failed": "串流主机更新失败",
    "Streamer update failed:": "串流主机更新失败：",
    "Subwoofer (LFE)": "低音炮 (LFE)",
    "Subwoofer bass": "低音炮低音",
    "Surround": "环绕",
    "Surround Left (Ls)": "环绕左 (Ls)",
    "Surround Right (Rs)": "环绕右 (Rs)",
    "Sync": "同步",
    "The EQ of": "以下音箱的 EQ",
    "The Streamer has not come back in 2 minutes: reload the page.": "串流主机 2 分钟内未恢复：请重新加载页面。",
    "The Streamer installed": "串流主机已安装",
    "The Streamer keeps this firmware, and every speaker with another build installs it by itself, one at a time; a playing speaker stops for its update and plays again from the next track, skip or seek. A single speaker can also be updated on its own page (Page on its tile).": "串流主机保留此固件，而编译版本不同的音箱会自行逐个安装；正在播放的音箱会因更新而中断，并在下一首曲目、跳过或拖动进度后重新开始播放。单只音箱也可以在其自身页面更新（点击其卡片上的 Page）。",
    "The command did not reach the Streamer": "命令未送达串流主机",
    "The firmware update stopped at another speaker that did not come back with it (see Speaker firmware below).": "固件更新在另一只未能随新固件恢复的音箱处停止（见下方音箱固件）。",
    "The front speakers get a matching": "前置音箱会得到匹配的",
    "The front speakers keep their bass and the subwoofer adds to it.": "前置音箱保留自身低音，低音炮在此基础上叠加。",
    "The subwoofer is aligned with the fronts in Room EQ. A new crossover or front speakers setting ends that.": "低音炮已在房间 EQ 中与前置音箱对齐。新的分频或前置音箱设置会终止该对齐。",
    "This firmware is too old to update from the Streamer: install the new one once on its own page.": "此固件太旧，无法从串流主机更新：请在其自身页面安装一次新固件。",
    "This is the": "这是",
    "This speaker was built without multichannel support: it ignores the role and plays the stereo mix.": "此音箱在构建时未启用多声道支持：它会忽略角色并播放立体声混音。",
    "Top Left (Ltm)": "顶置左 (Ltm)",
    "Top Right (Rtm)": "顶置右 (Rtm)",
    "Top view": "俯视图",
    "USB Audio": "USB 音频",
    "USB sound card": "USB 声卡",
    "USB sound card enabled": "USB 声卡已启用",
    "Unassigned": "未分配",
    "Update Streamer": "更新串流主机",
    "Update speakers": "更新音箱",
    "Update stopped": "更新已停止",
    "Updating": "正在更新",
    "Updating stopped:": "更新已停止：",
    "Upload failed": "上传失败",
    "Upload failed (HTTP": "上传失败 (HTTP",
    "Uploading": "正在上传",
    "Uploading the Streamer firmware": "正在上传串流主机固件",
    "Uploading the speaker firmware": "正在上传音箱固件",
    "Use the Streamer as a USB sound card": "把串流主机用作 USB 声卡",
    "Volume down": "音量减",
    "Volume up": "音量加",
    "Waits for a skip": "等待切歌",
    "With films the LFE channel plays direct, with no crossover. +10 dB is the standard.": "播放影片时，LFE 声道直接播放，不经过分频。+10 dB 是标准值。",
    "With stereo the subwoofer plays the mix of L and R below": "立体声下低音炮播放 L 与 R 的混合信号，低于",
    "You": "你",
    "Your seat": "你的座位",
    "and restarts; this page reloads when it is back.": "并重启；恢复后本页会重新加载。",
    "changed after the last calibration: Calibrate again (Open, Levels and delays).": "在最近一次校准后发生了变化：请重新校准（打开、电平与延迟）。",
    "channel in this stream": "声道不在当前流中",
    "did not come back with this firmware, so no other speaker gets it. Check that speaker, then upload the firmware again to continue.": "未能随此固件恢复，因此其他音箱都不会安装它。请检查该音箱，然后重新上传固件以继续。",
    "fit)": "空间)",
    "from REW)": "个来自 REW)",
    "is set on each speaker's own page. A speaker shows up here by itself once it is on the same Wi-Fi as the Streamer.": "在每只音箱各自的页面上设置。音箱与串流主机连上同一个 Wi-Fi 后，就会自动出现在这里。",
    "lower the louder speakers, 0 dB is the loudest.": "调低较响的音箱，0 dB 为最响。",
    "measuring now": "正在测量",
    "mono mix": "单声道混音",
    "ms ahead.": "ms 的提前量。",
    "no calibration recorded": "没有校准记录",
    "no sender time": "无发送端时间",
    "not on": "未运行",
    "of 8 positions": "（共 8 个位置）",
    "on High-pass at crossover (the default) the front pair gets the matching high-pass, so the bass below it comes from the subwoofer alone and the two add up flat; Full range keeps the fronts' bass. 5.1/5.1.2 play every channel full range and the LFE direct.": "设为分频点高通（默认）时，前置一对会得到与之匹配的高通，因此分频点以下的低音只由低音炮发出，两者叠加后曲线平直；全频段则保留前置音箱的低音。5.1/5.1.2 下每个声道都以全频段播放，LFE 直通。",
    "play later; 1 m of extra distance to the listener is about 2.9 ms, so delay the closer speakers.": "让声音晚一点播放；离听者每多 1 m 的距离约相当于 2.9 ms，因此要给较近的音箱加延迟。",
    "speaker firmware: choose it in the Speakers row": "音箱固件：请在音箱一行中选择",
    "the Streamer holds": "串流主机所持有的版本",
    "the other speakers": "其他音箱的版本",
    "waiting for timing": "等待时间同步",
    "with a stereo source the subwoofer plays the mix below it (24 dB/octave), and with": "使用立体声源时，低音炮播放其分频点以下的混音（24 dB/octave），并且当",
    "· crossover off": "· 分频关闭",
    "· every speaker already runs it.": "· 所有音箱都已运行此版本。",
    "· no subwoofer": "· 无低音炮",
    "· set on the subwoofer": "· 在低音炮上设置",
    "· the Streamer restarts, the music stops for a moment.": "· 串流主机将重启，音乐将短暂中断。",
    "· the speakers install it one by one.": "· 音箱会逐个安装。",
    "· this Streamer already runs it.": "· 此串流主机已在运行此版本。",
    "· update by hand": "· 手动更新",
    "· update failed": "· 更新失败",
    "· update stopped": "· 更新已停止",
    "· updating…": "· 更新中…",
    "· will update": "· 将更新",
    "⚙︎ Settings": "⚙︎ 设置",
  },
  roomeq: {
    "& Room EQ": "与房间 EQ",
    "(Levels and delays, at the top) afterwards, so it matches the others again.": "（顶部的电平与延迟），让它重新与其他音箱匹配。",
    "(REW's individual max boost) is raised to the line, and a deeper one is left as it is, as a deep dip from a reflection does not fill in with more power (each dip on its own: two side by side are two where the curve rises at least the flatness target between them). All filters together raise no frequency by more than": "（REW 的单个最大提升）的凹陷会被提升到目标线，更深的凹陷保持原样，因为反射造成的深凹陷不会因增加功率而填平（每个凹陷单独处理：两个相邻凹陷只有在它们之间曲线至少上升平直度目标时才算两个）。所有滤波器合计不会使任何频率提升超过",
    "(REW's overall max boost): with a high limit each (say +12 dB) and a low one in all (say +3 dB), dips up to 12 dB deep are raised, but by 3 dB at most. 0 dB each: cuts only. A narrow dip is never raised, and neither are the two ends where the speaker itself rolls off (below its lowest note, above its crossover): the line reaches over them, the correction works from where the curve first meets the line to where it last does. How narrow a filter may be is set as in REW:": "（REW 的总最大提升）：当每个限制较高（例如 +12 dB）、总计限制较低（例如 +3 dB）时，深达 12 dB 的凹陷会被提升，但最多提升 3 dB。每个 0 dB：仅削减。窄凹陷从不提升，音箱自身滚降的两端（低于其最低音、高于其分频）也不提升：目标线跨越它们，纠正从曲线首次与目标线相交处工作到最后一次相交处。滤波器最窄可以多窄按 REW 设置：",
    "(a bi-amp crossover stays)": "（双功放分频保持不变）",
    "(averaged) each give almost 3 dB less noise per doubling, a longer sweep better than more of them. It sweeps from half the start to twice the end frequency.": "（取平均）每翻倍一次都能让噪声降低近 3 dB，加长扫频比增加重复次数更有效。扫频从起始频率的一半到结束频率的两倍。",
    "(both through one band-pass) the subwoofer comes": "（两者均经过一个带通），低音炮",
    "(crossover": "（分频",
    "(estimated from": "(估计自",
    "(filters and level together).": "（滤波器与电平合计）。",
    "(its knob, or Amplifier → Level on its own page) and measure again.": "（其旋钮，或它自己页面上的功放 → 电平），然后重新测量。",
    "(its tile on the Speakers page)": "（音箱页面上的卡片）",
    "(off by default) add a shelf at that end of the range, as REW does, only where the curve stays above or below the line for at least half an octave there; the number beside each is the largest shelf gain either way (a boost still within the max boost limits).": "（默认关闭）会在该频段端点添加搁架，与 REW 一样，仅当曲线在该处至少半个八度保持在线之上或之下时；旁边的数字是任一方向的最大搁架增益（提升仍受最大提升限制）。",
    "(on average": "（平均",
    "(smoothing, window, vertical range) apply to every graph on the page and stay in this browser. The measurements are kept on the Streamer when it has room for them (an ESP32-P4, or an S3 with 16 MB of flash), so every browser shows them; otherwise in this browser only. A Streamer keeps a card for each speaker (96 KB each, 8 of them): when a card is full its oldest measurements go first, those not ticked before the rest. Changes between two measurements (ticks, Target and filters, locks) stay in this browser until the next measurement or": "（平滑、窗口、垂直范围）适用于页面上的所有图表，并保存在此浏览器中。串流主机有足够空间时会保存测量（ESP32-P4，或带 16 MB flash 的 S3），因此所有浏览器都能看到；否则仅保存在此浏览器。串流主机会为每个音箱保留一张卡片（每张 96 KB，共 8 张）：卡片满时最早的测量先被删除，未勾选的先于其他。两次测量之间的更改（勾选、目标和滤波器、锁定）会保留在此浏览器中，直到下一次测量或",
    "(stays)": "（不变）",
    "(their average, each with its Delay now), in": "（它们的平均值，各自已计入当前延迟），",
    "(within": "（相差",
    "0 dB · cuts only": "0 dB · 仅衰减",
    "1/1 octave": "1/1 倍频程",
    "1/12 octave": "1/12 倍频程",
    "1/2 octave": "1/2 倍频程",
    "1/24 octave": "1/24 倍频程",
    "1/3 octave": "1/3 倍频程",
    "1/48 octave": "1/48 倍频程",
    "1/6 octave": "1/6 倍频程",
    "? It replaces the EQ bands and levels of its outputs (their high- and low-pass bands stay).": "？它会替换其各输出的 EQ 频段和电平（它们的高通和低通频段保留）。",
    "? The EQ bands, levels and crossover stay.": "？EQ 频段、电平和分频保持不变。",
    "A delay set by hand ends the subwoofer's alignment to the fronts: Calibrate then sets its delay by distance. Continue?": "手动设置延迟会终止低音炮与前置音箱的对齐：之后校准会按其距离设置延迟。是否继续？",
    "A speaker left or changed its role: measure again.": "有音箱离线或更换了角色：请重新测量。",
    "A speaker left: measure again.": "有音箱已离线：请重新测量。",
    "A speaker’s role or filters changed. Measure for alignment again.": "音箱的角色或滤波器已更改。请重新测量对齐。",
    "A subwoofer is always swept from 15 to 300 Hz. Each speaker's level is set on its card.": "低音炮始终从 15 到 300 Hz 扫频。每台音箱的电平在其卡片上设置。",
    "Above the dashed line everything is cut down to it; below it a dip no deeper than the limit each is raised to the line (all filters together by no more than the limit in all), a deeper one is left as it is, and nothing is raised at the ends where the speaker itself rolls off. Move the line with ▲ ▼, type its level, or drag it on the graph.": "虚线以上全部削减到虚线；虚线以下，深度不超过各限制的凹陷会被提升到目标线（所有滤波器合计不超过“总计”限制），更深的凹陷保持原样，音箱自身滚降的两端不提升。用 ▲ ▼ 移动目标线、输入其电平，或在图表上拖动。",
    "After": "之后",
    "Agrees with the previous measurement within 0.5 ms.": "与上次测量在 0.5 ms 内一致。",
    "Agrees with the saved alignment within 0.5 ms.": "与已保存的对齐一致，误差在 0.5 ms 内。",
    "Alignment": "对齐",
    "Alignment of the drivers": "单元对齐",
    "All of them play": "它们全部播放",
    "All three": "全部三项",
    "Allow high shelf": "允许高搁架",
    "Allow low shelf": "允许低搁架",
    "Allow narrow filters below 200 Hz": "允许 200 Hz 以下窄滤波器",
    "Analysing the recording…": "正在分析录音…",
    "Applied (not saved: a restart brings back the saved EQ).": "已应用（未保存：重启后会恢复已保存的 EQ）。",
    "Applied and saved. Measure both together to see the sum.": "已应用并保存。一起测量两个单元即可看到合成。",
    "Applied · not saved": "已应用 · 未保存",
    "Applied. From now on Calibrate keeps the subwoofer aligned with the fronts.": "已应用。此后校准会让低音炮保持与前置音箱对齐。",
    "Apply level": "应用电平",
    "Apply level:": "应用电平：",
    "Apply timing": "应用时序",
    "Apply to speakers": "应用到音箱",
    "Around": "约",
    "Auto": "自动",
    "Bass limited": "低音受限",
    "Before and after: the dotted curve is the speaker measured with its new EQ": "前后对比：虚线是音箱换上新的 EQ 后测得的曲线",
    "Bi-amp (woofer + tweeter)": "双功放（低音单元 + 高音单元）",
    "Bi-amp: correct": "双功放：校正",
    "Both drivers": "两个单元",
    "Both outputs": "两个输出",
    "Both together": "两个单元一起",
    "Both together after": "应用后两者一起",
    "Calculate": "计算",
    "Calculate to see the filters here.": "计算后在此查看滤波器。",
    "Calculated from": "根据",
    "Calculated · not applied": "已计算 · 未应用",
    "Calibrate": "校准",
    "Calibrate is out of date: an EQ changed after the last calibration.": "校准已过期：上次校准后有 EQ 更改。",
    "Calibrated, flat · to 20 kHz": "已校准，平直 · 至 20 kHz",
    "Calibration": "校准",
    "Check": "检查",
    "Delay 0.1 ms less": "延迟减少 0.1 ms",
    "Delay 0.1 ms more": "延迟增加 0.1 ms",
    "Delay now": "当前延迟",
    "Delete all": "全部删除",
    "Delete: its measurements, its correction and the Room EQ filters on the speaker.": "删除：它的测量、它的校正以及音箱上的房间 EQ 滤波器。",
    "Deleted.": "已删除。",
    "Deleted. It is not connected: the EQ on the speaker stays.": "已删除。它当前未连接：音箱上的 EQ 保持不变。",
    "Deleted: its measurements, its correction and its Room EQ filters.": "已删除：它的测量、它的校正及其房间 EQ 滤波器。",
    "Direct sound above 500 Hz": "500 Hz 以上的直达声",
    "Direct sound above 500 Hz (FDW)": "500 Hz 以上直达声（FDW）",
    "Direct sound · FDW": "直达声 · FDW",
    "Discard": "放弃",
    "Distance": "距离",
    "Distance is in metres; the delay is worked out from it. The subwoofer's level: Subwoofer and front speakers, below, or by ear with Test.": "距离以米为单位；延迟由距离计算。低音炮的电平：见下方“低音炮与前置音箱”，或用测试凭听感调整。",
    "Do this last: after the EQ and Calibrate.": "请最后做：在 EQ 和校准之后。",
    "Drivers": "单元",
    "EQ changed after the last calibration": "上次校准后 EQ 已变化",
    "EQ for each speaker": "每只音箱的 EQ",
    "EQ from REW": "REW 的 EQ",
    "EQ off ·": "EQ 关 ·",
    "EQ saved": "EQ 已保存",
    "EQ saved on it": "EQ 保存于",
    "ERB smoothing": "ERB 平滑",
    "Each driver": "每个单元",
    "Each driver and both together, as the speaker plays now (its EQ, crossover, polarity and delay on).": "每个单元以及两者一起，按音箱当前的播放状态（其 EQ、分频、极性和延迟均开启）。",
    "Each speaker's EQ from your seat, then levels and delays, then the subwoofer.": "先在座位上为每台音箱做 EQ，再调电平与延迟，最后处理低音炮。",
    "End (Hz)": "结束（Hz）",
    "Every speaker is back as it was.": "所有音箱都已恢复原状。",
    "Every speaker's EQ": "每只音箱的 EQ",
    "Every speaker's EQ on or off, until it restarts: not saved": "所有音箱的 EQ 开或关，直到重启：不保存",
    "Export for REW": "导出供 REW",
    "Filters imported from REW show here, with their curve.": "从 REW 导入的滤波器会在此显示，并附其曲线。",
    "Flatness target": "平坦度目标",
    "For stereo with a subwoofer: the subwoofer's delay and polarity that make it add up in phase with the front speakers around the crossover. It measures the fronts (Front Left, Front Right, a Mono mix) and the subwoofer one after another, as they play now (their EQ, high-pass, low-pass and polarity on), with the microphone at position 1, all on one time base as the drivers of a bi-amp speaker. A sweep plays without the speakers'": "用于带低音炮的立体声：低音炮的延迟和极性，使其在分频附近与前置音箱同相叠加。它依次测量前置（前置左、前置右、单声道混音）和低音炮当前播放状态（其 EQ、高通、低通和极性开启），麦克风位于位置 1，全部基于同一时间基准，就像双功放音箱的单元一样。扫频播放时不使用音箱的",
    "For this speaker only, from its measurements shown on its graph with its EQ off (several positions are averaged). Below about 500 Hz it works on what you hear in the room and cuts its peaks precisely. As in REW, everything above the target line is cut down to it; below it, a dip no deeper than": "仅适用于此音箱，基于其图表上 EQ 关闭时的测量（多个位置取平均）。约 500 Hz 以下它处理房间中所听到的声音，精确削减其峰值。与 REW 一样，目标线以上的部分全部削减到目标线；目标线以下，深度不超过",
    "From": "从",
    "Graphs": "图表",
    "High shelf gain range": "高搁架增益范围",
    "How it works": "工作原理",
    "Its EQ changed after the last calibration: Calibrate again.": "其 EQ 在上次校准后发生更改：请重新校准。",
    "Its EQ is off (Room EQ at the top): turn it on first.": "其 EQ 已关闭（顶部房间 EQ）：请先打开。",
    "Its EQ is off now (Room EQ at the top).": "其 EQ 现已关闭（顶部房间 EQ）。",
    "Its Level is at 0 dB already: turn": "其电平已是 0 dB：请将",
    "Its Level is at −30 dB: turn its own amplifier": "其电平为 −30 dB：请将自身功放",
    "LF cutoff (Hz)": "低频截止 (Hz)",
    "LF cutoff, 0 for none": "低频截止，0 表示无",
    "LF slope": "低频斜率",
    "Last calibration:": "上次校准：",
    "Last calibration: —": "上次校准：—",
    "Last measured": "上次测量",
    "Left output": "左输出",
    "Length": "时长",
    "Level 0.5 dB down": "电平降低 0.5 dB",
    "Level 0.5 dB up": "电平升高 0.5 dB",
    "Level, all speakers": "电平（全部音箱）",
    "Level, all speakers, dBFS RMS": "电平，所有音箱，dBFS RMS",
    "Levels and delays": "电平与延迟",
    "Lined up, the sum loses at most": "对齐后，总和最多损失",
    "Lock": "锁定",
    "Low shelf gain range": "低搁架增益范围",
    "Match range": "匹配范围",
    "Match range from (Hz)": "匹配范围下限 (Hz)",
    "Match range to (Hz)": "匹配范围上限 (Hz)",
    "Measure again; if it stays, measure with the microphone 30–50 cm to the side of the seat, or move the subwoofer.": "请重新测量；若结果不变，请将麦克风移到座位侧面 30–50 cm 处再测，或移动低音炮。",
    "Measure at position, EQ off": "在测量位置，EQ 关",
    "Measure both drivers together first (beside Measure: Both together, or All three).": "请先一起测量两个单元（在“测量”旁：两个单元一起，或全部三项）。",
    "Measure both together": "一起测量两者",
    "Measure each speaker from two to four positions 40–60 cm apart around your seat, with": "围绕你的座位，在相距 40–60 cm 的 2 到 4 个位置分别测量每台音箱，用",
    "Measure for alignment": "对齐测量",
    "Measure for alignment again.": "请重新测量以对齐。",
    "Measure for alignment and together again with the microphone where it was": "请把麦克风放回原处，重新测量对齐并再一起测量",
    "Measure it with REW on a Mac and import its filters in the window: saved, they replace the Room EQ correction, and its measurements here go.": "在 Mac 上用 REW 测量它，并在窗口中导入其滤波器：保存后，它们会替换房间 EQ 校正，此处的测量也会一并清除。",
    "Measure together": "一起测量",
    "Measure with EQ": "带 EQ 测量",
    "Measured": "已测量",
    "Measured both together": "两者一起测量",
    "Measured together": "一起测量",
    "Measured together, but there is no separate measurement on this page to compare with: Measure for alignment first.": "已一起测量，但本页没有可对比的单独测量：请先测量对齐。",
    "Measured.": "已测量。",
    "Measurement level": "测量电平",
    "Measurements are kept in this browser only: this Streamer has no room for them.": "测量仅保存在此浏览器中：此串流主机没有空间存放它们。",
    "Measuring": "正在测量",
    "Measuring the fronts and the subwoofer together…": "正在一起测量前置音箱与低音炮…",
    "Measuring with its EQ at position": "正在以其 EQ 测量位置",
    "Measuring…": "正在测量…",
    "Microphone and room noise": "麦克风与房间噪声",
    "More than 1 dB from what was expected: the microphone may have moved, the room was noisier, or a setting changed since the calculation. Measure again at the same position.": "与预期相差超过 1 dB：麦克风可能移动了，房间噪声更大，或计算后有设置更改。请在同一位置重新测量。",
    "More: target and filters, Export for REW, Delete": "更多：目标与滤波器、为 REW 导出、删除",
    "Move this browser's measurements to the Streamer": "将此浏览器的测量移至串流主机",
    "Moved:": "已迁移：",
    "Moving…": "迁移中…",
    "No filters": "无滤波器",
    "No filters from REW on this speaker.": "此音箱没有来自 REW 的滤波器。",
    "No front speaker (Front Left, Front Right or Mono mix) connected: nothing to align.": "未连接前置音箱（前置左、前置右或单声道混音）：没有可对齐的对象。",
    "No measurement shown": "未显示测量",
    "No microphone": "无麦克风",
    "No smoothing": "不平滑",
    "No subwoofer connected: nothing to align.": "未连接低音炮：无需对齐。",
    "Not calibrated from here yet.": "尚未从此处校准。",
    "Not changed:": "未更改：",
    "Not connected: connect it to calculate.": "未连接：连接后即可计算。",
    "Not every speaker could be moved: this browser keeps its measurements. Try again.": "并非所有音箱都能迁移：此浏览器仍保留其测量。请重试。",
    "Not every speaker could be set back: check the delays on the Speakers page.": "并非所有音箱都能恢复：请在音箱页面检查延迟。",
    "Not kept: this browser's storage is full.": "未保存：此浏览器存储空间已满。",
    "Not measured": "未测量",
    "Not measured together:": "未一起测量：",
    "Not measured.": "未测量。",
    "Not measured. Put the microphone at your seat and press Measure.": "未测量。请把麦克风放在你的座位上，然后按“测量”。",
    "Not measured:": "未测量：",
    "Not tested": "未测试",
    "Nothing changes until you apply. The farthest speaker gets 0 ms, the quietest 0 dB.": "应用前不会有任何更改。最远的音箱取 0 ms，电平最低的取 0 dB。",
    "Nothing is proposed: keep the microphone still at the seat, the room quiet, raise the measurement level if it is low, and measure again.": "未给出建议：请让麦克风在座位上保持不动、保持房间安静，测量电平偏低时提高电平，然后重新测量。",
    "Off (where the curves cross)": "关闭（曲线交叉处）",
    "Overall max boost": "总最大提升",
    "Pink noise at": "粉红噪声为",
    "Pink noise…": "粉红噪声…",
    "Proposal": "建议",
    "Psy smoothing": "Psy 平滑",
    "Put the Streamer at the seat with the microphone at ear height, and keep the room quiet. As in REW: the speaker plays an exponential sweep (one per driver when it is bi-amped, the other output silent) at the speaker's": "把串流主机放在座位上，麦克风置于耳高，并保持房间安静。与 REW 一样：音箱播放指数扫频（双功放时每个单元一次，另一路输出静音），音量取音箱的",
    "REW uses the room (500 ms) at all frequencies; this uses the direct sound above 500 Hz instead": "REW 在所有频率使用房间（500 ms）窗口；此选项在 500 Hz 以上改用直达声",
    "Raise dips by at most": "凹陷最多提升",
    "Raise dips by at most … each": "每个凹陷最多提升 …",
    "Reading the speaker’s EQ…": "正在读取音箱的 EQ…",
    "Removing its Room EQ filters…": "正在移除其房间 EQ 滤波器…",
    "Repetitions": "重复次数",
    "Right output": "右输出",
    "Room EQ": "房间 EQ",
    "Room EQ off": "房间 EQ 关",
    "Room EQ on": "房间 EQ 开",
    "Room EQ on some": "房间 EQ 部分开启",
    "Room EQ on/off": "房间 EQ 开/关",
    "Room EQ · microphone": "房间 EQ · 麦克风",
    "Room curve: HF fall": "房间曲线：高频衰减",
    "Room curve: LF rise": "房间曲线：低频提升",
    "Room · 500 ms": "房间 · 500 ms",
    "Run": "运行",
    "Save on": "保存到",
    "Save this correction on": "将此校正保存到",
    "Set by hand": "手动设置",
    "Settings ·": "设置 ·",
    "Show (tick) at least one measurement of it without its EQ.": "请至少勾选一条它未带 EQ 的测量。",
    "Smoothing (as REW)": "平滑（同 REW）",
    "Start (Hz)": "起始 (Hz)",
    "Stopped:": "已停止：",
    "Subwoofer and front speakers": "低音炮与前置音箱",
    "Sweep": "扫频",
    "Target": "目标",
    "Target and filters": "目标与滤波器",
    "Target both": "两单元目标",
    "Target level": "目标电平",
    "Target line": "目标线",
    "Target line 1 dB down": "目标线降低 1 dB",
    "Target line 1 dB up": "目标线升高 1 dB",
    "Target type": "目标类型",
    "Target:": "目标：",
    "Target: a straight line": "目标：一条直线",
    "Test": "测试",
    "Test mic": "测试麦克风",
    "Test plays pink noise from that speaker at this level, the same as a card's Measurement level; Calibrate's chirps peak where the noise's peaks do. Calibrate after each speaker's EQ: the EQ changes its level.": "测试会从该音箱播放此电平的粉红噪声，与卡片的测量电平相同；校准的扫描声峰值与噪声峰值相同。请在每个音箱 EQ 之后校准：EQ 会改变其电平。",
    "Test tone…": "测试音…",
    "Testing the microphone…": "正在测试麦克风…",
    "Testing…": "正在测试…",
    "The Apple TV is connected to the Streamer. The calibration disconnects it for about a minute; afterwards pick the Streamer again as its audio output. Continue?": "Apple TV 已连接到串流主机。校准会断开它约一分钟；之后请重新选择串流主机作为其音频输出。继续？",
    "The Apple TV is connected to the Streamer. The measurement disconnects it; afterwards pick the Streamer again as its audio output. Continue?": "Apple TV 已连接到串流主机。测量会断开它；之后请重新选择串流主机作为其音频输出。继续？",
    "The Apple TV is connected to the Streamer. The pink noise disconnects it; afterwards pick the Streamer again as its audio output. Continue?": "Apple TV 已连接到串流主机。粉红噪声会断开它；之后请重新选择串流主机作为其音频输出。继续？",
    "The Apple TV is connected to the Streamer. The test tone disconnects it; afterwards pick the Streamer again as its audio output. Continue?": "Apple TV 已连接到串流主机。测试音会断开它；之后请重新选择串流主机作为其音频输出。继续？",
    "The Apple TV was disconnected: pick the Streamer again as its audio output.": "Apple TV 已断开：请重新选择串流主机作为其音频输出。",
    "The EQ of": "以下音箱的 EQ 有变：",
    "The Streamer's microphone": "串流主机的麦克风",
    "The Streamer's microphone · to 16 kHz": "串流主机的麦克风 · 至 16 kHz",
    "The alignment saved before stays as it is, and Calibrate keeps it.": "之前保存的对齐保持不变，校准会保留它。",
    "The board's PDM microphone": "板载 PDM 麦克风",
    "The board's microphone (ES8311)": "板载麦克风（ES8311）",
    "The calculated sum uses each speaker's current Delay, Level and polarity.": "计算的合成使用每台音箱当前的延迟、电平和极性。",
    "The check measured no driver of this correction.": "检查未测到本次校正的任何单元。",
    "The chirp came back inverted: either + and − are swapped, or the speaker is a 2-way design with its tweeter wired so. If voices sound thin from it, try swapping.": "扫频信号返回为反相：可能是 + 与 − 接反，或音箱是两分频设计且高音单元本身如此接线。若人声听起来单薄，可尝试对调接线。",
    "The delay and polarity of the two drivers, measured with the Streamer's microphone as the speaker plays now: the same for REW's filters and Room EQ's. Align after the EQ.": "两个单元的延迟与极性，用串流主机的麦克风按音箱当前播放状态测得：REW 的滤波器与房间 EQ 的也是如此。请在 EQ 之后对齐。",
    "The fronts play without a high-pass at the crossover, so the subwoofer's low-pass alone turns its phase: the proposal also puts it": "前置音箱在分频点没有高通，因此仅靠低音炮的低通就会改变其相位：建议还会让它",
    "The levels are relative to the level played, so speakers, drivers and positions compare directly. The tick boxes under a card's graph choose what it shows, and its correction uses the ones shown. The graph shows what reaches the seat in the 500 ms after the direct sound: the speaker with the room. Measurements with the speaker's EQ on are drawn dashed. The Streamer's own microphone (an INMP441, or a P4 board's own, as it was built) is not calibrated: with it the curves end at 16 kHz.": "电平相对于播放电平，因此音箱、单元和位置可以直接比较。卡片图表下方的复选框选择显示内容，其纠正使用已勾选的项目。图表显示直达声之后 500 ms 内到达座位的声音：音箱加房间。音箱 EQ 开启时的测量以虚线绘制。串流主机自带的麦克风（INMP441，或 P4 板载麦克风，视编译配置而定）未校准：使用它时曲线到 16 kHz 结束。",
    "The loss of": "损失的",
    "The measurement could not be read:": "无法读取该测量：",
    "The microphone, a speaker or the subwoofer moved, or a measurement was noisy: measure again, and apply when two measurements agree within 0.5 ms.": "麦克风、某台音箱或低音炮移动了，或测量有噪声：请重新测量，并在两次测量在 0.5 ms 内一致时应用。",
    "The output delays are limited to 2 ms each. The proposal leaves": "每个输出的延迟上限为 2 ms。该建议仍会留下",
    "The proposal lines them up": "建议将它们对齐",
    "The saved alignment differs:": "已保存的对齐不一致：",
    "The selected": "所选",
    "The sound of the subwoofer or a front does not stand clear of the room noise in this measurement: raise their level (on their cards) and measure again.": "本次测量中低音炮或前置音箱的声音没有明显高于房间噪声：请提高它们的电平（在其卡片上）并重新测量。",
    "The speaker delays in whole samples: the tweeter": "音箱延迟按整采样计：高音单元",
    "The speaker's delay and polarity could not be read:": "无法读取音箱的延迟与极性：",
    "The speakers' settings could not be read:": "无法读取音箱设置：",
    "The speaker’s EQ could not be read:": "无法读取音箱的 EQ：",
    "The subwoofer is": "低音炮",
    "The subwoofer is set to Bi-amp on its EQ page: set it to Mono first.": "低音炮在其 EQ 页面上设为双功放：请先设为单声道。",
    "The sum is": "总和",
    "The woofer's sound arrives": "低音单元的声音",
    "Then turn": "然后将其",
    "These measurements are per driver, but the speaker is not bi-amped now.": "这些测量是按单元进行的，但音箱当前不是双功放。",
    "They already sit as their filters ask": "它们已按滤波器要求就位",
    "They are already in phase": "它们已经同相",
    "They are lined up:": "两者已对齐：",
    "This Streamer is built without the calibration microphone.": "此串流主机在构建时未包含校准麦克风。",
    "This measurement differs from the previous one: the subwoofer": "本次测量与上次不同：低音炮",
    "This measurement differs from the saved alignment: the subwoofer": "本次测量与已保存的对齐不同：低音炮",
    "This speaker": "此音箱",
    "This speaker is bi-amped: measure each driver (beside Measure: Each driver, or All three).": "此音箱为双功放：请分别测量每个单元（在“测量”旁：每个单元，或全部三项）。",
    "To change them, import new ones in the window: they replace these. Room EQ with the microphone instead: its tab, then Apply & Save.": "如需更改，请在窗口中导入新的滤波器：它们会替换这些。改用麦克风做房间 EQ：打开对应标签页，然后应用并保存。",
    "Too long for one run: about": "单次运行过长：约",
    "Too many sweeps for one run:": "单次运行扫描过多：",
    "Unclear at this seat": "此座位处无法确定",
    "Unclear at this seat.": "此座位处无法确定。",
    "Unclear:": "无法确定：",
    "Update this speaker first (Settings, Firmware): its firmware computes filters the earlier way, so it would play these differently.": "请先更新此音箱（设置、固件）：其固件按旧方式计算滤波器，因此播放这些设置会有所不同。",
    "Var smoothing": "Var 平滑",
    "Vary max Q above 200 Hz": "200 Hz 以上可变最大 Q",
    "Vertical range": "垂直范围",
    "Whole speaker": "整个音箱",
    "Window": "窗口",
    "With each speaker's Level as it is now. Calibrate leaves the subwoofer's level as it is; after Calibrate, measure here again.": "使用每个音箱当前的电平。校准不会改变低音炮的电平；校准后请在此重新测量。",
    "Within 1 dB of what was expected: the calculation matches the measurement.": "与预期相差在 1 dB 内：计算与测量吻合。",
    "a change from what played:": "与刚才播放时相比：",
    "a delay or the polarity changed since the measurement: measure again": "测量后延迟或极性已更改：请重新测量",
    "a repetition)": "每次重复)",
    "a speaker is not connected now: measure again when all are": "有音箱当前未连接：请等全部连接后再测量",
    "above −12: lower the level": "高于 −12：请调低电平",
    "after Apply & Save": "应用并保存后",
    "after: both drivers together": "之后：两个单元一起",
    "after: measured with the new EQ": "之后：用新 EQ 测量",
    "afterwards says whether the saved setting holds, by when each driver's sound arrives: a louder run or a microphone a few centimetres off does not matter.": "之后会判断已保存的设置是否仍然成立，依据是每个单元的声音到达时间：音量大一点或麦克风偏几厘米都不影响。",
    "against the fronts together": "与前置音箱合计",
    "allows Q up to 10 there, for a room's resonances (with averaged positions); above 200 Hz Q is 5 at most, or, with": "在此处允许 Q 高达 10，用于房间共振（使用平均位置）；200 Hz 以上 Q 最大为 5，或者在使用",
    "also keeps it after a restart. On the speaker it replaces the EQ bands and levels of its outputs and keeps their high- and low-pass bands; its outputs, crossover, polarity and delay stay as they are. After": "重启后也会保留。在音箱上，它会替换其各输出的 EQ 频段和电平，并保留它们的高通和低通频段；其输出、分频、极性和延迟保持不变。之后",
    "and measure again.": "并重新测量。",
    "and proposes nothing. It does not hunt for the best sum at the seat: around the crossover the room turns the phase there, a 10 cm move of the microphone changes which delay or polarity sums best, and a whole period later sums nearly as well. The sum at the seat is shown with it. Measure twice: two measurements that agree within 0.5 ms can be applied. With the crossover": "并且不提出任何建议。它不会在座位上寻找最佳合成：在分频附近，房间会改变相位，麦克风移动 10 cm 就会改变哪个延迟或极性合成最好，而整个周期之后合成效果又差不多。座位处的合成会一并显示。测量两次：两次测量若在 0.5 ms 内一致即可应用。当分频为",
    "and the apply buttons rest until a setting or a measurement changes. Afterwards run": "而应用按钮会保持不可用，直到设置或测量发生变化。之后请运行",
    "around the crossover": "在分频点附近",
    "as before": "与之前相同",
    "as it was": "按原样",
    "at the same time as the tweeter's": "与高音单元同时到达",
    "at the top turns every speaker's EQ on or off until it restarts (not saved; a bi-amp crossover stays), to hear the difference.": "顶部的开关会打开或关闭所有音箱的 EQ，直到重启（不保存；双功放分频保持不变），用于听出差别。",
    "before the proposal": "在建议之前",
    "below −30: raise the level (or move the microphone closer)": "低于 −30：请提高电平（或把麦克风移近）",
    "beside it plays 3 s of pink noise at that level, with the speaker's EQ off: listen, and turn it up or down with": "（在它旁边）以该电平播放 3 s 粉红噪声，且音箱 EQ 关闭：听一听，然后用",
    "both ·": "双单元 ·",
    "change its Level (0.5 dB) and Delay (0.1 ms), as on its tile on the Speakers page, and": "改变其电平（0.5 dB）与延迟（0.1 ms），如同音箱页面上它的卡片，而",
    "changed after the last calibration: run Calibrate again (the EQ changes the level).": "在上次校准后发生更改：请重新运行校准（EQ 会改变电平）。",
    "dB SPL (REW: about 75)": "dB SPL（REW：约 75）",
    "dB above noise · direct sound after": "dB 高于噪声 · 直达声之后",
    "dB above the noise": "dB 高于噪声",
    "dB above the room noise": "dB 高于房间噪声",
    "dB above the room noise.": "dB 高于房间噪声。",
    "dB from the expected one around the crossover": "dB，即分频点附近与预期值之差",
    "dB from the target (at most": "dB 偏离目标（最多",
    "dB from what was expected.": "dB，偏离预期值。",
    "dB more than the best delay or polarity can give.": "dB，超过最佳延迟或极性所能带来的改善。",
    "dB over it: only what sticks out more than that is cut, and the dips under it are deeper.": "dB（高于它）：只削减超出该值的部分，其下方的凹陷会更深。",
    "dB too, not only the peaks.": "dB，不只是峰值。",
    "dB under it: the flat part is cut by about": "dB（低于它）：平坦部分也会被削减约",
    "differs from the calculated one by up to": "与计算值最多相差",
    "distance —": "距离 —",
    "down about": "调低约",
    "each driver gets its own filters, and the tweeter's level is matched to the woofer's, raised by at most": "每个单元获得各自的滤波器，高音单元的电平会匹配到低音单元，上限为",
    "equal to the fronts' (their average)": "等于前置音箱的（平均值）",
    "expected with the correction": "校正后的预期",
    "first waves": "首波",
    "from REW": "来自 REW",
    "from Room EQ": "来自房间 EQ",
    "from the target (at most": "相对目标 (最多",
    "fronts together": "前置合并",
    "goes back to the default. The graph shows the target and the expected curve on the measurement's scale; the level of each output below includes the cut that keeps headroom for the boosts. A subwoofer is corrected up to 300 Hz at most, through the Streamer's crossover. With": "会恢复为默认值。图表以测量刻度显示目标线和预期曲线；下方每个输出的电平包含为提升预留余量的衰减。低音炮最多纠正到 300 Hz，并通过串流主机的分频器。使用",
    "in Levels and delays, at the top, as the correction changes the speaker's level.": "（顶部的电平与延迟），因为校正会改变音箱的电平。",
    "in all": "总计",
    "in all · flatness": "总共 · 平坦度",
    "in playback than their sweeps: the same for each, so it does not change how they add.": "在回放中比它们的扫频更晚：每台都一样，因此不会改变它们如何叠加。",
    "in the opposite polarity": "以相反极性",
    "in the other polarity": "以另一极性",
    "in this browser? The EQ on the speakers stays.": "在此浏览器中？音箱上的 EQ 将保留。",
    "in use": "使用中",
    "is REW's: Full range (an LF cutoff and slope, 0 for flat), Bass limited (the bass management high-pass, 80 Hz) or Subwoofer, with REW's room curve (HF fall, LF rise) on top. Drag the dashed target line up or down on the graph to set its level. A ticked": "是 REW 的：全频段（低频截止与斜率，0 表示平坦）、低音受限（低音管理高通，80 Hz）或低音炮，并叠加 REW 的房间曲线（高频下降、低频上升）。在图上上下拖动虚线目标线来设定其电平。勾选的",
    "is its check: the speaker as it now plays, drawn over the curve before. Measure every speaker from two or three positions 40–60 cm apart. A subwoofer is always measured mono, from 15 to 300 Hz. A measurement changes nothing on the speakers.": "就是它的检查：音箱按当前状态播放，曲线绘制在之前那条之上。每台音箱请在相距 40–60 cm 的两到三个位置测量。低音炮始终以单声道测量，从 15 到 300 Hz。测量不会改变音箱上的任何设置。",
    "is the room's: there a reflection or a room mode turns the phase between fronts and subwoofer at this seat. A timing that filled it here would open it a step away (10 cm changes it), so the timing follows the direct sound. Moving the subwoofer, or the seat, changes it.": "是房间造成的：在这个座位上，反射或房间模态会改变前置音箱与低音炮之间的相位。在这里填补它的时序，只要挪开一步就会重新出现空隙（10 cm 就会改变），因此时序跟随直达声。移动低音炮或座位都会改变它。",
    "is where filters may go at all (REW's match range); inside it, the curve's own crossings of the line still decide where correction starts and ends. It may use all 24 bands of an output (but for its own high- and low-pass bands, which it keeps; a bi-amp crossover is apart from them). Above the filters it says how much quieter (or louder) the speaker plays than before the correction, measured as": "是滤波器允许作用的总范围（REW 的匹配范围）；在此范围内，曲线与目标线的交点仍决定纠正的起止。它可以使用一个输出的全部 24 个频段（但会保留其自身的高通和低通频段；双功放分频不在其中）。在滤波器上方会显示音箱比纠正前轻（或响）多少，按",
    "is within": "与计算值相差",
    "it does not stand clear of the noise": "它无法从噪声中分辨",
    "its Delay": "其延迟",
    "its Level": "其电平",
    "its own amplifier": "其自身功放",
    "its own high- and low-pass only (deleted)": "仅自身高通与低通（已删除）",
    "keeps that filter as it is when you calculate again; the others fit around it. It corrects only from where the curve first reaches the target line up to where it last does (as REW does), so a speaker's own roll-off is never boosted, and never above the microphone's range.": "重新计算时会保持该滤波器不变，其他滤波器围绕它拟合。它只从曲线首次达到目标线的位置纠正到曲线最后一次达到的位置（与 REW 相同），因此音箱自身的滚降永远不会被提升，也不会超出麦克风范围。",
    "keeps them on the Streamer.": "将它们保存在串流主机上。",
    "kept in this browser only": "仅保存在此浏览器中",
    "kept on the Streamer": "保存在串流主机上",
    "late even at 0 ms": "即使在 0 ms 也晚",
    "late even at 0 ms: every other speaker gets": "即使为 0 ms 仍偏晚：其他每个音箱都要增加",
    "left output": "左输出",
    "lined up as their timing says, the sum would lose": "按它们的时序对齐后，合成会损失",
    "measured together": "一起实测",
    "measured with the new EQ": "带新 EQ 测量",
    "measurements share too little of its passband to set the target. Select overlapping sweeps or measure a wider range.": "测量在其通带中所占太少，无法设定目标。请选择有重叠的扫频，或测量更宽的范围。",
    "measures it as it plays, when you choose.": "在你选择时按当前播放状态测量。",
    "measures level.": "测量电平。",
    "more delay. Apply?": "更多延迟。是否应用？",
    "more. Their timing among them stays as it is.": "更多。它们之间的时序保持不变。",
    "ms at 44.1 / 48 kHz. Measured": "ms，44.1 / 48 kHz 下。测量于",
    "ms at 48 kHz). Measured": "ms，即 48 kHz 下的一个样本）。实测",
    "ms, the woofer": "ms，低音单元",
    "no bands": "无频段",
    "no delay change": "延迟不变",
    "no filters needed": "无需滤波器",
    "no louder or quieter": "音量不变",
    "no signal": "无信号",
    "not applied": "未应用",
    "not connected: what is kept is shown": "未连接：显示已保存的内容",
    "not inverted": "未反相",
    "not started": "未开始",
    "not tested": "未测试",
    "nothing in range to correct": "范围内无需校正",
    "nothing is proposed": "不提出任何建议",
    "nothing to change": "无需更改",
    "now against both drivers in phase.": "，与两个单元同相时相比。",
    "now on the Streamer, and gone from this browser.": "现已在串流主机上，并已从此浏览器移除。",
    "of the calculated one": "以内",
    "of timing difference.": "的时间差。",
    "on average": "平均",
    "on its card; Room EQ averages them.": "在其卡片上；房间 EQ 会对它们取平均。",
    "on the Streamer and": "在串流主机上和",
    "output (tweeter):": "输出（高音单元）：",
    "output (woofer):": "输出（低音单元）：",
    "output)": "输出）",
    "pending. Try Apply again.": "个待处理。请重试应用。",
    "plays 3 s of pink noise from a speaker at this level, through its EQ and with its Level, and": "会以该电平从一台音箱播放 3 s 粉红噪声，经由其 EQ 并带上其电平，而",
    "plays 3 s of pink noise from it, through its EQ, its peaks at the level for all speakers, plus its Level, to compare speakers by ear. A speaker whose EQ was saved here or from REW after the last applied calibration is marked: the EQ changes its level, so Calibrate again. An EQ saved on the speaker's own page is not seen.": "会从该音箱播放 3 秒粉红噪声，经过其 EQ，峰值处于所有音箱的电平，再加上其自身电平，以便凭听感比较音箱。若某音箱的 EQ 是在此或从 REW 在上次应用校准之后保存的，会被标记：EQ 会改变其电平，请重新校准。在音箱自身页面保存的 EQ 不会被识别。",
    "recording incomplete": "录音不完整",
    "recording not available (HTTP": "录音不可用（HTTP",
    "replaces it.": "替换它。",
    "right output": "右输出",
    "s of sweeps, 28 s at most. A shorter sweep or fewer repetitions.": "s 的扫频，最多 28 s。请缩短扫频或减少重复次数。",
    "set. Measure again to see the sum with it.": "已设置。请重新测量以查看叠加结果。",
    "sets its Level (0 dB at most), and when that is not enough it says how far to turn its own amplifier up. In 5.1 and 5.1.2 the LFE skips the low-pass and the fronts skip the high-pass: the two filters delay alike, so the timing holds for films too. Align again after moving the subwoofer or changing its crossover.": "设置其电平（最高 0 dB），当这还不够时会说明需要将其自身功放调高多少。在 5.1 和 5.1.2 中，LFE 跳过低通，前置跳过高通：两个滤波器延迟相同，因此电影中的时序也保持。移动低音炮或更改分频后请重新对齐。",
    "short)": "偏短）",
    "speaker confirmed": "只音箱已确认",
    "speakers confirmed": "只音箱已确认",
    "subwoofer": "低音炮",
    "sum now": "当前合成",
    "sum with the proposal": "建议后的合成",
    "sum, calculated": "计算合成",
    "sum, measured together": "一起测量合成",
    "sweep at each speaker's level": "扫描，按各音箱电平",
    "target for both together": "两者一起的目标",
    "target line (drag it)": "目标线（可拖动）",
    "target type": "目标类型",
    "than before)": "比之前)",
    "than its own sweep said": "（较其自身扫频结果）",
    "the balance between the drivers changed": "单元之间的平衡已变化",
    "the crossover, EQ, routing or woofer polarity changed: measure again": "分频、EQ、路由或低音单元极性已更改：请重新测量",
    "the curves cross at": "两条曲线相交于",
    "the delay and polarity that make them add up": "使它们叠加的延迟与极性",
    "the delay or polarity changed since the measurement: measure again": "测量后延迟或极性已更改：请重新测量",
    "the fronts": "前置音箱",
    "the fronts play": "前置音箱播放",
    "the fronts' (their average)": "前置音箱的（平均值）",
    "the measured sum": "实测合成",
    "the measured sum differs from the expected one": "实测总和与预期不符",
    "the opposite polarity": "极性相反",
    "the relative timing changed by": "相对时序变化了",
    "the same polarity": "极性相同",
    "the saved setting holds": "已保存的设置依然有效",
    "the saved timing and driver balance hold": "已保存的时序和单元平衡保持不变",
    "the settings.": "设置。",
    "the subwoofer": "低音炮",
    "the subwoofer comes": "低音炮",
    "the subwoofer plays": "低音炮播放",
    "the sweep did not play": "扫频未播放",
    "the sweep did not start": "扫频未开始",
    "the tweeter is usually": "高音单元通常是",
    "the tweeter plays in the opposite polarity": "高音单元以相反极性播放",
    "the tweeter's": "高音单元的",
    "the two driver measurements explain too little of the sum": "两个单元的测量不足以解释合成",
    "the woofer's sound arrives": "低音单元的声音",
    "their timing around the crossover is not clear (only": "它们在分频点附近的时序不清楚（只有",
    "then plays the sweep through the Streamer's own stream, as music (the fronts and the subwoofer at once, each with its Delay, Level, EQ and filters), and draws that sum over the calculated one: when they differ, it says whether the subwoofer comes later or earlier in playback, or plays louder or quieter, and what to change. Nothing changes until": "然后通过串流主机自身的音频流播放扫频，如同音乐（前置和低音炮同时，各自使用其延迟、电平、EQ 和滤波器），并将该合成曲线绘制在计算曲线上：若两者不同，会说明低音炮在播放中偏晚还是偏早，或偏响还是偏轻，以及该改什么。在以下操作之前不会改变：",
    "tweeter + woofer": "高音单元 + 低音单元",
    "up about": "调高约",
    "uses the speaker's own sound there instead (the frequency-dependent window). The": "则改用音箱自身在那里的声音（频率相关窗口）。",
    "with EQ": "带 EQ",
    "with LR": "使用 LR",
    "with the fronts": "与前置音箱",
    "with the proposal applied": "已应用建议",
    "with the room's noise added again, their timing around the crossover moves to another polarity or another cycle: which one would be a guess.": "在再次加入房间噪声后，它们在分频点附近的时序会落到另一个极性或另一个周期：究竟哪个只能靠猜。",
    "within −30…−12, as REW asks": "在 −30…−12 内，符合 REW 要求",
    "works · room noise": "正常 · 房间噪声",
    "±1 dB · closest": "±1 dB · 最接近",
    "±6 dB · fewest filters": "±6 dB · 最少滤波器",
    "· Delay": "· 延迟",
    "· Distance": "· 距离",
    "· EQ on": "· EQ 开",
    "· aligned: Calibrate keeps its timing to the fronts": "· 已对齐：校准会保持其与前置音箱的时序",
    "· boost at most": "· 最多提升",
    "· checked ±": "· 校验 ±",
    "· crossover": "· 分频",
    "· cuts only": "· 仅衰减",
    "· expected": "· 预期",
    "· graphs, sweep · measurements": "· 图表、扫描 · 测量",
    "· inverted": "· 反相",
    "· microphone at position 1, the seat": "· 麦克风在位置 1（座位）",
    "· narrow filters below 200 Hz": "· 200 Hz 以下窄滤波器",
    "· normal": "· 正常",
    "· position": "· 位置",
    "· the speaker's own level is": "· 音箱自身电平为",
    "· to 16 kHz": "· 最高 16 kHz",
    "— (not clear of the noise)": "—（无法从噪声中分辨）",
    "— clipped": "— 削波",
    "… in all": "… 总共",
    "← Speakers": "← 音箱",
    "▶ Pink noise": "▶ 粉红噪声",
  },
  eq: {
    "(about": "（约",
    "-channel stream.": "声道流中。",
    "AirPlay Audio EQ": "AirPlay 音频 EQ",
    "All speakers except the subwoofer in one signal (uses the most CPU).": "除低音炮外的所有音箱合成一个信号（最耗 CPU）。",
    "Amp out L": "功放输出 L",
    "Amp out L + R": "功放输出 L + R",
    "Amp out R": "功放输出 R",
    "Amplifier outputs": "功放输出",
    "Applied and saved to NVS. No restart needed.": "已应用并保存到 NVS，无需重启。",
    "Applied, not saved: a restart goes back to the saved settings.": "已应用但未保存：重启后会回到已保存的设置。",
    "Apply plays the settings now without saving them (a restart goes back to the saved ones). Apply & Save also saves them to NVS. No restart is needed. A change of the output layout (Mono / Bi-amp, the tweeter's output, slope, polarity, delay) mutes for about 25 ms; EQ bands, levels and the crossover frequency change without a gap.": "应用会立即播放当前设置但不保存（重启后会回到已保存的设置）。应用并保存还会将它们保存到 NVS。无需重启。更改输出布局（单声道 / 双功放、高音单元输出、斜率、极性、延迟）会静音约 25 ms；EQ 频段、电平和分频频率的更改不会中断声音。",
    "Apply while adjusting (not saved until Apply & Save)": "调节时应用（在应用并保存前不会保存）",
    "Applying and saving...": "正在应用并保存...",
    "Applying...": "正在应用...",
    "Band": "频段",
    "Band-pass: frequency, Q": "带通：频率、Q",
    "Beside or a little behind the listener, ~100–120°. The surrounds of 5.1 and Atmos, and the rear channels of 7.1.": "位于听者侧面或稍靠后，约 100–120°。用于 5.1 和 Atmos 的环绕声道，以及 7.1 的后置声道。",
    "Bi-amp": "双功放",
    "Both amplifier outputs carry this speaker's channel. Mono plays it full range on both; Bi-amp drives a tweeter and a woofer from the two outputs.": "两个功放输出都承载本音箱的声道。单声道模式下两路都全频播放；双功放模式下两路输出分别驱动一个高音单元和一个低音单元。",
    "Both outputs play the full range through one EQ: one driver, or two in parallel.": "两路输出经同一个 EQ 播放全频段：一个单元，或两个并联。",
    "Crossover: 800 to 8000 Hz.": "分频：800 至 8000 Hz。",
    "Delay: 0 to 2 ms.": "延迟：0 至 2 ms。",
    "Enable EQ and preamp": "启用 EQ 和前级",
    "Failed to load EQ settings.": "加载 EQ 设置失败。",
    "Failed to load loudness settings.": "加载响度设置失败。",
    "Frequency": "频率",
    "Frequency: 10 Hz to 20 kHz.": "频率：10 Hz 至 20 kHz。",
    "Headroom OK": "余量正常",
    "High shelf: frequency (half the gain), gain, Q (0.71: 12 dB/oct, no overshoot)": "高架：频率（增益的一半）、增益、Q（0.71：12 dB/oct，无过冲）",
    "High-pass 12 dB/oct: frequency, Q": "高通 12 dB/oct：频率、Q",
    "Invalid settings": "设置无效",
    "Keeps the sound full when you turn it down. At low volume the ear hears less bass and a little less treble; this puts them back, the more the quieter you listen, following the ISO 226 equal-loudness standard. Works with or without the EQ and follows the volume instantly.": "调低音量时仍能保持声音饱满。音量低时，人耳听到的低音会减少、高音也略少；此功能会将其补回，音量越低补偿越多，遵循 ISO 226 等响度标准。无论是否启用 EQ 都有效，并即时跟随音量变化。",
    "LFE: only the extra bass effects (< ~120 Hz), not the bass of the other speakers.": "LFE：仅包含额外的低频效果（< ~120 Hz），不包含其他音箱的低音。",
    "Level (preamp)": "电平（前级）",
    "Level: -24 to 0 dB.": "电平：-24 至 0 dB。",
    "Linkwitz-Riley: tweeter and woofer sum flat. LR2 needs the tweeter inverted (set for you when you pick it); LR4 and LR8 sum in phase. The crossover runs even with the EQ disabled, and the tweeter output never gets audio without its high-pass. Before you apply Bi-amp or a swap, check which amplifier output drives the tweeter: use the Mute buttons with music playing.": "Linkwitz-Riley：高音单元和低音单元平坦叠加。LR2 需要将高音单元反相（选择时已为你设置）；LR4 和 LR8 同相叠加。即使关闭 EQ，分频器也会运行；没有高通时，高音单元输出永远不会收到音频。应用双功放或交换输出前，请先确认哪个功放输出驱动高音单元：播放音乐时使用静音按钮检查。",
    "Live apply failed:": "实时应用失败：",
    "Loudness": "响度",
    "Loudness compensation (ISO 226)": "响度补偿（ISO 226）",
    "Loudness correction curve": "响度校正曲线",
    "Loudness:": "响度：",
    "Low shelf: frequency (half the gain), gain, Q (0.71: 12 dB/oct, no overshoot)": "低架：频率（增益的一半）、增益、Q（0.71：12 dB/oct，无过冲）",
    "Low-pass 12 dB/oct: frequency, Q": "低通 12 dB/oct：频率、Q",
    "Main speakers, ~30° left/right of the screen.": "主音箱，位于屏幕左右约 30°。",
    "Mute": "静音",
    "Mute buttons act immediately, even with EQ disabled. Outputs are unmuted after restart.": "静音按钮立即生效，即使 EQ 已关闭。重启后输出会自动取消静音。",
    "Mute failed:": "静音失败：",
    "No 5.1/5.1.2 stream playing right now; the choice applies to the next one.": "当前没有正在播放的 5.1/5.1.2 串流；此选择会对下一个串流生效。",
    "Notch": "陷波",
    "Notch: frequency, Q": "陷波：频率、Q",
    "Now playing:": "正在播放：",
    "Off.": "已关闭。",
    "On the ceiling, above or a little in front of the listener, or high on the side walls. The Atmos heights and the side channels of 7.1 (an Apple TV sends both as 5.1.2). Silent with 5.1. Without ceiling speakers, place them beside the listener, ~90°.": "安装在天花板上、听者上方或稍前方，或安装在侧墙高处。用于 Atmos 高度声道和 7.1 的侧声道（Apple TV 会将两者都作为 5.1.2 发送）。使用 5.1 时静音。没有吸顶音箱时，可放在听者两侧，约 90°。",
    "One output drives the tweeter through a high-pass, the other the woofer through a low-pass. Each has its own EQ, level, delay and polarity.": "一路输出经高通驱动高音单元，另一路经低通驱动低音单元。各自有独立的 EQ、电平、延迟和极性。",
    "Output level": "输出电平",
    "Peak +": "峰值 +",
    "Peak: frequency, gain, Q": "峰值：频率、增益、Q",
    "Play Bi-amp with the tweeter on the": "使用双功放并将高音单元接在",
    "Play Mono: BOTH outputs get the full range, so a tweeter wired to one of them gets the bass too. Continue?": "以单声道播放：两路输出都会输出全频段，因此接在其中一路上的高音单元也会收到低音。是否继续？",
    "Play music at the level you usually call loud and press": "以您平时觉得足够响的音量播放音乐，然后点击",
    "Q: 0.05 to 50.": "Q：0.05 至 50。",
    "Reference level:": "参考电平：",
    "Request failed": "请求失败",
    "Reset all 24 bands of the": "将全部 24 个频段（",
    "Reset all bands": "重置所有频段",
    "Saved. Applied on the next decoded frame.": "已保存。将在下一个解码帧生效。",
    "Silent: this speaker's channel is not in the": "静音：本音箱的声道不在",
    "Slope": "斜率",
    "Speaker:": "音箱：",
    "Start playback and set your usual loud level first.": "请先开始播放，并调到您平时觉得足够响的音量。",
    "Surround speaker (5.1 / 5.1.2)": "环绕音箱（5.1 / 5.1.2）",
    "Swap outputs": "交换输出",
    "Tap a band to choose its type. Frequencies: 120 or 1.2k.": "点按频段选择类型。频率：120 或 1.2k。",
    "The channel this speaker plays, the same setting as on the Streamer's Speakers page. Changes apply instantly and are remembered.": "本音箱播放的声道，与串流主机“音箱”页面上的设置相同。更改会立即生效并被记住。",
    "The swap is not playing yet": "交换尚未生效",
    "The two outputs had different filters. The left output's are shown; Apply & Save in Mono gives both outputs these.": "两路输出原先的滤波器不同。此处显示的是左输出的滤波器；在单声道下应用并保存会将它们应用到两路输出。",
    "There is no correction at or above that level; below it the correction grows.": "在或高于该电平时没有校正；低于该电平时校正量会增大。",
    "This speaker is the subwoofer: both outputs play its low frequencies through one EQ.": "本音箱是低音炮：两路输出经同一个 EQ 播放其低频。",
    "This speaker is the subwoofer: it plays mono. Switch it to Mono, as Bi-amp would send only the high frequencies to the tweeter output.": "本音箱是低音炮：应以单声道播放。请切换到单声道，因为双功放只会把高频送到高音单元输出。",
    "This speaker plays": "此音箱播放",
    "Tweeter on": "高音单元接",
    "Under/over the screen; most of the dialogue.": "屏幕上方或下方；大部分对白。",
    "Unmute": "取消静音",
    "Use current volume": "使用当前音量",
    "Volume at minimum, no correction.": "音量已最低，无校正。",
    "Volume at minimum.": "音量已最低。",
    "With a surround stream both amplifier outputs carry this one speaker; the EQ, crossover and levels above still apply (e.g. a low-pass for the subwoofer).": "播放环绕串流时，两个功放输出都承载这一个音箱；上方的 EQ、分频和电平仍然生效（例如为低音炮设置低通）。",
    "amplifier output?": "功放输出上？",
    "cm)": "cm）",
    "dB (10 kHz).": "dB（10 kHz）。",
    "dB (100 Hz), treble +": "dB（100 Hz），高音 +",
    "dB below full volume": "dB（低于满音量）",
    "dB → bass +": "dB → 低音 +",
    "dB: at or above the reference, no correction.": "dB：达到或高于参考电平，不做校正。",
    "decoded channel": "解码声道",
    "is not playing yet": "尚未生效",
    "mono mix of all": "全部声道的单声道混音",
    "to flat?": "）重置为平坦？",
  },
  logs: {
    "Clear": "清空",
    "Connecting": "正在连接",
    "Filter": "筛选",
    "Reconnecting": "正在重新连接",
    "Resume": "继续",
    "Show only lines containing": "仅显示包含以下内容的行",
  },
  speedtest: {
    "Download": "下载",
    "Measures the link between this browser and the board. Stop playback first for a clean result.": "测量此浏览器与本设备之间的链路。请先停止播放以获得准确结果。",
    "Measuring download": "正在测量下载",
    "Measuring ping": "正在测量 Ping",
    "Measuring upload": "正在测量上传",
    "Ping (median)": "Ping（中位数）",
    "Ping (worst)": "Ping（最差）",
    "Progress": "进度",
    "Start": "开始",
    "Test size": "测试大小",
    "The link has room for a surround stream.": "该链路足以承载环绕串流。",
    "The test stopped:": "测试已停止：",
    "This link may cause dropouts: check the signal at this position.": "该链路可能导致声音中断：请检查此位置的信号。",
    "Upload": "上传",
    "download ended early": "下载提前结束",
  },
  pins: {
    ": I2S 5 / 6 / 4, amplifier enable 1, WS2812 LED 38 and the latency loopback 7. Every ESP32-S3 N16R8 speaker built from the same configuration uses the same pins.": "：I2S 5 / 6 / 4、功放使能 1、WS2812 LED 38、延迟回环 7。所有使用相同配置编译的 ESP32-S3 N16R8 音箱都使用相同的引脚。",
    "Amplifier enable / standby": "功放使能 / 待机",
    "Button to GND": "按键接 GND",
    "Changes take effect after a restart.": "更改在重启后生效。",
    "Changing a pin": "更改引脚",
    "Chip": "芯片",
    "Could not read the pin definitions from the speaker.": "无法从音箱读取引脚定义。",
    "DAC/DSP line output through a capacitor and bias divider": "DAC/DSP 线路输出经电容和偏置分压",
    "Do not use these pins for an amplifier, a button or an LED. Flash and PSRAM pins are wired on the module, USB and UART0 are the board's ports, and holding a strapping pin low at reset can stop the board from booting.": "请勿将这些引脚用于功放、按键或 LED。Flash 和 PSRAM 引脚已在模组内部接好，USB 和 UART0 是开发板的接口，复位时将启动配置引脚拉低会导致开发板无法启动。",
    "Enter a GPIO number.": "请输入 GPIO 编号。",
    "Fault output of the TAS5805M": "TAS5805M 的故障输出",
    "Function": "功能",
    "GPIO assignments of this speaker's firmware. Change a pin here, save, and restart the speaker to apply it.": "此音箱固件的 GPIO 分配。可在此修改引脚，保存后重启音箱即可生效。",
    "GPIO assignments of this speaker's firmware. They come from menuconfig, so this page always shows the pins of the running build.": "此音箱固件的 GPIO 分配。它们来自 menuconfig，因此本页始终显示当前运行固件的引脚。",
    "I2C to the TAS5805M": "连接 TAS5805M 的 I2C",
    "I2S BCLK (bit clock)": "I2S BCLK（位时钟）",
    "I2S BCLK / LRCK / DATA go to the DAC or the I2S amplifier. The amplifier enable pin switches the amplifier on while audio plays and off after the configured delay. The loopback input measures the DAC's output latency with a wire, and the WS2812 pin drives the RGB status LED.": "I2S BCLK / LRCK / DATA 连接到 DAC 或 I2S 功放。功放使能引脚在播放音频时开启功放，在设定的延迟后关闭。回环输入通过一根导线测量 DAC 的输出延迟，WS2812 引脚驱动 RGB 状态 LED。",
    "I2S DATA OUT": "I2S 数据输出",
    "I2S LRCK / WS (word clock)": "I2S LRCK / WS（字时钟）",
    "I2S MCLK (master clock)": "I2S MCLK（主时钟）",
    "I2S output to the DAC or amplifier": "I2S 输出到 DAC 或功放",
    "Master clock for a DAC that needs one": "为需要主时钟的 DAC 提供主时钟",
    "Master clock for a DAC that needs one (-1 = not used)": "需要主时钟的 DAC 使用（-1 = 不使用）",
    "Native USB": "原生 USB",
    "Next button": "下一首按键",
    "No pins configured": "未配置引脚",
    "Not available on ESP32-S3": "ESP32-S3 上不可用",
    "Notes": "说明",
    "One pulse at every whole second of the sender's clock": "发送端时钟每整秒输出一个脉冲",
    "Output latency loopback (ADC)": "输出延迟回环（ADC）",
    "Pin configuration": "引脚配置",
    "Play / pause button": "播放 / 暂停按键",
    "Previous button": "上一首按键",
    "Restarting...": "正在重启…",
    "Restore defaults": "恢复默认",
    "Restore the default pins? They take effect after a restart.": "恢复默认引脚配置？重启后生效。",
    "Restored the default pins. Restart the speaker to apply them.": "已恢复默认引脚。重启音箱后生效。",
    "Restoring...": "正在恢复…",
    "Save failed. Check the values and try again.": "保存失败。请检查数值后重试。",
    "Saved. Restart the speaker to apply the new pins.": "已保存。重启音箱后新引脚生效。",
    "Saving...": "保存中…",
    "Strapping pins": "启动配置引脚",
    "Sync test pulse": "同步测试脉冲",
    "That GPIO cannot be used: it is reserved or does not exist on the ESP32-S3.": "该 GPIO 不可用：它已被保留，或在 ESP32-S3 上不存在。",
    "The defaults above are the wiring in": "上面的默认值即",
    "The latency loopback must be ADC1 GPIO 1-10 (3 is reserved).": "延迟回环必须是 ADC1 的 GPIO 1–10（3 已保留）。",
    "The pins are": "这些引脚",
    "To change one, open": "要更改，请打开",
    "Two functions cannot use the same GPIO.": "两个功能不能使用同一个 GPIO。",
    "UART0 console": "UART0 控制台",
    "Use": "用途",
    "Volume + button": "音量 + 按键",
    "Volume - button": "音量 - 按键",
    "WS2812 RGB LED data": "WS2812 RGB LED 数据",
    "WS2812 data input": "WS2812 数据输入",
    "compiled into the firmware": "已固化在固件中",
    "folder (for example": "文件夹（例如",
    "for BCLK / LRCK / DATA,": "用于 BCLK / LRCK / DATA，",
    "for the LED), build the speaker firmware and flash it. A speaker with other pins then needs its own firmware, so update it on its own page.": "用于 LED），然后编译音箱固件并烧录。使用其他引脚的音箱需要自己的固件，因此请在其自己的页面上更新。",
    "for the amplifier enable,": "用于功放使能，",
    "in the": "，在",
    "← Back": "← 返回",
  },
  player: {
    "(the first": "（前",
    "+ New playlist": "+ 新建播放列表",
    "+ New playlist…": "+ 新建播放列表…",
    "1 song": "1 首歌曲",
    "? The songs stay on the drive.": "？歌曲仍保留在存储设备上。",
    "A computer uses it": "电脑正在使用",
    "Add": "添加",
    "Add to Up next": "添加到接下来播放",
    "Add to Up next or a playlist": "添加到接下来播放或播放列表",
    "Add to playlist": "添加到播放列表",
    "Added to Up next:": "已添加到接下来播放：",
    "Adding": "正在添加",
    "All songs": "全部歌曲",
    "Browse music on the USB drive": "浏览 USB 存储上的音乐",
    "Browse music on the network": "浏览网络上的音乐",
    "Connect a computer to it: it shows up as a sound card at 44.1 kHz / 16 bit.": "将电脑连接到它：它会以 44.1 kHz / 16 位声卡的形式出现。",
    "Delete the playlist": "删除播放列表",
    "Deleted": "已删除",
    "Drag to move": "拖动以移动",
    "Empty": "空",
    "Empty. Add songs with + on the USB tab.": "空。请在 USB 标签页用 + 添加歌曲。",
    "Enable DLNA on your NAS and connect it to the same network as the Streamer.": "请在 NAS 上启用 DLNA，并连接到与串流主机相同的网络。",
    "Ending…": "即将结束…",
    "Find servers": "查找服务器",
    "Folders": "文件夹",
    "From the network": "来自网络",
    "Heavy for USB": "对 USB 来说负担较重",
    "Invalid DLNA reply from the NAS.": "NAS 返回了无效的 DLNA 响应。",
    "Last file:": "上次文件：",
    "Library": "音乐库",
    "Looking for DLNA servers…": "正在查找 DLNA 服务器…",
    "Music library": "音乐库",
    "NAS servers": "NAS 服务器",
    "Name of the new playlist": "新播放列表的名称",
    "Network": "网络",
    "New name of": "新名称：",
    "Next page": "下一页",
    "No music or folders on this page.": "此页没有音乐或文件夹。",
    "No playlists yet. Make one here, or add songs with + on the USB tab.": "还没有播放列表。可在此新建，或在 USB 标签页用 + 添加歌曲。",
    "No songs here or in the subfolders.": "此处及子文件夹中没有歌曲。",
    "Not a file the player takes": "播放器不支持此文件",
    "Not read.": "无法读取。",
    "Not saved:": "未保存：",
    "Nothing here.": "这里没有内容。",
    "Nothing plays. Pick a song from USB or NAS.": "未在播放。请从 USB 或 NAS 选择歌曲。",
    "Nothing read yet.": "尚未读取。",
    "Open original cover": "打开原始封面",
    "Opening": "正在打开",
    "Paused": "已暂停",
    "Play album": "播放专辑",
    "Play all": "全部播放",
    "Play all with subfolders": "播放全部（含子文件夹）",
    "Play next": "下一首播放",
    "Play now": "立即播放",
    "Player volume": "播放器音量",
    "Playlist": "播放列表",
    "Playlists": "播放列表",
    "Plays next:": "下一首：",
    "Plug a FAT32 USB drive into the Streamer.": "请将 FAT32 格式的 USB 存储设备插入串流主机。",
    "Plug a FAT32 USB drive into the Streamer: the playlists are kept on it, in its Playlists folder.": "请将 FAT32 格式的 USB 存储设备插入串流主机：播放列表保存在其中的 Playlists 文件夹。",
    "Position": "位置",
    "Previous (the start of this one after 3 s)": "上一首（3 秒后回到本首开头）",
    "Previous page": "上一页",
    "Reading": "正在读取",
    "Reading the drive…": "正在读取存储设备…",
    "Reading the playlists…": "正在读取播放列表…",
    "Reading the songs in the subfolders…": "正在读取子文件夹中的歌曲…",
    "Reading…": "正在读取…",
    "Remove from the playlist": "从播放列表移除",
    "Rename": "重命名",
    "Renamed to": "已重命名为",
    "Restarting…": "正在重启…",
    "Result": "结果",
    "Save as playlist": "保存为播放列表",
    "Servers": "服务器",
    "Show every folder": "显示所有文件夹",
    "Shuffle": "随机播放",
    "Songs in": "歌曲位于",
    "Surround L": "环绕左",
    "Surround R": "环绕右",
    "Switching to": "正在切换到",
    "The NAS returned an invalid music directory.": "NAS 返回了无效的音乐目录。",
    "The Streamer did not answer.": "串流主机无响应。",
    "The Streamer is in USB sound card mode": "串流主机处于 USB 声卡模式",
    "The USB drive:": "USB 存储：",
    "The USB port is the Streamer's sound card.": "USB 端口是串流主机的声卡。",
    "The drive is not FAT32 (exFAT, NTFS, APFS and ext4 are not read).": "存储设备不是 FAT32（无法读取 exFAT、NTFS、APFS 和 ext4）。",
    "The first": "前",
    "The first 400 shown.": "仅显示前 400 项。",
    "The playlist does not play:": "播放列表无法播放：",
    "The port was not switched:": "端口未切换：",
    "The port's 5 V is the Streamer's own (the S3 with its 5 V pad, the FireBeetle P4's high-speed port): connect the computer through a USB power blocker, which cuts VBUS, or power the Streamer from that port only.": "该端口的 5 V 由串流主机自身提供（S3 的 5 V 焊盘、FireBeetle P4 的高速端口）：请通过 USB 电源阻断器连接电脑以切断 VBUS，或仅通过该端口为串流主机供电。",
    "This NAS did not advertise a usable DLNA music directory.": "此 NAS 未公布可用的 DLNA 音乐目录。",
    "This album has no playable songs.": "此专辑没有可播放的歌曲。",
    "This folder": "此文件夹",
    "Top L": "顶置左",
    "Top R": "顶置右",
    "USB library": "USB 音乐库",
    "Untitled": "未命名",
    "Up next": "接下来播放",
    "Use USB for music": "将 USB 用于音乐",
    "Use the Streamer as a USB sound card (the Streamer restarts)": "将串流主机用作 USB 声卡（串流主机将重启）",
    "Use the USB port as a sound card? The Streamer restarts, and a computer on its USB port plays to the speakers (44.1 kHz / 16 bit). The USB stick is not read until you switch back.": "将 USB 端口用作声卡？串流主机将重启，连接在其 USB 端口上的电脑会向音箱播放（44.1 kHz / 16 位）。在切换回来之前不会读取 U 盘。",
    "Use the USB port for the USB stick again? The Streamer restarts, and the computer no longer plays through it.": "再次将 USB 端口用于 U 盘？串流主机将重启，电脑不再通过它播放。",
    "added to": "已添加到",
    "and its subfolders": "及其子文件夹",
    "bit for bit": "逐位一致",
    "bits)": "位）",
    "down ÷": "下移 ÷",
    "no drive": "无存储设备",
    "not FAT32": "不是 FAT32",
    "not on the drive": "不在存储设备上",
    "sound card": "声卡",
    "to Up next": "到接下来播放",
    "” is no longer on the drive: this is the nearest folder.": "” 已不在存储设备上：这是最接近的文件夹。",
    "‹ Back": "‹ 返回",
    "‹ Up to": "‹ 返回到",
  },
  rew: {
    "(Equaliser": "（均衡器",
    "(and any not from REW on the other driver)": "（以及其他非 REW 的滤波器作用于另一单元）",
    "(only while this mode is on)": "（仅在此模式开启时）",
    "(peak +": "（峰值 +",
    "? They replace the EQ bands and the level of": "？它们将替换 EQ 频段和以下电平：",
    "A bi-amp speaker:": "双功放音箱：",
    "A surround stream is playing: the marked speaker plays its own channel, not L+R. Play stereo from REW.": "正在播放环绕声流：标记的音箱只播放自己的声道，而不是 L+R。请从 REW 播放立体声。",
    "AirPlay to": "将 AirPlay 发送到",
    "Applied (not saved: a restart brings back the saved EQ).": "已应用（未保存：重启后将恢复已保存的 EQ）。",
    "Channel L or R (L+R plays 6 dB louder and clips from about -6 dBFS). No timing reference is needed. Only the speaker you click plays; the others stay silent.": "声道 L 或 R（L+R 会响 6 dB，并在约 -6 dBFS 起削波）。不需要时间参考。只有你点击的音箱会播放，其他保持静音。",
    "Click a speaker: only it plays.": "点击音箱：仅它播放。",
    "Clipping:": "削波：",
    "Exit": "退出",
    "Exit REW mode": "退出 REW 模式",
    "Export filter settings as text": "将滤波器设置导出为文本",
    "Filters from REW": "来自 REW 的滤波器",
    "Gain": "增益",
    "Generic": "通用",
    "Hz is outside 10 Hz – 20 kHz": "Hz 超出 10 Hz – 20 kHz",
    "In REW: output": "在 REW 中：输出",
    "Invert the tweeter": "反相高音单元",
    "Line": "线路",
    "Load .txt": "加载 .txt",
    "No filter in the text: a filter line starts with \"Filter\".": "文本中没有滤波器：滤波器行以“Filter”开头。",
    "Only": "仅",
    "Paste REW's": "粘贴 REW 的",
    "Preamp": "前级",
    "REW and the phone's volume set the level here, not the Streamer's Test level.": "REW 和手机的 音量 在此设置电平，而不是串流主机的测试电平。",
    "Save these filters on": "将这些滤波器保存到",
    "Start with the volume low": "请从低音量开始",
    "The REW mode is off.": "REW 模式已关闭。",
    "The Streamer did not answer": "串流主机无响应",
    "To hear or measure them, EQ on.": "要试听或测量，请开启 EQ。",
    "Whole": "整体",
    "Whole speaker, bi-amp: to": "整体音箱、双功放：要",
    "a shelf of": "搁架",
    "both drivers": "两个单元",
    "corrects it as you hear it; Woofer or Tweeter one driver alone.": "按你听到的效果校正；低音单元或高音单元为单个单元。",
    "dB is outside ±24 dB": "dB 超出 ±24 dB",
    "dB/octave is not supported: 12 dB/octave at most": "dB/oct 不受支持：最多 12 dB/oct",
    "dB/octave shelf from its corner is not supported: the speaker's shelves are second order (12 dB/octave, or less by Q)": "dB/oct 的搁架从拐点起不受支持：音箱的搁架是二阶（12 dB/oct，或按 Q 更平缓）",
    "dB: the speaker takes -24 to 0 dB": "dB：音箱接受 -24 至 0 dB",
    "filters and": "滤波器以及",
    "filters: an output takes at most 24 (less the high- and low-pass bands it keeps).": "个滤波器：每个输出最多 24 个（减去其保留的高通和低通频段）。",
    "first (Settings, Firmware): its firmware computes filters the earlier way, so it would play these differently from REW": "请先（设置 → 固件）：其固件以旧方式计算滤波器，因此播放效果会与 REW 不同",
    "high/low-pass bands kept: more than the 24 of an output": "保留高通/低通频段：超过一个输出的 24 个",
    "is not supported": "不受支持",
    "is outside 0.05 – 50": "超出 0.05 – 50",
    "no \"Fc … Hz\"": "无“Fc … Hz”",
    "no speaker plays": "没有音箱在播放",
    "or an Equalizer APO file. They replace this output's EQ bands; its high- and low-pass bands, the crossover, polarity and delay stay. A Preamp line sets the output's level.": "或 Equalizer APO 文件。它们会替换此输出的 EQ 频段；其高通和低通频段、分频、极性和延迟保持不变。Preamp 行设置该输出的电平。",
    "samples above full scale": "样本超过满刻度",
    "the Streamer": "串流主机",
    "the speaker without its filters and level, to measure it for new ones; the crossover, polarity and delay stay.": "不带其滤波器和电平的音箱，用于为新的滤波器测量；分频、极性和延迟保持不变。",
    "the speaker's outputs changed: pick it again": "音箱输出已变化：请重新选择",
    "the tweeter": "高音单元",
    "the woofer": "低音单元",
    "whole speaker": "整体音箱",
    "· tweeter inverted": "· 高音单元已反相",
  },
  radio: {
    "Add to favourites": "添加到收藏",
    "Country": "国家/地区",
    "Favourites": "收藏",
    "Last station:": "上次电台：",
    "Live radio": "网络电台",
    "Name (optional)": "名称（可选）",
    "No station found.": "未找到电台。",
    "No stations that the Streamer can play.": "没有串流主机可播放的电台。",
    "Paste the address of a stream (an Icecast/Shoutcast URL, MP3 or AAC). Playlists (.m3u, .pls) and HLS (.m3u8) do not work yet.": "粘贴音频流地址（Icecast/Shoutcast URL、MP3 或 AAC）。暂不支持播放列表（.m3u、.pls）和 HLS（.m3u8）。",
    "Play web radio (AirPlay stops)": "播放网络电台（AirPlay 将停止）",
    "Radio stations": "网络电台",
    "Radio volume": "电台音量",
    "Remove from favourites": "从收藏中移除",
    "Saved to favourites": "已添加到收藏",
    "Search": "搜索",
    "Search stations": "搜索电台",
    "Searching…": "搜索中…",
    "Station name or genre": "电台名称或类型",
    "Stations": "电台",
    "Stopping AirPlay, starting": "正在停止 AirPlay，启动",
    "Tap ☆ on a station to keep it here.": "点击电台上的 ☆ 将其收藏到这里。",
    "The station list needs internet on this phone or computer.": "此手机或电脑上的电台列表需要联网。",
    "The station search needs internet on this phone or computer.": "此手机或电脑上的电台搜索需要联网。",
    "Type a name or a genre (jazz, rock, news…).": "输入名称或类型（爵士、摇滚、新闻…）。",
    "too many?": "太多了？",
    "★ Save": "★ 收藏",
  },
/* @@DATA-END@@ */
};

window.AIRPLAY_I18N_RULES = {
/* @@RULES-BEGIN@@ */
  common: [
    [/^WiFi: (.+)$/, 'WiFi：$1'],
    [/^(\d+) % = (-?[\d.]+) dB, ([\d.]+) V peak, ([\d.]+) W into ([\d.]+) Ω$/,
     function (m, p) {
       return p[0] + '% = ' + p[1] + ' dB，' + p[2] + ' V 峰值，' + p[3] + ' W（' + p[4] + ' Ω）';
     }],
    [/^(\d+d )?(\d+h )?(\d+m )?(\d+s)$/, function (m, p) {
      var o = '';
      if (p[0]) o += parseInt(p[0], 10) + '天 ';
      if (p[1]) o += parseInt(p[1], 10) + '小时 ';
      if (p[2]) o += parseInt(p[2], 10) + '分 ';
      if (p[3]) o += parseInt(p[3], 10) + '秒';
      return o.trim();
    }],
    [/^(.+) · (strong|good|fair|weak)$/, function (m, p) { return p[0] + ' · ' + APS_I18N_T(p[1]); }]
  ],
  index: [
    [/^Amplifier fault: (.+)\. Clear the faults when the cause is gone\.$/,
     function (m, p) { return '功放故障：' + APS_I18N_T(p[0]) + '。原因消除后请清除故障。'; }],
    [/^Since boot: (.*)$/, function (m, p) { return '自启动以来：' + APS_I18N_T(p[0]); }],
    [/^(\d+(?:\.\d+)?) V \(corrected\)$/, '$1 V（已修正）'],
    [/^(\d+(?:\.\d+)?) V \(build\)$/, '$1 V（编译值）'],
    [/^Chirp level (-?\d+) dBFS$/, '提示音电平 $1 dBFS'],
    [/^Measured ([\d.]+) ms \(spread (\d+) us, (\d+)\/(\d+) bursts(, polarity inverted)?\) - saved$/,
     function (m, p) {
       return '已测得 ' + p[0] + ' ms（离散 ' + p[1] + ' us，' + p[2] + '/' + p[3] +
              ' 次脉冲' + (p[4] ? '，极性反相' : '') + '）— 已保存';
     }],
    [/^Measurement failed: (.*)$/, function (m, p) { return '测量失败：' + APS_I18N_T(p[0]); }],
    [/^Wire from DAC\/DSP line output to GPIO(\d+) \((.+)\)\. AirPlay stops for a few seconds during the test \(like the WiFi scan\) and restarts by itself\. Default: ([\d.]+) ms\.$/,
     function (m, p) {
       return '从 DAC/DSP 线路输出接到 GPIO' + p[0] +
              '（1 uF + 47k，偏置 100k/100k）。测试期间 AirPlay 会暂停几秒（与 Wi-Fi 扫描相同）并自动恢复。默认：' + p[2] + ' ms。';
     }],
    [/^Use (.+) on this speaker\? It restarts\.$/,
     function (m, p) { return '在此音箱上使用 ' + APS_I18N_T(p[0]) + '？设备将重启。'; }],
    [/^Louder by (-?[\d.]+) dB \((.+)\)\. Continue\?$/,
     function (m, p) { return '音量将提高 ' + p[0] + ' dB（' + p[1] + '）。继续？'; }],
    [/^Modulation (.+)\? The speaker restarts\.$/,
     function (m, p) { return '调制方式 ' + p[0] + '？设备将重启。'; }],
    [/^(.+) · up to date$/, '$1 · 已是最新'],
    [/^installing (.+) · (\d+) % \(the Streamer restarts after it\)$/,
     function (m, p) { return '正在安装 ' + p[0] + ' · ' + p[1] + '%（串流主机随后重启）'; }],
    [/^Trying the TAS5805M again…$/, '正在重试 TAS5805M…'],
    [/^Not connected - Configure WiFi below$/, '未连接 — 请在下方配置 Wi-Fi']
  ],
  speakers: [
    [/^Silent: no (.+) channel in this stream$/,
     function (m, p) { return '静音：当前音频流中没有' + APS_I18N_T(p[0]) + '声道'; }],
    [/^The EQ of (.+) changed after the last calibration: Calibrate again \(Open, Levels and delays\)\.$/,
     function (m, p) {
       var names = p[0].split(', ').map(function (s) { return APS_I18N_T(s); }).join('、');
       return '以下音箱的 EQ 在上次校准后发生变化：' + names +
              '。请重新校准（打开 → 电平和延迟）。';
     }],
    [/^Installing on (.+) \((.+)\) for (\d+) s…$/,
     function (m, p) { return '正在安装到 ' + p[0] + '（' + p[1] + '），已用 ' + p[2] + ' 秒…'; }],
    [/^Updating stopped: (.+) did not come back with this firmware, so no other speaker gets it\. Check that speaker, then upload the firmware again to continue\.$/,
     function (m, p) {
       return '更新已停止：' + p[0] + ' 没有随此固件恢复，其他音箱不会再收到更新。请检查该音箱，然后重新上传固件以继续。';
     }],
    [/^the Streamer holds (.+) \((.+)\)$/, function (m, p) {
      return '串流主机存有 ' + p[0] + '（' + p[1] + '）';
    }],
    [/^the Streamer holds no speaker firmware yet \((.+) fit\)$/,
     function (m, p) { return '串流主机尚未存有音箱固件（可容纳 ' + p[0] + '）'; }],
    [/^(\d+) speakers? not on (.+)$/, function (m, p) {
      return p[0] + ' 个音箱未使用 ' + p[1];
    }],
    [/^Uploading (.+) (\d+)%$/, function (m, p) { return '正在上传 ' + p[0] + ' ' + p[1] + '%'; }],
    [/^Stored (.+)\. Speakers with another build update one by one now\.$/,
     function (m, p) { return '已存储 ' + p[0] + '。使用其他编译版本的音箱现在会逐个更新。'; }],
    [/^Uploading the speaker firmware (.+)…$/,
     function (m, p) { return '正在上传音箱固件 ' + p[0] + '…'; }],
    [/^Uploading the Streamer firmware (.+)…$/,
     function (m, p) { return '正在上传串流主机固件 ' + p[0] + '…'; }],
    [/^Streamer update failed: (.*)\. It keeps running its firmware\.$/,
     function (m, p) { return '串流主机更新失败：' + p[0] + '。它将继续运行现有固件。'; }],
    [/^The Streamer installed (.+) and restarts; this page reloads when it is back\.$/,
     function (m, p) { return '串流主机已安装 ' + p[0] + ' 并正在重启；恢复后本页会自动刷新。'; }],
    [/^Different firmware build from the other speakers \((.+)\): upload the speaker firmware below\.$/,
     function (m, p) { return '编译版本与其他音箱不同（' + p[0] + '）：请在下方上传音箱固件。'; }],
    [/^today (.+)$/, '今天 $1'],
    [/^yesterday (.+)$/, '昨天 $1'],
    [/^calibrated (.+)$/, function (m, p) { return '已校准 ' + APS_I18N_T(p[0]); }],
    [/^EQ saved on (\d+) of (\d+) speakers? \((.+)\)$/,
     function (m, p) { return p[0] + '/' + p[1] + ' 个音箱已保存 EQ（' + APS_I18N_T(p[2]) + '）'; }],
    [/^EQ saved on (\d+) of (\d+) speakers?$/, '$1/$2 个音箱已保存 EQ'],
    [/^Streamer fw (.+)$/, '串流主机固件 $1'],
    [/^Plays (left|right|mono mix)$/, function (m, p) { return '播放' + APS_I18N_T(p[0]); }],
    [/^(\d+) · (\d+) of 8 positions$/, function (m, p) {
      return p[0] + ' · 8 个位置中有 ' + p[1] + ' 个已用';
    }],
    [/^Firmware (.+) · (.+)$/, function (m, p) { return '固件 ' + p[0] + ' · ' + APS_I18N_T(p[1]); }],
    [/^· will update$/, '· 将更新'],
    [/^· updating…$/, '· 更新中…'],
    [/^· update failed$/, '· 更新失败'],
    [/^· update stopped$/, '· 更新已停止'],
    [/^· update by hand$/, '· 手动更新']
  ],
  eq: [
    [/^Silent: this speaker's channel is not in the (.+)-channel stream\.$/,
     function (m, p) { return '静音：此音箱的声道不在 ' + p[0] + ' 声道音频流中。'; }],
    [/^Now playing: decoded channel (\d+) of (\d+) \((.+)\)$/,
     function (m, p) { return '正在播放：解码第 ' + p[0] + ' 声道（共 ' + p[1] + ' 声道，' + p[2] + '）'; }],
    [/^Now playing: mono mix of all (\d+) channels$/,
     function (m, p) { return '正在播放：全部 ' + p[0] + ' 声道的单声道混音'; }],
    [/^No 5\.1\/5\.1\.2 stream playing right now; the choice applies to the next one\.$/,
     '当前没有 5.1/5.1.2 音频流在播放；此选择将用于下一段音频流。'],
    [/^Band (\d+)$/, '频段 $1'],
    [/^Peak \+([\d.]+) dB, may clip at full volume$/,
     function (m, p) { return '峰值 +' + p[0] + ' dB，满音量时可能削波'; }],
    [/^Level (-?[\d.]+) dB$/, '电平 $1 dB'],
    [/^(.+) output muted\.$/, function (m, p) { return APS_I18N_T(p[0]) + '输出已静音。'; }],
    [/^(.+) output unmuted\.$/, function (m, p) { return APS_I18N_T(p[0]) + '输出已取消静音。'; }],
    [/^Live apply failed: (.*)$/, function (m, p) { return '实时应用失败：' + p[0]; }],
    [/^Mute failed: (.*)$/, function (m, p) { return '静音操作失败：' + p[0]; }],
    [/^Speaker: (.*)$/, function (m, p) { return '音箱：' + APS_I18N_T(p[0]); }],
    [/^Loudness: (.*)$/, function (m, p) { return '响度：' + p[0]; }],
    [/^Play Bi-amp with the tweeter on the (LEFT|RIGHT) amplifier output\?$/,
     function (m, p) { return '以双功放播放，并将高音单元接到 ' + (p[0] === 'LEFT' ? '左' : '右') + ' 声道功放输出？'; }],
    [/^Play Mono: BOTH outputs get the full range, so a tweeter wired to one of them gets the bass too\. Continue\?$/,
     '以单声道播放：两个输出都会得到全频段信号，因此接在其中一个输出上的高音单元也会收到低音。继续？'],
    [/^Reset all 24 bands of the (.+) to flat\?$/,
     function (m, p) { return '将' + APS_I18N_T(p[0]) + '的全部 24 个频段重置为平直？'; }],
    [/^(.+) is not playing yet: press Apply or Apply & Save\. Until then nothing is applied while adjusting\.$/,
     function (m, p) { return p[0] + ' 尚未生效：请按“应用”或“应用并保存”。在此之前调节不会生效。'; }],
    [/^The swap is not playing yet: press Apply or Apply & Save\. Until then nothing is applied while adjusting\.$/,
     '交换尚未生效：请按“应用”或“应用并保存”。在此之前调节不会生效。'],
    [/^Applied and saved to NVS\. No restart needed\.$/, '已应用并保存到 NVS。无需重启。'],
    [/^Applied, not saved: a restart goes back to the saved settings\.$/,
     '已应用但未保存：重启后将恢复为已保存的设置。'],
    [/^The two outputs had different filters\. The left output's are shown; Apply & Save in Mono gives both outputs these\.$/,
     '两个输出原先使用不同的滤波器。当前显示左输出的设置；在单声道模式下“应用并保存”会让两个输出都采用这些设置。'],
  ],
  roomeq: [
    [/^Measurements are kept on the Streamer \((.+)\): every browser shows them\.$/,
     function (m, p) { return '测量保存在串流主机上（' + p[0] + '）：所有浏览器都能看到。'; }],
    [/^Measurements are kept in this browser only: this Streamer has no room for them\.$/,
     '测量仅保存在此浏览器中：串流主机没有足够空间。'],
    [/^The EQ of (.+) changed after the last calibration: run Calibrate again \(the EQ changes the level\)\.$/,
     function (m, p) {
       var names = p[0].split(', ').map(function (s) { return APS_I18N_T(s); }).join('、');
       return '以下音箱的 EQ 在上次校准后发生变化：' + names + '。请重新校准（EQ 会改变电平）。';
     }],
    [/^EQ changed after the last calibration: Calibrate again\.$/,
     'EQ 在上次校准后发生变化：请重新校准。'],
    [/^Subwoofer (.+) · crossover (.+) · (.+) (with the high-pass|full range) · microphone at position 1, the seat( · aligned: Calibrate keeps its timing to the fronts)?$/,
     function (m, p) {
       var names = p[2].split(' and ').map(function (s) { return APS_I18N_T(s); }).join('、');
       return '低音炮 · 分频 ' + p[1] + ' · 前置 ' + names + ' ' +
              (p[3] === 'with the high-pass' ? '使用高通' : '全频段') +
              ' · 麦克风位于位置 1（座位处）' +
              (p[4] ? ' · 已对齐：校准会保持其与前置的时序' : '');
     }],
    [/^No subwoofer connected: nothing to align\.$/,
     '未连接低音炮：没有可对齐的对象。'],
    [/^No front speaker \(Front Left, Front Right or Mono mix\) connected: nothing to align\.$/,
     '未连接前置音箱（前置左、前置右或单声道混音）：没有可对齐的对象。'],
    [/^Measuring (.+) \((\d+) of (\d+)\)…$/,
     function (m, p) {
       return '正在测量 ' + APS_I18N_T(p[0]) + '（' + p[1] + '/' + p[2] + '）…';
     }],
    [/^Target: (.+?) · boost at most (.+?) each, (.+?) in all · flatness (.+?)( · narrow filters below 200 Hz)?$/,
     function (m, p) {
       var head;
       if (p[0] === 'a straight line') head = '一条直线';
       else {
         var parts = p[0].split(', '), out = [];
         out.push(APS_I18N_T(parts[0]));
         for (var i = 1; i < parts.length; i++) {
           var t = parts[i], mm;
           if ((mm = /^from (\d+(?:\.\d+)?) Hz$/.exec(t))) out.push('从 ' + mm[1] + ' Hz 起');
           else if ((mm = /^HF fall (.+)$/.exec(t))) out.push('高频衰减 ' + mm[1]);
           else if ((mm = /^LF rise (.+)$/.exec(t))) out.push('低频提升 ' + mm[1]);
           else out.push(t);
         }
         head = out.join('，');
       }
       return '目标：' + head + ' · 每个最多提升 ' + p[1] + '，总计 ' + p[2] +
              ' · 平整度 ' + p[3] + (p[4] ? ' · 200 Hz 以下允许窄滤波器' : '');
     }]
  ],
/* @@RULES-END@@ */
};

/* ---- whole paragraphs whose text is split by <b> tags ---- */

window.AIRPLAY_I18N_BLOCKS = {
  roomeq: [
    ["#help-levels", "<b>所有音箱的电平</b>，以 dBFS RMS 表示，与每张卡片的测量电平相同（同一数值听起来一样响）：<b>测试</b>会从此电平从某只音箱播放 3 秒粉红噪声，经过其 EQ 并加上其电平；<b>校准</b>会让每只音箱播放扫描声，其峰值与噪声峰值相同（比其 RMS 高 12 dB）；扫描声本身不会被调得更响。新音箱的测量电平以此为起点。若某只音箱听起来太轻会给出提示：请提高电平并重新校准。每只音箱都会播放短扫描声；串流主机在接入点时钟上计时，测量其电平，并为每只音箱建议延迟（最远者为 0 ms）和电平（最轻者为 0 dB）。低音炮只得到延迟、没有电平；与前置对齐的低音炮（见下方“低音炮与前置音箱”）会保持与前置的时序。若 Apple TV 已连接，测量时会断开它：之后请重新选择串流主机作为其音频输出。没有新结果时，表格显示每只音箱当前的值：<b>&minus;</b> 和 <b>+</b> 改变其电平（0.5 dB）和延迟（0.1 ms），与音箱页面上的卡片相同；<b>测试</b>会从该音箱播放 3 秒粉红噪声，经过其 EQ，峰值处于所有音箱的电平并加上其自身电平，以便凭听感比较音箱。若某只音箱的 EQ 是在此或从 REW 在上次应用校准之后保存的，会被标记：EQ 会改变其电平，请重新校准。在音箱自身页面保存的 EQ 不会被识别。"],
    ["#help-sweep", "将串流主机放在座位上，麦克风位于耳高，并保持房间安静。与 REW 一样：音箱播放指数扫频（双功放时每个单元各一次，另一个输出静音），电平为卡片上设置的<b>电平</b>，以其 RMS 计（峰值为其高 3 dB）；<b>长度</b>和<b>重复次数</b>（取平均）每翻倍约降低 3 dB 噪声，更长的扫频优于更多次重复。扫频从起始频率的一半扫到结束频率的两倍。旁边的 <b>&#9654; 粉红噪声</b>会以该电平播放 3 秒粉红噪声，音箱 EQ 关闭：试听并用 <b>&minus;</b> 和 <b>+</b> 调节；按 REW 的要求，麦克风应在 &minus;30 到 &minus;12 dBFS RMS 之间，且距满刻度至少 6 dB 余量。每只音箱的电平保存在串流主机上：其扫频和噪声都不会更响。<b>1 2 3 4</b> 在卡片上于该麦克风位置测量，始终关闭 EQ；<b>带 EQ 测量</b>按你选择在播放时测量。<b>导出给 REW</b>将上次测量的脉冲响应保存为 WAV（REW：文件 &rarr; 导入 &rarr; 导入脉冲响应）。它测量音箱在房间中的实际状态，用于校正：其滤波器、电平、极性和延迟不参与，仅保留双功放分频和低音炮低通（它们保护单元）。在应用或保存校正后，<b>带 EQ 测量</b>用于检查：以当前播放状态测量并画在之前的曲线上。请从两到三个相距 40&ndash;60 cm 的位置测量每只音箱。低音炮始终以单声道从 15 到 300 Hz 测量。测量不会改变音箱上的任何设置。"],
    ["#help-graphs", "电平相对于播放电平，因此音箱、单元和位置可以直接比较。卡片图表下方的复选框选择显示内容，其校正使用已勾选的项目。图表显示直达声之后 500 ms 内到达座位的声音：音箱加房间。音箱 EQ 开启时的测量以虚线绘制。串流主机自带的麦克风（INMP441，或 P4 板载麦克风，视编译配置而定）未校准：使用它时曲线到 16 kHz 结束。<b>图表</b>（平滑、窗口、垂直范围）适用于页面上的所有图表，并保存在此浏览器中。串流主机有足够空间时会保存测量（ESP32-P4，或带 16 MB flash 的 S3），因此所有浏览器都能看到；否则仅保存在此浏览器。串流主机会为每个音箱保留一张卡片（每张 96 KB，共 8 张）：卡片满时最早的测量先被删除，未勾选的先于其他。两次测量之间的更改（勾选、目标和滤波器、锁定）会保留在此浏览器中，直到下一次测量或<b>应用并保存</b>将其保存到串流主机。<b>房间 EQ 开关</b>在顶部打开或关闭所有音箱的 EQ，直到重启（不保存；双功放分频保持不变），用于听出差别。"],
    ["#help-align", "用于带低音炮的立体声：低音炮的延迟和极性，使其在分频附近与前置音箱同相叠加。它依次测量前置（前置左、前置右、单声道混音）和低音炮当前播放状态（其 EQ、高通、低通和极性开启），麦克风位于位置 1，全部基于同一时间基准，就像双功放音箱的单元一样。扫频播放时不使用音箱的<b>延迟</b>和<b>电平</b>，因此在此处加入。音乐中的低音主要来自中间，因此前置按它们一起播放来计算。然后它按<b>分频附近</b>对齐，如同 REW 的脉冲对齐：两者都通过分频处的同一带通，能量在此对齐（不是由某个单波决定），并根据该处相位得到使低音炮与前置同相的延迟和极性。它们的<b>首波</b>用于检查：两者失败的方式不同（分频附近房间振铃、首波偏小或前置尖锐双峰），只有当两者一致时才给出建议；否则页面显示<b>此座位处不明确</b>且不提出建议。它不会在座位上寻找最佳合成：在分频附近，房间会改变相位，麦克风移动 10 cm 就会改变哪个延迟或极性合成最好，而整个周期之后合成效果又差不多。座位处的合成会一并显示。测量两次：两次测量若在 0.5 ms 内一致即可应用。分频<b>关闭</b>时，取测量曲线交叉处的频率。低音炮不能在 0 ms 之前播放：若即使如此仍偏晚，其他所有音箱获得差值，因此它们之间的时序保持不变。合成由分别的测量计算；<b>一起测量</b>然后通过串流主机自身的音频流播放扫频，如同音乐（前置和低音炮同时，各自使用其延迟、电平、EQ 和滤波器），并将该合成画在计算合成上：若不同，会说明低音炮在播放中偏晚还是偏早、偏响还是偏轻，以及该改什么。在<b>应用时序</b>之前不会改变；它会设置延迟和低音炮极性，保存在音箱上。此后<b>校准</b>会保持低音炮与前置的时序，直到用于测量的条件变化：手动设置其延迟、其分频、<b>前置音箱</b>设置，或哪只音箱是低音炮。<b>电平</b>比较低音炮在其自身频段（分频频率的 1/3 到 2/3）与前置一起在其频段（分频的 1.5 到 3 倍）的表现，各自经过其滤波器，如同功放设置低音炮电平；<b>应用电平</b>设置其电平（最高 0 dB），当这还不够时会说明需要将其自身功放调高多少。在 5.1 和 5.1.2 中，LFE 跳过低通，前置跳过高通：两个滤波器延迟相同，因此电影中的时序也保持。移动低音炮或更改分频后请重新对齐。"],
    ["#help-target", "仅适用于此音箱，基于其图表上 EQ 关闭时的测量（多个位置取平均）。约 500 Hz 以下它处理房间中所听到的声音并精确削减峰值。与 REW 一样，目标线以上的部分全部削减到目标线；目标线以下，深度不超过<b>每个最多提升 …</b>（REW 的单个最大提升）的凹陷会被提升到目标线，更深的凹陷保持原样，因为反射造成的深凹陷不会因增加功率而填平（每个凹陷单独处理：两个相邻凹陷只有在它们之间曲线至少上升平直度目标时才算两个）。所有滤波器合计不会使任何频率提升超过<b>总计 …</b>（REW 的总最大提升）：当每个限制较高（例如 +12 dB）、总计限制较低（例如 +3 dB）时，深达 12 dB 的凹陷会被提升，但最多提升 3 dB。每个 0 dB：仅削减。窄凹陷从不提升，音箱自身滚降的两端（低于其最低音、高于其分频）也不提升：目标线跨越它们，校正从曲线首次与目标线相交处工作到最后一次相交处。滤波器最窄可以多窄按 REW 设置：<b>允许 200 Hz 以下窄滤波器</b>允许此处 Q 高达 10，用于房间共振（使用平均位置）；200 Hz 以上 Q 最大为 5，或者使用<b>在 200 Hz 以上变化最大 Q</b>时，从 200 Hz 的 10 降到 10 kHz 及以上的 3。没有窄滤波器时，各处 Q 最大为 5。提升永远不会比 Q 3 更窄。<b>允许低搁架</b>和<b>允许高搁架</b>（默认关闭）会在频段端点添加搁架，与 REW 一样，仅当曲线在该处至少半个八度保持在线之上或之下时；旁边的数字是任一方向的最大搁架增益（提升仍受最大提升限制）。<b>匹配范围</b>是滤波器允许作用的总范围（REW 的匹配范围）；在此范围内，曲线与目标线的交点仍决定校正的起止。它可以使用一个输出的全部 24 个频段（但会保留其自身的高通和低通频段；双功放分频不在其中）。在滤波器上方会显示音箱比校正前轻（或响）多少，按<b>校准</b>测量的电平计。<b>平整度目标</b>表示它接近到什么程度：当没有任何点与该线的距离超过该值时停止，并丢弃小于其一半的滤波器；更宽的值（最高 &plusmn;6 dB）会给出更少、更宽的滤波器，对麦克风位置依赖更小。与 REW 一样，它在所有频率处理房间响应（500 ms 窗口），并用 REW 的 Var 平滑；<b>500 Hz 以上直达声</b>则改用音箱自身在该处的声音（随频率变化的窗口）。<b>目标类型</b>与 REW 相同：全频段（低频截止和斜率，0 表示平直）、低频受限（低音管理的 80 Hz 高通）或低音炮，并在其上叠加 REW 的房间曲线（高频衰减、低频提升）。在图表上上下拖动虚线目标线可设置其电平。勾选的<b>锁定</b>会在重新计算时保持该滤波器不变；其他滤波器围绕它拟合。它只从曲线首次达到目标线的位置校正到曲线最后一次达到的位置（与 REW 相同），因此音箱自身的滚降永远不会被提升，也不会超出麦克风范围。<b>目标电平</b>是目标线在 1 kHz 处的位置，按图表刻度（相对播放电平的 dB）：默认（<b>自动</b>）取音箱在 200 Hz 到 2 kHz 之间的典型电平（双功放时为低音单元；低音炮从 35 Hz 起），即其曲线的中位数，因此峰值不会抬高目标线；低于该线的目标线也会削减平坦部分，而不只是峰值；输入其他值可移动目标线，与 REW 一样，高于它的部分全部削减，低于它的部分在最大提升限制内提升。它随音箱卡片保存；<b>自动</b>恢复默认值。图表以测量刻度显示目标线和预期曲线；下方每个输出的电平包含为提升预留余量的衰减。低音炮最多校正到 300 Hz，并通过串流主机的分频器。使用<b>双功放</b>时每个单元获得各自的滤波器，高音单元的电平与低音单元匹配，最多提升<b>总最大提升</b>（滤波器与电平合计）。<b>应用</b>立即将结果发送到音箱，<b>应用并保存</b>还会在重启后保留。在音箱上它会替换其各输出的 EQ 频段和电平，并保留它们的高通和低通频段；其输出、分频、极性和延迟保持不变。在<b>应用并保存</b>之后，<b>带 EQ 测量</b>用于检查：以新 EQ 重新测量音箱（保持麦克风位置不变），图表将该曲线画在之前的曲线上，不再重新计算；双功放音箱按单元分别测量后再一起测量，用绿色对比它们应叠加成的目标，可看出分频处的凹陷或峰值；<b>计算</b>和应用按钮会保持停用，直到某个设置或测量发生变化。之后请在顶部的“电平和延迟”中运行<b>校准</b>，因为校正会改变音箱的电平。"],
    ["#al-help", "用于双功放音箱：其输出的延迟和极性，使低音单元和高音单元在分频附近同相叠加。它按音箱当前播放状态（其 EQ、分频、极性和延迟开启）分别扫描高音单元、低音单元以及两者一起，每次 5.5 秒，从 20 Hz 到 20 kHz，不受上方测量设置影响（那些用于 EQ），并且只看它们的直达声，在房间反射之前。每个单元自身的频段说明其声音何时到达以及以何种极性播放；它们在分频处的相位给出两者之间的精确延迟。建议值会将较早的单元延迟相应时间（0 到 2 ms，步进 0.01 ms）并设置极性。在一个周期的十六分之一以内即已对齐：无需更改。它会经过检查：加入房间噪声后结果必须保持不变，而且在两者一起的扫频中每个单元必须与单独播放时相同。若不一致，测量不明确，不提出建议。请将麦克风放在座位上、耳高，并在扫描期间不要移动。在<b>应用并保存</b>之前不会改变。<b>一起测量两者</b>之后会说明已保存设置是否保持，依据每个单元声音的到达时间：更响的一次运行或麦克风偏移几厘米都不影响。"],
  ],
  pins: [
    ["#pins-help", "<h2>更改引脚</h2>\n<p class='hint'>这些引脚保存在音箱的 NVS 中，可在此修改：修改后按<b>保存</b>并重启音箱即可生效。<b>恢复默认</b>会回到本固件 menuconfig 中的值。错误的引脚可能导致音频、功放或 LED 停止工作：修改前请核对 <b>docs/hardware.md</b> 中的接线。</p>\n<p class='hint'>默认值：I2S 5 / 6 / 4，功放使能 1，WS2812 LED 38，延迟回环 7，MCLK 未使用（-1）。延迟回环必须是 ADC1 引脚（1–10；GPIO 3 为启动配置引脚），且一个 GPIO 只能用于一个功能。</p>\n<p class='hint'>功放使能、LED 和延迟回环已编译进本固件。在 menuconfig 中关闭的功能（TAS5805M I2C、播放按键、同步测试脉冲）不会显示在此；如需使用，请在 menuconfig 中启用并重新编译音箱固件。</p>\n<div class='foot'><a class='btn' href='/eq'>音频 EQ</a><a class='btn' href='/'>设置</a></div>"]
  ],
  speakers: [
    ["#help-speakers", "<b>立体声</b>仅在主音箱对和低音炮上播放；中置和环绕保持静音。5.1 和 5.1.2 会让每个声道只在对应的音箱上播放。Apple TV 会将 Dolby Atmos 和 7.1 作为 5.1.2 发送：环绕对收到环绕声道（7.1 的后置），顶置对收到高度声道（7.1 的侧置）；使用 5.1 时顶置对静音，Atmos 高度声道由环绕音箱播放。没有对应音箱的声道不会被听到。没有吸顶音箱时，请将顶置左/右放在听者旁边。<b>电平：</b>调低较响的音箱，0 dB 为最响。<b>延迟：</b>让其更晚播放；到听者的距离每多 1 m 约为 2.9 ms，因此请延迟较近的音箱。<b>分频：</b>立体声源时低音炮播放分频以下的混音（24 dB/oct），当<b>前置音箱</b>设为“在分频处高通”（默认）时，前置对会得到匹配的高通，因此分频以下的低音只来自低音炮，两者平坦叠加；“全频段”则保留前置的低音。5.1/5.1.2 会让每个声道全频段播放，LFE 直接播放。<b>极性：</b>当低音炮与前置在分频附近相互抵消时设为 180°。使用低音炮自身 EQ 的低通时，请将其移除，否则低音会被削减两次。<b>LFE 增益：</b>5.1/5.1.2 将其 LFE 声道降低 10 dB 混音，接收端再加回 10 dB；+10 dB 是标准值，立体声从不提升。限幅器可防止高音量时提升后的峰值削波。请用音乐设置低音炮电平，使其与其他音箱匹配。<b>EQ</b> 在每只音箱自己的页面上设置。音箱与串流主机在同一 Wi-Fi 上后会自动出现在此处。"],
  ],
};
