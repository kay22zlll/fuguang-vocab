"use strict"
// 浮光記憶 — 核心：雲端同步、遺忘曲線排程、音效、語音、字庫與例句點字查詢

// ───────── 小工具 ─────────
const $ = (s, el = document) => el.querySelector(s)
const $$ = (s, el = document) => [...el.querySelectorAll(s)]
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c])
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const shuffle = (arr) => {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
const hash = (s) => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
const fold = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

// 以「本地日期」計算的天數，換日以使用者當地午夜為準
const DAY = 86400000
const today = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / DAY)
const dayStr = (n) => new Date(n * DAY).toISOString().slice(0, 10)
const strDay = (s) => Math.floor(Date.parse(s + "T00:00:00Z") / DAY)

// 雲端資料庫讀回來的物件是唯讀（frozen）的，直接改會在 Safari 報錯
// 「Attempting to define property on object that is not extensible」→ 讀進來先複製一份可修改的
const thaw = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)))
const local = {
  get(k, d = null) {
    try {
      const v = localStorage.getItem("fg:" + k)
      return v == null ? d : JSON.parse(v)
    } catch {
      return d
    }
  },
  set(k, v) {
    try {
      localStorage.setItem("fg:" + k, JSON.stringify(v))
    } catch {}
  },
}
const DEVICE = local.get("device") || (() => {
  const d = "d" + rid()
  local.set("device", d)
  return d
})()

// ───────── 語言 ─────────
const BUILTIN_LANGS = [
  { code: "en", name: "英文", native: "English", tts: [["en-GB", "英式"], ["en-US", "美式"]], builtin: true },
  { code: "de", name: "德文", native: "Deutsch", tts: [["de-DE", "德國"]], builtin: true },
  { code: "es", name: "西班牙文", native: "Español", tts: [["es-ES", "西班牙"], ["es-MX", "墨西哥"]], builtin: true },
  { code: "ja", name: "日文", native: "日本語", tts: [["ja-JP", "日本"]], builtin: true },
]
const TTS_CHOICES = [
  ["fr-FR", "法文", "Français"], ["ko-KR", "韓文", "한국어"], ["it-IT", "義大利文", "Italiano"], ["pt-BR", "葡萄牙文（巴西）", "Português"],
  ["pt-PT", "葡萄牙文（葡萄牙）", "Português"], ["ru-RU", "俄文", "Русский"], ["nl-NL", "荷蘭文", "Nederlands"], ["sv-SE", "瑞典文", "Svenska"],
  ["pl-PL", "波蘭文", "Polski"], ["tr-TR", "土耳其文", "Türkçe"], ["vi-VN", "越南文", "Tiếng Việt"], ["th-TH", "泰文", "ไทย"],
  ["id-ID", "印尼文", "Bahasa Indonesia"], ["ar-SA", "阿拉伯文", "العربية"], ["hi-IN", "印地文", "हिन्दी"], ["el-GR", "希臘文", "Ελληνικά"],
]
// 不用空格分詞的語言，例句需要明確的斷詞
const NO_SPACE = /^(ja|zh|th|ko-x)/
const langInfo = (code) => S.settings.langs.find((l) => l.code === code) || BUILTIN_LANGS[0]

// ───────── 狀態 ─────────
const DEFAULT_SETTINGS = () => ({
  lang: "en",
  langs: BUILTIN_LANGS.map((l) => ({ ...l })),
  daily: 20,
  newRatio: 0.4,
  accent: { en: "en-US", es: "es-ES" },
  autoplay: true,
  rate: 0.92,
  sfx: true,
  sfxVol: 0.8,
  bgm: "rain",
  bgmVol: 0.35,
  haptic: true,
  reviewCorrectNew: true,
  book: { ja: ["N3", "N2", "N1", "自訂"] }, // 空陣列＝全部
  skin: "oat",
  quizType: "cloze", // cloze＝例句填空、meaning＝看單字選中文
  skipPresumed: true,
  showKnown: false,
  placement: {},
  t: 0,
})

const S = {
  settings: DEFAULT_SETTINGS(),
  prog: {}, // prog[lang][id] = { s, d, o, c, x, l, L, t }
  favs: { f: {}, i: {}, t: 0 },
  stats: {}, // stats[year] = { d: { "YYYY-MM-DD": { [device]: {...} } } }
  custom: {}, // custom[lang] = [word]
  gen: {}, // gen[lang][id] = [examples]
  gloss: {}, // gloss[lang][token] = 中文
  banks: {}, // 載入後的字庫
  online: false,
}

// ───────── 雲端同步（claude db；不可用時只存在這台裝置）─────────
const Store = {
  db: null,
  uid: null,
  chains: {},
  timers: {},
  async init() {
    try {
      if (!window.claude?.use) throw 0
      const [user, db] = await Promise.all([claude.use("user"), claude.use("db")])
      const uid = user ? await user.id() : null
      if (db && uid) {
        this.db = db
        this.uid = uid
        S.online = true
      }
    } catch {}
    return S.online
  },
  base() {
    return "data/users/" + this.uid
  },
  ref(name) {
    return this.db.doc(this.base() + "/" + name)
  },
  async get(name) {
    if (!this.db) return null
    try {
      const snap = await this.ref(name).get()
      return snap.exists ? thaw(snap.data()) : null
    } catch (e) {
      if (e?.code === "unavailable") {
        await sleep(400 + Math.random() * 600)
        try {
          const snap = await this.ref(name).get()
          return snap.exists ? thaw(snap.data()) : null
        } catch {}
      }
      return null
    }
  },
  // 寫入前先讀雲端版本合併，避免兩台裝置互相覆蓋
  save(name, getLocal, merge, delay = 1200) {
    local.set("doc:" + name, getLocal())
    if (!this.db) return
    clearTimeout(this.timers[name])
    this.timers[name] = setTimeout(() => this.flush(name, getLocal, merge), delay)
  },
  flush(name, getLocal, merge) {
    clearTimeout(this.timers[name])
    delete this.timers[name]
    const run = async () => {
      const remote = await this.get(name)
      const merged = remote ? merge(getLocal(), remote) : getLocal()
      try {
        await this.ref(name).set(JSON.parse(JSON.stringify(merged)))
        setSync("ok")
      } catch (e) {
        setSync(e?.code === "quota_exceeded" ? "full" : "err")
      }
      return merged
    }
    this.chains[name] = (this.chains[name] || Promise.resolve()).then(run, run)
    return this.chains[name]
  },
  pending() {
    return Object.keys(this.timers).length
  },
  // 自訂單字、AI 例句：每個字一份文件
  col(path) {
    return this.db.doc(this.base() + "/" + path.split("/")[0]).collection(path.split("/")[1])
  },
  async listCol(path) {
    if (!this.db) return null
    try {
      const snap = await this.col(path).limit(1000).get()
      return snap.docs.map((d) => ({ id: d.id, ...thaw(d.data()) }))
    } catch {
      return null
    }
  },
  async setIn(path, id, data) {
    if (!this.db) return
    try {
      await this.col(path).doc(id).set(JSON.parse(JSON.stringify(data)))
    } catch (e) {
      setSync(e?.code === "quota_exceeded" ? "full" : "err")
    }
  },
  async delIn(path, id) {
    if (!this.db) return
    try {
      await this.col(path).doc(id).delete()
    } catch {}
  },
}
let syncState = "idle"
function setSync(s) {
  syncState = s
  const el = $("#sync-dot")
  if (el) el.dataset.state = S.online ? s : "local"
}

// 合併規則
const byT = (a = {}, b = {}) => {
  const out = { ...b }
  for (const [k, v] of Object.entries(a)) if (!out[k] || (v?.t || 0) >= (out[k]?.t || 0)) out[k] = v
  return out
}
const MERGE = {
  settings: (a, b) => ((a.t || 0) >= (b.t || 0) ? a : { ...DEFAULT_SETTINGS(), ...b }),
  prog: (a, b) => ({ m: byT(a.m, b.m) }),
  favs: (a, b) => ({ f: byT(a.f, b.f), i: byT(a.i, b.i), t: Math.max(a.t || 0, b.t || 0) }),
  stats: (a, b) => {
    const d = { ...(b.d || {}) }
    for (const [day, devs] of Object.entries(a.d || {})) {
      d[day] = { ...(d[day] || {}) }
      for (const [dev, v] of Object.entries(devs)) {
        const r = d[day][dev]
        if (!r || dev !== DEVICE) {
          d[day][dev] = r && dev !== DEVICE ? r : v
        } else {
          const m = { ...r }
          for (const k of ["n", "r", "q", "c", "L", "wn", "wr"]) if (r[k] != null || v[k] != null) m[k] = Math.max(r[k] || 0, v[k] || 0)
          m.g = { ...(r.g || {}), ...(v.g || {}) }
          d[day][dev] = m
        }
      }
    }
    return { d }
  },
  gloss: (a, b) => ({ m: { ...(b.m || {}), ...(a.m || {}) } }),
}

const SHARDS = 8
const shardOf = (id) => hash(id) % SHARDS
const progDoc = (lang, k) => `p_${lang}_${k}`
function progShard(lang, k) {
  const m = {}
  for (const [id, r] of Object.entries(S.prog[lang] || {})) if (shardOf(id) === k) m[id] = r
  return { m }
}
function saveProg(lang, id) {
  const k = shardOf(id)
  Store.save(progDoc(lang, k), () => progShard(lang, k), MERGE.prog)
}
function saveSettings() {
  S.settings.t = Date.now()
  Store.save("settings", () => S.settings, MERGE.settings, 600)
}
function saveFavs() {
  S.favs.t = Date.now()
  Store.save("favs", () => S.favs, MERGE.favs, 600)
}
const yearOf = (dayString) => dayString.slice(0, 4)
function saveStats(year) {
  Store.save("stats_" + year, () => S.stats[year] || { d: {} }, MERGE.stats, 2000)
}
function saveGloss(lang) {
  Store.save("gloss_" + lang, () => ({ m: S.gloss[lang] || {} }), MERGE.gloss, 1500)
}
function flushAll() {
  for (const name of Object.keys(Store.timers)) {
    // 觸發所有排程中的寫入
    const t = Store.timers[name]
    clearTimeout(t)
  }
  for (const lang of Object.keys(S.prog)) for (let k = 0; k < SHARDS; k++) {
    if (Store.timers[progDoc(lang, k)] !== undefined) Store.flush(progDoc(lang, k), () => progShard(lang, k), MERGE.prog)
  }
  if (Store.timers.settings !== undefined) Store.flush("settings", () => S.settings, MERGE.settings)
  if (Store.timers.favs !== undefined) Store.flush("favs", () => S.favs, MERGE.favs)
  for (const y of Object.keys(S.stats)) if (Store.timers["stats_" + y] !== undefined) Store.flush("stats_" + y, () => S.stats[y], MERGE.stats)
}

// 從這台裝置的快取開機，再向雲端取最新資料合併
function loadLocal() {
  const st = local.get("doc:settings")
  if (st) S.settings = { ...DEFAULT_SETTINGS(), ...st }
  const fv = local.get("doc:favs")
  if (fv) S.favs = fv
  for (const l of S.settings.langs) {
    S.prog[l.code] = {}
    for (let k = 0; k < SHARDS; k++) Object.assign(S.prog[l.code], local.get("doc:" + progDoc(l.code, k))?.m || {})
    S.custom[l.code] = local.get("custom:" + l.code) || []
    S.gen[l.code] = local.get("gen:" + l.code) || {}
    S.gloss[l.code] = local.get("doc:gloss_" + l.code)?.m || {}
    loadDxLocal(l.code)
  }
  const y = new Date().getFullYear()
  for (const yy of [y - 1, y]) S.stats[yy] = local.get("doc:stats_" + yy) || { d: {} }
  ensureDefaultFolder()
}

async function pullRemote() {
  if (!Store.db) return
  const st = await Store.get("settings")
  if (st) S.settings = MERGE.settings(S.settings, st)
  const fv = await Store.get("favs")
  if (fv) S.favs = MERGE.favs(S.favs, fv)
  const y = new Date().getFullYear()
  await Promise.all(
    [y - 1, y].map(async (yy) => {
      const r = await Store.get("stats_" + yy)
      if (r) S.stats[yy] = MERGE.stats(S.stats[yy] || { d: {} }, r)
    })
  )
  await Promise.all(S.settings.langs.map((l) => pullLang(l.code)))
  ensureDefaultFolder()
  local.set("doc:settings", S.settings)
  local.set("doc:favs", S.favs)
  setSync("ok")
}
async function pullLang(lang) {
  S.prog[lang] = S.prog[lang] || {}
  const shards = await Promise.all(Array.from({ length: SHARDS }, (_, k) => Store.get(progDoc(lang, k))))
  shards.forEach((sh, k) => {
    if (!sh) return
    const merged = MERGE.prog(progShard(lang, k), sh)
    Object.assign(S.prog[lang], merged.m)
    local.set("doc:" + progDoc(lang, k), merged)
  })
  const cw = await Store.listCol("custom/" + lang)
  if (cw) {
    S.custom[lang] = cw
    local.set("custom:" + lang, cw)
    indexBank(lang)
  }
  const gl = await Store.get("gloss_" + lang)
  if (gl) S.gloss[lang] = { ...(gl.m || {}), ...(S.gloss[lang] || {}) }
  await pullDx(lang)
  const gen = await Store.listCol("gen/" + lang)
  if (gen) {
    S.gen[lang] = Object.fromEntries(gen.map((g) => [g.id, g.ex || []]))
    local.set("gen:" + lang, S.gen[lang])
  }
}

// ───────── 字庫 ─────────
const BANK_FILES = { en: "data/en.json", de: "data/de.json", es: "data/es.json", ja: "data/ja.json" }
let EN_GLOSS = null
// 英文字庫的中文來自開源詞典，夾帶不少雜訊；載入時清掉，字卡、選項、搜尋都只看到乾淨的字義：
//   人名音譯「n. (Able)人名；(伊朗)阿布勒」整段、領域標籤「[經管]」、「◎」、混在中文裡的單獨英文字（「v. without；…」）
const POS_RE = /(?:^|；)\s*((?:n|v|vt|vi|adj|adv|prep|conj|pron|art|num|int|abbr|aux|pl)\.)\s*/g
function cleanZh(zh) {
  if (!zh) return { zh, dropped: [] }
  const z = String(zh)
    .replace(/\[[^\]]{1,8}\]\s*/g, "")
    .replace(/◎/g, "")
    .replace(/\d{4}-\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2}(:\d{2})?\s*舉報帖子/g, "")
  // 依詞性切段；「n. v. 監獄」這種並列詞性，前一段是空的，跟著下一段一起保留
  const marks = [...z.matchAll(POS_RE)]
  const groups = marks.length
    ? marks.map((m, i) => ({ pos: m[1], body: z.slice(m.index + m[0].length, i + 1 < marks.length ? marks[i + 1].index : undefined) }))
    : [{ pos: "", body: z }]
  const kept = [], dropped = []
  for (const g of groups) {
    if (!g.body.trim()) {
      kept.push({ pos: g.pos, body: "" })
      continue
    }
    let afterName = false
    const items = g.body.split("；").map((x) => x.trim()).filter((x) => {
      if (!x) return false
      if (/\)\s*(人名|地名)$|^(人名|地名)$/.test(x)) return !(afterName = true)
      // 人名後面接的「(英)洛斯」是音譯，一起拿掉；其他括號開頭的字義（「(食物)變壞」）保留
      if (afterName && /^\([^)]{1,12}\)/.test(x)) return false
      afterName = false
      return !/^[A-Za-z][A-Za-z\s'’-]*$/.test(x)
    })
    if (items.length) kept.push({ pos: g.pos, body: items.join("；") })
    else dropped.push(g.pos)
  }
  if (!kept.some((g) => g.body)) return { zh: z.trim(), dropped: [] }
  // 並列詞性（body 空的那段）後面直接接下一個詞性，其餘段落之間用「；」
  let out = ""
  kept.forEach((g, i) => {
    out += (g.pos ? g.pos + " " : "") + g.body
    if (g.body && i + 1 < kept.length) out += "；"
  })
  return { zh: out.trim().replace(/；$/, ""), dropped }
}
function cleanEnWord(w) {
  const c = cleanZh(w.zh)
  w.zh = c.zh
  // 只有整段被拿掉的詞性（例如只剩人名的 n.）才從詞性標籤移除
  if (Array.isArray(w.p) && c.dropped.length) {
    const p = w.p.filter((x) => !c.dropped.includes(x))
    if (p.length) w.p = p
  }
  for (const ph of w.ph || []) if (ph.zh) ph.zh = ph.zh.replace(/\[[^\]]{1,8}\]\s*/g, "").replace(/◎/g, "").trim()
}
async function loadBank(lang) {
  if (S.banks[lang]?.ready) return S.banks[lang]
  let base = { words: [], func: {}, lemma: {} }
  if (BANK_FILES[lang]) {
    try {
      base = await (await fetch(BANK_FILES[lang])).json()
    } catch {}
  }
  if (lang === "en") for (const w of base.words || []) cleanEnWord(w)
  if (lang === "en" && !EN_GLOSS) {
    try {
      EN_GLOSS = await (await fetch("data/en_gloss.json")).json()
    } catch {
      EN_GLOSS = {}
    }
  }
  S.banks[lang] = { base, ready: true }
  indexBank(lang)
  voiceMap(lang)
  return S.banks[lang]
}
function keysOf(w, lang) {
  if (w.k?.length) return w.k
  return [w.w]
}
function indexBank(lang) {
  const b = S.banks[lang]
  if (!b) return
  const custom = (S.custom[lang] || []).map((w) => ({ ...w, t: w.t?.length ? w.t : ["自訂"], r: w.r || 99999, custom: true }))
  const all = [...b.base.words, ...custom]
  b.words = all
  b.byId = new Map(all.map((w) => [w.id, w]))
  b.byKey = new Map() // 大小寫完全相同
  b.byLower = new Map()
  for (const w of all) {
    for (const k of keysOf(w, lang)) {
      if (!b.byKey.has(k)) b.byKey.set(k, w)
      const lk = k.toLowerCase()
      if (!b.byLower.has(lk)) b.byLower.set(lk, w)
    }
    if (lang === "ja" && w.rd && !b.byKey.has(w.rd)) b.byKey.set(w.rd, w)
  }
  b.posIndex = {}
  all.forEach((w, i) => {
    const p = (w.p && w.p[0]) || "?"
    ;(b.posIndex[p] = b.posIndex[p] || []).push(i)
  })
}
const bank = (lang = S.settings.lang) => S.banks[lang]
const wordById = (id, lang = S.settings.lang) => bank(lang)?.byId.get(id)
const examplesOf = (w, lang = S.settings.lang) => [...(w.ex || []), ...((S.gen[lang] || {})[w.id] || [])]
const shortZh = (zh) => String(zh || "").split(/[；;]/)[0].replace(/^(?:[a-z]+\.\s*)+/i, "").slice(0, 18)

// ───────── 例句斷詞與點字查詢 ─────────
const TOKEN_RE = /[\p{L}\p{M}\p{N}]+(?:['’\-][\p{L}\p{M}\p{N}]+)*/gu
// 回傳 [{ text, word:boolean }]，空白與標點保留成非單字片段
function tokenize(ex, lang) {
  if (ex.tk?.length) return ex.tk.map((t) => ({ text: t, word: /[\p{L}\p{N}]/u.test(t) }))
  const out = []
  let last = 0
  for (const m of ex.s.matchAll(TOKEN_RE)) {
    if (m.index > last) out.push({ text: ex.s.slice(last, m.index), word: false })
    out.push({ text: m[0], word: true })
    last = m.index + m[0].length
  }
  if (last < ex.s.length) out.push({ text: ex.s.slice(last), word: false })
  return out
}

const EN_IRREGULAR = Object.fromEntries(
  ("went:go gone:go goes:go was:be were:be is:be are:be am:be been:be being:be has:have had:have did:do done:do does:do " +
    "made:make said:say saw:see seen:see took:take taken:take came:come got:get gotten:get gave:give given:give knew:know known:know " +
    "thought:think told:tell became:become left:leave felt:feel brought:bring began:begin begun:begin kept:keep held:hold wrote:write " +
    "written:write stood:stand heard:hear meant:mean met:meet ran:run paid:pay sat:sit spoke:speak spoken:speak lay:lie led:lead " +
    "grew:grow grown:grow lost:lose fell:fall fallen:fall sent:send built:build understood:understand drew:draw drawn:draw broke:break " +
    "broken:break spent:spend rose:rise risen:rise drove:drive driven:drive bought:buy wore:wear worn:wear chose:choose chosen:choose " +
    "sought:seek threw:throw thrown:throw caught:catch dealt:deal won:win forgot:forget forgotten:forget sold:sell taught:teach " +
    "fought:fight ate:eat eaten:eat flew:fly flown:fly hid:hide hidden:hide shook:shake shaken:shake stole:steal stolen:steal " +
    "struck:strike swam:swim swum:swim woke:wake woken:wake froze:freeze frozen:freeze bore:bear born:bear borne:bear bit:bite bitten:bite " +
    "fed:feed fled:flee forbade:forbid forbidden:forbid forgave:forgive forgiven:forgive laid:lay lent:lend lit:light slept:sleep " +
    "slid:slide sang:sing sung:sing sank:sink sunk:sink spun:spin sprang:spring stuck:stick stung:sting swore:swear sworn:swear " +
    "swept:sweep tore:tear torn:tear undertook:undertake undertaken:undertake withdrew:withdraw withdrawn:withdraw overcame:overcome " +
    "children:child men:man women:woman people:person feet:foot teeth:tooth mice:mouse geese:goose criteria:criterion phenomena:phenomenon " +
    "analyses:analysis crises:crisis data:datum better:good best:good worse:bad worst:bad")
    .split(" ")
    .map((p) => p.split(":"))
)
function enCandidates(t) {
  const c = [t]
  const add = (x) => x && x.length > 1 && !c.includes(x) && c.push(x)
  if (EN_IRREGULAR[t]) add(EN_IRREGULAR[t])
  if (t.endsWith("'s")) add(t.slice(0, -2))
  if (t.endsWith("ies")) add(t.slice(0, -3) + "y")
  if (t.endsWith("ves")) (add(t.slice(0, -3) + "f"), add(t.slice(0, -3) + "fe"))
  if (t.endsWith("es")) add(t.slice(0, -2))
  if (t.endsWith("s") && !t.endsWith("ss")) add(t.slice(0, -1))
  if (t.endsWith("ied")) add(t.slice(0, -3) + "y")
  if (t.endsWith("ed")) {
    const s = t.slice(0, -2)
    add(s)
    add(t.slice(0, -1))
    if (s.length > 2 && s.at(-1) === s.at(-2)) add(s.slice(0, -1))
  }
  if (t.endsWith("ing")) {
    const s = t.slice(0, -3)
    add(s)
    add(s + "e")
    if (s.length > 2 && s.at(-1) === s.at(-2)) add(s.slice(0, -1))
    if (s.endsWith("y")) add(s.slice(0, -1) + "ie")
  }
  if (t.endsWith("ier") || t.endsWith("iest")) add(t.replace(/iest?$|ier$/, "y"))
  if (t.endsWith("er")) (add(t.slice(0, -2)), add(t.slice(0, -1)))
  if (t.endsWith("est")) (add(t.slice(0, -3)), add(t.slice(0, -2)))
  if (t.endsWith("ly")) add(t.slice(0, -2))
  return c
}

// 查一個例句中的字：{ link: 單字物件|null, lemma, gloss, known:boolean }
// 只接受「完整字」的精確比對，絕不用前綴或部分字串，避免 die → die Frau 這種誤判
function lookupToken(tok, ex, lang) {
  const b = bank(lang)
  const m = ex.m || {}
  const mapped = m[tok]
  if (mapped) {
    if (mapped.startsWith("@")) {
      const key = mapped.slice(1)
      const w = b?.byKey.get(key) || b?.byLower.get(key.toLowerCase())
      if (w) return { link: w, lemma: key, gloss: shortZh(w.zh) }
      return { link: null, lemma: key, gloss: "" }
    }
    return { link: null, lemma: tok, gloss: mapped }
  }
  const lower = tok.toLowerCase()
  const func = b?.base.func || {}
  if (lang === "en") {
    for (const c of enCandidates(lower)) {
      const w = b?.byLower.get(c)
      if (w) return { link: w, lemma: w.w, gloss: shortZh(w.zh) }
    }
    for (const c of enCandidates(lower)) if (EN_GLOSS?.[c]) return { link: null, lemma: c, gloss: EN_GLOSS[c] }
  } else if (lang === "de") {
    const exact = b?.byKey.get(tok)
    if (exact) return { link: exact, lemma: exact.w, gloss: shortZh(exact.zh) }
    if (func[tok] || func[lower]) return { link: null, lemma: tok, gloss: func[tok] || func[lower] }
    const lk = b?.base.lemma?.[lower]
    const lw = lk && b.byKey.get(lk)
    if (lw) return { link: lw, lemma: lw.w, gloss: shortZh(lw.zh) }
    const w = b?.byLower.get(lower)
    if (w) return { link: w, lemma: w.w, gloss: shortZh(w.zh) }
  } else {
    const w = b?.byKey.get(tok) || b?.byLower.get(lower)
    if (w) return { link: w, lemma: w.w, gloss: shortZh(w.zh) }
    if (func[tok] || func[lower]) return { link: null, lemma: tok, gloss: func[tok] || func[lower] }
  }
  const cached = S.gloss[lang]?.[tok] || S.gloss[lang]?.[lower]
  if (cached) return { link: null, lemma: tok, gloss: cached, ai: true }
  return { link: null, lemma: tok, gloss: "" }
}

// 例句中屬於目標單字的片段索引（測驗挖空用）
function targetIndexes(word, toks, ex, lang) {
  const keys = keysOf(word, lang)
  const idx = []
  toks.forEach((t, i) => {
    if (!t.word) return
    const m = ex.m?.[t.text]
    if (m && m.startsWith("@") && keys.includes(m.slice(1))) return idx.push(i)
    if (keys.includes(t.text)) return idx.push(i)
    if (lang === "ja" && word.rd && t.text === word.rd) return idx.push(i)
    if (lang === "en") {
      const head = word.w.toLowerCase()
      if (!head.includes(" ") && enCandidates(t.text.toLowerCase()).includes(head)) idx.push(i)
    } else if (lang !== "de" && keys.some((k) => k.toLowerCase() === t.text.toLowerCase())) idx.push(i)
  })
  // 片語（例如 look forward to）：在原句中找完整片語
  if (!idx.length && lang === "en" && word.w.includes(" ")) {
    const parts = word.w.toLowerCase().split(/\s+/)
    for (let i = 0; i < toks.length; i++) {
      const seq = []
      let j = i
      for (const p of parts) {
        while (j < toks.length && !toks[j].word) j++
        if (j < toks.length && toks[j].text.toLowerCase() === p) (seq.push(j), j++)
        else break
      }
      if (seq.length === parts.length) return seq
    }
  }
  return idx
}

// ───────── 遺忘曲線排程 ─────────
// 艾賓浩斯複習節點：學習當下（課堂內重考）→ 1 → 2 → 4 → 7 → 15 → 30 → 60 → 120 天
const INTERVALS = [1, 2, 4, 7, 15, 30, 60, 120]
const MASTERED = INTERVALS.length
const LEARNED_STAGE = 3 // 撐過 1、2、4 天的複習才算真正學會
// 「快速分類」選了「要學」的字：只記下「分類過了、不認識」（s = -2），不算學過、也不排複習，
// 等在「開始學習」裡遇到才真正進入學習中。舊版曾把這種字直接放進學習中（s:0、沒作答過），一併視為同樣狀態
const QUEUED = -2
const isQueued = (r) => !!r && (r.s === QUEUED || (r.s === 0 && r.o === "n" && !r.c && !r.x))
const rawRec = (id, lang = S.settings.lang) => S.prog[lang]?.[id]
const rec = (id, lang = S.settings.lang) => {
  const r = S.prog[lang]?.[id]
  return isQueued(r) ? undefined : r
}
function setRec(lang, id, patch) {
  S.prog[lang] = S.prog[lang] || {}
  const r = { ...(S.prog[lang][id] || { c: 0, x: 0 }), ...patch, t: Date.now() }
  S.prog[lang][id] = r
  if (lang === "en") ABILITY.en = null
  saveProg(lang, id)
  return r
}
function statusOf(r) {
  if (!r) return { key: "new", label: "未學" }
  if (r.s === -1) return { key: "known", label: "已熟悉" }
  if (r.s >= MASTERED) return { key: "mastered", label: "已精通" }
  if (r.d <= today()) return { key: "due", label: "待複習" }
  return { key: "learning", label: "學習中" }
}
// 答題後更新排程。correct 可以是 true、false 或 "slip"（拼字打錯過、但自己改對）。回傳 { learnedNow }
// slip 不重來：複習字往前退一階；新單字照常進入第 1 天，只是不會因為「認識／模糊」直接略過
function applyAnswer(lang, word, kind, correct, triage) {
  const t = today()
  const r = rec(word.id, lang)
  let learnedNow = false
  if (correct === "slip") {
    if (kind === "new") {
      const origin = triage === "known" || triage === "vague" ? "v" : "n"
      setRec(lang, word.id, { s: 0, d: t + INTERVALS[0], o: origin, l: t, f: t })
    } else if (r && r.s >= 0) {
      const s = Math.max(0, Math.min(r.s, MASTERED - 1) - 1)
      setRec(lang, word.id, { s, d: t + INTERVALS[s], l: t })
    }
    return { learnedNow }
  }
  if (kind === "new") {
    const origin = triage === "known" ? "k" : triage === "vague" ? "v" : "n"
    if (correct && triage === "known") setRec(lang, word.id, { s: -1, d: 0, o: "k", c: 1, l: t })
    else if (correct && triage === "vague" && !S.settings.reviewCorrectNew) setRec(lang, word.id, { s: -1, d: 0, o: "v", c: 1, l: t })
    else if (correct) setRec(lang, word.id, { s: 0, d: t + INTERVALS[0], o: origin, c: 1, l: t, f: t })
    else setRec(lang, word.id, { s: 0, d: t + INTERVALS[0], o: origin === "k" ? "v" : origin, x: 1, l: t, f: t })
  } else if (kind === "review") {
    if (correct) {
      const s = Math.min(MASTERED, (r?.s ?? 0) + 1)
      const patch = { s, d: s >= MASTERED ? t + 3650 : t + INTERVALS[s], c: (r?.c || 0) + 1, l: t }
      if (s >= LEARNED_STAGE && !r?.L && r?.o !== "k") ((patch.L = t), (learnedNow = true))
      setRec(lang, word.id, patch)
    } else {
      setRec(lang, word.id, { s: 0, d: t + INTERVALS[0], x: (r?.x || 0) + 1, l: t })
    }
  }
  return { learnedNow }
}
function dueList(lang) {
  const t = today()
  const b = bank(lang)
  return Object.entries(S.prog[lang] || {})
    .filter(([id, r]) => r.s >= 0 && !isQueued(r) && r.s < MASTERED && r.d <= t && b?.byId.has(id))
    .sort((a, b2) => a[1].d - b2[1].d || a[1].s - b2[1].s)
    .map(([id]) => b.byId.get(id))
}
function counts(lang) {
  let learned = 0, learning = 0, known = 0, mastered = 0
  for (const r of Object.values(S.prog[lang] || {})) {
    if (isQueued(r)) continue
    if (r.L) learned++
    if (r.s === -1) known++
    else if (r.s >= MASTERED) mastered++
    else if (r.s >= 0) learning++
  }
  return { learned, learning, known, mastered, due: dueList(lang).length }
}

// ───────── 程度推估與分數預測 ─────────
// 英文依詞頻分段；其他語言依字庫的等級標籤（CEFR A1–C2、JLPT N5–N1）
const BANDS = [[0, 1000], [1000, 2000], [2000, 4000], [4000, 8000], [8000, 16000], [16000, 40000]]
const bandOf = (r) => Math.max(0, BANDS.findIndex(([a, b]) => r >= a && r < b))
const LEVEL_ORDER = ["A1", "A2", "B1", "B2", "C1", "C2", "N5", "N4", "N3", "N2", "N1"]
const levelOf = (w) => (w.t || []).find((t) => LEVEL_ORDER.includes(t))
function levelsOf(lang) {
  const set = new Set()
  for (const w of bank(lang)?.words || []) {
    const l = levelOf(w)
    if (l) set.add(l)
  }
  return LEVEL_ORDER.filter((l) => set.has(l))
}
const hasPlacement = (lang) => lang === "en" || levelsOf(lang).length > 0
// 還沒作答的字被認識的機率：做過程度測驗就用測驗結果；英文沒測過用保守的預設曲線，其他語言不預設
// 英文程度模型：「認識一個字的機率」隨詞頻排名（取對數）平滑下降，
//   P(認識 | 排名 r) = 1 / (1 + exp((ln r − ln θ) / S_EN))
// θ ≈ 你的詞彙量邊界（認識一半的位置）。用程度測驗的每一題＋學習時按的「認識／模糊／不認識」
// 一起估計，每按一次就更新，所以越用越準
const S_EN = 0.5
const ABILITY = {}
function enTheta() {
  const pl = S.settings.placement?.en
  const key = pl?.at || ""
  if (ABILITY.en && ABILITY.key === key) return ABILITY.en
  const obs = [[Math.log(3500), 0.5, 2]] // 很弱的預設：還沒有任何資料時大約 3500 字
  if (pl?.obs) for (const o of pl.obs) obs.push([Math.log(o.r), o.v, 1])
  else if (pl?.bands) BANDS.forEach(([a, z], i) => obs.push([Math.log(Math.sqrt(Math.max(a, 300) * z)), pl.bands[i] ?? 0, 6]))
  const b = bank("en")
  for (const [id, r] of Object.entries(S.prog.en || {})) {
    if (!r.o) continue
    const w = b?.byId.get(id)
    if (!w?.r) continue
    obs.push([Math.log(w.r), r.o === "k" ? 1 : r.o === "v" ? 0.5 : 0, 1])
  }
  let best = null
  for (let lt = Math.log(300); lt <= Math.log(60000); lt += 0.02) {
    let ll = 0
    for (const [x, y, wt] of obs) {
      const p = 1 / (1 + Math.exp((x - lt) / S_EN))
      ll += wt * (y * Math.log(p + 1e-9) + (1 - y) * Math.log(1 - p + 1e-9))
    }
    if (!best || ll > best[0]) best = [ll, lt]
  }
  ABILITY.key = key
  return (ABILITY.en = Math.round(Math.exp(best[1])))
}
function pPrior(lang, w) {
  const pl = S.settings.placement?.[lang]
  if (lang === "en") return 1 / (1 + Math.exp((Math.log(w.r || 30000) - Math.log(enTheta())) / S_EN))
  const lv = levelOf(w)
  if (pl?.levels && lv && pl.levels[lv] != null) return pl.levels[lv]
  return 0
}
function pKnown(lang, w) {
  const r = rec(w.id, lang)
  if (!r) return pPrior(lang, w)
  if (r.s === -1 || r.s >= MASTERED) return 1
  if (r.s >= LEARNED_STAGE) return 0.92
  if (r.s >= 1) return 0.65
  return 0.3
}
// 推估等級：由低到高，掌握度達 60% 的最高一級
function estLevel(lang) {
  let est = null
  for (const l of levelsOf(lang)) {
    if (coverage(lang, l) >= 0.6) est = l
    else break
  }
  return est
}
function coverage(lang, tag) {
  const b = bank(lang)
  if (!b) return 0
  const list = b.words.filter((w) => w.t?.includes(tag))
  if (!list.length) return 0
  let sum = 0
  for (const w of list) sum += pKnown(lang, w)
  return sum / list.length
}
const interp = (pts, x) => {
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i][0]) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
    }
  }
  return pts.at(-1)[1]
}
const TOEIC_CURVE = [[0, 10], [0.2, 250], [0.35, 400], [0.5, 550], [0.65, 700], [0.78, 820], [0.88, 900], [0.95, 960], [1, 990]]
const IELTS_CURVE = [[0, 3], [0.2, 4], [0.35, 5], [0.5, 5.5], [0.62, 6], [0.72, 6.5], [0.82, 7], [0.9, 7.5], [0.95, 8], [1, 8.5]]
function predictScores() {
  const ct = coverage("en", "TOEIC")
  const ci = coverage("en", "IELTS")
  return {
    toeic: Math.round(interp(TOEIC_CURVE, ct) / 5) * 5,
    ielts: Math.round(interp(IELTS_CURVE, ci) * 2) / 2,
    ct,
    ci,
  }
}

// ───────── 學習紀錄（日曆、連續天數）─────────
function dayEntry(dayString) {
  const y = yearOf(dayString)
  S.stats[y] = S.stats[y] || { d: {} }
  const d = (S.stats[y].d[dayString] = S.stats[y].d[dayString] || {})
  return (d[DEVICE] = d[DEVICE] || { n: 0, r: 0, q: 0, c: 0, L: 0, g: {} })
}
// k = -1 用來撤銷（「認識」按錯後復原）
function logAnswer(lang, kind, correct, learnedNow, k = 1) {
  const ds = dayStr(today())
  const e = dayEntry(ds)
  e.q += k
  if (correct) e.c += k
  if (kind === "new") e.n += k
  else e.r += k
  if (learnedNow) e.L += k
  const g = (e.g[lang] = e.g[lang] || { n: 0, r: 0, q: 0 })
  g.q += k
  if (kind === "new") g.n += k
  else g.r += k
  saveStats(yearOf(ds))
}
// 每個字在一輪裡只記一次（n、r 記的是題數，一個字有兩題）：wn 新單字數、wr 複習單字數
function logWord(lang, kind, k = 1) {
  const ds = dayStr(today())
  const e = dayEntry(ds)
  const key = kind === "new" ? "wn" : "wr"
  e[key] = (e[key] || 0) + k
  const g = (e.g[lang] = e.g[lang] || { n: 0, r: 0, q: 0 })
  g[key] = (g[key] || 0) + k
  saveStats(yearOf(ds))
}
function daySummary(ds) {
  const devs = S.stats[yearOf(ds)]?.d?.[ds]
  const sum = { n: 0, r: 0, q: 0, c: 0, L: 0, g: {} }
  if (!devs) return sum
  for (const v of Object.values(devs)) {
    for (const k of ["n", "r", "q", "c", "L"]) sum[k] += v[k] || 0
    // wn／wr 是新版才有的「單字數」；舊紀錄沒有，畫面會退回顯示題數
    for (const k of ["wn", "wr"]) if (v[k] != null) sum[k] = (sum[k] || 0) + v[k]
    for (const [l, g] of Object.entries(v.g || {})) {
      const s = (sum.g[l] = sum.g[l] || { n: 0, r: 0, q: 0 })
      s.n += g.n || 0
      s.r += g.r || 0
      s.q += g.q || 0
      for (const k of ["wn", "wr"]) if (g[k] != null) s[k] = (s[k] || 0) + g[k]
    }
  }
  return sum
}
function streak() {
  let n = 0
  let d = today()
  if (!daySummary(dayStr(d)).q) d--
  while (daySummary(dayStr(d)).q) (n++, d--)
  return n
}

// ───────── 收藏資料夾 ─────────
function ensureDefaultFolder() {
  if (!S.favs.f) S.favs.f = {}
  if (!S.favs.i) S.favs.i = {}
  if (!S.favs.f.main) S.favs.f.main = { n: "我的收藏", o: 0, t: 1 }
}
const folders = () =>
  Object.entries(S.favs.f)
    .filter(([, f]) => !f.x)
    .sort((a, b) => (a[1].o || 0) - (b[1].o || 0) || (a[1].t || 0) - (b[1].t || 0))
    .map(([id, f]) => ({ id, ...f }))
const favItems = (fid) =>
  Object.entries(S.favs.i)
    .filter(([, it]) => !it.x && (!fid || it.f === fid) && !S.favs.f[it.f]?.x)
    .sort((a, b) => (b[1].t || 0) - (a[1].t || 0))
    .map(([key, it]) => ({ key, ...it }))
const wordFavKey = (lang, id, fid) => `w|${lang}|${id}|${fid}`
const sentFavKey = (lang, s, fid) => `s|${lang}|${hash(s).toString(36)}|${fid}`
const isWordFav = (lang, id) => favItems().some((it) => it.k === "w" && it.l === lang && it.id === id)
const isSentFav = (lang, s) => favItems().some((it) => it.k === "s" && it.l === lang && it.s === s)
function addFav(item, fid) {
  const key = item.k === "w" ? wordFavKey(item.l, item.id, fid) : sentFavKey(item.l, item.s, fid)
  S.favs.i[key] = { ...item, f: fid, t: Date.now() }
  saveFavs()
}
function removeFavKey(key) {
  if (S.favs.i[key]) S.favs.i[key] = { ...S.favs.i[key], x: 1, t: Date.now() }
  saveFavs()
}
// 收藏但還沒學過的字：下一次學習優先出題
function favQueue(lang) {
  const seen = new Set()
  return favItems()
    .filter((it) => it.k === "w" && it.l === lang && !rec(it.id, lang))
    .filter((it) => !seen.has(it.id) && seen.add(it.id))
    .map((it) => wordById(it.id, lang))
    .filter(Boolean)
}

// ───────── 音效、背景音樂、震動 ─────────
const AUDIO = { ctx: null, buf: {}, gain: null, bgmEl: null, bgmGain: null, bgmSrc: null, unlocked: false }
const SFX_FILES = { correct: "audio/correct.mp3", wrong: "audio/wrong.mp3", finish: "audio/finish.mp3", click: "audio/click.mp3" }
const BGM_FILES = { rain: "audio/bgm-rain.mp3", crackle: "audio/bgm-crackle.mp3" }
function audioInit() {
  if (AUDIO.ctx) return
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return
  AUDIO.ctx = new AC()
  AUDIO.gain = AUDIO.ctx.createGain()
  AUDIO.gain.connect(AUDIO.ctx.destination)
  for (const [k, url] of Object.entries(SFX_FILES)) {
    fetch(url)
      .then((r) => r.arrayBuffer())
      .then((ab) => new Promise((res, rej) => AUDIO.ctx.decodeAudioData(ab, res, rej)))
      .then((b) => (AUDIO.buf[k] = b))
      .catch(() => {})
  }
}
function audioUnlock() {
  audioInit()
  if (AUDIO.ctx && AUDIO.ctx.state !== "running") AUDIO.ctx.resume().catch(() => {})
  AUDIO.unlocked = true
}
function sfx(name, vol = 1) {
  if (S.muted || !S.settings.sfx || !AUDIO.ctx || !AUDIO.buf[name]) return
  if (AUDIO.ctx.state !== "running") AUDIO.ctx.resume().catch(() => {})
  const src = AUDIO.ctx.createBufferSource()
  src.buffer = AUDIO.buf[name]
  const g = AUDIO.ctx.createGain()
  g.gain.value = S.settings.sfxVol * vol
  src.connect(g)
  g.connect(AUDIO.ctx.destination)
  src.start()
}
// 背景音樂走 Web Audio 的音量節點：iPhone 的 <audio> 不能用程式調音量
function bgmApply() {
  const want = S.settings.bgm
  if (S.muted || !AUDIO.unlocked || want === "off" || !BGM_FILES[want]) {
    if (AUDIO.bgmEl) AUDIO.bgmEl.pause()
    return
  }
  audioInit()
  if (!AUDIO.bgmEl) {
    AUDIO.bgmEl = new Audio()
    AUDIO.bgmEl.loop = true
    AUDIO.bgmEl.preload = "auto"
    AUDIO.bgmEl.crossOrigin = "anonymous"
    try {
      AUDIO.bgmSrc = AUDIO.ctx.createMediaElementSource(AUDIO.bgmEl)
      AUDIO.bgmGain = AUDIO.ctx.createGain()
      AUDIO.bgmSrc.connect(AUDIO.bgmGain)
      AUDIO.bgmGain.connect(AUDIO.ctx.destination)
    } catch {}
  }
  const el = AUDIO.bgmEl
  const url = BGM_FILES[want]
  if (!el.src.endsWith(url)) el.src = url
  if (AUDIO.bgmGain) AUDIO.bgmGain.gain.value = S.settings.bgmVol
  else el.volume = S.settings.bgmVol
  el.play().catch(() => {})
}
// 震動：Android 用 Vibration API；iPhone（iOS 18 以上）用系統開關元件的觸覺回饋
function haptic() {
  if (!S.settings.haptic) return
  try {
    if (navigator.vibrate && navigator.vibrate(35)) return
  } catch {}
  const lab = $("#haptic-switch")
  if (lab) lab.click()
}

// ───────── 語音 ─────────
const SPEECH = { voices: [] }
function loadVoices() {
  try {
    SPEECH.voices = speechSynthesis.getVoices() || []
  } catch {}
}
if ("speechSynthesis" in window) {
  loadVoices()
  speechSynthesis.addEventListener?.("voiceschanged", loadVoices)
}
function pickVoice(tag) {
  // iPhone 常常不觸發 voiceschanged，每次發音前重新取一次語音清單
  if (!SPEECH.voices.length) loadVoices()
  const v = SPEECH.voices
  const norm = (l) => (l || "").replace("_", "-").toLowerCase()
  const exact = v.filter((x) => norm(x.lang) === tag.toLowerCase())
  const pref = exact.find((x) => /premium|enhanced|natural|google|samantha|daniel|serena|anna|monica|kyoko|o-ren|helena/i.test(x.name))
  return pref || exact[0] || v.find((x) => norm(x.lang).startsWith(tag.slice(0, 2).toLowerCase())) || null
}
// 裝置上找不到這個語言的語音時提醒一次（否則系統會用預設的中文語音唸）
const VOICE_WARNED = {}
function warnNoVoice(tag) {
  const base = tag.slice(0, 2)
  if (VOICE_WARNED[base] || !SPEECH.voices.length || base === "zh") return
  VOICE_WARNED[base] = true
  const name = { ja: "日文", de: "德文", es: "西班牙文", en: "英文" }[base] || tag
  toast(`這台裝置沒有${name}語音，可能會用中文唸。iPhone 請到「設定 › 輔助使用 › 朗讀內容 › 聲音」下載${name}語音`, 7000)
}
function speak(text, tag, onend, rate) {
  if (!("speechSynthesis" in window) || !text) return false
  try {
    speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text)
    u.lang = tag
    const v = pickVoice(tag)
    if (v) u.voice = v
    else warnNoVoice(tag)
    u.rate = rate || S.settings.rate
    if (onend) u.onend = u.onerror = onend
    speechSynthesis.speak(u)
    return true
  } catch {
    return false
  }
}
const ttsTags = (lang) => langInfo(lang).tts || [[lang, ""]]
const preferredTag = (lang) => S.settings.accent?.[lang] || ttsTags(lang)[0][0]
// 日文的單字以讀音（假名）發聲：漢字可能被唸錯音，或被當成中文唸
const speakText = (w, lang) => (isJaLang(lang) && w.rd ? w.rd : lang === "de" ? w.w.split("/")[0].trim() : w.w)

// ───────── 真人錄音（自架版）─────────
// 單字發音優先播 Wikimedia Commons／Lingua Libre 志願者的真人錄音（data/voice_<lang>.json 由 tools/build_voices.py 產生），
// 沒有錄音、離線或載入失敗時退回機器語音。claude.ai 的頁面不能連外站，所以在那裡一律用機器語音。
const IN_CLAUDE = !!window.claude?.use
const VOICE = { maps: {}, ready: {}, el: null, primed: false, timer: 0 }
function voiceMap(lang) {
  if (IN_CLAUDE) return Promise.resolve({})
  if (!VOICE.maps[lang])
    VOICE.maps[lang] = fetch(`data/voice_${lang}.json`)
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then((m) => (VOICE.ready[lang] = m))
  return VOICE.maps[lang]
}
// 依口音挑錄音：英音按鈕先找 uk、美音先找 us；其他語言只有一種（x）
function voicePath(entry, tag) {
  if (!entry) return null
  if (tag === "en-GB") return entry.uk || entry.us || entry.x || null
  return entry.us || entry.x || entry.uk || null
}
const voiceUrl = (path) => {
  const [a, b, ...rest] = path.split("/")
  const name = encodeURIComponent(rest.join("/"))
  return `https://upload.wikimedia.org/wikipedia/commons/transcoded/${a}/${b}/${name}/${name}.mp3`
}
const voiceFilePage = (path) => "https://commons.wikimedia.org/wiki/File:" + encodeURIComponent(path.split("/").slice(2).join("/"))
function voiceEl() {
  if (!VOICE.el) {
    VOICE.el = new Audio()
    VOICE.el.preload = "auto"
  }
  return VOICE.el
}
// iPhone 只允許「點過畫面時播過的」播放器之後自動出聲：第一次點擊時靜音播一下解鎖
function voicePrime() {
  if (VOICE.primed || IN_CLAUDE) return
  VOICE.primed = true
  const el = voiceEl()
  el.muted = true
  el.src = SFX_FILES.click
  el.play().then(() => (el.pause(), (el.muted = false))).catch(() => (el.muted = false))
}
// 播放單字：有真人錄音就播錄音，否則（或失敗時）用機器語音。回傳 true 表示有開始播放
async function speakWord(w, lang, tag, onend, rate) {
  const fallback = () => speak(speakText(w, lang), tag, onend, rate)
  const path = voicePath((await voiceMap(lang))[w.id], tag)
  if (!path) return fallback()
  try {
    speechSynthesis?.cancel()
  } catch {}
  const el = voiceEl()
  clearTimeout(VOICE.timer)
  el.pause()
  let done = false
  const finish = (useTts) => {
    if (done) return
    done = true
    clearTimeout(VOICE.timer)
    el.onended = el.onerror = el.onplaying = null
    if (useTts) fallback()
    else onend?.()
  }
  el.onended = () => finish(false)
  el.onerror = () => finish(true)
  el.onplaying = () => clearTimeout(VOICE.timer)
  el.muted = false
  el.src = voiceUrl(path)
  el.playbackRate = rate && rate < S.settings.rate ? 0.75 : 1
  // 網路太慢（3 秒還沒開始）就改用機器語音，不讓人乾等
  VOICE.timer = setTimeout(() => (el.pause(), finish(true)), 3000)
  el.play().catch(() => finish(true))
  return true
}

// ───────── 呼叫 Claude（AI 補齊、造句、查字）─────────
// 只有在 claude.ai 上才有 AI；自架（GitHub Pages）時所有 AI 按鈕都隱藏
const HAS_AI = !!window.claude?.use
const AI = { fn: undefined }
async function aiFn() {
  if (AI.fn !== undefined) return AI.fn
  try {
    AI.fn = window.claude?.use ? await claude.use("sample") : null
  } catch {
    AI.fn = null
  }
  return AI.fn
}
const AI_ERR = {
  not_granted: "你沒有允許這個頁面使用 Claude，所以無法自動產生。",
  sampling_disabled: "這個帳號目前無法使用 Claude。",
  rate_limited: "呼叫太頻繁或已達使用上限，請稍後再試。",
  invalid_json: "Claude 回傳的格式不正確，請再試一次。",
  refused: "Claude 無法處理這個內容，請換個字試試。",
}
const aiErrMsg = (e) => AI_ERR[e?.code] || "連線中斷，請再試一次。"
function langPromptName(lang) {
  const l = langInfo(lang)
  return `${l.native || l.name} (${l.name})`
}
const EX_SPEC = (lang) =>
  NO_SPACE.test(lang)
    ? `"ex": [{"s": "natural example sentence", "zh": "繁體中文翻譯", "tk": ["sentence","split","into","words","and","punctuation"] (joining tk with no separator must reproduce s exactly), "gl": {"each content token from tk": "dictionary-form｜short 繁體中文 gloss"}}]`
    : `"ex": [{"s": "natural example sentence", "zh": "繁體中文翻譯", "gl": {"each word in s exactly as written": "dictionary-form｜short 繁體中文 gloss"}}]`
// AI 回傳的 gl 轉成例句的對照表：原形在字庫裡就連結，否則只顯示中文
function exFromAI(raw, lang) {
  const out = []
  for (const e of raw || []) {
    if (!e?.s) continue
    const ex = { s: String(e.s), zh: String(e.zh || ""), m: {} }
    if (Array.isArray(e.tk) && e.tk.join("") === ex.s) ex.tk = e.tk.map(String)
    for (const [tok, v] of Object.entries(e.gl || {})) {
      const [lemma, zh] = String(v).split(/[｜|]/)
      const b = bank(lang)
      const w = lemma && (b?.byKey.get(lemma.trim()) || (lang !== "de" && b?.byLower.get(lemma.trim().toLowerCase())))
      ex.m[tok] = w ? "@" + keysOf(w, lang)[0] : (lemma && lemma.trim() !== tok ? lemma.trim() + "：" : "") + (zh || lemma || "").trim()
    }
    out.push(ex)
  }
  return out
}
async function aiWordEntry(lang, word, hintZh) {
  const fn = await aiFn()
  if (!fn) throw { code: "not_granted" }
  const isEn = lang === "en"
  const prompt = `You are building a vocabulary card for a Taiwanese learner (Traditional Chinese, Taiwan usage) studying ${langPromptName(lang)}.
Word the learner typed: "${word}"${hintZh ? `\nMeaning they want: "${hintZh}"` : ""}
If the typed word is misspelled or inflected, use the correct dictionary form.
Reply with only one JSON object:
{"w": "dictionary form${lang === "de" ? ' (nouns with article, e.g. "die Frau")' : ""}",
 "k": ["lookup key(s): dictionary form without article"],
 ${lang === "ja" ? '"rd": "reading in hiragana",' : ""}
 "p": ["part of speech tags such as n. v. adj. adv. phr."],
 "zh": "繁體中文 meanings grouped by part of speech, e.g. \\"v. 抵達；到達\\"",
 ${isEn ? '"uk": "British IPA without slashes", "us": "American IPA without slashes",' : ""}
 ${EX_SPEC(lang)} with exactly 2 examples${isEn ? " suited to TOEIC/IELTS contexts" : " at A2–B1 level"}}`
  const r = await fn.json(prompt, { modelTier: "default" })
  if (!r?.w || !r?.zh) throw { code: "invalid_json" }
  return {
    w: String(r.w).trim(),
    k: (Array.isArray(r.k) && r.k.length ? r.k : [String(r.w).replace(/^(der|die|das)\s+/i, "")]).map((x) => String(x).trim()),
    rd: r.rd ? String(r.rd) : undefined,
    p: Array.isArray(r.p) ? r.p.map(String) : [],
    zh: String(r.zh),
    uk: r.uk ? String(r.uk) : undefined,
    us: r.us ? String(r.us) : undefined,
    ex: exFromAI(r.ex, lang),
  }
}
async function aiExamples(lang, w, n = 2) {
  const fn = await aiFn()
  if (!fn) throw { code: "not_granted" }
  const have = examplesOf(w, lang).map((e) => e.s).join(" / ")
  const prompt = `Write ${n} new natural example sentences in ${langPromptName(lang)} using the word "${w.w}" (meaning: ${w.zh}) for a Taiwanese learner.
${have ? `Avoid repeating these: ${have}\n` : ""}${lang === "en" ? "Prefer TOEIC/IELTS-style contexts (work, study, travel, society).\n" : ""}Reply with only JSON: {${EX_SPEC(lang)}}`
  const r = await fn.json(prompt, { modelTier: "default", cache: false })
  return exFromAI(r?.ex, lang)
}
async function aiGloss(lang, tok, sentence) {
  const fn = await aiFn()
  if (!fn) throw { code: "not_granted" }
  const r = await fn.json(
    `In this ${langPromptName(lang)} sentence: "${sentence}"\nWhat does "${tok}" mean here? Reply with only JSON: {"lemma": "dictionary form", "zh": "short 繁體中文 gloss, at most 12 characters"}`,
    { modelTier: "quick", cache: { gcTime: 86400000 } }
  )
  const gloss = (r?.lemma && r.lemma !== tok ? r.lemma + "：" : "") + (r?.zh || "")
  if (gloss) {
    S.gloss[lang] = S.gloss[lang] || {}
    S.gloss[lang][tok] = gloss
    saveGloss(lang)
  }
  return gloss
}
async function aiExpand(lang, n = 15, onProgress, level) {
  const fn = await aiFn()
  if (!fn) throw { code: "not_granted" }
  const have = (bank(lang)?.words || []).map((w) => w.w).slice(-400).join(", ")
  const lvSpec = isJaLang(lang) ? "JLPT level N5–N1" : "CEFR level A1–C2"
  const prompt = `Suggest ${n} high-frequency ${langPromptName(lang)} words that a Taiwanese learner should learn next${level ? `, mostly at ${level} level` : ""}${have ? `, NOT in this list: ${have}` : " (start from the most essential everyday words)"}.
Reply with only a JSON array of objects, each:
{"w": "dictionary form${lang === "de" ? " (nouns with article)" : ""}", "k": ["key without article"], ${lang === "ja" ? '"rd": "hiragana reading", ' : ""}"p": ["n."], "zh": "繁體中文 meanings", "lv": "${lvSpec}", ${EX_SPEC(lang)} with 1 example}`
  const arr = await fn.json(prompt, { modelTier: "default", cache: false, onText: onProgress })
  if (!Array.isArray(arr)) throw { code: "invalid_json" }
  return arr
    .filter((r) => r?.w && r?.zh)
    .map((r) => ({
      w: String(r.w).trim(),
      k: (Array.isArray(r.k) && r.k.length ? r.k : [String(r.w)]).map(String),
      rd: r.rd ? String(r.rd) : undefined,
      p: Array.isArray(r.p) ? r.p.map(String) : [],
      zh: String(r.zh),
      lv: LEVEL_ORDER.includes(String(r.lv).toUpperCase()) ? String(r.lv).toUpperCase() : undefined,
      ex: exFromAI(r.ex, lang),
    }))
}
const isJaLang = (lang) => /^ja/.test(lang)

// ───────── 測驗選項：只有一個能填進句子 ─────────
// 詞性分類：保底規則下，干擾選項的詞性必須和答案完全不重疊
const POS_CLASS = {
  "n.": "noun", "pron.": "noun", "代": "noun", "名": "noun", "形動": "noun",
  "v.": "verb", "aux.": "verb", "動": "verb",
  "adj.": "adj", "形": "adj",
  "adv.": "adv", "副": "adv",
  "num.": "num", "prep.": "func", "conj.": "func", "art.": "func", "int.": "int", "phr.": "phr",
}
function classesOf(w) {
  const out = new Set()
  for (const p of w.p || []) {
    for (const x of String(p).split(/[\/&,\s]+/)) {
      if (!x) continue
      out.add(POS_CLASS[x] || POS_CLASS[x + "."] || "other:" + x)
    }
  }
  return out
}
// 各種詞性的空格，放哪些詞性一定不通（依序挑選）
const DISTRACT_PREF = {
  default: { noun: ["verb", "adv", "adj"], verb: ["adj", "adv"], adj: ["verb", "adv"], adv: ["verb", "noun"], num: ["verb", "adv"], func: ["noun", "verb", "adj"], int: ["noun", "verb"], phr: ["noun", "adj"] },
  ja: { noun: ["verb", "adv"], verb: ["adv", "noun"], adj: ["verb", "adv"], adv: ["noun"], num: ["verb", "adv"], func: ["noun", "verb"], int: ["noun", "verb"], phr: ["noun", "adj"] },
}
const optLabel = (c, lang) => (lang === "de" ? keysOf(c, lang)[0] : c.w)
// 德文名詞：從空格前的冠詞判斷必須的詞性（陰陽中），改挑「性別不合」的名詞當干擾選項
// 這樣四個選項都是大寫名詞，看不出答案，但只有答案的冠詞變化正確
const DE_DET = { der: "mf", die: "f", das: "n", den: "m", dem: "mn", des: "mn", ein: "mn", eine: "f", einen: "m", einem: "mn", einer: "f", eines: "mn", dieser: "mf", diese: "f", dieses: "n", diesen: "m", diesem: "mn" }
const DE_END = { "": "mn", e: "f", en: "m", em: "mn", er: "f", es: "mn" }
function deDetGenders(tok) {
  const t = tok.toLowerCase()
  if (DE_DET[t]) return DE_DET[t]
  const m = t.match(/^(mein|dein|sein|ihr|unser|eur|euer|kein)(e|en|em|er|es)?$/)
  return m ? DE_END[m[2] || ""] : null
}
function germanNounDistractors(w, cz, n = 3) {
  if (!cz || !w.g || cz.idx.length !== 1) return null
  const surface = cz.toks[cz.idx[0]].text
  if (!keysOf(w, "de").includes(surface)) return null // 複數或變格形：冠詞看不出性別
  let allowed = null
  let seen = 0
  for (let k = cz.idx[0] - 1; k >= 0 && seen < 3; k--) {
    if (!cz.toks[k].word) continue
    seen++
    allowed = deDetGenders(cz.toks[k].text)
    if (allowed) break
  }
  const gOf = { der: "m", die: "f", das: "n" }
  if (!allowed || !allowed.includes(gOf[w.g])) return null
  const b = bank("de")
  const myIdx = b.words.indexOf(w)
  const pool = []
  b.words.forEach((c, i) => {
    if (c === w || !c.g || allowed.includes(gOf[c.g]) || !classesOf(c).has("noun")) return
    pool.push([c, i])
  })
  pool.sort((a, c) => Math.abs(a[1] - myIdx) - Math.abs(c[1] - myIdx))
  const used = new Set([shortZh(w.zh)])
  const picks = []
  for (const [c] of shuffle(pool.slice(0, 80))) {
    if (used.has(shortZh(c.zh))) continue
    used.add(shortZh(c.zh))
    picks.push({ w: c, label: keysOf(c, "de")[0] })
    if (picks.length === n) return picks
  }
  return null
}
function fallbackDistractors(w, lang, n = 3, cz = null) {
  if (lang === "de" && classesOf(w).has("noun")) {
    const g = germanNounDistractors(w, cz, n)
    if (g) return g
  }
  const b = bank(lang)
  const mine = classesOf(w)
  const prefs = isJaLang(lang) ? DISTRACT_PREF.ja : DISTRACT_PREF.default
  const order = []
  for (const c of mine) for (const t of prefs[c] || ["noun", "verb", "adj", "adv"]) if (!order.includes(t)) order.push(t)
  if (!order.length) order.push("noun", "verb", "adj", "adv")
  const myIdx = b.words.indexOf(w)
  const used = new Set([fold(w.w), shortZh(w.zh)])
  const picks = []
  for (const cls of order) {
    const pool = []
    b.words.forEach((c, i) => {
      const cc = classesOf(c)
      if (!cc.has(cls)) return
      for (const x of cc) if (mine.has(x) || x.startsWith("other:")) return
      pool.push([c, i])
    })
    pool.sort((a, c) => Math.abs(a[1] - myIdx) - Math.abs(c[1] - myIdx))
    for (const [c] of shuffle(pool.slice(0, 60))) {
      if (picks.length >= n) break
      if (used.has(fold(c.w)) || used.has(shortZh(c.zh))) continue
      used.add(fold(c.w))
      used.add(shortZh(c.zh))
      picks.push({ w: c, label: optLabel(c, lang) })
    }
    if (picks.length >= n) break
  }
  return picks
}

// 請 Claude 從同詞性的候選字中挑出「絕對填不進去」的干擾選項，並變化成與空格相同的形態；結果存雲端，下次直接用
const DX = {} // DX[lang][key] = [{ id, form }]
const dxKey = (w, ex) => w.id + "|" + hash(ex.s).toString(36)
function dxShard(lang, k) {
  const m = {}
  for (const [key, v] of Object.entries(DX[lang] || {})) if (hash(key) % SHARDS === k) m[key] = v
  return { m }
}
function saveDx(lang, key) {
  const k = hash(key) % SHARDS
  Store.save(`dx_${lang}_${k}`, () => dxShard(lang, k), (a, b) => ({ m: { ...(b.m || {}), ...(a.m || {}) } }), 2500)
}
function loadDxLocal(lang) {
  DX[lang] = DX[lang] || {}
  for (let k = 0; k < SHARDS; k++) Object.assign(DX[lang], local.get(`doc:dx_${lang}_${k}`)?.m || {})
}
async function pullDx(lang) {
  loadDxLocal(lang)
  if (!Store.db) return
  const shards = await Promise.all(Array.from({ length: SHARDS }, (_, k) => Store.get(`dx_${lang}_${k}`)))
  for (const sh of shards) if (sh?.m) Object.assign(DX[lang], sh.m)
}
function sameClassCandidates(w, lang, n = 12) {
  const b = bank(lang)
  const mine = classesOf(w)
  const myIdx = b.words.indexOf(w)
  const pool = []
  b.words.forEach((c, i) => {
    if (c === w || fold(c.w) === fold(w.w)) return
    for (const x of classesOf(c)) if (mine.has(x)) return pool.push([c, i])
  })
  pool.sort((a, c) => Math.abs(a[1] - myIdx) - Math.abs(c[1] - myIdx))
  return shuffle(pool.slice(0, 80)).slice(0, n).map(([c]) => c)
}
async function aiDistractors(lang, items) {
  // items: [{ key, blanked, answer, w, cands:[word] }]
  const fn = await aiFn()
  if (!fn) throw { code: "not_granted" }
  const data = items.map((it) => ({
    key: it.key,
    sentence: it.blanked,
    answer_in_blank: it.answer,
    answer_dictionary_form: it.w.w,
    answer_meaning: it.w.zh,
    candidates: it.cands.map((c) => ({ id: c.id, word: c.w, meaning: shortZh(c.zh) })),
  }))
  const prompt = `You are writing fill-in-the-blank vocabulary questions in ${langPromptName(lang)} for a Taiwanese learner.
For each item, the sentence has one blank "___" and the correct answer is given.
Pick exactly 3 distractors from that item's candidates. Rules, in priority order:
1. Each distractor must be impossible in the blank: put it in, re-read the whole sentence, and reject it if a native speaker could accept the sentence (grammatically AND in meaning). Only the answer may fit.
2. No synonyms or near-synonyms of the answer, and nothing that fits loosely, figuratively or in some special context.
3. Write each distractor in exactly the same grammatical form as the answer in the blank (same tense, person, number, case, gender ending, conjugation${isJaLang(lang) ? ", same 活用形" : ""}), spelled correctly, so the word form itself gives no hint.
4. Prefer candidates of the same part of speech, so the question cannot be solved by grammar alone.
Reply with only JSON: {"items":[{"key":"...","d":[{"id":"candidate id","form":"inflected form"},{"id":"...","form":"..."},{"id":"...","form":"..."}]}]}

${JSON.stringify(data)}`
  const r = await fn.json(prompt, { modelTier: "default", cache: false })
  const out = {}
  for (const row of r?.items || []) {
    const it = items.find((x) => x.key === row?.key)
    if (!it) continue
    const ok = []
    const seen = new Set([fold(it.answer)])
    for (const d of row.d || []) {
      const c = it.cands.find((x) => x.id === d?.id)
      const form = String(d?.form || "").trim()
      if (!c || !form || form.length > 40 || seen.has(fold(form))) continue
      seen.add(fold(form))
      ok.push({ id: c.id, form })
    }
    if (ok.length === 3) {
      out[it.key] = ok
      DX[lang] = DX[lang] || {}
      DX[lang][it.key] = ok
      saveDx(lang, it.key)
    }
  }
  return out
}

async function saveCustomWord(lang, entry) {
  const id = "c_" + lang + "_" + rid()
  const w = { ...entry, id, t: entry.t || ["自訂"], r: 99999, at: Date.now() }
  for (const k of Object.keys(w)) if (w[k] === undefined) delete w[k]
  S.custom[lang] = [...(S.custom[lang] || []), w]
  local.set("custom:" + lang, S.custom[lang])
  indexBank(lang)
  await Store.setIn("custom/" + lang, id, w)
  return bank(lang).byId.get(id)
}
async function deleteCustomWord(lang, id) {
  S.custom[lang] = (S.custom[lang] || []).filter((w) => w.id !== id)
  local.set("custom:" + lang, S.custom[lang])
  indexBank(lang)
  await Store.delIn("custom/" + lang, id)
}
async function addGenExamples(lang, w, exs) {
  S.gen[lang] = S.gen[lang] || {}
  S.gen[lang][w.id] = [...(S.gen[lang][w.id] || []), ...exs].slice(-6)
  local.set("gen:" + lang, S.gen[lang])
  await Store.setIn("gen/" + lang, w.id, { ex: S.gen[lang][w.id] })
}
