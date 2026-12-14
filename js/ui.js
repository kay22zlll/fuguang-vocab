"use strict"
// 浮光記憶 — 畫面與互動

const ICON = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10-6.5z"/></svg>',
  star: '<svg class="star" viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  chev: '<svg viewBox="0 0 24 24" width="14" height="14" style="stroke:currentColor;fill:none;stroke-width:1.6"><path d="M6 9l6 6 6-6"/></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M5 19h4L19 9l-4-4L5 15z"/></svg>',
  spark: '<svg viewBox="0 0 24 24"><path d="M12 3l1.6 5.4L19 10l-5.4 1.6L12 17l-1.6-5.4L5 10l5.4-1.6zM18.5 15.5l.7 2.3 2.3.7-2.3.7-.7 2.3-.7-2.3-2.3-.7 2.3-.7z"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>',
}

const UI = { view: "home", params: {}, history: [], session: null, exReg: [], popFor: null, pendingFav: null, draft: null, busy: false }

// ───────── 路由 ─────────
function go(view, params = {}, push = true) {
  if (push && !(UI.view === view && JSON.stringify(UI.params) === JSON.stringify(params))) UI.history.push({ view: UI.view, params: UI.params })
  if (UI.history.length > 40) UI.history.shift()
  UI.view = view
  UI.params = params
  render()
  window.scrollTo({ top: 0 })
}
function back() {
  const h = UI.history.pop()
  if (h) {
    UI.view = h.view
    UI.params = h.params
    render()
  } else go("home", {}, false)
}
// ───────── 動效 ─────────
// 每次畫面更新只用一種動態：換頁＝浮起、下一題＝橫向翻頁、作答＝只動答案本身、
// 展開＝向下揭開；同一頁的資料更新（同步、調整數字）不再整頁重播淡入。
const RM = matchMedia("(prefers-reduced-motion: reduce)")
const MOTION = { view: null, key: null }
// 練習流程中「第幾題」：題號改變就是翻到下一題
function stepKey() {
  if (UI.view === "study") return !UI.session ? null : UI.session.done ? "done" : UI.session.i
  if (UI.view === "sort") return !UI.sort ? null : UI.sort.i >= UI.sort.list.length ? "done" : UI.sort.i
  if (UI.view === "placement") return !UI.placement ? null : UI.placement.i >= UI.placement.items.length ? "done" : UI.placement.i
  return null
}
function render(anim) {
  if (typeof anim !== "string") anim = undefined
  const key = stepKey()
  if (anim === undefined) {
    if (UI.view !== MOTION.view) anim = "nav"
    else if (key !== MOTION.key && key != null) anim = key === "done" ? "finale" : typeof MOTION.key === "number" && key < MOTION.key ? "prev" : "next"
    else anim = ""
  }
  MOTION.view = UI.view
  MOTION.key = key
  const flip = (anim === "next" || anim === "prev") && document.startViewTransition && !RM.matches && !document.hidden && $("#app .q-progress")
  if (!flip) return paint(anim)
  const root = document.documentElement
  root.dataset.vt = anim
  try {
    const t = document.startViewTransition(() => paint(anim))
    t.finished.finally(() => {
      if (root.dataset.vt === anim) delete root.dataset.vt
    })
  } catch {
    delete root.dataset.vt
    paint(anim)
  }
}
function paint(anim) {
  closePop()
  UI.exReg = []
  const fn = VIEWS[UI.view] || VIEWS.home
  $("#app").innerHTML = `<div class="view"${anim ? ` data-anim="${anim}"` : ""}>${fn(UI.params)}</div>`
  for (const b of $$("nav.bottom button")) {
    const on = b.dataset.nav === navOf(UI.view)
    b.classList.toggle("on", on)
    if (on) b.setAttribute("aria-current", "page")
    else b.removeAttribute("aria-current")
  }
  // 自訂的 role="button"（例句、字卡）也要能用鍵盤聚焦
  for (const el of $$('#app [role="button"]:not([tabindex])')) el.tabIndex = 0
  document.body.classList.toggle("in-session", UI.view === "study" || UI.view === "placement" || UI.view === "sort")
  if (anim === "next" || anim === "prev" || anim === "finale") window.scrollTo({ top: 0 })
  AFTER[UI.view]?.(UI.params)
  if (anim === "finale") countUp()
}
// 結算數字從 0 數上來（減少動態時直接顯示）
function countUp() {
  if (RM.matches) return
  for (const el of $$("[data-count]")) {
    const to = +el.dataset.count
    if (!(to > 0)) continue
    const t0 = performance.now() + 220
    const dur = 1100
    el.textContent = "0"
    const step = (now) => {
      const k = Math.min(1, Math.max(0, (now - t0) / dur))
      el.textContent = Math.round(to * (1 - Math.pow(2, -10 * k)))
      if (k < 1 && el.isConnected) requestAnimationFrame(step)
      else el.textContent = to
    }
    requestAnimationFrame(step)
  }
}
const navOf = (v) => ({ word: "search", addword: "search", folder: "favs" })[v] || v
function rerenderPart(sel, html) {
  const el = $(sel)
  if (el) el.innerHTML = html
}
// action = { label, fn }：在提示裡放一顆按鈕（例如「復原」），點了就執行並關掉提示
function toast(msg, ms = 2600, action) {
  $("#toast")?.remove()
  const t = document.createElement("div")
  t.id = "toast"
  t.textContent = msg
  t.setAttribute("role", "status")
  if (action) {
    const b = document.createElement("button")
    b.type = "button"
    b.className = "toast-act"
    b.textContent = action.label
    b.addEventListener("click", (e) => {
      e.stopPropagation()
      t.remove()
      action.fn()
    }, { once: true })
    t.append(b)
  }
  document.body.append(t)
  setTimeout(() => {
    t.classList.add("out")
    setTimeout(() => t.remove(), 260)
  }, ms)
}

// ───────── 共用片段 ─────────
function topbar() {
  const l = langInfo(S.settings.lang)
  return `<header class="topbar">
    <div class="brand"><b role="heading" aria-level="1">浮光記憶</b><i>Lumen Lexicon</i><span id="sync-dot" data-state="${S.online ? syncState : "local"}" title="${S.online ? "已與雲端同步" : "目前只存在這台裝置"}"></span></div>
    <button class="lang-chip" data-act="langSheet" aria-label="切換語言"><span class="latin">${esc(l.native || l.name)}</span>${esc(l.name)}${ICON.chev}</button>
  </header>`
}
function backbar(title = "", right = "") {
  return `<div class="row between" style="margin-bottom:14px"><button class="icon-btn" data-act="back" aria-label="返回">${ICON.back}</button>
    <div class="eyebrow" style="flex:1;text-align:center">${esc(title)}</div><div class="row" style="gap:8px">${right || '<span style="width:40px"></span>'}</div></div>`
}
const isJa = (lang) => lang === "ja" || /^ja/.test(lang)
const wcls = (lang) => (isJa(lang) ? "ja" : /^(zh|ko|th|ar|hi)/.test(lang) ? "zhfont" : "")
const displayWord = (w, lang) => (lang === "de" ? keysOf(w, lang)[0] : w.w)
function playBtn(text, tag, cls = "icon-btn sm") {
  return `<button class="${cls}" data-act="say" data-text="${esc(text)}" data-tag="${esc(tag)}" aria-label="播放">${ICON.play}</button>`
}
function statusPill(lang, id) {
  const st = statusOf(rec(id, lang))
  return `<span class="status-pill ${st.key}">${st.label}</span>`
}
// 例句：每個字都可點
function exampleHTML(ex, lang, word, opts = {}) {
  const i = UI.exReg.push({ ex, lang, word }) - 1
  const toks = tokenize(ex, lang)
  const target = word ? new Set(targetIndexes(word, toks, ex, lang)) : new Set()
  const body = toks
    .map((t, k) => (t.word ? `<span class="tok${target.has(k) ? " target" : ""}" data-act="tok" data-x="${i}" data-k="${k}">${esc(t.text)}</span>` : esc(t.text)))
    .join("")
  const fav = isSentFav(lang, ex.s)
  return `<div class="example">
    <div class="ex-text ${isJa(lang) ? "ja" : ""}">${body}</div>
    <div class="ex-actions">${playBtn(ex.s, preferredTag(lang))}
      ${opts.noFav ? "" : `<button class="icon-btn sm ${fav ? "on" : ""}" data-act="favSent" data-x="${i}" aria-label="收藏例句">${ICON.star}</button>`}</div>
    ${ex.zh ? `<div class="ex-zh">${esc(ex.zh)}</div>` : ""}
  </div>`
}

// ───────── 首頁 ─────────
function planCounts(lang) {
  const N = S.settings.daily
  const due = dueList(lang).length
  const pool = newPool(lang).length
  let nNew = Math.round(N * S.settings.newRatio)
  let nRev = N - nNew
  if (due < nRev) (nNew += nRev - due, (nRev = due))
  if (pool < nNew) ((nRev = Math.min(due, nRev + nNew - pool)), (nNew = pool))
  return { nNew, nRev, due, pool }
}
function newPool(lang) {
  const b = bank(lang)
  if (!b) return []
  const tags = S.settings.book?.[lang] || []
  // 收藏待學的字只有在符合目前「出題範圍」時才優先出題（選了多益，就不會冒出自訂單字）
  const fav = favQueue(lang).filter((w) => !tags.length || w.t?.some((t) => tags.includes(t)))
  const favIds = new Set(fav.map((w) => w.id))
  // 依「你認識這個字的機率」分三區（英文用詞彙量模型，其他語言用等級測驗結果）：
  //   學習區（機率 15%–65%）：就在你程度邊界上、最值得學的字 → 先出
  //   挑戰區（低於 15%）：比你目前程度難的字 → 接著出
  //   大概已會（高於 65%）→ 排到最後
  // 每一區內由常用到罕用
  const zone = [], hard = [], later = []
  const presumed = S.settings.skipPresumed
  for (const w of b.words) {
    if (favIds.has(w.id) || rec(w.id, lang)) continue
    if (tags.length && !w.t?.some((t) => tags.includes(t))) continue
    const p = pPrior(lang, w)
    if (presumed && p > 0.65) later.push(w)
    else if (lang === "en" && p < 0.15) hard.push(w)
    else zone.push(w)
  }
  const byR = (a, c) => (a.r || 99999) - (c.r || 99999)
  zone.sort(byR)
  hard.sort(byR)
  later.sort((a, c) => byR(c, a)) // 已會的字裡，先出比較難的
  return [...fav, ...zone, ...hard, ...later]
}
function bookTags(lang) {
  const b = bank(lang)
  const seen = new Map()
  for (const w of b?.words || []) for (const t of w.t || []) seen.set(t, (seen.get(t) || 0) + 1)
  const order = ["TOEIC", "IELTS", ...LEVEL_ORDER, "自訂", "AI"]
  return [...seen.keys()].sort((a, c) => (order.indexOf(a) + 1 || 99) - (order.indexOf(c) + 1 || 99))
}
const TAG_NAME = { TOEIC: "多益", IELTS: "雅思" }

const VIEWS = {}
VIEWS.home = () => {
  const lang = S.settings.lang
  const b = bank(lang)
  if (!b) {
    loadBank(lang).then(render)
    return topbar() + `<div class="empty"><span class="spinner"></span><p>正在載入字庫…</p></div>`
  }
  const c = counts(lang)
  const st = streak()
  const p = planCounts(lang)
  const tags = bookTags(lang)
  const sel = S.settings.book?.[lang] || []
  const favN = favQueue(lang).filter((w) => !sel.length || w.t?.some((t) => sel.includes(t))).length
  const total = p.nNew + p.nRev
  const ratioPct = Math.round(S.settings.newRatio * 100)
  let html = topbar()
  if (!b.words.length) {
    return (
      html +
      `<section class="card rim stack" style="text-align:center;padding:30px 20px">
        <div class="empty" style="padding:0"><div class="big">${esc(langInfo(lang).native || "")}</div></div>
        <h2>${esc(langInfo(lang).name)}的字庫還是空的</h2>
        <p class="muted" style="margin:0">${HAS_AI ? "讓 Claude 先準備 15 個最常用的入門單字，或自己輸入想學的字。" : "自己輸入想學的字，就能開始學習。"}</p>
        <div class="row" style="justify-content:center">${HAS_AI ? `<button class="metal" data-act="aiExpand">${ICON.spark}AI 產生入門單字</button>` : ""}
        <button class="ghost" data-act="addWord">${ICON.plus}自己輸入</button></div>
      </section>`
    )
  }
  html += `<section class="card rim altar" id="altar">
    <div class="streak-num num">${st}</div>
    <div class="streak-label">連續學習天數</div>
    <div class="dial">
      <button class="dial-btn" data-act="daily" data-d="-5" aria-label="減少">${ICON.down}</button>
      <div><div class="dial-num num">${S.settings.daily}</div><div class="faint" style="letter-spacing:.2em">每次單字數</div></div>
      <button class="dial-btn" data-act="daily" data-d="5" aria-label="增加">${ICON.up}</button>
    </div>
    <div class="mix">
      <label class="faint" for="ratio" style="letter-spacing:.16em">新單字與複習的比例</label>
      <input id="ratio" type="range" min="0" max="100" step="10" value="${ratioPct}" data-input="ratio">
      <div class="mix-bar"><span style="width:${ratioPct}%"></span><span style="width:${100 - ratioPct}%"></span></div>
      <div class="mix-legend"><span>新單字 ${ratioPct}%</span><span>複習 ${100 - ratioPct}%</span></div>
    </div>
    <p class="muted num" style="margin:14px 0 18px;font-size:calc(14 * var(--k))">這次會出 <b style="color:var(--gold)">${p.nNew}</b> 個新單字、<b style="color:var(--gold)">${p.nRev}</b> 個複習<br>
      <span class="faint">待複習 ${p.due} 個${favN ? `・收藏待學 ${favN} 個（優先出題）` : ""}</span></p>
    <button class="metal solid wide" data-act="start" ${total ? "" : "disabled"}>${total ? "開始學習" : "今天沒有可以學的字了"}</button>
  </section>
  <div class="tiles" style="margin-top:14px">
    <div class="tile"><b class="num">${c.learned}</b><span>累計學會</span></div>
    <div class="tile"><b class="num">${c.learning}</b><span>學習中</span></div>
    <div class="tile"><b class="num">${c.known + c.mastered}</b><span>已熟悉</span></div>
  </div>
  <p class="faint" style="margin:8px 4px 0">「累計學會」只算原本不會、撐過 1、2、4 天複習的字；原本就熟悉的字不列入。</p>`
  html += progressCardHTML(lang)
  if (tags.length > 1) {
    html += `<div class="section-title" style="margin-top:22px"><h3>出題範圍</h3><span class="faint">可複選</span></div>
    <div class="chips" style="margin-top:10px">
      <button type="button" class="ghost ${sel.length ? "" : "on"}" aria-pressed="${!sel.length}" data-act="book" data-tag="">全部</button>
      ${tags.map((t) => `<button type="button" class="ghost ${sel.includes(t) ? "on" : ""}" aria-pressed="${sel.includes(t)}" data-act="book" data-tag="${esc(t)}">${esc(TAG_NAME[t] || t)}</button>`).join("")}
    </div>`
  }
  if (lang === "en") {
    const sc = predictScores()
    const pl = S.settings.placement?.en
    html += `<div class="section-title" style="margin-top:24px"><h3>分數預測</h3><button class="ghost" data-act="placement">${pl ? "重新測驗程度" : "做程度測驗"}</button></div>
    <section class="card" style="margin-top:10px">
      <div class="score">
        <div><div class="eyebrow">TOEIC 多益</div><div class="big num">${sc.toeic}</div><div class="meter"><i style="width:${(sc.ct * 100).toFixed(0)}%"></i></div><div class="faint">多益字掌握 ${(sc.ct * 100).toFixed(0)}%</div></div>
        <div><div class="eyebrow">IELTS 雅思</div><div class="big num">${sc.ielts.toFixed(1)}</div><div class="meter"><i style="width:${(sc.ci * 100).toFixed(0)}%"></i></div><div class="faint">雅思字掌握 ${(sc.ci * 100).toFixed(0)}%</div></div>
      </div>
      <p class="faint" style="margin:14px 0 0">依你對多益（${bank("en").words.filter((w) => w.t?.includes("TOEIC")).length} 字）與雅思（${bank("en").words.filter((w) => w.t?.includes("IELTS")).length} 字）字庫的掌握度推估，只反映詞彙面向。目前推估你的英文字彙量約 ${(Math.round(enTheta() / 100) * 100).toLocaleString()} 字（程度測驗＋你每次按的認識／模糊／不認識，會持續更新）。${pl ? "" : "做完程度測驗會更準。"}</p>
    </section>`
  } else if (hasPlacement(lang)) {
    html += `<div class="section-title" style="margin-top:24px"><h3>程度預測</h3><button class="ghost" data-act="placement">${S.settings.placement?.[lang] ? "重新測驗程度" : "做程度測驗"}</button></div>${levelCard(lang)}`
  } else {
    html += `<div class="section-title" style="margin-top:24px"><h3>程度預測</h3></div><section class="card" style="margin-top:10px"><p class="faint" style="margin:0">字庫裡的字還沒有等級。用「AI 擴充」加入的新字會附上 CEFR 等級，之後就能做程度測驗。</p></section>`
  }
  html += `<div class="section-title" style="margin-top:24px"><h3>這一週</h3><button class="ghost" data-nav="calendar">看日曆</button></div>
    <section class="card" style="margin-top:10px">${weekStrip()}</section>`
  return html
}
function heat(q) {
  return q >= 30 ? "l3" : q >= 12 ? "l2" : q > 0 ? "l1" : ""
}
function weekStrip() {
  const t = today()
  const names = ["日", "一", "二", "三", "四", "五", "六"]
  let html = '<div class="week">'
  for (let d = t - 6; d <= t; d++) {
    const s = daySummary(dayStr(d))
    const dow = new Date(d * DAY).getUTCDay()
    html += `<div>${names[dow]}<i class="${heat(s.q)} ${d === t ? "today" : ""}" title="${dayStr(d)}：${s.q} 題"></i></div>`
  }
  return html + "</div>"
}

// ───────── 學習流程 ─────────
// 從例句中挑一句找得到目標字的，作為填空題
// 目標字在句子裡出現的位置，分成一段一段（片語可能跨好幾個字，中間只隔空白）
function targetRuns(toks, idx) {
  const runs = []
  for (const i of idx) {
    const last = runs.at(-1)
    if (last && toks.slice(last.at(-1) + 1, i).every((t) => !t.word)) last.push(i)
    else runs.push([i])
  }
  return runs
}
// 挖空只挖一個位置；同一個字在句中出現兩次以上時，其他位置也遮起來，免得直接看到答案。
// 挑例句的優先順序：目標字只出現一次 > 有中文翻譯 > （打字填空）完整句子而不是兩三個字的片語
function pickCloze(w, lang, forTyping = false) {
  let best = null
  for (const ex of shuffle(examplesOf(w, lang).filter((e) => e.s))) {
    const toks = tokenize(ex, lang)
    const idx = targetIndexes(w, toks, ex, lang)
    if (!idx.length) continue
    const runs = targetRuns(toks, idx)
    const words = toks.filter((t) => t.word).length
    const score = (runs.length === 1 ? 4 : 0) + (ex.zh ? 2 : 0) + (forTyping && words >= 5 ? 1 : 0)
    if (!best || score > best.score) best = { score, cz: { ex, toks, idx: runs[0], dup: runs.slice(1).flat() } }
  }
  return best?.cz || null
}
const isDup = (cz, k) => !!cz.dup?.includes(k)
const answerText = (cz) => cz.toks.slice(cz.idx[0], cz.idx.at(-1) + 1).map((t) => t.text).join("")
const blankedText = (cz) => cz.toks.map((t, k) => (k === cz.idx[0] || isDup(cz, k) ? "___" : k > cz.idx[0] && k <= cz.idx.at(-1) ? "" : t.text)).join("")

// 首頁的字庫進度：每個字庫（多益、雅思；其他語言是各等級）一條進度條
// 已學會＝標為認識的字＋撐過 1、2、4 天複習的字；學習中＝學過但還在複習；未學＝還沒碰過
// 百分比＝（已學會＋學習中）÷ 總字數
function progressCardHTML(lang) {
  const show = ["TOEIC", "IELTS", ...LEVEL_ORDER]
  const tags = bookTags(lang).filter((t) => show.includes(t))
  if (!tags.length) return ""
  const stat = Object.fromEntries(tags.map((t) => [t, { done: 0, doing: 0, total: 0 }]))
  for (const w of bank(lang).words) {
    const r = rec(w.id, lang)
    for (const t of w.t || []) {
      const st = stat[t]
      if (!st) continue
      st.total++
      if (!r) continue
      if (r.s === -1 || r.s >= LEARNED_STAGE) st.done++
      else st.doing++
    }
  }
  const rows = tags
    .map((t) => {
      const { done, doing, total } = stat[t]
      const pct = total ? Math.round(((done + doing) / total) * 100) : 0
      const rest = total - done - doing
      return `<div class="prog-row">
      <div class="row between"><b>${esc(TAG_NAME[t] || t)}</b><span class="num"><b style="color:var(--gold);font-size:calc(18 * var(--k))">${pct}%</b> <span class="faint">已學</span></span></div>
      <div class="prog-bar" role="img" aria-label="${esc(TAG_NAME[t] || t)}已學 ${pct}%"><span class="done" style="width:${total ? (done / total) * 100 : 0}%"></span><span class="doing" style="width:${total ? (doing / total) * 100 : 0}%"></span></div>
      <div class="row between"><span class="faint num" style="font-size:calc(13 * var(--k))">已學會 ${done}・學習中 ${doing}・未學 ${rest} / ${total}</span>
        ${rest ? `<button class="ghost compact" style="padding:4px 12px;font-size:calc(13 * var(--k))" data-act="startSort" data-tag="${esc(t)}">快速分類</button>` : ""}</div>
    </div>`
    })
    .join("")
  return `<div class="section-title" style="margin-top:22px"><h3>字庫進度</h3></div>
  <section class="card stack" style="margin-top:10px;gap:16px">${rows}</section>`
}
const QUIZ_TYPES = [["cloze", "例句填空"], ["meaning", "看單字選中文"], ["type", "打字填空"], ["recall", "中翻英打字"], ["listen", "聽音打字"]]
// 可複選；舊版只存單一種 quizType，沿用它當預設
function quizTypesSel() {
  const t = S.settings.quizTypes?.length ? S.settings.quizTypes : [S.settings.quizType || "cloze"]
  const ok = t.filter((x) => QUIZ_TYPES.some(([v]) => v === x))
  return ok.length ? ok : ["cloze"]
}
function quizTypeTabs() {
  const sel = quizTypesSel()
  return `<div class="stack" style="align-items:center;gap:8px;margin:0 0 16px">
    <span class="faint" style="letter-spacing:.16em;font-size:calc(13 * var(--k))">測驗方式・可複選，選多種會混合出題</span>
    <div class="chips" style="justify-content:center;width:100%">${QUIZ_TYPES.map(([v, l]) => `<button type="button" class="ghost ${sel.includes(v) ? "on" : ""}" aria-pressed="${sel.includes(v)}" data-act="quizType" data-v="${v}">${l}</button>`).join("")}</div>
  </div>`
}
// 拼字題用的例句：優先挑有翻譯、完整的句子
const clozeFor = (s, w, lang) => pickCloze(w, lang, true)
function buildSession(lang, mode = "daily", words = null) {
  let items = []
  if (mode === "daily") {
    const p = planCounts(lang)
    const reviews = shuffle(dueList(lang).slice(0, p.nRev)).map((w) => ({ w, kind: "review", lang }))
    const news = newPool(lang).slice(0, p.nNew).map((w) => ({ w, kind: "new", lang }))
    // 新字的「熟悉度確認」平均分散在前段，測驗會延後幾題才出現，複習題穿插其中
    const total = reviews.length + news.length
    const span = Math.max(news.length, Math.ceil(total * 0.7))
    const slots = new Map(news.map((n, k) => [Math.floor((k * span) / Math.max(1, news.length)), n]))
    const a = reviews.slice()
    const n = news.slice()
    for (let k = 0; k < total; k++) {
      if (slots.has(k) && n.length) items.push(n.shift())
      else if (a.length) items.push(a.shift())
      else if (n.length) items.push(n.shift())
    }
  } else {
    const t = today()
    items = shuffle(words).map(({ w, lang: l }) => {
      const r = rec(w.id, l)
      const kind = !r ? "new" : r.s >= 0 && r.s < MASTERED && r.d <= t ? "review" : "practice"
      return { w, kind, lang: l }
    })
  }
  // 複習、練習的字：拼字和選中文意思各一題，兩題之間隔幾題
  items = withSecondParts(items)
  const s = { lang, mode, items, i: 0, results: [], learned: [], done: false, dxPending: null, pending: {} }
  for (const it of items) it.cz = clozeFor(s, it.w, it.lang)
  return s
}
const PARTS = ["spell", "meaning"]
const otherPart = (p) => (p === "spell" ? "meaning" : "spell")
function withSecondParts(items) {
  const out = items.map((it) => (it.kind === "new" ? it : { ...it, part: PARTS[Math.floor(Math.random() * 2)] }))
  const seconds = out.filter((it) => it.kind !== "new").map((it) => ({ ...it, part: otherPart(it.part), second: true }))
  // 第二題排在第一題後面 3～6 題；放不下的接到最後，並避免和第一題緊貼
  let tail = []
  for (const sec of seconds.reverse()) {
    const k = out.findIndex((x) => x.w === sec.w && !x.second)
    const pos = k + 3 + Math.floor(Math.random() * 4)
    if (pos < out.length) out.splice(pos, 0, sec)
    else tail.push(sec)
  }
  tail = shuffle(tail)
  for (let i = 0; i < tail.length; i++) {
    const prev = i ? tail[i - 1] : out.at(-1)
    if (prev && prev.w === tail[i].w) {
      const j = tail.findIndex((t, n) => n > i && t.w !== tail[i].w)
      if (j > 0) [tail[i], tail[j]] = [tail[j], tail[i]]
    }
  }
  return [...out, ...tail]
}
// 一開始就請 Claude 檢查每一題的干擾選項（分批、同時進行）；已檢查過的句子直接用存好的結果
function requestDx(s, items = s.items) {
  if (!s.quizTypes) return // 例句選擇題已停用，不需要 AI 檢查干擾選項
  const need = new Map()
  for (const it of items) {
    if (!it.cz) continue
    const key = dxKey(it.w, it.cz.ex)
    if (DX[it.lang]?.[key]) continue
    const cands = sameClassCandidates(it.w, it.lang)
    if (cands.length < 5) continue
    const arr = need.get(it.lang) || []
    if (!arr.some((x) => x.key === key)) arr.push({ key, blanked: blankedText(it.cz), answer: answerText(it.cz), w: it.w, cands })
    need.set(it.lang, arr)
  }
  const jobs = []
  for (const [lang, arr] of need) for (let i = 0; i < arr.length; i += 6) jobs.push(aiDistractors(lang, arr.slice(i, i + 6)).catch((e) => (s.dxError = e?.code || "x")))
  if (!jobs.length) return
  // 已有進行中的請求就一起等（補進來的新字也會等到 AI 選項）
  const p = Promise.all([s.dxPending, ...jobs]).then(() => {
    if (s.dxPending === p) s.dxPending = null
  })
  s.dxPending = p
}
// 詞性歸類（各語言標記不同：英德西用 n./v./adj.，日文用 名/動/他/自/形/形動）
const POS_GROUP = { "n.": "n", "名": "n", "代": "n", "pron.": "n", "v.": "v", "vt.": "v", "vi.": "v", "動": "v", "他": "v", "自": "v", "adj.": "a", "形": "a", "形動": "a", "adv.": "d", "副": "d" }
// 選項顯示的是第一個字義，所以用第一個詞性來比
const posGroups = (w) => new Set((w.p || []).slice(0, 1).map((p) => POS_GROUP[p] || p))
function meaningDistractors(w, lang) {
  const b = bank(lang)
  const myIdx = b.words.indexOf(w)
  const mine = shortZh(w.zh)
  const chars = new Set(mine)
  const used = new Set([mine])
  const picks = []
  const myPos = posGroups(w)
  const pool = shuffle(b.words.map((c, i) => [c, i]).filter(([c]) => c !== w).sort((a, c) => Math.abs(a[1] - myIdx) - Math.abs(c[1] - myIdx)).slice(0, 400))
  // 先挑同詞性的字，不然看詞性就能猜出答案（「n.」的字卻配三個動詞）；不夠三個再用其他詞性補
  const samePos = ([c]) => !myPos.size || [...posGroups(c)].some((p) => myPos.has(p))
  for (const pass of [samePos, () => true]) {
    for (const [c] of pool) {
      if (!pass([c])) continue
      const z = shortZh(c.zh)
      if (!z || used.has(z)) continue
      // 中文意思不能和答案太接近（共用兩個以上的字就跳過）
      let common = 0
      for (const ch of z) if (chars.has(ch)) common++
      if (common >= 2) continue
      used.add(z)
      picks.push({ w: c, label: z })
      if (picks.length === 3) return picks
    }
  }
  return picks
}
function buildQuestion(it) {
  const { w, lang, cz } = it
  // 拼字：例句挖空，播放例句聲音，聽到的字拼出來；沒有可挖空的例句就聽單字發音拼
  if (it.part === "spell") {
    if (cz) {
      const ans = answerText(cz)
      return { type: "type", ...cz, answer: ans, accept: [ans, ...acceptForms(w, lang)] }
    }
    return { type: "listen", answer: typedAnswer(w, lang), accept: acceptForms(w, lang), ex: examplesOf(w, lang).find((e) => e.s && e.zh) || null }
  }
  if (false) {
    const ai = DX[lang]?.[dxKey(w, cz.ex)]
    let ds = ai ? ai.map((d) => ({ w: wordById(d.id, lang), label: d.form })).filter((d) => d.w) : []
    const byAI = ds.length >= 3
    if (!byAI) ds = fallbackDistractors(w, lang, 3, cz)
    if (ds.length >= 3) {
      const ans = answerText(cz)
      // 空格在句首時，選項的大小寫要一致，不能只有答案是大寫
      const atStart = !cz.toks.slice(0, cz.idx[0]).some((t) => t.word)
      const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1)
      if (atStart && ans.charAt(0) !== ans.charAt(0).toLowerCase()) ds = ds.map((d) => ({ ...d, label: cap(d.label) }))
      return { type: "cloze", ...cz, byAI, options: shuffle([{ w, label: ans, correct: true }, ...ds.slice(0, 3)]) }
    }
  }
  // 沒有可挖空的例句：改問中文意思
  return { type: "meaning", options: shuffle([{ w, label: shortZh(w.zh) || w.zh, correct: true }, ...meaningDistractors(w, lang)]) }
}
// 進入作答時才組題，讓 Claude 的檢查結果有時間回來；最多等 9 秒，否則用保底規則出題
function ensureQ(it) {
  if (it.q || it.phase !== "quiz") return
  const s = UI.session
  const ready = !it.cz || DX[it.lang]?.[dxKey(it.w, it.cz.ex)] || !s.dxPending
  if (ready) {
    it.q = buildQuestion(it)
    return
  }
  if (it.waiting) return
  it.waiting = true
  Promise.race([s.dxPending, sleep(9000)]).then(() => {
    it.waiting = false
    it.q = buildQuestion(it)
    if (UI.view === "study" && cur() === it) render()
  })
}
function startSession(session) {
  if (!session.items.length) return toast("目前沒有可以出題的單字")
  UI.session = session
  prepItem()
  go("study", {}, false)
  const it = cur()
  if (it?.phase === "triage" && S.settings.autoplay) sayWord(it.w, it.lang, preferredTag(it.lang))
}
function cur() {
  const s = UI.session
  return s?.items[s.i]
}
function prepItem() {
  const it = cur()
  if (!it) return
  it.phase = it.kind === "new" && !it.triage ? "triage" : "quiz"
}
// 確認熟悉度後，這個字的測驗往後延 2～4 題，避免剛看完就考
function deferQuiz() {
  const s = UI.session
  const it = cur()
  it.phase = "triaged"
  const after = s.items.length - (s.i + 1)
  const gap = after <= 2 ? after : 2 + Math.floor(Math.random() * Math.min(3, after - 1))
  const first = PARTS[Math.floor(Math.random() * 2)]
  const base = { w: it.w, lang: it.lang, kind: "new", triage: it.triage, cz: it.cz }
  s.items.splice(s.i + 1 + gap, 0, { ...base, part: first })
  const gap2 = Math.min(s.items.length, s.i + 1 + gap + 3 + Math.floor(Math.random() * 3))
  s.items.splice(gap2, 0, { ...base, part: otherPart(first), second: true })
  nextItem()
}
// 按「認識」：直接記為已熟悉、不出測驗，並從字庫補一個新字進來，維持這次的題量
// 按錯可以在幾秒內「復原」：紀錄、統計都還原，這張字卡回到眼前
function skipKnown(it) {
  const s = UI.session
  const prev = rawRec(it.w.id, it.lang)
  it.phase = "triaged"
  setRec(it.lang, it.w.id, { s: -1, d: 0, o: "k", c: 1, l: today() })
  logAnswer(it.lang, "new", true, false)
  logWord(it.lang, "new")
  const result = { w: it.w, lang: it.lang, kind: "new", correct: true, skipped: true }
  s.results.push(result)
  let refill = null
  if (s.mode === "daily") {
    const inSession = new Set(s.items.map((x) => x.lang + x.w.id))
    const w = newPool(it.lang).find((x) => !inSession.has(it.lang + x.id))
    if (w) {
      refill = { w, lang: it.lang, kind: "new", cz: clozeFor(s, w, it.lang) }
      s.items.push(refill)
    }
  }
  nextItem()
  toast(`已標為認識：${it.w.w}`, 5000, { label: "復原", fn: () => undoKnown(s, it, prev, result, refill) })
}
function undoKnown(s, it, prev, result, refill) {
  S.prog[it.lang] = S.prog[it.lang] || {}
  // 原本沒有紀錄的字設回「待學」，它就會回到新字池（不直接刪除，雲端合併才不會把它加回來）
  S.prog[it.lang][it.w.id] = prev ? { ...prev, t: Date.now() } : { s: QUEUED, d: 0, c: 0, x: 0, o: "n", t: Date.now() }
  saveProg(it.lang, it.w.id)
  logAnswer(it.lang, "new", true, false, -1)
  logWord(it.lang, "new", -1)
  const ri = s.results.indexOf(result)
  if (ri >= 0) s.results.splice(ri, 1)
  if (UI.session !== s || s.done || UI.view !== "study") return toast("已復原")
  const fi = refill ? s.items.indexOf(refill) : -1
  if (fi > s.i) s.items.splice(fi, 1)
  s.items.splice(s.i, 0, { w: it.w, lang: it.lang, kind: "new", cz: it.cz })
  prepItem()
  render("prev")
  if (S.settings.autoplay) sayWord(it.w, it.lang, preferredTag(it.lang))
}
function stepCount(s) {
  const pendingTriage = s.items.filter((x) => x.kind === "new" && !x.triage).length
  return s.items.length + pendingTriage * 2
}
// 進度以「字」計：一個字的每一題都做完才算完成；標為認識的字不算（會補一個新字進來，總數不變）
// 答錯插入的「再試一次」不算進總數，另外標成「＋N 再練」
function wordProgress(s) {
  // 每個字：共幾步（還沒分類的新單字之後會多兩題測驗）、已做完幾步
  const per = new Map()
  s.items.forEach((x, i) => {
    if (x.kind === "retry") return
    const key = x.lang + "|" + x.w.id
    const p = per.get(key) || { n: 0, d: 0 }
    p.n += x.kind === "new" && !x.triage ? 3 : 1
    if (i < s.i) p.d += x.kind === "new" && !x.triage ? 3 : 1
    per.set(key, p)
  })
  const skipped = new Set(s.results.filter((r) => r.skipped).map((r) => r.lang + "|" + r.w.id))
  let total = 0, done = 0, frac = 0
  for (const [key, p] of per) {
    if (skipped.has(key)) continue
    total++
    if (p.d >= p.n) done++
    frac += p.d / p.n
  }
  const retries = s.items.slice(s.i + 1).filter((x) => x.kind === "retry").length
  // 進度條也以字計（做完一個字的幾分之幾），而且只往前不倒退
  s.bar = Math.max(s.bar || 0, total ? frac / total : 0)
  return { total, done, retries }
}

VIEWS.study = () => {
  const s = UI.session
  if (!s) return VIEWS.home()
  if (s.done) return summaryView(s)
  const it = cur()
  const w = it.w
  const lang = it.lang
  const wp = wordProgress(s)
  const kindLabel = { new: it.triage ? "新單字測驗" : "新單字", review: "複習", practice: "練習", retry: "再試一次" }[it.kind] + (it.part && it.phase !== "triage" ? (it.part === "spell" ? "・聽音拼字" : "・選中文意思") : "")
  let html = `<div class="q-progress" style="margin:4px 0 20px">
    <button class="icon-btn sm" data-act="quitSession" aria-label="結束">${ICON.x}</button>
    <div class="bar"><i style="width:${s.bar * 100}%"></i></div>
    <span class="faint num" aria-label="已完成 ${wp.done} 個字，共 ${wp.total} 個${wp.retries ? `，另有 ${wp.retries} 題再練` : ""}">${wp.done} / ${wp.total} 字${wp.retries ? `<span class="q-retry">＋${wp.retries} 再練</span>` : ""}</span></div>
    <div class="q-kind">${kindLabel}${it.kind === "review" ? `・第 ${(rec(w.id, lang)?.s ?? 0) + 1} 次複習` : ""}</div>`

  if (it.phase === "triage") {
    return (
      html +
      wordCardHTML(it) +
      `<div style="margin-top:14px">${triageButtons("triage", [["new", "不認識", "看詳解"], ["vague", "模糊", "稍後測驗"], ["known", "認識", "不用考"]])}</div>`
    )
  }
  if (it.phase === "card") {
    it.detail = true
    return html + wordCardHTML(it) + `<button class="metal solid wide" style="margin-top:14px" data-act="toQuiz">記住了，稍後考我</button>`
  }
  ensureQ(it)
  if (!it.q) {
    return html + `<section class="card rim" style="margin-top:12px;text-align:center;padding:40px 20px"><span class="spinner"></span><p class="muted" style="margin:12px 0 0">Claude 正在確認選項只有一個能填進句子…</p></section>`
  }
  return html + quizHTML(it)
}
// ───────── 單字卡（第一次遇到的字）─────────
// 上方單字＋發音；下方例句，點一下播放整句；點卡片空白處展開／收起詳解
function wordCardHTML(it) {
  const { w, lang } = it
  const exs = examplesOf(w, lang).filter((e) => e.s)
  const top = exs.slice(0, 2).map((ex) => cardExampleHTML(ex, lang, w)).join("")
  return `<section class="card rim stack word-card" data-act="toggleDetail" style="margin-top:12px;padding:28px 20px">
    <div style="text-align:center" class="stack">${wordHead(w, lang, true)}</div>
    ${top ? `<div class="stack" style="gap:0">${top}</div>` : ""}
    ${it.detail ? detailHTML(w, lang) + realVoiceLinks(w, lang) : `<p class="faint" style="margin:0;text-align:center;font-size:calc(13 * var(--k))">點例句播放・點空白處看詳解</p>`}
  </section>`
}
function cardExampleHTML(ex, lang, w) {
  const toks = tokenize(ex, lang)
  const target = new Set(targetIndexes(w, toks, ex, lang))
  const body = toks.map((t, k) => (target.has(k) ? `<b class="hl">${esc(t.text)}</b>` : esc(t.text))).join("")
  return `<div class="card-ex" data-act="sayEx" data-text="${esc(ex.s)}" role="button" aria-label="播放例句">
    <div class="ex-text ${isJa(lang) ? "ja" : ""}">${body}</div>
    ${ex.zh ? `<div class="ex-zh">${esc(ex.zh)}</div>` : ""}
  </div>`
}
// 中文意思拆成一條一條：「n. 改革 v. 改革；改進」→ n. 改革／v. 改革／v. 改進
function senses(w) {
  const out = []
  const parts = String(w.zh || "").split(/(?=(?:^|\s)[a-z]{1,6}\.\s*)/i)
  for (const part of parts) {
    const m = part.trim().match(/^([a-z]{1,6}\.)\s*(.*)$/i)
    const pos = m ? m[1] : ""
    for (const t of (m ? m[2] : part).split(/[；;]/).map((x) => x.trim()).filter(Boolean)) out.push({ pos, text: t, ex: [] })
  }
  return out.length ? out : [{ pos: "", text: w.zh || "", ex: [] }]
}
// 每句例句歸到中文翻譯最接近的那個意思底下
function detailHTML(w, lang) {
  const list = senses(w)
  const other = []
  const chars = (x) => new Set(String(x).replace(/[\s，,。、（）()「」…\-]/g, ""))
  for (const ex of examplesOf(w, lang).filter((e) => e.s)) {
    let best = -1, score = 0
    if (ex.zh) {
      const z = chars(ex.zh)
      list.forEach((sn, i) => {
        let n = 0
        for (const c of chars(sn.text)) if (z.has(c)) n++
        if (n > score) ((score = n), (best = i))
      })
    }
    ;(best >= 0 ? list[best].ex : other).push(ex)
  }
  const tags = [...(w.p || []), ...(w.t || [])].map((t) => `<span class="tag">${esc(t)}</span>`).join("")
  return `<div class="detail" data-act="noop">
    ${tags ? `<div class="row" style="gap:6px;flex-wrap:wrap">${tags}</div>` : ""}
    ${list
      .map(
        (sn, i) => `<div class="sense"><div class="sense-h"><span class="num">${i + 1}</span>${sn.pos ? `<span class="faint">${esc(sn.pos)}</span>` : ""}${esc(sn.text)}</div>
      ${sn.ex.map((ex) => exampleHTML(ex, lang, w)).join("")}</div>`,
      )
      .join("")}
    ${other.length ? `<div class="sense"><div class="sense-h faint">其他例句</div>${other.map((ex) => exampleHTML(ex, lang, w)).join("")}</div>` : ""}
    <p class="faint" style="margin:6px 0 0;text-align:center;font-size:calc(13 * var(--k))">點上方空白處收起</p>
  </div>`
}

// 「查看中文意思」：先自己想，再對照
function revealHTML(w, revealed, act) {
  return revealed
    ? `<div class="meaning" style="padding:12px 4px;border-top:1px solid var(--line);border-bottom:1px solid var(--line)">${esc(w.zh)}</div>`
    : `<div><button class="ghost" data-act="${act}">查看中文意思</button></div>`
}
// 由左到右：不會 → 熟悉
function triageButtons(act, opts) {
  return `<div class="triage">${opts.map(([v, b, sub]) => `<button data-act="${act}" data-v="${v}"><b>${b}</b><span>${sub}</span></button>`).join("")}</div>`
}
// 真人發音：到真人影片、電影、動畫台詞裡聽這個字（另開網頁；頁面規則不允許把外站影片嵌進來）
const YG_LANG = { en: "english", ja: "japanese", de: "german", es: "spanish", fr: "french", it: "italian", ko: "korean", zh: "chinese", pt: "portuguese", ru: "russian", nl: "dutch" }
const ICON_OUT = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>'
function realVoiceLinks(w, lang) {
  const q = String(w.k?.[0] || w.w || "").trim()
  const base = String(lang).split("-")[0]
  if (!q || !YG_LANG[base]) return ""
  const links = [["YouGlish", "真人影片", `https://youglish.com/pronounce/${encodeURIComponent(q)}/${YG_LANG[base]}`]]
  if (base === "en") links.push(["PlayPhrase", "電影片段", `https://www.playphrase.me/#/search?q=${encodeURIComponent(q)}`])
  if (base === "ja") links.push(["Immersion Kit", "動畫・日劇", `https://www.immersionkit.com/dictionary?keyword=${encodeURIComponent(q)}`])
  return `<div class="voices"><span class="faint">聽真人怎麼說</span>${links
    .map(([n, d, u]) => `<a class="ghost" href="${esc(u)}" target="_blank" rel="noopener noreferrer" data-act="noop" aria-label="${esc(n)}・${esc(d)}（另開網頁）">${esc(n)}<small>${esc(d)}</small>${ICON_OUT}</a>`)
    .join("")}</div>`
}
// 真人錄音的出處：CC BY-SA 要標示作者，連到 Commons 檔案頁就能看到錄音者與授權
function voiceCredit(w, lang) {
  const e = VOICE.ready[lang]?.[w.id]
  if (!e) return IN_CLAUDE ? "" : '<p class="faint" style="margin:0">這個字沒有真人錄音，播放的是機器語音</p>'
  const files = [...new Set([e.us, e.uk, e.x].filter(Boolean))]
  return `<p class="faint" style="margin:0">發音為真人錄音・${files.map((f, i) => `<a href="${esc(voiceFilePage(f))}" target="_blank" rel="noopener" data-act="noop" style="color:inherit">${files.length > 1 ? (f === e.uk ? "英音" : "美音") : "Wikimedia Commons"}</a>`).join("・")}（CC BY-SA，點開可看錄音者）</p>`
}
function wordHead(w, lang, withPlay) {
  const tags = ttsTags(lang)
  const plays = withPlay
    ? `<div class="row" style="justify-content:center">${
        lang === "en"
          ? tags.map(([tag, label]) => `<button class="ipa" data-act="say" data-id="${esc(w.id)}" data-lang="${lang}" data-text="${esc(w.w)}" data-tag="${tag}"><span class="flag">${label.slice(0, 1)}</span><span class="latin">/${esc(tag === "en-GB" ? w.uk || w.us || "" : w.us || w.uk || "")}/</span>${ICON.play.replace("<svg", '<svg width="14" height="14" style="fill:currentColor;stroke:none"')}</button>`).join("")
          : tags.map(([tag, label]) => `<button class="ipa" data-act="say" data-id="${esc(w.id)}" data-lang="${lang}" data-text="${esc(speakText(w, lang))}" data-tag="${tag}"><span class="flag">${esc(label)}</span>${ICON.play.replace("<svg", '<svg width="14" height="14" style="fill:currentColor;stroke:none"')}</button>`).join("")
      }</div>`
    : ""
  return `<div>
    ${w.rd && w.rd !== w.w ? `<div class="reading">${esc(w.rd)}</div>` : ""}
    <div class="headword ${wcls(lang)}">${esc(w.w)}</div>
    <div class="row" style="justify-content:center;margin-top:8px">${(w.p || []).map((p) => `<span class="pos">${esc(p)}</span>`).join("")}${w.g ? `<span class="gender ${w.g}">${w.g}</span>` : ""}</div>
  </div>${plays}`
}
function quizHTML(it) {
  const { w, lang, q } = it
  if (isTypedQ(q)) return typeQuizHTML(it)
  const answered = it.phase === "answered"
  let prompt = ""
  if (q.type === "cloze") {
    const xi = answered ? regFor(q.ex, lang, w) : -1
    const body = q.toks
      .map((t, k) => {
        const inTarget = k >= q.idx[0] && k <= q.idx.at(-1)
        if (!answered && isDup(q, k)) return '<span class="blank"></span>'
        if (inTarget) {
          if (!answered) return k === q.idx[0] ? '<span class="blank"></span>' : ""
          return t.word ? `<span class="tok target" data-act="tok" data-x="${xi}" data-k="${k}">${esc(t.text)}</span>` : esc(t.text)
        }
        if (answered && t.word) return `<span class="tok" data-act="tok" data-x="${xi}" data-k="${k}">${esc(t.text)}</span>`
        return esc(t.text)
      })
      .join("")
    prompt = `<section class="card rim stack" style="margin-top:12px">
      <p class="faint" style="margin:0">選出唯一能填入空格的字</p>
      <div class="cloze ${isJa(lang) ? "ja" : ""}">${body}</div>
      ${answered ? `<div class="row between"><div class="muted" style="flex:1;min-width:0">${esc(q.ex.zh || "")}</div><div class="row" style="gap:8px">${playBtn(q.ex.s, preferredTag(lang))}
        <button class="icon-btn sm ${isSentFav(lang, q.ex.s) ? "on" : ""}" data-act="favSent" data-x="${regFor(q.ex, lang, w)}" aria-label="收藏例句">${ICON.star}</button></div></div>` : ""}
    </section>`
  } else {
    const ex = answered ? examplesOf(w, lang).find((e) => e.s) : null
    prompt = `<section class="card rim stack" style="margin-top:12px;text-align:center;padding:28px 20px">
      ${wordHead(w, lang, true)}
      <p class="faint" style="margin:0">選出正確的中文意思</p>
      ${ex ? `<div style="text-align:left">${exampleHTML(ex, lang, w)}</div>` : ""}${answered ? realVoiceLinks(w, lang) : ""}</section>`
  }
  const opts = q.options
    .map((o, k) => {
      let cls = ""
      let mark = ""
      if (answered) {
        if (o.correct) ((cls = "right"), (mark = "正確答案"))
        else if (k === it.picked) ((cls = "wrong"), (mark = "你的選擇"))
        else cls = "dim"
      }
      const main = q.type === "cloze" ? `<span class="ow ${wcls(lang)}">${esc(o.label)}</span>` : `<span class="ow" style="font-family:var(--font-zh);font-size:calc(17 * var(--k))">${esc(o.label)}</span>`
      const base = displayWord(o.w, lang)
      const sub = answered
        ? `<span class="oz">${q.type === "cloze" ? `${fold(base) !== fold(o.label) ? `<span class="${wcls(lang)}" style="color:var(--ink)">${esc(o.w.w)}</span>　` : ""}${esc(o.w.zh)}` : `<span class="${wcls(lang)}" style="font-family:${isJa(lang) ? "var(--font-ja)" : "var(--font-latin)"};font-size:calc(17 * var(--k))">${esc(o.w.w)}</span>　${esc(o.w.zh)}`}</span>`
        : ""
      return `<button class="opt ${cls}" data-act="${answered ? "openOpt" : "answer"}" data-k="${k}" ${answered ? `aria-label="查看 ${esc(o.w.w)}"` : ""}>${main}<span class="mark">${mark}</span>${sub}</button>`
    })
    .join("")
  const verdict = answered
    ? `<div class="row between" style="margin-top:4px"><span class="verdict ${it.correct ? "ok" : "no"}">${it.correct ? "答對了" : "答錯了，已排入複習"}</span>
        <button class="ghost ${isWordFav(lang, w.id) ? "on" : ""}" data-act="favWord" data-id="${esc(w.id)}" data-lang="${lang}">${ICON.star}收藏單字</button></div>`
    : ""
  const next = answered ? `<button class="metal solid wide" style="margin-top:12px" data-act="next">${UI.session.i + 1 >= UI.session.items.length ? "完成" : "下一題"}</button>` : ""
  return `${prompt}<div class="options" style="margin-top:14px" id="opts">${opts}</div>${next}<div class="stack" style="margin-top:16px">${verdict}</div>`
}
function regFor(ex, lang, word) {
  const i = UI.exReg.findIndex((r) => r.ex === ex)
  return i >= 0 ? i : UI.exReg.push({ ex, lang, word }) - 1
}
function summaryView(s) {
  const quizzed = s.results.filter((r) => !r.skipped)
  const skipped = s.results.length - quizzed.length
  const n = quizzed.length
  const c = quizzed.filter((r) => r.correct).length
  // 以「字」計（一個字有兩題）：答錯＝真的答錯過（打錯後自己改對的另外列）
  const keyOf = (r) => r.lang + "|" + r.w.id
  const uniq = (rs) => [...new Map(rs.map((r) => [keyOf(r), r])).values()]
  const wrong = uniq(quizzed.filter((r) => !r.correct && !r.slip))
  const wrongKeys = new Set(wrong.map(keyOf))
  const slipped = uniq(quizzed.filter((r) => r.slip)).filter((r) => !wrongKeys.has(keyOf(r)))
  const words = uniq(quizzed.filter((r) => r.kind !== "retry"))
  const news = words.filter((r) => r.kind === "new").length
  const revs = words.length - news
  const allRight = words.filter((r) => !wrongKeys.has(keyOf(r)) && !slipped.some((x) => keyOf(x) === keyOf(r))).length
  const pct = n ? Math.round((c / n) * 100) : 0
  return `<section class="card rim stack finale" style="text-align:center;padding:34px 20px;margin-top:20px">
    <div class="eyebrow">今日儀式完成</div>
    <div class="streak-num num"><span data-count="${pct}">${pct}</span><span style="font-size:calc(28 * var(--k))">%</span></div>
    <div class="streak-label">答對率</div>
    <div class="tiles" style="margin-top:8px">
      <div class="tile"><b class="num" data-count="${news}">${news}</b><span>新單字</span></div>
      <div class="tile"><b class="num" data-count="${revs}">${revs}</b><span>複習單字</span></div>
      <div class="tile"><b class="num" data-count="${allRight}">${allRight}</b><span>兩題全對</span></div>
    </div>
    ${skipped ? `<p class="faint" style="margin:0">另有 ${skipped} 個字你標為認識，直接略過不考</p>` : ""}
    ${slipped.length ? `<p class="muted" style="margin:0">拼錯過、自己改對，往前退一階：${slipped.map((r) => `<span class="${wcls(r.lang)}">${esc(r.w.w)}</span>`).join("、")}</p>` : ""}
    ${s.learned.length ? `<p class="muted" style="margin:0">恭喜！這些字撐過了遺忘曲線：${s.learned.map((w) => esc(w.w)).join("、")}</p>` : ""}
    <p class="faint" style="margin:0">連續學習 ${streak()} 天</p>
  </section>
  ${wrong.length ? `<div class="section-title" style="margin-top:22px"><h3>答錯的字</h3><span class="faint">明天會再出現</span></div>
  <section class="card" style="margin-top:10px;padding:6px 16px"><div class="list">${wrong.map((r) => wordLi(r.w, r.lang)).join("")}</div></section>` : ""}
  <div class="stack" style="margin-top:20px"><button class="metal solid wide" data-act="endSession">回到今日</button></div>`
}
function answer(k) {
  const it = cur()
  if (!it || it.phase !== "quiz" || !it.q) return
  const o = it.q.options[k]
  const correct = !!o.correct
  it.picked = k
  // 回饋：答對有音效＋震動；答錯只有音效
  if (correct) {
    sfx("correct")
    haptic()
  } else sfx("wrong")
  recordAnswer(it, correct)
  render("answer")
  afterAnswer(it)
}
// 記錄作答結果：更新遺忘曲線、統計；答錯的字這一輪稍後再出一次
// slip：拼字打錯過、最後自己拼對（沒用提示）。不算答對，但這個字只往前退一階，也不另外再練
// 給讀屏軟體的提示：只念結果，不重念整頁
function announce(msg) {
  const el = $("#sr-live")
  if (!el) return
  el.textContent = ""
  setTimeout(() => (el.textContent = msg), 60)
}
function recordAnswer(it, correct, slip = false) {
  it.correct = correct
  it.slip = slip
  it.phase = "answered"
  const s = UI.session
  if (it.kind !== "retry") {
    logAnswer(it.lang, it.kind === "new" ? "new" : "review", correct, false)
    const key = it.lang + "|" + it.w.id
    const p = (s.pending[key] = s.pending[key] || { w: it.w, lang: it.lang, kind: it.kind, triage: it.triage, res: [] })
    p.res.push(slip ? "slip" : correct)
    if (p.res.length >= PARTS.length) settleWord(s, key)
  }
  s.results.push({ w: it.w, lang: it.lang, kind: it.kind, correct, slip, part: it.part })
  const ans = it.q?.options?.find((o) => o.correct)?.label || it.q?.answer || it.w.w
  announce(correct ? "答對了" : slip ? `拼錯過一次，往前退一階。正確是 ${ans}` : `答錯了，正確答案是 ${ans}`)
  // 答錯的字在這一輪稍後再出現一次（遺忘曲線的「當下複習」）
  if (!correct && !slip && (it.retries || 0) < 2) {
    const pos = Math.min(s.items.length, s.i + 4)
    s.items.splice(pos, 0, { w: it.w, lang: it.lang, kind: "retry", retries: (it.retries || 0) + 1, cz: it.cz, part: it.part })
  }
}
// 一個字的兩題都答完（或中途結束）時，依結果更新遺忘曲線
function settleWord(s, key) {
  const p = s.pending[key]
  if (!p || !p.res.length) return
  delete s.pending[key]
  // 兩題都對 → 對；有任何一題真的答錯 → 錯（從第 1 天重來）；只是拼錯過 → "slip"（退一階）
  const correct = p.res.every((x) => x === true) ? true : p.res.includes(false) ? false : "slip"
  let learnedNow = false
  logWord(p.lang, p.kind === "new" ? "new" : "review")
  if (p.kind === "new") applyAnswer(p.lang, p.w, "new", correct, p.triage)
  else if (p.kind === "review") learnedNow = applyAnswer(p.lang, p.w, "review", correct).learnedNow
  else if (p.kind === "practice" && correct === "slip") applyAnswer(p.lang, p.w, "review", "slip")
  else if (p.kind === "practice" && !correct) setRec(p.lang, p.w.id, { s: 0, d: today() + INTERVALS[0], x: (rec(p.w.id, p.lang)?.x || 0) + 1, l: today() })
  if (learnedNow) {
    s.learned.push(p.w)
    const ds = dayStr(today())
    dayEntry(ds).L++
    saveStats(yearOf(ds))
  }
}
const settleAll = (s) => Object.keys(s.pending || {}).forEach((k) => settleWord(s, k))
function afterAnswer(it) {
  if (S.settings.autoplay) setTimeout(() => sayWord(it.w, it.lang, preferredTag(it.lang)), 450)
  // 「下一題」緊接在最後一個選項下面；捲到看得見的位置
  $('[data-act="next"]')?.scrollIntoView({ block: "nearest", behavior: RM.matches ? "auto" : "smooth" })
}
// ───────── 打字填空 ─────────
// 提示：第 1 次顯示第一個字母；第 2 次再加第二個和最後一個字母；第 3 次直接顯示答案
// 只要用過提示或打錯過，這個字就算答錯、重新排入複習
const isFiller = (c) => /[\s\-'’.·・]/.test(c)
function hintMask(ans, level) {
  const a = Array.from(ans)
  const show = new Set()
  if (level >= 1) show.add(0)
  if (level >= 2) (show.add(1), show.add(a.length - 1))
  return a.map((c, i) => (level >= 3 || show.has(i) || isFiller(c) ? c : "＿")).join("")
}
const toHira = (x) => x.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
const TYPED_Q = ["type", "recall", "listen"]
const isTypedQ = (q) => TYPED_Q.includes(q?.type)
const cleanTyped = (x) => String(x || "").normalize("NFC").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim()
// 中翻英、聽音打字的標準答案（德文有「A/B」寫法時取第一個）與所有可接受的寫法
const typedAnswer = (w, lang) => (lang === "de" ? w.w.split("/")[0].trim() : w.w)
const acceptForms = (w, lang) => [...new Set([w.w, ...keysOf(w, lang), ...w.w.split("/").map((x) => x.trim())].filter(Boolean))]
function typedMatches(input, it) {
  const { q, w, lang } = it
  const got = cleanTyped(input)
  if (!got) return false
  const ok = q.accept ? [...q.accept] : [q.answer]
  if (isJa(lang)) {
    // 平假名、片假名視為相同；答案是原形時，打讀音也算對
    if (w.rd && ok.includes(w.w)) ok.push(w.rd)
    const g = toHira(got)
    return ok.some((a) => toHira(cleanTyped(a)) === g)
  }
  // 拉丁字母語言：不分大小寫；漏了重音符號（é→e、ä→a）也算對，答完會顯示正確拼法
  return ok.some((a) => fold(cleanTyped(a)) === fold(got))
}
// 中翻英：打了字庫裡另一個意思相同的字，不算錯，請你再想想
const zhSegs = (zh) =>
  String(zh || "")
    .replace(/[a-z]+\.\s*/gi, "")
    .split(/[；;，,、／/\s]+/)
    .map((x) => x.replace(/[（(].*?[）)]/g, "").trim())
    .filter((x) => x.length >= 2)
function synonymOf(input, it) {
  if (it.q.type !== "recall") return null
  const b = bank(it.lang)
  const g = cleanTyped(input)
  const other = b?.byKey.get(g) || b?.byLower.get(g.toLowerCase()) || (isJa(it.lang) ? b?.byKey.get(toHira(g)) : null)
  if (!other || other.id === it.w.id) return null
  const mine = new Set(zhSegs(it.w.zh))
  return zhSegs(other.zh).some((s) => mine.has(s)) ? other : null
}
function typeQuizHTML(it) {
  const { w, lang, q } = it
  const done = it.phase === "answered"
  const level = it.hints || 0
  const mask = `<span class="blank typed" id="mask">${esc(hintMask(q.answer, level))}</span>`
  const lname = esc(langInfo(lang).name)
  let prompt = ""
  let xi = -1
  if (q.type === "type") {
    xi = done ? regFor(q.ex, lang, w) : -1
    const body = q.toks
      .map((t, k) => {
        const inTarget = k >= q.idx[0] && k <= q.idx.at(-1)
        if (!done && isDup(q, k)) return '<span class="blank"></span>'
        if (inTarget) {
          if (!done) return k === q.idx[0] ? mask : ""
          return t.word ? `<span class="tok target" data-act="tok" data-x="${xi}" data-k="${k}">${esc(t.text)}</span>` : esc(t.text)
        }
        if (done && t.word) return `<span class="tok" data-act="tok" data-x="${xi}" data-k="${k}">${esc(t.text)}</span>`
        return esc(t.text)
      })
      .join("")
    const tools = done
      ? `<div class="row" style="gap:8px">${playBtn(q.ex.s, preferredTag(lang))}<button class="icon-btn sm ${isSentFav(lang, q.ex.s) ? "on" : ""}" data-act="favSent" data-x="${xi}" aria-label="收藏例句">${ICON.star}</button></div>`
      : ""
    prompt = `<section class="card rim stack" style="margin-top:12px">
    <p class="faint" style="margin:0">聽例句，拼出空格裡的字（原形也可以）</p>
    <div class="cloze ${isJa(lang) ? "ja" : ""}">${body}</div>
    ${done ? "" : `<div class="row" style="gap:10px"><button class="ghost" type="button" data-act="listenPlay">${ICON.play}重播例句</button><button class="ghost" type="button" data-act="listenPlay" data-slow="1">慢速</button></div>`}
    <div class="row between"><div class="muted" style="flex:1;min-width:0">${q.ex.zh ? esc(q.ex.zh) : done ? "" : `中文意思：${esc(w.zh)}`}</div>${tools}</div>
  </section>`
  } else if (!done && q.type === "recall") {
    prompt = `<section class="card rim stack" style="margin-top:12px;text-align:center;padding:26px 20px">
    <p class="faint" style="margin:0">寫出這個意思的${lname}字</p>
    <div class="meaning" style="font-size:calc(22 * var(--k))">${esc(w.zh)}</div>
    ${q.ex?.zh ? `<p class="muted" style="margin:0;font-size:calc(14 * var(--k))">例句：${esc(q.ex.zh)}</p>` : ""}
    <div class="cloze ${isJa(lang) ? "ja" : ""}" style="margin-top:6px">${mask}</div>
  </section>`
  } else if (!done && q.type === "listen") {
    prompt = `<section class="card rim stack" style="margin-top:12px;text-align:center;padding:26px 20px">
    <p class="faint" style="margin:0">聽發音，寫出這個${lname}字</p>
    <div class="row" style="justify-content:center;gap:10px">
      <button class="metal small" type="button" data-act="listenPlay">${ICON.play}再聽一次</button>
      <button class="ghost" type="button" data-act="listenPlay" data-slow="1">慢速</button>
    </div>
    <div class="cloze ${isJa(lang) ? "ja" : ""}" style="margin-top:6px">${mask}</div>
  </section>`
  } else {
    // 中翻英／聽音打字答完：顯示完整字卡和一句例句
    const ex = q.ex || examplesOf(w, lang).find((e) => e.s)
    prompt = `<section class="card rim stack" style="margin-top:12px;text-align:center;padding:24px 20px">
    ${wordHead(w, lang, true)}
    <div class="meaning">${esc(w.zh)}</div>
    ${ex ? `<div style="text-align:left">${exampleHTML(ex, lang, w)}</div>` : ""}
  </section>`
  }
  if (!done) {
    return `${prompt}
    <form class="type-box" data-submit="typeSubmit">
      <input id="type-in" class="${wcls(lang)}" lang="${esc(preferredTag(lang) || lang)}" value="${esc(it.typed || "")}" data-input="typed" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="在這裡輸入" aria-label="輸入答案">
      <button class="metal solid small" type="submit">確定</button>
    </form>
    <div class="row between" style="margin-top:12px">
      <button class="ghost" type="button" data-act="typeHint">${ICON.spark}提示<span id="hint-n">${level ? `（${level}/3）` : ""}</span></button>
      <span class="faint" id="type-msg" role="status" style="font-size:calc(13 * var(--k));text-align:right">${typeMsg(it)}</span>
    </div>`
  }
  // 結果說清楚是哪一種：全對／拼錯過但改對（退一階）／用過提示／放棄
  const verdict = it.correct
    ? '<span class="verdict ok">答對了</span>'
    : it.slip
      ? '<span class="verdict slip">拼錯過一次・往前退一階</span>'
      : `<span class="verdict no">${it.gaveUp ? "答案揭曉" : "用過提示"}・已排入複習</span>`
  const slipLine =
    it.missed && it.firstTyped && !it.gaveUp
      ? `<div class="faint">第一次拼成 <span class="${wcls(lang)} diff">${spellDiff(it.firstTyped, q.answer, lang)}</span></div>`
      : ""
  const typedOk = it.typed && typedMatches(it.typed, it)
  const sameForm = (a, b) => (isJa(lang) ? toHira(cleanTyped(a)) === toHira(cleanTyped(b)) : fold(cleanTyped(a)) === fold(cleanTyped(b)))
  const mine = !it.typed
    ? ""
    : !typedOk
      ? `<div class="faint">你輸入的：<span class="${wcls(lang)}">${esc(it.typed)}</span></div>`
      : q.type === "type" && !sameForm(it.typed, q.answer)
        ? `<div class="faint">你打的是原形，算對；句子裡用的是 <span class="${wcls(lang)}" style="color:var(--gold)">${esc(q.answer)}</span></div>`
        : ""
  const answerCard =
    q.type === "type"
      ? `<section class="card stack" style="margin-top:12px">
      <div class="row between"><span class="lw ${wcls(lang)}" style="font-size:calc(22 * var(--k))">${esc(q.answer)}</span>${fold(q.answer) !== fold(w.w) ? `<span class="faint ${wcls(lang)}">原形 ${esc(w.w)}</span>` : ""}</div>
      <div class="muted">${esc(w.zh)}</div>${mine}${slipLine}${realVoiceLinks(w, lang)}
    </section>`
      : mine || slipLine
        ? `<section class="card stack" style="margin-top:12px">${mine}${slipLine}</section>`
        : ""
  return `${prompt}${answerCard}
    <button class="metal solid wide" style="margin-top:12px" data-act="next">${UI.session.i + 1 >= UI.session.items.length ? "完成" : "下一題"}</button>
    <div class="row between" style="margin-top:16px">${verdict}
      <button class="ghost ${isWordFav(lang, w.id) ? "on" : ""}" data-act="favWord" data-id="${esc(w.id)}" data-lang="${lang}">${ICON.star}收藏單字</button></div>`
}
// 打字題下方的小提示：拼錯了能不能再試、會有什麼後果
function typeMsg(it) {
  if (it.hints) return "用過提示，這個字會再排入複習"
  if (it.missed) return "不對喔，再試一次・自己拼對只往前退一階"
  return ""
}
// 拼字比對：用最長共同子序列對齊，把打錯（或多打）的字母標出來；少打的字母用「＿」標在該在的位置
function spellDiff(typed, answer, lang) {
  const norm = (c) => (isJa(lang) ? toHira(c) : fold(c.toLowerCase()))
  const a = Array.from(cleanTyped(typed)), b = Array.from(answer)
  const n = a.length, m = b.length
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = norm(a[i]) === norm(b[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  let i = 0, j = 0, out = ""
  while (i < n || j < m) {
    if (i < n && j < m && norm(a[i]) === norm(b[j])) (out += esc(a[i])), i++, j++
    // 打錯一個字母（換掉）：只標那個字母，不另外補「＿」
    else if (i < n && j < m && L[i + 1][j + 1] === L[i][j]) (out += `<mark class="x">${esc(a[i])}</mark>`), i++, j++
    else if (i < n && (j >= m || L[i + 1][j] >= L[i][j + 1])) (out += `<mark class="x">${esc(a[i])}</mark>`), i++
    else (out += '<mark class="gap">＿</mark>'), j++
  }
  return out
}
function finishTyped(it, gaveUp) {
  it.gaveUp = gaveUp
  const correct = !gaveUp && !it.hints && !it.missed
  const slip = !gaveUp && !it.hints && !!it.missed
  if (correct) {
    sfx("correct")
    haptic()
  } else if (!gaveUp) sfx("correct", 0.6)
  recordAnswer(it, correct, slip)
  document.activeElement?.blur?.()
  render("answer")
  window.scrollTo({ top: 0 })
  afterAnswer(it)
}
function nextItem() {
  const s = UI.session
  s.i++
  if (s.i >= s.items.length) {
    s.done = true
    settleAll(s)
    sfx("finish")
    flushAll()
  } else prepItem()
  render()
  const it = cur()
  if (!s.done && it?.phase === "triage" && S.settings.autoplay) sayWord(it.w, it.lang, preferredTag(it.lang))
}

// ───────── 單字頁 ─────────
VIEWS.word = ({ id, lang = S.settings.lang }) => {
  const b = bank(lang)
  if (!b) {
    loadBank(lang).then(render)
    return '<div class="empty"><span class="spinner"></span></div>'
  }
  const w = b.byId.get(id)
  if (!w) return backbar() + `<div class="empty"><p>找不到這個單字。</p></div>`
  const r = rec(w.id, lang)
  const st = statusOf(r)
  const fav = isWordFav(lang, w.id)
  const exs = examplesOf(w, lang)
  const right = `<button class="icon-btn ${fav ? "on" : ""}" data-act="favWord" data-id="${esc(w.id)}" data-lang="${lang}" aria-label="收藏">${ICON.star}</button>
    ${w.custom ? `<button class="icon-btn" data-act="delCustom" data-id="${esc(w.id)}" aria-label="刪除自訂單字">${ICON.trash}</button>` : ""}`
  let html = backbar(langInfo(lang).name, right)
  html += `<section class="card rim stack" style="text-align:center;padding:30px 20px">
    ${wordHead(w, lang, true)}
    <div class="row" style="justify-content:center">${(w.t || []).map((t) => `<span class="tag">${esc(TAG_NAME[t] || t)}</span>`).join("")}${statusPill(lang, w.id)}</div>
    ${realVoiceLinks(w, lang)}
    ${voiceCredit(w, lang)}
  </section>
  <section class="card" style="margin-top:14px"><div class="eyebrow">中文意思</div><div class="meaning" style="margin-top:6px">${esc(w.zh)}</div></section>
  <div class="section-title" style="margin-top:22px"><h3>例句</h3><span class="faint">點句中的字看意思，再點一次前往</span></div>
  <section class="card" style="margin-top:10px;padding:6px 20px" id="ex-list">
    ${exs.map((ex) => exampleHTML(ex, lang, w)).join("") || '<p class="faint" style="margin:14px 0">這個字還沒有例句。</p>'}
  </section>
  ${HAS_AI ? `<div class="row" style="margin-top:10px"><button class="ghost" data-act="aiEx" data-id="${esc(w.id)}" id="ai-ex-btn">${ICON.spark}${exs.length ? "用 AI 再造兩句" : "用 AI 產生例句"}</button></div>` : ""}`
  if (w.ph?.length) {
    html += `<div class="section-title" style="margin-top:22px"><h3>常見片語</h3></div><section class="card" style="margin-top:10px;padding:6px 20px"><div class="list">
      ${w.ph.map((p) => `<div class="li" style="cursor:default"><span class="lw" style="font-size:calc(18 * var(--k))">${esc(p.s)}</span><span class="lz" style="white-space:normal">${esc(p.zh)}</span><span class="lr">${playBtn(p.s, preferredTag(lang))}</span></div>`).join("")}
    </div></section>`
  }
  const stage = r && r.s >= 0 ? Math.min(r.s, MASTERED) : r?.s === -1 ? MASTERED : 0
  html += `<div class="section-title" style="margin-top:22px"><h3>記憶狀態</h3></div>
  <section class="card stack" style="margin-top:10px;gap:12px">
    <div class="row between"><span>${st.label}</span><span class="faint num">${r && r.s >= 0 && r.s < MASTERED ? `下次複習 ${dayStr(r.d)}` : r?.s === -1 ? "原本就熟悉，不排複習" : !r ? "還沒學過" : "已完成全部複習"}</span></div>
    <div class="stages" aria-label="遺忘曲線進度">${INTERVALS.map((_, i) => `<i class="${i < stage ? "on" : ""}"></i>`).join("")}</div>
    <div class="faint num">複習節點：${INTERVALS.map((d) => d + " 天").join(" → ")}${r ? `・答對 ${r.c || 0} 次・答錯 ${r.x || 0} 次` : ""}</div>
    <div class="row">
      ${r?.s !== -1 ? `<button class="ghost" data-act="markKnown" data-id="${esc(w.id)}">${ICON.check}標記為熟悉</button>` : ""}
      ${r ? `<button class="ghost" data-act="relearn" data-id="${esc(w.id)}">重新排入複習</button>` : `<button class="ghost" data-act="favWord" data-id="${esc(w.id)}" data-lang="${lang}">${ICON.star}收藏並排入下次學習</button>`}
    </div>
  </section>`
  return html
}
const AFTER = {}
AFTER.study = () => {
  const it = cur()
  if (it?.phase !== "quiz" || !it.q || it.played) return
  it.played = true
  const tag = preferredTag(it.lang)
  if (it.q.type === "type") setTimeout(() => say(it.q.ex.s, tag), 250)
  else if (it.q.type === "listen" || S.settings.autoplay) setTimeout(() => sayWord(it.w, it.lang, tag), 250)
}
AFTER.word = ({ id, lang = S.settings.lang, auto = true }) => {
  const w = wordById(id, lang)
  if (w && auto && S.settings.autoplay && AUDIO.unlocked) sayWord(w, lang, preferredTag(lang))
  UI.params.auto = false
}

// ───────── 搜尋與字庫 ─────────
const FILTERS = [["all", "全部"], ["learning", "學習中"], ["due", "待複習"], ["known", "已熟悉"], ["fav", "已收藏"]]
VIEWS.search = ({ q = "", f = "all" }) => {
  const lang = S.settings.lang
  if (!bank(lang)) {
    loadBank(lang).then(render)
    return topbar() + '<div class="empty"><span class="spinner"></span></div>'
  }
  const tags = bookTags(lang)
  return (
    topbar() +
    `<div class="search">${ICON.search}<input id="q" type="search" placeholder="搜尋${esc(langInfo(lang).name)}或中文意思" value="${esc(q)}" data-input="search" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></div>
    <div class="chips" style="margin-top:12px">${[...FILTERS, ...tags.map((t) => ["tag:" + t, TAG_NAME[t] || t])].map(([k, l]) => `<button class="ghost ${f === k ? "on" : ""}" data-act="filter" data-f="${esc(k)}">${esc(l)}</button>`).join("")}</div>
    <div id="results" style="margin-top:14px">${resultsHTML(q, f)}</div>
    <div class="row" style="margin-top:18px;justify-content:center">
      <button class="ghost" data-act="addWord">${ICON.plus}自己新增單字</button>
      ${HAS_AI ? `<button class="ghost" data-act="aiExpand">${ICON.spark}用 AI 擴充 15 個新字</button>` : ""}
    </div>`
  )
}
function searchWords(lang, q) {
  const b = bank(lang)
  const fq = fold(q.trim())
  if (!fq) return []
  const scored = []
  for (const w of b.words) {
    const keys = [w.w, ...(w.k || []), w.rd || ""].map(fold)
    let s = 0
    if (keys.includes(fq)) s = 100
    else if (keys.some((k) => k.startsWith(fq))) s = 60
    else if (fq.length > 2 && keys.some((k) => k.includes(fq))) s = 30
    else if (w.zh && w.zh.includes(q.trim())) s = 20
    if (s) scored.push([s - Math.min(19, (w.r || 99999) / 3000), w])
  }
  return scored.sort((a, c) => c[0] - a[0]).map((x) => x[1])
}
function resultsHTML(q, f) {
  const lang = S.settings.lang
  const b = bank(lang)
  // 瀏覽時依字母（日文依五十音）排列；輸入搜尋字時依相符程度排列
  let list = q.trim() ? searchWords(lang, q) : alphaSorted(lang)
  // 已熟悉的字預設不列出（設定可開啟）；搜尋特定字或選「已熟悉」分類時照常顯示
  let hidden = 0
  if (!q.trim() && !S.settings.showKnown && f !== "known") {
    const before = list.length
    list = list.filter((w) => !["known", "mastered"].includes(statusOf(rec(w.id, lang)).key))
    hidden = before - list.length
  }
  if (f !== "all") {
    list = list.filter((w) => {
      const st = statusOf(rec(w.id, lang)).key
      if (f === "learning") return st === "learning" || st === "due"
      if (f === "due") return st === "due"
      if (f === "known") return st === "known" || st === "mastered"
      if (f === "fav") return isWordFav(lang, w.id)
      if (f.startsWith("tag:")) return w.t?.includes(f.slice(4))
      return true
    })
  }
  const total = list.length
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const page = Math.min(Math.max(1, +UI.params.page || 1), pages)
  const from = (page - 1) * PAGE_SIZE
  let html = ""
  const exact = q.trim() && list.some((w) => [w.w, ...(w.k || []), w.rd].filter(Boolean).map(fold).includes(fold(q.trim())))
  const aiCard = q.trim() && !exact
    ? `<section class="card stack" style="margin-${list.length ? "top" : "bottom"}:12px">
      <div>${list.length ? "找不到想要的字？" : "字庫裡沒有"}「<span class="${wcls(lang)}" style="color:var(--gold)">${esc(q.trim())}</span>」</div>
      <p class="faint" style="margin:0">${HAS_AI ? `讓 Claude 幫你做一張完整的單字卡（中文、詞性、${lang === "en" ? "英美音標、" : ""}例句），加入字庫並收藏，下次學習會優先出題。` : "自己輸入中文和例句，加入字庫並收藏，下次學習會優先出題。"}</p>
      <div class="row">${HAS_AI ? `<button class="metal small" data-act="aiCreate" data-w="${esc(q.trim())}">${ICON.spark}AI 建立單字卡</button>` : ""}
      <button class="${HAS_AI ? "ghost" : "metal small"}" data-act="addWord" data-w="${esc(q.trim())}">手動輸入</button></div>
    </section>`
    : ""
  if (!list.length) return aiCard || '<div class="empty"><p>這個分類還沒有單字。</p></div>'
  html += `<p class="faint" style="margin:0 4px 6px">${q.trim() ? `找到 ${total} 個` : `共 ${total} 個，依${isJa(lang) ? "五十音" : "字母"}排列${hidden ? `・已隱藏 ${hidden} 個熟悉的字（可在設定開啟）` : ""}`}</p>
  ${q.trim() ? "" : lettersHTML(list, lang, from)}
  <section class="card" style="padding:4px 16px"><div class="list">${list.slice(from, from + PAGE_SIZE).map((w) => wordLi(w, lang)).join("")}</div></section>`
  if (pages > 1)
    html += `<div class="pager">
      <button class="ghost" data-act="page" data-p="${page - 1}" ${page <= 1 ? "disabled" : ""} aria-label="上一頁">‹ 上一頁</button>
      <form data-submit="gotoPage"><span>第</span><input id="pg" type="text" inputmode="numeric" pattern="[0-9]*" enterkeyhint="go" value="${page}" aria-label="頁數" autocomplete="off"><span>/ ${pages} 頁</span></form>
      <button class="ghost" data-act="page" data-p="${page + 1}" ${page >= pages ? "disabled" : ""} aria-label="下一頁">下一頁 ›</button>
    </div>`
  return html + aiCard
}
const PAGE_SIZE = 50
// 每個字歸到哪個字首：拉丁字母取去掉重音的第一個字母（Ä→A、Ñ→N），日文依讀音歸到五十音的行
const KANA_ROWS = [["あ", 0x3041], ["か", 0x304b], ["さ", 0x3055], ["た", 0x305f], ["な", 0x306a], ["は", 0x306f], ["ま", 0x307e], ["や", 0x3083], ["ら", 0x3089], ["わ", 0x308e]]
function initialOf(w, lang) {
  if (isJa(lang)) {
    let c = (w.rd || w.w || "").codePointAt(0) || 0
    if (c >= 0x30a1 && c <= 0x30f6) c -= 0x60 // 片假名→平假名
    if (c < 0x3041 || c > 0x3096) return "#"
    let row = "あ"
    for (const [k, start] of KANA_ROWS) if (c >= start) row = k
    return row
  }
  const ch = fold(keysOf(w, lang)[0] || w.w).replace(/^[^\p{L}]+/u, "").charAt(0).toUpperCase()
  return /^[A-Z]$/.test(ch) ? ch : "#"
}
function lettersHTML(list, lang, from) {
  const first = new Map()
  list.forEach((w, i) => {
    const k = initialOf(w, lang)
    if (!first.has(k)) first.set(k, i)
  })
  if (first.size < 2) return ""
  // 剛點過的字首若在這一頁就亮它，否則亮這一頁第一個字的字首
  const onPage = (i) => i >= from && i < from + PAGE_SIZE
  const picked = UI.params.letter
  const curKey = picked && first.has(picked) && onPage(first.get(picked)) ? picked : list[from] ? initialOf(list[from], lang) : ""
  return `<div class="letters" role="navigation" aria-label="依字首跳頁">${[...first]
    .map(([k, i]) => `<button class="${k === curKey ? "on" : ""}" data-act="letter" data-k="${k}" data-p="${Math.floor(i / PAGE_SIZE) + 1}" data-i="${i - Math.floor(i / PAGE_SIZE) * PAGE_SIZE}">${k}</button>`)
    .join("")}</div>`
}
function setPage(p, letter = "", row = 0) {
  UI.params.page = p
  UI.params.letter = letter
  rerenderPart("#results", resultsHTML(UI.params.q || "", UI.params.f || "all"))
  const target = (row && $$("#results .li")[row]) || $("#results")
  if (target) window.scrollTo({ top: Math.max(0, target.getBoundingClientRect().top + window.scrollY - 90), behavior: RM.matches ? "auto" : "smooth" })
  $(".letters .on")?.scrollIntoView({ inline: "center", block: "nearest" })
}
const COLLATORS = {}
function alphaSorted(lang) {
  const tag = preferredTag(lang) || lang
  const col = (COLLATORS[tag] = COLLATORS[tag] || new Intl.Collator(tag, { sensitivity: "base", numeric: true }))
  const key = (w) => (isJa(lang) ? w.rd || w.w : keysOf(w, lang)[0] || w.w)
  return bank(lang).words.slice().sort((a, c) => col.compare(key(a), key(c)))
}
function wordLi(w, lang) {
  const fav = isWordFav(lang, w.id)
  return `<div class="li"><button data-act="openWord" data-id="${esc(w.id)}" data-lang="${lang}" style="display:contents;text-align:left">
      <span class="lw ${wcls(lang)}">${esc(w.w)}${w.rd && w.rd !== w.w ? `<span class="reading" style="font-size:calc(13 * var(--k));margin-left:8px">${esc(w.rd)}</span>` : ""}</span>
      <span class="lz">${esc(w.zh)}</span></button>
    <span class="lr">${statusPill(lang, w.id)}<button class="icon-btn sm ${fav ? "on" : ""}" data-act="favWord" data-id="${esc(w.id)}" data-lang="${lang}" aria-label="收藏">${ICON.star}</button></span></div>`
}

// ───────── 新增單字 ─────────
VIEWS.addword = ({ w = "" }) => {
  const lang = S.settings.lang
  const d = UI.draft || { w, rd: "", p: "", zh: "", s: "", szh: "" }
  UI.draft = d
  return (
    backbar("新增" + langInfo(lang).name + "單字") +
    `<form class="card stack" id="add-form" data-submit="saveWord">
      <div class="field"><label for="f-w">單字</label><input id="f-w" value="${esc(d.w)}" required autocomplete="off" autocapitalize="off" spellcheck="false" class="${wcls(lang)}"></div>
      ${isJa(lang) ? `<div class="field"><label for="f-rd">讀音（平假名）</label><input id="f-rd" value="${esc(d.rd)}" autocomplete="off"></div>` : ""}
      <div class="field"><label for="f-p">詞性</label><input id="f-p" value="${esc(d.p)}" placeholder="例如 n. v. adj." autocomplete="off"></div>
      <div class="field"><label for="f-zh">中文意思</label><input id="f-zh" value="${esc(d.zh)}" required autocomplete="off"></div>
      <div class="field"><label for="f-s">${HAS_AI ? "例句（可留空，讓 AI 產生）" : "例句（可留空）"}</label><textarea id="f-s" rows="2">${esc(d.s)}</textarea></div>
      <div class="field"><label for="f-szh">例句中文</label><input id="f-szh" value="${esc(d.szh)}" autocomplete="off"></div>
      <div class="row">${HAS_AI ? `<button type="button" class="ghost" data-act="aiFill" id="ai-fill">${ICON.spark}AI 自動補齊</button>` : ""}
      <button type="submit" class="metal solid" style="flex:1">加入字庫並收藏</button></div>
      ${HAS_AI ? '<p class="faint" style="margin:0">只填單字也可以：按「AI 自動補齊」會由 Claude 補上中文、詞性與例句，例句裡的每個字也都能點擊查詢。</p>' : ""}
    </form>`
  )
}
function readDraft() {
  const v = (id) => $("#" + id)?.value?.trim() ?? ""
  const d = UI.draft || {}
  const s = v("f-s")
  if (d.aiEx && d.aiEx[0]?.s !== s) d.aiEx = null
  Object.assign(d, { w: v("f-w"), rd: v("f-rd"), p: v("f-p"), zh: v("f-zh"), s, szh: v("f-szh") })
  return d
}

// ───────── 收藏 ─────────
VIEWS.favs = () => {
  const fs = folders()
  return (
    topbar() +
    `<div class="section-title"><h2>我的收藏</h2><span class="faint">收藏的字會優先排進下次學習</span></div>
    <div class="folders" style="margin-top:16px">
      ${fs.map((f) => { const items = favItems(f.id); const nw = items.filter((i) => i.k === "w").length; const ns = items.length - nw; return `<button class="folder" data-act="openFolder" data-fid="${esc(f.id)}"><b>${esc(f.n)}</b><span class="num">${nw} 個單字・${ns} 個例句</span></button>` }).join("")}
      <button class="folder add" data-act="newFolder">${ICON.plus.replace("<svg", '<svg width="28" height="28" style="stroke:currentColor;fill:none;stroke-width:1.4"')}<b style="font-size:calc(15 * var(--k))">新資料夾</b></button>
    </div>`
  )
}
VIEWS.folder = ({ fid, tab = "w" }) => {
  const f = S.favs.f[fid]
  if (!f || f.x) return backbar() + '<div class="empty"><p>這個資料夾已刪除。</p></div>'
  const items = favItems(fid)
  const words = items.filter((i) => i.k === "w")
  const sents = items.filter((i) => i.k === "s")
  const right = `<button class="icon-btn" data-act="renameFolder" data-fid="${esc(fid)}" aria-label="重新命名">${ICON.edit}</button>${fid !== "main" ? `<button class="icon-btn" data-act="delFolder" data-fid="${esc(fid)}" aria-label="刪除資料夾">${ICON.trash}</button>` : ""}`
  let html = backbar("收藏資料夾", right) + `<h2 style="text-align:center;margin-bottom:16px">${esc(f.n)}</h2>`
  html += `<div class="row between"><div class="tabs"><button class="${tab === "w" ? "on" : ""}" data-act="folderTab" data-tab="w">單字 ${words.length}</button><button class="${tab === "s" ? "on" : ""}" data-act="folderTab" data-tab="s">例句 ${sents.length}</button></div>
    <button class="metal small" data-act="practiceFolder" data-fid="${esc(fid)}" ${words.length ? "" : "disabled"}>只練習這個資料夾</button></div>`
  if (tab === "w") {
    if (!words.length) return html + '<div class="empty"><p>還沒有單字。在單字頁、測驗或搜尋結果按星號就能收藏到這裡。</p></div>'
    html += `<section class="card" style="margin-top:14px;padding:4px 16px"><div class="list">${words
      .map((it) => {
        const w = wordById(it.id, it.l)
        if (!w) return bank(it.l) ? "" : (loadBank(it.l).then(render), "")
        return `<div class="li"><button data-act="openWord" data-id="${esc(w.id)}" data-lang="${it.l}" style="display:contents;text-align:left"><span class="lw ${wcls(it.l)}">${esc(w.w)}</span><span class="lz">${esc(langInfo(it.l).name)}・${esc(w.zh)}</span></button>
          <span class="lr">${statusPill(it.l, w.id)}<button class="icon-btn sm" data-act="unfav" data-key="${esc(it.key)}" aria-label="移出資料夾">${ICON.x}</button></span></div>`
      })
      .join("")}</div></section>`
  } else {
    if (!sents.length) return html + '<div class="empty"><p>還沒有例句。單字頁或測驗結果的例句旁按星號就能收藏。</p></div>'
    html += `<section class="card" style="margin-top:14px;padding:6px 20px">${sents
      .map((it) => {
        const w = it.id ? wordById(it.id, it.l) : null
        const ex = (w && examplesOf(w, it.l).find((e) => e.s === it.s)) || { s: it.s, zh: it.zh, m: it.m || {}, tk: it.tk }
        return `<div style="position:relative">${exampleHTML(ex, it.l, w, { noFav: true })}
          <div class="row between" style="margin:-6px 0 10px"><span class="faint">${w ? `出自 <button class="tok" data-act="openWord" data-id="${esc(w.id)}" data-lang="${it.l}" style="color:var(--gold)">${esc(w.w)}</button>` : esc(langInfo(it.l).name)}</span>
          <button class="ghost compact" style="padding:4px 12px" data-act="unfav" data-key="${esc(it.key)}">${ICON.x}移除</button></div></div>`
      })
      .join("")}</section>`
  }
  return html
}

// ───────── 日曆 ─────────
VIEWS.calendar = ({ ym, sel }) => {
  const t = today()
  const now = new Date(t * DAY)
  const y = ym ? +ym.slice(0, 4) : now.getUTCFullYear()
  const m = ym ? +ym.slice(5, 7) - 1 : now.getUTCMonth()
  const first = Date.UTC(y, m, 1) / DAY
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  const startDow = new Date(first * DAY).getUTCDay()
  sel = sel ?? (first <= t && t < first + days ? t : null)
  let active = 0, totalQ = 0
  let cells = ["日", "一", "二", "三", "四", "五", "六"].map((d) => `<div class="dow">${d}</div>`).join("")
  for (let i = 0; i < startDow; i++) cells += "<div></div>"
  for (let d = 0; d < days; d++) {
    const dn = first + d
    const s = daySummary(dayStr(dn))
    if (s.q) (active++, (totalQ += s.q))
    cells += `<button class="${heat(s.q)} ${dn === t ? "today" : ""} ${dn === sel ? "sel" : ""}" data-act="calSel" data-d="${dn}" ${dn > t ? "disabled" : ""}>${d + 1}${s.q ? `<span class="n num">${s.wn != null || s.wr != null ? (s.wn || 0) + (s.wr || 0) : s.n + s.r}</span>` : ""}</button>`
  }
  const prev = new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 7)
  const next = new Date(Date.UTC(y, m + 1, 1)).toISOString().slice(0, 7)
  let learnedAll = 0
  for (const l of S.settings.langs) learnedAll += counts(l.code).learned
  let detail = ""
  if (sel != null) {
    const s = daySummary(dayStr(sel))
    detail = `<section class="card stack" style="margin-top:14px;gap:10px">
      <div class="row between"><h3 style="color:var(--gold)">${dayStr(sel).replace(/-/g, " / ")}</h3><span class="faint">${s.q ? `答對率 ${Math.round((s.c / s.q) * 100)}%` : "這天沒有練習"}</span></div>
      ${s.q ? (s.wn != null || s.wr != null
        ? `<div class="tiles"><div class="tile"><b class="num">${s.wn || 0}</b><span>新單字</span></div><div class="tile"><b class="num">${s.wr || 0}</b><span>複習單字</span></div><div class="tile"><b class="num">${s.L}</b><span>學會</span></div></div>
      <div class="faint">${Object.entries(s.g).map(([l, g]) => `${esc(langInfo(l).name)}：新 ${g.wn || 0} 字・複習 ${g.wr || 0} 字`).join("　")}・共 ${s.q} 題</div>`
        : `<div class="tiles"><div class="tile"><b class="num">${s.n}</b><span>新單字題</span></div><div class="tile"><b class="num">${s.r}</b><span>複習題</span></div><div class="tile"><b class="num">${s.L}</b><span>學會</span></div></div>
      <div class="faint">舊紀錄只有題數（一個字兩題）。${Object.entries(s.g).map(([l, g]) => `${esc(langInfo(l).name)}：新 ${g.n}・複習 ${g.r}`).join("　")}</div>`) : ""}
    </section>`
  }
  return (
    topbar() +
    `<div class="tiles"><div class="tile"><b class="num">${streak()}</b><span>連續天數</span></div><div class="tile"><b class="num">${learnedAll}</b><span>累計學會</span></div><div class="tile"><b class="num">${active}</b><span>本月學習天</span></div></div>
    <section class="card" style="margin-top:14px">
      <div class="row between" style="margin-bottom:12px"><button class="icon-btn sm" data-act="calMonth" data-ym="${prev}" aria-label="上個月">${ICON.left}</button>
        <h3 class="num">${y} 年 ${m + 1} 月</h3>
        <button class="icon-btn sm" data-act="calMonth" data-ym="${next}" aria-label="下個月" ${first + days > t ? "disabled" : ""}>${ICON.right}</button></div>
      <div class="cal">${cells}</div>
      <p class="faint" style="margin:12px 0 0">格子顏色越深代表當天練習越多題，下方數字是當天練習的單字數（舊紀錄為題數）。本月共 ${totalQ} 題。</p>
    </section>${detail}`
  )
}

// ───────── 設定 ─────────
VIEWS.settings = () => {
  const st = S.settings
  const lang = st.lang
  const toggle = (key, label, hint = "") => `<div class="row between"><div style="flex:1;min-width:0"><div>${label}</div>${hint ? `<div class="faint">${hint}</div>` : ""}</div>
    <button class="ghost ${st[key] ? "on" : ""}" data-act="toggle" data-key="${key}" aria-pressed="${!!st[key]}">${st[key] ? "開" : "關"}</button></div>`
  return (
    topbar() +
    `<div class="stack">
    <section class="card stack"><h3 style="color:var(--gold)">外觀</h3>
      <div class="skins" role="group" aria-label="配色">${SKINS.map(([id, name]) => {
        const on = curSkin() === id
        return `<button class="ghost ${on ? "on" : ""}" data-act="skin" data-v="${id}" aria-pressed="${on}"><span class="swatch" data-skin-preview="${id}" aria-hidden="true"><i></i><i></i><i></i></span>${name}</button>`
      }).join("")}</div></section>

    <section class="card stack"><h3 style="color:var(--gold)">聲音與震動</h3>
      <div><div>背景音樂</div><div class="row" style="margin-top:8px">
        ${[["rain", "雨聲"], ["crackle", "柴火"], ["off", "靜音"]].map(([v, l]) => `<button class="ghost ${st.bgm === v ? "on" : ""}" data-act="bgm" data-v="${v}">${l}</button>`).join("")}</div></div>
      <div class="field"><label for="bgmvol">背景音樂音量 <span class="num">${Math.round(st.bgmVol * 100)}%</span></label><input id="bgmvol" type="range" min="0" max="100" value="${Math.round(st.bgmVol * 100)}" data-input="bgmVol"></div>
      ${toggle("sfx", "答題音效", "答對、答錯與完成時的音效")}
      <div class="field"><label for="sfxvol">音效音量 <span class="num">${Math.round(st.sfxVol * 100)}%</span></label><input id="sfxvol" type="range" min="0" max="100" value="${Math.round(st.sfxVol * 100)}" data-input="sfxVol"></div>
      ${toggle("haptic", "答對時震動", "iPhone 需 iOS 18 以上，並在「設定 › 聲音與觸覺」開啟系統觸覺")}
      <div><button class="ghost" data-act="testHaptic">測試震動</button></div>
    </section>

    <section class="card stack"><h3 style="color:var(--gold)">發音</h3>
      ${st.langs.filter((l) => (l.tts || []).length > 1).map((l) => `<div><div>${esc(l.name)}預設口音</div><div class="row" style="margin-top:8px">${l.tts.map(([tag, label]) => `<button class="ghost ${preferredTag(l.code) === tag ? "on" : ""}" data-act="accent" data-lang="${l.code}" data-v="${tag}">${esc(label)}</button>`).join("")}</div></div>`).join("")}
      ${toggle("autoplay", "自動播放發音", "打開單字頁與出題時自動唸出單字")}
      <div class="field"><label for="rate">語速 <span class="num">${st.rate.toFixed(2)}×</span></label><input id="rate" type="range" min="60" max="120" value="${Math.round(st.rate * 100)}" data-input="rate"></div>
      <div><button class="ghost" data-act="testVoice">${ICON.play}試聽</button></div>
      <p class="faint" style="margin:0">${IN_CLAUDE ? "" : "單字有真人錄音時會播真人聲（需要網路，聽過的會存在手機裡離線也能播）；例句與沒有錄音的字"}發音使用裝置內建的語音。iPhone 可到「設定 › 輔助使用 › 語音內容 › 聲音」下載更自然的英、德、西、日語音。</p>
    </section>

    <section class="card stack"><h3 style="color:var(--gold)">學習規則</h3>
      ${toggle("reviewCorrectNew", "「模糊」答對也排入複習", "關閉時，只有答錯的新單字才排入複習")}
      ${toggle("skipPresumed", "依程度測驗略過可能已會的字", "這些字會排在新單字的最後面")}
      ${toggle("showKnown", "搜尋頁列出已熟悉的字", "關閉時，瀏覽清單只顯示還沒學會的字；直接搜尋時仍會找到")}
      <p class="faint" style="margin:0">複習節點依艾賓浩斯遺忘曲線：答錯的字會在本輪稍後再考一次，之後在第 1、2、4、7、15、30、60、120 天複習；任何一次答錯就從第 1 天重新開始。</p>
    </section>

    <section class="card stack"><h3 style="color:var(--gold)">語言</h3>
      <div class="list">${st.langs.map((l) => `<div class="li" style="cursor:default"><span class="lw" style="font-size:calc(18 * var(--k))">${esc(l.name)}<span class="faint" style="margin-left:8px">${esc(l.native || "")}</span></span><span class="lz">${counts(l.code).learned} 個已學會</span>
        <span class="lr">${l.builtin ? "" : `<button class="icon-btn sm" data-act="delLang" data-code="${esc(l.code)}" aria-label="移除語言">${ICON.trash}</button>`}</span></div>`).join("")}</div>
      <div><button class="ghost" data-act="addLangSheet">${ICON.plus}新增語言</button></div>
    </section>

    <section class="card stack"><h3 style="color:var(--gold)">資料</h3>
      <p class="muted" style="margin:0">${S.online ? "學習紀錄、收藏與自訂單字都存在你的 claude.ai 帳號，手機和電腦登入同一個帳號就會同步。" : HAS_AI ? "目前無法連到雲端，紀錄暫存在這台裝置；連上後會自動合併。" : "學習紀錄、收藏與自訂單字只存在這台裝置的瀏覽器裡。換手機、刪除主畫面圖示或清除 Safari 網站資料都會讓紀錄消失，請定期匯出備份。"}</p>
      ${S.online ? "" : `<div class="row"><button class="ghost" data-act="exportBackup">${ICON.down || ""}匯出備份</button><label class="ghost" for="import-file" role="button" tabindex="0">匯入備份</label><input id="import-file" type="file" accept="application/json,.json" data-change="importBackup" hidden><button class="ghost" data-act="pasteSheet">貼上備份</button></div>
      <p class="faint" style="margin:0">${local.get("lastBackup") ? `上次匯出：${esc(local.get("lastBackup"))}` : "還沒有匯出過備份"}</p>`}
      <div><button class="ghost" data-act="resetLang">重設${esc(langInfo(lang).name)}的學習進度</button></div>
      <p class="faint" style="margin:0;font-size:calc(12 * var(--k));line-height:1.7">字庫來源：日文 JLPT 字表與例句 Contains data from <a href="https://github.com/evanclan/OpenJLPT" target="_blank" rel="noopener" style="color:inherit">OpenJLPT</a> (CC BY-SA 4.0), which uses JMdict and KANJIDIC2 (EDRDG), Jonathan Waller's JLPT lists, and Tatoeba；中文翻譯為本 App 製作，依同授權分享。德文參考歌德學院 A1–B1 官方字表。${IN_CLAUDE ? "" : "單字真人發音來自 Wikimedia Commons 與 Lingua Libre 的志願者錄音（CC BY-SA 4.0 等，各錄音的作者見單字頁連結）。"}</p>
    </section>
    </div>`
  )
}

// ───────── 程度測驗（每個語言都有）─────────
// 英文依詞頻分段抽字；其他語言依等級（A1–B2、N5–N2…）各抽幾個字
function buildPlacement(lang) {
  const b = bank(lang)
  const picks = []
  if (lang === "en") {
    for (const [a, z] of BANDS) {
      const inBand = b.words.filter((w) => (w.r || 99999) >= a && (w.r || 99999) < z && !w.custom)
      picks.push(...shuffle(inBand).slice(0, 6).map((w) => ({ w, band: bandOf(w.r) })))
    }
  } else {
    const lv = levelsOf(lang)
    const per = clamp(Math.floor(40 / Math.max(1, lv.length)), 6, 10)
    for (const L of lv) picks.push(...shuffle(b.words.filter((w) => levelOf(w) === L)).slice(0, per).map((w) => ({ w, band: L })))
  }
  return { lang, items: shuffle(picks), i: 0, ans: [], revealed: false }
}
// ───────── 快速分類：把還沒學過的字一個一個分成「認識」或「要學」─────────
// 熟悉 → 記為已熟悉（不出題）；要學 → 維持未學，只記下已分類過，等「開始學習」遇到才進入學習中
function buildSort(lang, tag) {
  const list = bank(lang)
    .words.filter((w) => w.t?.includes(tag) && !rawRec(w.id, lang))
    .sort((a, c) => (a.r || 99999) - (c.r || 99999))
  return { lang, tag, list, i: 0, known: 0, learn: 0, revealed: false, picks: [] }
}
VIEWS.sort = () => {
  const p = UI.sort
  if (!p) return VIEWS.home()
  const name = esc(TAG_NAME[p.tag] || p.tag)
  const head = `<div class="q-progress" style="margin:4px 0 20px"><button class="icon-btn sm" data-act="quitSort" aria-label="結束">${ICON.x}</button>
    <div class="bar"><i style="width:${p.list.length ? (p.i / p.list.length) * 100 : 100}%"></i></div><span class="faint num">${Math.min(p.i + 1, p.list.length)} / ${p.list.length}</span></div>`
  if (p.i >= p.list.length) {
    return `${head}<section class="card rim stack finale" style="margin-top:12px;text-align:center;padding:34px 20px">
      <div class="eyebrow">${name}・分類完成</div>
      <p class="muted" style="margin:0">${p.list.length ? `這次分了 ${p.known + p.learn} 個字：認識 ${p.known}、要學 ${p.learn}` : "這個字庫已經沒有還沒學過的字了"}</p>
      <button class="metal solid wide" data-act="quitSort">回到今日</button></section>`
  }
  const w = p.list[p.i]
  return `${head}
    <div class="q-kind">${name}・快速分類（認識 ${p.known}・要學 ${p.learn}）</div>
    <section class="card rim stack" style="margin-top:12px;text-align:center;padding:34px 20px">
      ${wordHead(w, p.lang, true)}
      ${revealHTML(w, true, "revealSort")}
      <p class="muted" style="margin:0">認識的字之後不會出題；要學的字維持未學，之後學習時才會遇到</p>
      <div class="triage" style="grid-template-columns:1fr 1fr">
        <button data-act="sortPick" data-v="learn"><b>要學</b><span>之後再學</span></button>
        <button data-act="sortPick" data-v="known"><b>認識</b><span>不用考</span></button>
      </div>
      <div class="row between"><button class="ghost" data-act="sortBack" ${p.i ? "" : "disabled"}>‹ 上一個</button><span class="faint" style="font-size:calc(13 * var(--k))">電腦可按 ← 要學、→ 認識</span></div>
    </section>`
}
function sortPick(v) {
  const p = UI.sort
  if (!p || p.i >= p.list.length) return
  const w = p.list[p.i]
  const t = today()
  const prev = p.picks[p.i]
  if (prev) p[prev]--
  if (v === "known") setRec(p.lang, w.id, { s: -1, d: 0, o: "k", c: 1, l: t })
  else setRec(p.lang, w.id, { s: QUEUED, d: 0, o: "n", c: 0, x: 0, l: t })
  p.picks[p.i] = v
  p[v]++
  p.i++
  p.revealed = false
  render()
  const next = p.list[p.i]
  if (next && S.settings.autoplay) sayWord(next, p.lang, preferredTag(p.lang))
}
VIEWS.placement = () => {
  const p = UI.placement
  if (!p) return VIEWS.home()
  if (p.i >= p.items.length) return placementResult(p)
  const { w } = p.items[p.i]
  return `<div class="q-progress" style="margin:4px 0 20px"><button class="icon-btn sm" data-act="quitPlacement" aria-label="結束">${ICON.x}</button>
    <div class="bar"><i style="width:${(p.i / p.items.length) * 100}%"></i></div><span class="faint num">${p.i + 1} / ${p.items.length}</span></div>
    <div class="q-kind">${esc(langInfo(p.lang).name)}程度測驗・先在心裡想意思，再看中文對照</div>
    <section class="card rim stack" style="margin-top:12px;text-align:center;padding:34px 20px">
      ${wordHead(w, p.lang, true)}
      ${revealHTML(w, p.revealed, "revealPlace")}
      ${triageButtons("place", [["0", "不認識", "沒看過"], ["0.5", "模糊", "好像看過"], ["1", "認識", "知道意思"]])}
    </section>`
}
const LEVEL_SYSTEM = (lang) => (isJa(lang) ? "JLPT" : "CEFR")
function levelCard(lang) {
  const lv = levelsOf(lang)
  const est = estLevel(lang)
  const pl = S.settings.placement?.[lang]
  return `<section class="card" style="margin-top:10px">
    <div class="row between" style="align-items:flex-end"><div><div class="eyebrow">${LEVEL_SYSTEM(lang)} 推估等級</div><div class="big num" style="font-family:var(--font-latin);font-size:calc(40 * var(--k));color:var(--gold);line-height:1">${esc(est || "入門")}</div></div>
      <span class="faint">${pl ? `測驗日期 ${esc(pl.at)}` : "還沒做程度測驗"}</span></div>
    <div class="stack" style="gap:12px;margin-top:14px">
      ${lv.map((l) => { const cv = coverage(lang, l); const n = bank(lang).words.filter((w) => levelOf(w) === l).length; return `<div><div class="row between"><span>${l}<span class="faint" style="margin-left:8px">${n} 字</span></span><span class="faint num">${(cv * 100).toFixed(0)}%</span></div><div class="meter"><i style="width:${(cv * 100).toFixed(0)}%"></i></div></div>` }).join("")}
    </div>
    <p class="faint" style="margin:14px 0 0">掌握度達 60% 的最高等級即為推估等級，只反映詞彙面向。${pl ? "" : "做完程度測驗會更準。"}</p>
  </section>`
}
function placementResult(p) {
  const lang = p.lang
  if (lang === "en") {
    const pl = S.settings.placement.en
    const sc = predictScores()
    return `<section class="card rim stack finale" style="text-align:center;padding:34px 20px;margin-top:20px">
      <div class="eyebrow">程度測驗完成</div>
      <div class="streak-num num">${pl.V.toLocaleString()}</div><div class="streak-label">推估英文字彙量</div>
      <div class="score" style="margin-top:12px"><div><div class="eyebrow">多益</div><div class="big num">${sc.toeic}</div></div><div><div class="eyebrow">雅思</div><div class="big num">${sc.ielts.toFixed(1)}</div></div></div>
      <p class="muted" style="margin:0">標記「認識」的字設為已熟悉、不會出題；「模糊」的字已排入今天的複習。常用度在你程度內的字會排到新單字最後面。</p>
      <button class="metal solid wide" data-act="endPlacement">回到今日</button></section>`
  }
  const est = estLevel(lang)
  return `<section class="card rim stack finale" style="text-align:center;padding:34px 20px;margin-top:20px">
    <div class="eyebrow">程度測驗完成</div>
    <div class="streak-num">${esc(est || "入門")}</div><div class="streak-label">${esc(langInfo(lang).name)} ${LEVEL_SYSTEM(lang)} 推估等級</div>
    <p class="muted" style="margin:0">標記「認識」的字設為已熟悉、不會出題；「模糊」的字已排入今天的複習。你大多認識的等級，其餘單字會排到新單字最後面。</p>
    <button class="metal solid wide" data-act="endPlacement">回到今日</button></section>
    ${levelCard(lang)}`
}

// ───────── 底部抽屜 ─────────
// 抽屜是對話框：以標題命名、打開時焦點移進去、Tab 只在抽屜裡循環、背後的頁面設為 inert，關閉後焦點回到原本的按鈕
let sheetOpener = null
const FOCUSABLE = 'button:not([disabled]), [href], input:not([type="hidden"]):not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'
function sheet(html) {
  // 抽屜裡換下一層（例如 切換語言 → 新增語言）時不重播滑入，只換內容
  const swap = !!$("#sheet-wrap")
  if (!swap) sheetOpener = document.activeElement
  closeSheet(swap, true)
  const wrap = document.createElement("div")
  wrap.id = "sheet-wrap"
  wrap.className = "sheet-wrap" + (swap ? " swap" : "")
  wrap.innerHTML = `<div id="sheet" class="sheet" role="dialog" aria-modal="true" tabindex="-1"><div class="grabber" aria-hidden="true"></div>${html}</div>`
  wrap.addEventListener("click", (e) => e.target === wrap && closeSheet())
  const sh = wrap.querySelector(".sheet")
  const h = sh.querySelector("h3, h2")
  if (h) {
    h.id = "sheet-title"
    sh.setAttribute("aria-labelledby", "sheet-title")
  }
  sh.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return
    const f = [...sh.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null)
    if (!f.length) return e.preventDefault()
    const first = f[0], last = f[f.length - 1]
    if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus())
    else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus())
  })
  document.body.append(wrap)
  for (const el of $$("#app, nav.bottom")) el.inert = true
  dragToClose(wrap)
  setTimeout(() => {
    if (!sh.isConnected) return
    const target = sh.querySelector("input, select, textarea") || sh.querySelector(".metal.solid, button:not(.grabber)") || sh
    target.focus({ preventScroll: true })
  }, swap ? 0 : 350)
}
function closeSheet(instant, keepFocus) {
  const wrap = $("#sheet-wrap")
  if (!wrap) return
  wrap.removeAttribute("id")
  wrap.querySelector("#sheet")?.removeAttribute("id")
  if (!keepFocus) {
    for (const el of $$("#app, nav.bottom")) el.inert = false
    const back = sheetOpener
    sheetOpener = null
    if (back?.isConnected && !RM.matches) setTimeout(() => back.focus({ preventScroll: true }), 0)
    else if (back?.isConnected) back.focus({ preventScroll: true })
  }
  if (instant || RM.matches) return wrap.remove()
  wrap.classList.add("leaving")
  setTimeout(() => wrap.remove(), 280)
}
// 按住抽屜上緣往下拉就能關閉（跟 iPhone 的面板一樣）
function dragToClose(wrap) {
  const sh = wrap.querySelector(".sheet")
  const grab = sh.querySelector(".grabber")
  let y0 = 0
  let t0 = 0
  let dy = 0
  let on = false
  grab.addEventListener("pointerdown", (e) => {
    on = true
    y0 = e.clientY
    t0 = performance.now()
    dy = 0
    grab.setPointerCapture(e.pointerId)
    sh.style.transition = "none"
  })
  grab.addEventListener("pointermove", (e) => {
    if (!on) return
    dy = Math.max(0, e.clientY - y0)
    // 往上拉時給一點阻力，不會整個被拉開
    const up = Math.min(0, e.clientY - y0)
    sh.style.transform = `translateY(${dy || up / 6}px)`
    wrap.style.setProperty("--veil-k", String(Math.max(0, 1 - dy / 420)))
  })
  const end = () => {
    if (!on) return
    on = false
    const v = dy / Math.max(1, performance.now() - t0)
    sh.style.transition = ""
    if (dy > 110 || (dy > 24 && v > 0.6)) {
      sh.style.setProperty("--drag", dy + "px")
      sh.style.transform = ""
      closeSheet()
    } else {
      sh.style.transform = ""
      wrap.style.removeProperty("--veil-k")
    }
  }
  grab.addEventListener("pointerup", end)
  grab.addEventListener("pointercancel", end)
}
function langSheet() {
  sheet(`<h3 style="color:var(--gold);margin-bottom:12px">切換語言</h3><div class="list">
    ${S.settings.langs.map((l) => `<button class="li" data-act="setLang" data-code="${esc(l.code)}"><span class="lw" style="font-size:calc(19 * var(--k))">${esc(l.native || l.name)}</span><span class="lz">${esc(l.name)}</span>
      <span class="lr">${l.code === S.settings.lang ? `<span class="status-pill learning">使用中</span>` : ""}</span></button>`).join("")}
  </div><div style="margin-top:14px"><button class="ghost" data-act="addLangSheet">${ICON.plus}新增語言</button></div>`)
}
function addLangSheet() {
  const have = new Set(S.settings.langs.flatMap((l) => (l.tts || []).map((t) => t[0])))
  sheet(`<h3 style="color:var(--gold)">新增語言</h3>
  <form class="stack" style="margin-top:14px" data-submit="addLang">
    <div class="field"><label for="nl-pick">選擇語言</label><select id="nl-pick">${TTS_CHOICES.filter(([t]) => !have.has(t)).map(([t, n, nat]) => `<option value="${t}">${n}（${nat}）</option>`).join("")}<option value="other">其他（自行輸入）</option></select></div>
    <div class="field"><label for="nl-name">顯示名稱（選「其他」時填寫）</label><input id="nl-name" placeholder="例如：捷克文" autocomplete="off"></div>
    <div class="field"><label for="nl-tag">語音代碼（選「其他」時填寫）</label><input id="nl-tag" placeholder="例如：cs-CZ" autocomplete="off" autocapitalize="off"></div>
    <button class="metal solid" type="submit">新增並切換</button>
    <p class="faint" style="margin:0">新語言的字庫一開始是空的，可以讓 AI 產生入門單字，或自己輸入。</p>
  </form>`)
}
function folderPicker(item) {
  UI.pendingFav = item
  const fs = folders()
  const inF = (fid) => (item.k === "w" ? !!S.favs.i[wordFavKey(item.l, item.id, fid)] && !S.favs.i[wordFavKey(item.l, item.id, fid)].x : !!S.favs.i[sentFavKey(item.l, item.s, fid)] && !S.favs.i[sentFavKey(item.l, item.s, fid)].x)
  sheet(`<h3 style="color:var(--gold)">收藏${item.k === "w" ? "單字" : "例句"}到…</h3>
    <p class="faint" style="margin:6px 0 10px">${item.k === "w" ? `<span class="${wcls(item.l)}">${esc(item.label)}</span>・收藏後會優先排進下次學習` : esc(item.s)}</p>
    <div class="list">${fs.map((f) => `<button class="li" data-act="pickFolder" data-fid="${esc(f.id)}"><span class="lw" style="font-family:var(--font-zh);font-size:calc(17 * var(--k))">${esc(f.n)}</span><span class="lz">${favItems(f.id).length} 個項目</span><span class="lr">${inF(f.id) ? `<span class="icon-btn sm on">${ICON.check}</span>` : `<span class="icon-btn sm">${ICON.plus}</span>`}</span></button>`).join("")}</div>
    <form class="row" style="margin-top:14px" data-submit="newFolderInline"><div class="field" style="flex:1"><input id="nf-name" placeholder="新資料夾名稱" autocomplete="off"></div><button class="metal small" type="submit">建立並收藏</button></form>`)
}

// ───────── 例句點字對話框 ─────────
function closePop() {
  $("#pop")?.remove()
  $$(".tok.active").forEach((t) => t.classList.remove("active"))
  UI.popFor = null
}
function showPop(el) {
  const reg = UI.exReg[+el.dataset.x]
  if (!reg) return
  const toks = tokenize(reg.ex, reg.lang)
  const tok = toks[+el.dataset.k]?.text
  if (!tok) return
  const info = lookupToken(tok, reg.ex, reg.lang)
  // 第二次點同一個字：前往該單字頁
  if (UI.popFor === el && info.link) {
    closePop()
    return go("word", { id: info.link.id, lang: reg.lang })
  }
  closePop()
  UI.popFor = el
  el.classList.add("active")
  const pop = document.createElement("div")
  pop.id = "pop"
  const same = info.link && UI.view === "word" && UI.params.id === info.link.id
  const lemmaLine = info.link ? info.link.w : info.lemma
  pop.innerHTML = `<div class="pw ${isJa(reg.lang) ? "ja" : ""}">${esc(tok)}${lemmaLine && lemmaLine !== tok ? `<span class="faint" style="font-size:calc(14 * var(--k));margin-left:8px">→ ${esc(lemmaLine)}</span>` : ""}</div>
    <div>${info.gloss ? esc(info.gloss) : '<span class="faint">字庫裡沒有這個字</span>'}</div>
    ${info.link && !same ? `<button class="go" data-act="popGo" data-id="${esc(info.link.id)}" data-lang="${reg.lang}">前往單字頁 ›</button>` : same ? '<div class="faint" style="margin-top:6px">就是目前這個字</div>' : ""}
    ${HAS_AI && !info.link && !info.gloss ? `<button class="go" data-act="aiGloss">${ICON.spark.replace("<svg", '<svg width="14" height="14" style="stroke:currentColor;fill:none;vertical-align:-2px"')} 請 AI 查這個字</button>` : ""}`
  pop._ctx = { tok, reg }
  document.body.append(pop)
  placePop(pop, el)
  say(tok, preferredTag(reg.lang))
}
function placePop(pop, el) {
  const r = el.getBoundingClientRect()
  const pw = pop.offsetWidth
  const ph = pop.offsetHeight
  let left = clamp(r.left + r.width / 2 - pw / 2, 12, window.innerWidth - pw - 12)
  let top = r.top - ph - 12
  pop.classList.toggle("below", top < 10)
  if (top < 10) top = r.bottom + 12
  pop.style.left = left + "px"
  pop.style.top = top + "px"
  pop.style.setProperty("--ax", clamp(r.left + r.width / 2 - left, 14, pw - 14) + "px")
}

// ───────── 發音 ─────────
function say(text, tag, rate) {
  if (!text) return
  const btns = $$(`[data-act="say"][data-tag="${CSS.escape(tag)}"]`).filter((b) => b.dataset.text === text)
  btns.forEach((b) => b.classList.add("playing"))
  const ok = speak(text, tag, () => btns.forEach((b) => b.classList.remove("playing")), rate)
  if (!ok) btns.forEach((b) => b.classList.remove("playing"))
}
// 念單字本身：自架版有真人錄音時播錄音（見 core.js speakWord），按鈕一樣會亮起
async function sayWord(w, lang, tag = preferredTag(lang), rate) {
  if (!w) return
  const btns = $$(`[data-act="say"][data-id="${CSS.escape(w.id)}"][data-tag="${CSS.escape(tag)}"]`)
  btns.forEach((b) => b.classList.add("playing"))
  const ok = await speakWord(w, lang, tag, () => btns.forEach((b) => b.classList.remove("playing")), rate)
  if (!ok) btns.forEach((b) => b.classList.remove("playing"))
}

// ───────── 動作 ─────────
// ───────── 備份（自架版沒有雲端：學習紀錄只存在這台裝置，靠匯出／匯入保存）─────────
function backupData() {
  const data = {}
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (k && k.startsWith("fg:") && k !== "fg:lastBackup") data[k] = localStorage.getItem(k)
  }
  return { app: "fuguang-vocab", v: 1, at: new Date().toISOString(), data }
}
function exportBackup() {
  flushAll()
  const blob = new Blob([JSON.stringify(backupData())], { type: "application/json" })
  const a = document.createElement("a")
  const d = new Date()
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  a.href = URL.createObjectURL(blob)
  a.download = `浮光記憶備份-${day}.json`
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
  local.set("lastBackup", day)
  toast("已匯出備份，存到「檔案」App 裡")
  if (UI.view === "settings") render()
}
async function importBackup(input) {
  const file = input.files?.[0]
  input.value = ""
  if (!file) return
  askImport(await file.text())
}
function askImport(text) {
  let b
  try {
    b = JSON.parse(String(text).trim())
  } catch {
    return toast("這不是浮光記憶的備份")
  }
  if (b?.app !== "fuguang-vocab" || !b.data) return toast("這不是浮光記憶的備份")
  sheet(`<h3 style="color:var(--gold)">要匯入這份備份嗎？</h3>
    <p class="muted">備份時間：${esc(String(b.at || "").slice(0, 10))}・共 ${Object.keys(b.data).length} 筆資料。<br>匯入會取代這台裝置上目前的學習紀錄。</p>
    <div class="row"><button class="metal solid" data-act="confirmImport">匯入並重新載入</button><button class="ghost" data-act="closeSheet">取消</button></div>`)
  UI.pendingImport = b
}
const ACT = {
  exportBackup: () => exportBackup(),
  importBackup: (el) => importBackup(el),
  pasteSheet: () =>
    sheet(`<h3 style="color:var(--gold)">貼上備份</h3>
    <p class="muted">把從舊版（claude.ai）複製的備份內容貼在下面。</p>
    <textarea id="paste-backup" rows="6" style="width:100%;font-size:16px" placeholder="在這裡長按貼上"></textarea>
    <div class="row"><button class="metal solid" data-act="pasteImport">下一步</button><button class="ghost" data-act="closeSheet">取消</button></div>`),
  pasteImport: () => askImport($("#paste-backup")?.value || ""),
  confirmImport: () => {
    const b = UI.pendingImport
    if (!b) return closeSheet()
    for (const k of Object.keys(localStorage)) if (k.startsWith("fg:") && k !== "fg:lastBackup") localStorage.removeItem(k)
    for (const [k, v] of Object.entries(b.data)) if (k.startsWith("fg:")) localStorage.setItem(k, v)
    location.reload()
  },
  back: () => back(),
  langSheet: () => langSheet(),
  addLangSheet: () => addLangSheet(),
  setLang: async (el) => {
    S.settings.lang = el.dataset.code
    saveSettings()
    closeSheet()
    await loadBank(S.settings.lang)
    UI.history = []
    go(UI.view === "word" || UI.view === "addword" || UI.view === "folder" ? "home" : UI.view, {}, false)
  },
  daily: (el) => {
    S.settings.daily = clamp(S.settings.daily + +el.dataset.d, 5, 200)
    saveSettings()
    render()
  },
  book: (el) => {
    const lang = S.settings.lang
    const t = el.dataset.tag
    let sel = (S.settings.book = S.settings.book || {})[lang] || []
    if (!t) sel = []
    else sel = sel.includes(t) ? sel.filter((x) => x !== t) : [...sel, t]
    S.settings.book[lang] = sel
    // 先直接更新按鈕亮暗（點了馬上看得到），再重畫首頁的題數
    for (const b of $$('[data-act="book"]')) {
      const on = b.dataset.tag ? sel.includes(b.dataset.tag) : !sel.length
      b.classList.toggle("on", on)
      b.setAttribute("aria-pressed", on)
    }
    saveSettings()
    setTimeout(render, 0)
  },
  start: () => startSession(buildSession(S.settings.lang)),
  quizType: (el) => {
    const v = el.dataset.v
    let sel = quizTypesSel()
    sel = sel.includes(v) ? sel.filter((x) => x !== v) : [...sel, v]
    if (!sel.length) return toast("至少要選一種測驗方式")
    S.settings.quizTypes = QUIZ_TYPES.map(([x]) => x).filter((x) => sel.includes(x))
    for (const b of $$('[data-act="quizType"]')) {
      const on = sel.includes(b.dataset.v)
      b.classList.toggle("on", on)
      b.setAttribute("aria-pressed", on)
    }
    saveSettings()
  },
  triage: (el) => {
    const it = cur()
    it.triage = el.dataset.v
    if (it.triage === "new") {
      it.phase = "card"
      return render("reveal")
    }
    if (it.triage === "known") return skipKnown(it)
    deferQuiz()
  },
  revealTriage: () => {
    cur().revealed = true
    render("reveal")
  },
  toQuiz: () => deferQuiz(),
  toggleDetail: () => {
    const it = cur()
    if (!it || (it.phase !== "triage" && it.phase !== "card")) return
    if (it.phase === "triage") it.detail = !it.detail
    render(it.detail ? "reveal" : "")
  },
  sayEx: (el) => say(el.dataset.text, preferredTag(cur()?.lang || S.settings.lang)),
  noop: () => {},
  answer: (el) => answer(+el.dataset.k),
  typeSubmit: (f) => {
    const it = cur()
    if (!it || it.phase !== "quiz" || !isTypedQ(it.q)) return
    const inp = f.querySelector("input")
    it.typed = inp.value
    if (!inp.value.trim()) return inp.focus()
    if (typedMatches(inp.value, it)) return finishTyped(it, false)
    const syn = synonymOf(inp.value, it)
    if (syn) {
      const m = $("#type-msg")
      if (m) m.textContent = `「${syn.w}」也有這個意思，但這題要的是另一個字，再想想`
      return inp.select()
    }
    // 打錯：可以再試；自己拼對的話這個字只往前退一階，用提示或放棄才算答錯
    if (!it.missed) it.firstTyped = inp.value
    it.missed = true
    sfx("wrong")
    inp.classList.remove("shake")
    void inp.offsetWidth
    inp.classList.add("shake")
    inp.select()
    const m = $("#type-msg")
    if (m) m.textContent = typeMsg(it)
  },
  listenPlay: (el) => {
    const it = cur()
    if (!it) return
    const rate = el.dataset.slow ? Math.max(0.5, S.settings.rate * 0.6) : undefined
    if (it.q?.type === "type") say(it.q.ex.s, preferredTag(it.lang), rate)
    else sayWord(it.w, it.lang, preferredTag(it.lang), rate)
    $("#type-in")?.focus()
  },
  typeHint: () => {
    const it = cur()
    if (!it || it.phase !== "quiz" || !isTypedQ(it.q)) return
    it.typed = $("#type-in")?.value ?? it.typed
    it.hints = (it.hints || 0) + 1
    if (it.hints >= 3) return finishTyped(it, true)
    // 只更新空格和按鈕，不重畫整頁：輸入框的字和鍵盤都保留
    const m = $("#mask")
    if (m) m.textContent = hintMask(it.q.answer, it.hints)
    const b = $("#hint-n")
    if (b) b.textContent = `（${it.hints}/3）`
    const msg = $("#type-msg")
    if (msg) msg.textContent = typeMsg(it)
    $("#type-in")?.focus()
  },
  openOpt: (el) => {
    const it = cur()
    const o = it.q.options[+el.dataset.k].w
    sheet(`<div style="text-align:center" class="stack">${wordHead(o, it.lang, true)}<div class="meaning">${esc(o.zh)}</div>
      <div style="text-align:left">${examplesOf(o, it.lang).slice(0, 1).map((ex) => exampleHTML(ex, it.lang, o)).join("")}</div>
      <button class="ghost" data-act="favWord" data-id="${esc(o.id)}" data-lang="${it.lang}">${ICON.star}收藏這個字</button></div>`)
  },
  next: () => nextItem(),
  quitSession: () => {
    sheet(`<h3 style="color:var(--gold)">要結束這次學習嗎？</h3><p class="muted">已作答的題目都已保存。</p>
      <div class="row"><button class="metal solid" data-act="closeSheet">繼續學習</button><button class="ghost" data-act="endSession">結束</button></div>`)
  },
  endSession: () => {
    closeSheet()
    if (UI.session) settleAll(UI.session)
    UI.session = null
    flushAll()
    go("home", {}, false)
  },
  closeSheet: () => closeSheet(),
  say: (el) => {
    const lang = el.dataset.lang
    const w = el.dataset.id && lang ? bank(lang)?.byId.get(el.dataset.id) : null
    return w ? sayWord(w, lang, el.dataset.tag) : say(el.dataset.text, el.dataset.tag)
  },
  tok: (el) => showPop(el),
  popGo: (el) => {
    closePop()
    closeSheet()
    // 學習中也能跳頁，按返回會回到原本的題目
    go("word", { id: el.dataset.id, lang: el.dataset.lang })
  },
  aiGloss: async (el) => {
    const pop = $("#pop")
    const ctx = pop?._ctx
    if (!ctx) return
    el.innerHTML = '<span class="spinner"></span> 查詢中…'
    try {
      const g = await aiGloss(ctx.reg.lang, ctx.tok, ctx.reg.ex.s)
      el.outerHTML = `<div>${esc(g)}</div>`
    } catch (e) {
      el.outerHTML = `<div class="faint">${esc(aiErrMsg(e))}</div>`
    }
  },
  openWord: (el) => {
    closeSheet()
    go("word", { id: el.dataset.id, lang: el.dataset.lang || S.settings.lang })
  },
  favWord: (el) => {
    const lang = el.dataset.lang || S.settings.lang
    const w = wordById(el.dataset.id, lang)
    if (!w) return
    closeSheet()
    folderPicker({ k: "w", l: lang, id: w.id, label: w.w })
  },
  favSent: (el) => {
    const reg = UI.exReg[+el.dataset.x]
    if (!reg) return
    const ex = reg.ex
    folderPicker({ k: "s", l: reg.lang, id: reg.word?.id || null, s: ex.s, zh: ex.zh || "", m: ex.m || {}, tk: ex.tk })
  },
  pickFolder: (el) => {
    const it = UI.pendingFav
    const fid = el.dataset.fid
    const key = it.k === "w" ? wordFavKey(it.l, it.id, fid) : sentFavKey(it.l, it.s, fid)
    const has = S.favs.i[key] && !S.favs.i[key].x
    if (has) removeFavKey(key)
    else {
      const { label, ...item } = it
      addFav(item, fid)
    }
    sfx("click", 0.6)
    folderPicker(it)
    refreshAfterFav()
    if (!has) toast(it.k === "w" ? (rec(it.id, it.l) ? "已收藏" : "已收藏，下次學習會優先出現") : "已收藏例句")
  },
  newFolderInline: () => {
    const name = $("#nf-name")?.value.trim()
    if (!name) return
    const fid = "f" + rid()
    S.favs.f[fid] = { n: name.slice(0, 30), o: Date.now(), t: Date.now() }
    const { label, ...item } = UI.pendingFav
    addFav(item, fid)
    closeSheet()
    refreshAfterFav()
    toast(`已收藏到「${name}」`)
  },
  unfav: (el) => {
    removeFavKey(el.dataset.key)
    render()
  },
  newFolder: () => {
    sheet(`<h3 style="color:var(--gold)">新資料夾</h3><form class="stack" style="margin-top:14px" data-submit="createFolder">
      <div class="field"><label for="fd-name">名稱</label><input id="fd-name" maxlength="30" placeholder="例如：多益商務、雅思寫作" autocomplete="off"></div>
      <button class="metal solid" type="submit">建立</button></form>`)
  },
  createFolder: () => {
    const name = $("#fd-name")?.value.trim()
    if (!name) return
    const fid = "f" + rid()
    S.favs.f[fid] = { n: name, o: Date.now(), t: Date.now() }
    saveFavs()
    closeSheet()
    go("folder", { fid })
  },
  openFolder: (el) => go("folder", { fid: el.dataset.fid }),
  folderTab: (el) => go("folder", { ...UI.params, tab: el.dataset.tab }, false),
  renameFolder: (el) => {
    const f = S.favs.f[el.dataset.fid]
    sheet(`<h3 style="color:var(--gold)">重新命名</h3><form class="stack" style="margin-top:14px" data-submit="doRename" data-fid="${esc(el.dataset.fid)}">
      <div class="field"><label for="rn-name">名稱</label><input id="rn-name" maxlength="30" value="${esc(f.n)}" autocomplete="off"></div>
      <button class="metal solid" type="submit">儲存</button></form>`)
  },
  doRename: (form) => {
    const name = $("#rn-name")?.value.trim()
    if (!name) return
    const fid = form.dataset.fid
    S.favs.f[fid] = { ...S.favs.f[fid], n: name, t: Date.now() }
    saveFavs()
    closeSheet()
    render()
  },
  delFolder: (el) => {
    const fid = el.dataset.fid
    sheet(`<h3 style="color:var(--gold)">刪除「${esc(S.favs.f[fid].n)}」？</h3><p class="muted">資料夾裡的收藏會一起移除，單字的學習紀錄不受影響。</p>
      <div class="row"><button class="metal solid" data-act="doDelFolder" data-fid="${esc(fid)}">刪除</button><button class="ghost" data-act="closeSheet">取消</button></div>`)
  },
  doDelFolder: (el) => {
    const fid = el.dataset.fid
    S.favs.f[fid] = { ...S.favs.f[fid], x: 1, t: Date.now() }
    for (const it of favItems(fid)) S.favs.i[it.key] = { ...S.favs.i[it.key], x: 1, t: Date.now() }
    saveFavs()
    closeSheet()
    go("favs", {}, false)
  },
  practiceFolder: async (el) => {
    const items = favItems(el.dataset.fid).filter((i) => i.k === "w")
    for (const l of new Set(items.map((i) => i.l))) await loadBank(l)
    const seen = new Set()
    const words = items
      .map((i) => ({ w: wordById(i.id, i.l), lang: i.l }))
      .filter((x) => x.w && !seen.has(x.lang + x.w.id) && seen.add(x.lang + x.w.id))
      .slice(0, 60)
    startSession(buildSession(S.settings.lang, "folder", words))
  },
  filter: (el) => go("search", { ...UI.params, f: el.dataset.f, page: 1 }, false),
  page: (el) => setPage(+el.dataset.p),
  letter: (el) => setPage(+el.dataset.p, el.dataset.k, +el.dataset.i),
  gotoPage: (f) => {
    const n = parseInt(f.querySelector("input").value.replace(/[^\d]/g, ""), 10)
    f.querySelector("input").blur()
    if (n) setPage(n)
  },
  addWord: (el) => {
    UI.draft = null
    go("addword", { w: el.dataset.w || "" })
  },
  aiCreate: async (el) => {
    if (UI.busy) return
    UI.busy = true
    const lang = S.settings.lang
    el.innerHTML = '<span class="spinner"></span> Claude 正在製作單字卡…'
    try {
      const entry = await aiWordEntry(lang, el.dataset.w)
      const b = bank(lang)
      const exist = entry.k.map((k) => b.byKey.get(k) || (lang !== "de" && b.byLower.get(k.toLowerCase()))).find(Boolean)
      const w = exist || (await saveCustomWord(lang, entry))
      addFav({ k: "w", l: lang, id: w.id }, "main")
      toast(exist ? "字庫裡已有這個字的原形，已收藏" : "已建立並收藏，下次學習會優先出現")
      go("word", { id: w.id, lang })
    } catch (e) {
      toast(aiErrMsg(e), 4000)
      el.innerHTML = `${ICON.spark}再試一次`
    }
    UI.busy = false
  },
  aiFill: async (el) => {
    const d = readDraft()
    if (!d.w) return toast("先輸入單字")
    el.innerHTML = '<span class="spinner"></span> 補齊中…'
    try {
      const e = await aiWordEntry(S.settings.lang, d.w, d.zh)
      Object.assign(d, { w: e.w, rd: e.rd || d.rd, p: e.p.join(" "), zh: e.zh, k: e.k, uk: e.uk, us: e.us })
      if (e.ex[0]) Object.assign(d, { s: e.ex[0].s, szh: e.ex[0].zh, aiEx: e.ex })
      render()
    } catch (err) {
      toast(aiErrMsg(err), 4000)
      el.innerHTML = `${ICON.spark}AI 自動補齊`
    }
  },
  saveWord: async () => {
    const d = readDraft()
    const lang = S.settings.lang
    if (!d.w || !d.zh) return toast("請填寫單字與中文意思")
    const ex = d.aiEx?.length ? d.aiEx : d.s ? [{ s: d.s, zh: d.szh, m: {} }] : []
    const w = await saveCustomWord(lang, {
      w: d.w, k: d.k?.length ? d.k : [lang === "de" ? d.w.replace(/^(der|die|das)\s+/i, "") : d.w], rd: d.rd || undefined,
      p: d.p ? d.p.split(/[\s,，、]+/).filter(Boolean) : [], zh: d.zh, uk: d.uk, us: d.us, ex,
    })
    addFav({ k: "w", l: lang, id: w.id }, "main")
    UI.draft = null
    toast("已加入字庫並收藏，下次學習會優先出現")
    go("word", { id: w.id, lang }, false)
  },
  delCustom: (el) => {
    sheet(`<h3 style="color:var(--gold)">刪除這個自訂單字？</h3><p class="muted">學習紀錄會保留，但字卡會從字庫移除。</p>
      <div class="row"><button class="metal solid" data-act="doDelCustom" data-id="${esc(el.dataset.id)}">刪除</button><button class="ghost" data-act="closeSheet">取消</button></div>`)
  },
  doDelCustom: async (el) => {
    await deleteCustomWord(S.settings.lang, el.dataset.id)
    closeSheet()
    back()
  },
  aiEx: async (el) => {
    const lang = UI.params.lang || S.settings.lang
    const w = wordById(el.dataset.id, lang)
    el.innerHTML = '<span class="spinner"></span> 造句中…'
    try {
      const exs = await aiExamples(lang, w)
      if (!exs.length) throw { code: "invalid_json" }
      await addGenExamples(lang, w, exs)
      UI.params.auto = false
      render()
    } catch (e) {
      toast(aiErrMsg(e), 4000)
      el.innerHTML = `${ICON.spark}再試一次`
    }
  },
  aiExpand: async (el) => {
    if (UI.busy) return
    UI.busy = true
    const lang = S.settings.lang
    let n = 0
    el.innerHTML = '<span class="spinner"></span> Claude 正在挑選單字…'
    try {
      // 依目前推估等級的下一級來挑字
      const lv = levelsOf(lang)
      const est = estLevel(lang)
      const order = isJa(lang) ? ["N5", "N4", "N3", "N2", "N1"] : ["A1", "A2", "B1", "B2", "C1", "C2"]
      const target = est ? order[Math.min(order.length - 1, order.indexOf(est) + 1)] : lv[0] || order[0]
      const list = await aiExpand(lang, 15, ({ text }) => {
        const c = (text.match(/"zh"/g) || []).length
        if (c !== n) ((n = c), (el.innerHTML = `<span class="spinner"></span> 已準備 ${c} 個…`))
      }, target)
      const b = bank(lang)
      let added = 0
      for (const e of list) {
        if (e.k.some((k) => b.byKey.has(k))) continue
        const { lv: elv, ...rest } = e
        await saveCustomWord(lang, { ...rest, t: [elv, "AI"].filter(Boolean) })
        added++
      }
      toast(`已加入 ${added} 個新單字`)
      render()
    } catch (e) {
      toast(aiErrMsg(e), 4000)
      el.innerHTML = `${ICON.spark}再試一次`
    }
    UI.busy = false
  },
  markKnown: (el) => {
    setRec(UI.params.lang || S.settings.lang, el.dataset.id, { s: -1, d: 0, o: rec(el.dataset.id, UI.params.lang || S.settings.lang)?.o || "k" })
    UI.params.auto = false
    render()
  },
  relearn: (el) => {
    setRec(UI.params.lang || S.settings.lang, el.dataset.id, { s: 0, d: today(), L: 0 })
    UI.params.auto = false
    render()
    toast("已排入今天的複習")
  },
  calSel: (el) => go("calendar", { ...UI.params, sel: +el.dataset.d }, false),
  calMonth: (el) => go("calendar", { ym: el.dataset.ym }, false),
  toggle: (el) => {
    const k = el.dataset.key
    S.settings[k] = !S.settings[k]
    saveSettings()
    render()
  },
  skin: (el) => {
    S.settings.skin = el.dataset.v
    saveSettings()
    applySkin()
    render()
  },
  bgm: (el) => {
    S.settings.bgm = el.dataset.v
    saveSettings()
    S.muted = false
    audioUnlock()
    bgmApply()
    render()
  },
  testHaptic: () => haptic(),
  testVoice: () => {
    const lang = S.settings.lang
    const w = bank(lang)?.words[0]
    say(w ? speakText(w, lang) : "Hello", preferredTag(lang))
  },
  accent: (el) => {
    S.settings.accent = { ...(S.settings.accent || {}), [el.dataset.lang]: el.dataset.v }
    saveSettings()
    render()
  },
  addLang: () => {
    const pick = $("#nl-pick").value
    let tag, name, native
    if (pick === "other") {
      tag = $("#nl-tag").value.trim()
      name = $("#nl-name").value.trim()
      native = name
      if (!tag || !name) return toast("請填寫名稱與語音代碼")
    } else [tag, name, native] = TTS_CHOICES.find((c) => c[0] === pick)
    let code = tag.toLowerCase().replace(/[^a-z0-9-]/g, "")
    if (S.settings.langs.some((l) => l.code === code.split("-")[0])) code = code.replace("-", "_")
    else code = code.split("-")[0]
    if (S.settings.langs.some((l) => l.code === code)) return toast("這個語言已經存在")
    S.settings.langs.push({ code, name, native, tts: [[tag, name.replace(/文.*$/, "")]] })
    S.settings.lang = code
    S.prog[code] = {}
    S.custom[code] = []
    saveSettings()
    closeSheet()
    loadBank(code).then(() => go("home", {}, false))
  },
  delLang: (el) => {
    const code = el.dataset.code
    sheet(`<h3 style="color:var(--gold)">移除${esc(langInfo(code).name)}？</h3><p class="muted">只會從語言清單移除，之後重新新增同一個語言，學習紀錄和自訂單字都會回來。</p>
      <div class="row"><button class="metal solid" data-act="doDelLang" data-code="${esc(code)}">移除</button><button class="ghost" data-act="closeSheet">取消</button></div>`)
  },
  doDelLang: (el) => {
    const code = el.dataset.code
    S.settings.langs = S.settings.langs.filter((l) => l.code !== code)
    if (S.settings.lang === code) S.settings.lang = "en"
    saveSettings()
    closeSheet()
    render()
  },
  resetLang: () => {
    const l = langInfo(S.settings.lang)
    sheet(`<h3 style="color:var(--gold)">重設${esc(l.name)}的學習進度？</h3><p class="muted">所有單字的熟悉度與複習排程都會清空（收藏、自訂單字、日曆紀錄保留）。這無法復原。</p>
      <div class="row"><button class="metal solid" data-act="doReset">重設</button><button class="ghost" data-act="closeSheet">取消</button></div>`)
  },
  doReset: async () => {
    const lang = S.settings.lang
    S.prog[lang] = {}
    for (let k = 0; k < SHARDS; k++) {
      local.set("doc:" + progDoc(lang, k), { m: {} })
      if (Store.db) await Store.ref(progDoc(lang, k)).set({ m: {} }).catch(() => {})
    }
    if (S.settings.placement) delete S.settings.placement[lang]
    saveSettings()
    closeSheet()
    toast("已重設")
    render()
  },
  placement: async () => {
    const lang = S.settings.lang
    await loadBank(lang)
    UI.placement = buildPlacement(lang)
    if (!UI.placement.items.length) return toast("這個語言的字庫還沒有分級，無法做程度測驗")
    go("placement", {}, false)
    const w = UI.placement.items[0]?.w
    if (w && S.settings.autoplay) sayWord(w, lang, preferredTag(lang))
  },
  revealPlace: () => {
    UI.placement.revealed = true
    render("reveal")
  },
  place: (el) => {
    const p = UI.placement
    const lang = p.lang
    const v = +el.dataset.v
    const { w, band } = p.items[p.i]
    p.ans.push({ band, v, r: w.r })
    if (v === 1 && !rec(w.id, lang)) setRec(lang, w.id, { s: -1, d: 0, o: "k", l: today() })
    if (v === 0.5 && !rec(w.id, lang)) setRec(lang, w.id, { s: 0, d: today(), o: "v", l: today() })
    p.i++
    p.revealed = false
    if (p.i >= p.items.length) {
      const mean = (b) => {
        const a = p.ans.filter((x) => x.band === b)
        return a.length ? a.reduce((s, x) => s + x.v, 0) / a.length : 0
      }
      if (lang === "en") {
        const bands = BANDS.map((_, b) => mean(b))
        // 讓曲線隨常用度遞減，避免抽樣誤差造成高頻段比低頻段低
        for (let i = 1; i < bands.length; i++) bands[i] = Math.min(bands[i], bands[i - 1] + 0.05)
        const V = Math.round(BANDS.reduce((s, [a, z], i) => s + bands[i] * (z - a), 0) / 50) * 50
        const obs = p.ans.filter((x) => x.r).map((x) => ({ r: x.r, v: x.v }))
        S.settings.placement = { ...(S.settings.placement || {}), en: { bands, V, obs, at: dayStr(today()) + "_" + Date.now() } }
      } else {
        const lv = levelsOf(lang)
        const levels = {}
        let prev = 1
        for (const l of lv) prev = levels[l] = Math.min(mean(l), prev + 0.05)
        S.settings.placement = { ...(S.settings.placement || {}), [lang]: { levels, at: dayStr(today()) } }
      }
      saveSettings()
      sfx("finish")
    } else if (S.settings.autoplay) sayWord(p.items[p.i].w, lang, preferredTag(lang))
    render()
  },
  startSort: (el) => {
    const lang = S.settings.lang
    UI.sort = buildSort(lang, el.dataset.tag)
    go("sort", {}, false)
    const w = UI.sort.list[0]
    if (w && S.settings.autoplay) sayWord(w, lang, preferredTag(lang))
  },
  revealSort: () => {
    UI.sort.revealed = true
    render("reveal")
  },
  sortPick: (el) => sortPick(el.dataset.v),
  sortBack: () => {
    const p = UI.sort
    if (!p || !p.i) return
    p.i--
    p.revealed = false
    render()
  },
  quitSort: () => {
    UI.sort = null
    flushAll()
    go("home", {}, false)
  },
  quitPlacement: () => {
    UI.placement = null
    go("home", {}, false)
  },
  endPlacement: () => {
    UI.placement = null
    go("home", {}, false)
  },
}
function refreshAfterFav() {
  if (UI.view === "study") {
    const opts = $(".verdict")
    if (opts) render()
  } else if (UI.view !== "addword") render()
}

const INPUT = {
  ratio: (el) => {
    S.settings.newRatio = +el.value / 100
    saveSettings()
    const p = planCounts(S.settings.lang)
    const bar = $(".mix-bar")
    if (bar) bar.innerHTML = `<span style="width:${el.value}%"></span><span style="width:${100 - el.value}%"></span>`
    const lg = $(".mix-legend")
    if (lg) lg.innerHTML = `<span>新單字 ${el.value}%</span><span>複習 ${100 - el.value}%</span>`
    clearTimeout(INPUT._t)
    INPUT._t = setTimeout(render, 400)
    void p
  },
  typed: (el) => {
    const it = cur()
    if (it) it.typed = el.value
  },
  search: (el) => {
    UI.params = { ...UI.params, q: el.value, page: 1 }
    clearTimeout(INPUT._s)
    INPUT._s = setTimeout(() => rerenderPart("#results", resultsHTML(el.value, UI.params.f || "all")), 120)
  },
  bgmVol: (el) => {
    S.settings.bgmVol = +el.value / 100
    el.previousElementSibling.querySelector(".num").textContent = el.value + "%"
    bgmApply()
    saveSettings()
  },
  sfxVol: (el) => {
    S.settings.sfxVol = +el.value / 100
    el.previousElementSibling.querySelector(".num").textContent = el.value + "%"
    saveSettings()
  },
  rate: (el) => {
    S.settings.rate = +el.value / 100
    el.previousElementSibling.querySelector(".num").textContent = S.settings.rate.toFixed(2) + "×"
    saveSettings()
  },
}

// ───────── 事件 ─────────
document.addEventListener("click", (e) => {
  const navBtn = e.target.closest("[data-nav]")
  if (navBtn) {
    sfx("click", 0.5)
    UI.history = []
    return go(navBtn.dataset.nav, navBtn.dataset.nav === UI.view ? {} : {}, false)
  }
  const el = e.target.closest("[data-act]")
  if (!el) {
    if (!e.target.closest("#pop")) closePop()
    return
  }
  const act = ACT[el.dataset.act]
  if (!act) return
  // 三選一按鈕：先亮金色確認一下再換畫面（減少動態時沒有翻頁，靠這一下看出按了哪個）
  if (el.closest(".triage")) {
    if (UI.holding) return
    el.classList.add("chosen")
    if (RM.matches || (el.dataset.act === "triage" && el.dataset.v === "new")) {
      UI.holding = true
      sfx("click", 0.5)
      setTimeout(() => {
        UI.holding = false
        try {
          act(el, e)
        } catch (err) {
          console.error(err)
          toast("出了點問題：" + (err?.message || err))
        }
      }, 130)
      return
    }
  }
  try {
    if (!["answer", "tok", "say", "pickFolder", "sayEx", "noop"].includes(el.dataset.act)) sfx("click", 0.5)
  } catch {}
  try {
    act(el, e)
  } catch (err) {
    console.error(err)
    toast("出了點問題：" + (err?.message || err))
  }
})
document.addEventListener("input", (e) => {
  const k = e.target.dataset?.input
  if (k && INPUT[k]) INPUT[k](e.target)
})
document.addEventListener("change", (e) => {
  const k = e.target.dataset?.change
  if (k && ACT[k]) ACT[k](e.target)
})
document.addEventListener("submit", (e) => {
  const f = e.target.closest("[data-submit]")
  if (!f) return
  e.preventDefault()
  ACT[f.dataset.submit]?.(f)
})
document.addEventListener("keydown", (e) => {
  // 自訂的 role="button"（不是 <button>）按 Enter／空白鍵也能啟動
  const rb = e.target.closest?.('[role="button"]')
  if (rb && rb.tagName !== "BUTTON" && (e.key === "Enter" || e.key === " ")) return (e.preventDefault(), rb.click())
  if (e.key === "Escape") (closePop(), closeSheet())
  if (UI.view === "sort" && !$("#sheet-wrap") && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
    e.preventDefault()
    sortPick(e.key === "ArrowRight" ? "known" : "learn")
  }
  if (UI.view === "study" && !$("#sheet-wrap")) {
    const it = cur()
    if (it?.phase === "quiz" && !isTypedQ(it.q) && /^[1-4]$/.test(e.key)) answer(+e.key - 1)
    // 字卡分類：1 不認識、2 模糊、3 認識
    else if (it?.phase === "triage" && /^[1-3]$/.test(e.key)) $$('[data-act="triage"]')[+e.key - 1]?.click()
    else if (it?.phase === "answered" && (e.key === "Enter" || e.key === " ")) (e.preventDefault(), nextItem())
  }
})
window.addEventListener("scroll", () => closePop(), { passive: true })
document.addEventListener("visibilitychange", async () => {
  if (document.hidden) {
    flushAll()
    AUDIO.bgmEl?.pause()
  } else {
    if (AUDIO.unlocked && !S.muted) bgmApply()
    if (Store.db && UI.view !== "study" && UI.view !== "placement" && UI.view !== "sort") {
      await pullRemote()
      applySkin()
      if (UI.view !== "addword") render()
    }
  }
})
window.addEventListener("pagehide", () => flushAll())

// 配色清單：id 對應 index.html 的 :root[data-skin]；第一個是預設
const SKINS = [
  ["oat", "燕麥奶茶（預設）"],
  ["night", "深夜藍"],
  ["lavender", "薰衣草霧"],
  ["celadon", "青瓷夜"],
  ["washi", "和紙藍墨"],
]
function curSkin() {
  return SKINS.some(([id]) => id === S.settings.skin) ? S.settings.skin : "oat"
}
function applySkin() {
  document.documentElement.dataset.skin = curSkin()
  const m = $('meta[name="theme-color"]')
  // 狀態列顏色直接取該配色的底色，新增配色時不必再改這裡
  if (m) m.content = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || "#EFE5D8"
}

// ───────── 聲音解鎖 ─────────
// 瀏覽器（含 claude.ai 上的頁面）規定要等使用者點過畫面才能出聲，
// 所以不另外跳提示：第一次點擊任何地方時就解鎖音效、背景音樂與發音。
let speechPrimed = false
function unlockOnGesture() {
  voicePrime()
  if (!AUDIO.unlocked) {
    audioUnlock()
    bgmApply()
  } else if (AUDIO.ctx && AUDIO.ctx.state !== "running") AUDIO.ctx.resume().catch(() => {})
  if (!speechPrimed) {
    speechPrimed = true
    try {
      // iPhone 需要在使用者點擊時先說一次話，之後的自動發音才會出聲
      const u = new SpeechSynthesisUtterance(" ")
      u.volume = 0
      speechSynthesis.speak(u)
    } catch {}
  }
}
for (const ev of ["pointerdown", "touchend", "click", "keydown"]) document.addEventListener(ev, unlockOnGesture, { capture: true })

// ───────── 開機 ─────────
async function boot() {
  loadLocal()
  applySkin()
  await loadBank(S.settings.lang)
  render()
  const ok = await Store.init()
  setSync(ok ? "ok" : "local")
  if (ok) {
    await pullRemote()
    applySkin()
    await loadBank(S.settings.lang)
    if (!["study", "placement", "sort", "addword"].includes(UI.view)) render()
    else setSync("ok")
  }
}
boot()
// 自架版：註冊離線快取（本機測試時不註冊，免得改了程式看到舊版）
if (!IN_CLAUDE && "serviceWorker" in navigator && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname))
  navigator.serviceWorker.register("sw.js").catch(() => {})
