// からだのふしぎ研究所 — アプリ本体
// 記録はこの端末の localStorage だけに保存し、外部には送らない。

// ───────────── 保存 ─────────────
const STORE_KEY = 'karada_lab_v1';
const GYM_PARTS = [  // 種目名に含まれる言葉 → 使う部位
  [/アダクション|内転/, ['thigh']], [/アブダクション|外転/, ['hip']],
  [/レッグプレス|スクワット/, ['thigh', 'hip']], [/レッグカール/, ['thigh']], [/レッグエクステンション/, ['thigh']],
  [/ラット|プルダウン|ロー|ローイング|懸垂/, ['back', 'scapula', 'arm']],
  [/チェスト|ベンチ|腕立て/, ['chest', 'arm', 'shoulder']], [/ショルダー|肩/, ['shoulder']],
  [/カーフ/, ['calf']], [/クランチ|腹筋|プランク/, ['belly']], [/ヒップ|グルート/, ['hip']],
];
const DEFAULT_GYM = [
  {name: 'アダクション',   weight: 45, reps: 15, sets: 4},
  {name: 'アブダクション', weight: 45, reps: 15, sets: 4},
  {name: 'レッグプレス',   weight: 40, reps: 15, sets: 4},
  {name: 'ラットマシン',   weight: 10, reps: 20, sets: 2},
  {name: 'ローロー',       weight: 10, reps: 20, sets: 3},
];
function freshState() {
  return {
    v: 1,
    logs: [],            // ちょこトレ・ちょこケア {id,date,ts,menuId,kind,name,reps,secs,perSide,parts}
    gym: [{id: uid(), date: '2026-11-21', note: '初期データ',
           exercises: DEFAULT_GYM.map(e => ({...e, done: Array(e.sets).fill(true), ease: '', pain: 'なし', stopped: false}))}],
    gymTemplate: DEFAULT_GYM.map(e => ({...e})),
    seitai: [],          // {id,date,note}
    body: [],            // {id,date,weight,muscle,fat,shoulderPain,backStiff,shoulderMove,sleep,tension,glucose,memo}
    cardsSeen: {},       // cardId -> 初めて読んだ日
    favorites: [],
    customMenus: [],
    overrides: {},       // menuId -> {reps, secs}
    condition: {},       // date -> 'normal' | 'tired' | 'pain'
    schedule: {seitaiDow: 3, gymDow: 6},
    notify: {id: '', enabled: false, days: 2},
  };
}
let S;
function load() {
  try { S = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { S = null; }
  if (!S || S.v !== 1) S = freshState();
  const f = freshState();
  for (const k in f) if (S[k] === undefined) S[k] = f[k];
}
function persist() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); }
  catch (e) { toast('保存できませんでした（端末の空き容量を確認してください）'); }
}

// ───────────── 小道具 ─────────────
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function today() { return ymd(new Date()); }
let curDate = null;   // ホームで選んでいる「記録する日」
function recDate() { if (!curDate || curDate > today()) curDate = today(); return curDate; }
function parseYmd(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function addDays(s, n) { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
function fmtDate(s) { const d = parseYmd(s); return `${d.getMonth() + 1}月${d.getDate()}日(${'日月火水木金土'[d.getDay()]})`; }
function fmtSecs(t) { t = Math.round(t); if (t < 60) return t + '秒'; const m = Math.floor(t / 60), s = t % 60; return s ? `${m}分${s}秒` : `${m}分`; }
function img(name) { return `img/${name}.webp`; }
function charImg(charId, pose) { const c = CHARS[charId] || CHARS.muscle; return img(c.poses[pose] || c.poses.normal); }
let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast'); el.textContent = msg; el.style.display = 'block';
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.style.display = 'none'; }, 2600);
}
// 週は月曜はじまり
function weekStart(s) { const d = parseYmd(s); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow); return ymd(d); }
function periodRange(p) {
  const t = today();
  if (p === 'today') return [t, t];
  if (p === 'week') return [weekStart(t), t];
  if (p === 'month') return [t.slice(0, 8) + '01', t];
  return ['0000-00-00', '9999-99-99'];
}
const PERIODS = [['today', '今日'], ['week', '今週'], ['month', '今月'], ['all', '累計']];
function inRange(date, [a, b]) { return date >= a && date <= b; }

// ───────────── メニュー ─────────────
function allMenus() { return [...TRAIN_MENUS, ...CARE_MENUS, ...S.customMenus]; }
function menuById(id) { return allMenus().find(m => m.id === id); }
function amount(m) { const o = S.overrides[m.id] || {}; return {reps: o.reps ?? m.reps, secs: o.secs ?? m.secs}; }
function menuChar(m) { return m.char || (m.kind === 'care' ? 'scapula' : 'muscle'); }
function menuPose(m) { return m.kind === 'train' ? 'train' : (m.char === 'nerve' ? 'rest' : 'train'); }
function logSecs(l) { return l.secs || 0; }
function gymParts(name) { const hit = GYM_PARTS.find(([re]) => re.test(name)); return hit ? hit[1] : []; }

// 直近に強い負荷をかけた部位（ちょこトレの筋トレ系は1日、ジムは2日）
function recentlyLoadedParts() {
  const t = today(), set = new Set();
  S.logs.filter(l => l.kind === 'train' && l.date >= addDays(t, -1) && (menuById(l.menuId)?.intensity === 'strength'))
    .forEach(l => l.parts.forEach(p => set.add(p)));
  S.gym.filter(g => g.date >= addDays(t, -2))
    .forEach(g => g.exercises.filter(e => !e.stopped && e.done.some(Boolean)).forEach(e => gymParts(e.name).forEach(p => set.add(p))));
  return set;
}

// 提案（指示書 16 章）
function pickMenu(kind, opts = {}) {
  const cond = S.condition[recDate()] || 'normal';
  const loaded = recentlyLoadedParts();
  const doneToday = new Set(S.logs.filter(l => l.date === recDate()).map(l => l.menuId));
  let pool = allMenus().filter(m => m.kind === kind);
  pool = pool.filter(m => !m.parts.includes('shoulder') || kind === 'care' || m.custom); // 肩に負荷をかける組み込みメニューは出さない
  if (kind === 'train' && cond !== 'normal') pool = pool.filter(m => m.intensity !== 'strength');
  if (opts.maxSecs) pool = pool.filter(m => amount(m).secs <= opts.maxSecs);
  if (opts.exclude) pool = pool.filter(m => !opts.exclude.includes(m.id));
  if (!pool.length) return null;
  const weighted = pool.map(m => {
    let w = 1;
    if (S.favorites.includes(m.id)) w *= 2.5;
    if (doneToday.has(m.id)) w *= 0.3;
    if (m.intensity === 'strength' && m.parts.some(p => loaded.has(p))) w *= 0.15;
    return [m, w];
  });
  let r = Math.random() * weighted.reduce((s, [, w]) => s + w, 0);
  for (const [m, w] of weighted) { r -= w; if (r <= 0) return m; }
  return weighted[0][0];
}

// ───────────── 画面の土台 ─────────────
let tab = 'home';
const TABS = [['home', '🏠', 'ホーム'], ['bank', '🫙', 'からだ貯金'], ['zukan', '📖', '人体図鑑'], ['lab', '🔬', '研究記録']];
function renderTabs() {
  document.getElementById('tabs').innerHTML = TABS.map(([id, i, l]) =>
    `<button class="${tab === id ? 'on' : ''}" onclick="go('${id}')"><span class="i">${i}</span>${l}</button>`).join('');
}
function go(t) { tab = t; render(); window.scrollTo(0, 0); }
function render() {
  renderTabs();
  const v = document.getElementById('view');
  v.innerHTML = ({home: viewHome, bank: viewBank, zukan: viewZukan, lab: viewLab})[tab]();
}
function openSheet(html, cls = '') {
  closeSheet();
  const root = document.getElementById('sheet-root');
  root.innerHTML = `<div class="sheet-bg" onclick="if(event.target===this)closeSheet()"><div class="sheet ${cls}">
    <div class="grip"></div><button class="close" onclick="closeSheet()" aria-label="閉じる">✕</button>${html}</div></div>`;
  document.body.style.overflow = 'hidden';
}
function closeSheet() { stopMenuTimer(); document.getElementById('sheet-root').innerHTML = ''; document.body.style.overflow = ''; }

// ───────────── ホーム ─────────────
function todaysFact() {
  const d = parseYmd(recDate()); const n = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
  return CARDS[n % CARDS.length];
}
function nextDow(dow) { const d = new Date(); const diff = (dow - d.getDay() + 7) % 7; d.setDate(d.getDate() + diff); return ymd(d); }
function viewHome() {
  const t = today(), d = recDate(), isToday = d === t, cond = S.condition[d] || '';
  const f = todaysFact(), fc = CAT_CHAR[f.cat];
  const dlogs = S.logs.filter(l => l.date === d);
  const wk = periodRange('week'); const wlogs = S.logs.filter(l => inRange(l.date, wk));
  const tr = wlogs.filter(l => l.kind === 'train'), ca = wlogs.filter(l => l.kind === 'care');
  const nextSeitai = nextDow(S.schedule.seitaiDow), nextGym = nextDow(S.schedule.gymDow);
  return `
  <div class="hero"><img src="img/header.webp" alt="からだの不思議研究所"></div>
  <div class="wrap">
    <div class="datebar">
      <button onclick="shiftDate(-1)" aria-label="前の日">‹</button>
      <div class="grow center"><div class="d">${fmtDate(d)}</div><div class="small ${isToday ? 'ink' : 't2'}" style="${isToday ? 'color:var(--c-green)' : ''}">${isToday ? '今日の記録' : 'この日に記録します'}</div></div>
      <button onclick="shiftDate(1)" aria-label="次の日" ${isToday ? 'disabled style="opacity:.25"' : ''}>›</button>
    </div>
    ${!isToday ? `<div class="center" style="margin:-4px 0 8px"><button class="linkbtn" onclick="curDate=today();render()">今日に戻る</button></div>` : ''}
    <div class="row wrapx small t2" style="gap:6px">${isToday ? '今日' : 'この日'}の体調（任意）
      ${[['normal', 'ふつう'], ['tired', '疲れ気味'], ['pain', '痛みあり']].map(([k, l]) =>
        `<button class="chip ${cond === k ? 'on' : ''}" onclick="setCond('${k}')">${l}</button>`).join('')}
    </div>
    ${cond === 'tired' ? `<div class="card purple tint row" style="margin-top:10px"><img src="${charImg('sleep', 'rest')}" style="width:64px" alt="">
      <div class="small">疲れている日は、休むことも体の大切な仕事です。ちょこトレは軽いものだけを出します。</div></div>` : ''}
    ${cond === 'pain' ? `<div class="card orange tint small" style="margin-top:10px">痛みがある日は、無理に動かさなくて大丈夫です。強い痛みや、いつもと違う痛みが続く時は、医療機関に相談してください。ちょこトレは軽いものだけを出します。</div>` : ''}
    <div class="bigbtns">
      <button class="bigbtn pink" onclick="startFlow('train')"><img src="${charImg('muscle', 'train')}" alt=""><b>ちょこトレ</b><span>身体を動かす、<br>筋肉を育てる。</span><em>はじめる ›</em></button>
      <button class="bigbtn green" onclick="startFlow('care')"><img src="${charImg('scapula', 'train')}" alt=""><b>ちょこケア</b><span>身体をほぐす、<br>緊張を和らげる。</span><em>はじめる ›</em></button>
    </div>
    <div class="bigbtns" style="margin-top:0">
      <button class="btn pink tint ink" onclick="openPicker('train')">≡ メニューを選ぶ</button>
      <button class="btn green tint ink" onclick="openPicker('care')">≡ メニューを選ぶ</button>
    </div>

    <div class="card">
      <div class="label">📝 ${isToday ? '今日' : fmtDate(d)}にやったこと</div>
      ${dlogs.length ? dlogs.map(l => `<div class="list-row"><span class="tag ${l.kind === 'train' ? 'pink' : 'green'} tint ink">${l.kind === 'train' ? 'トレ' : 'ケア'}</span>
        <span class="grow">${esc(l.name)}<span class="small t2">　${l.reps ? l.reps + '回' : fmtSecs(l.secs)}</span></span>
        <button class="btn sm" onclick="editLog('${l.id}')">編集</button></div>`).join('')
        : `<div class="empty">ここに${isToday ? '今日' : 'この日'}の記録がたまっていきます</div>`}
    </div>

    <div class="card fact ${CHARS[fc].color}">
      <div class="label ink">🔎 今日の人体のふしぎ</div>
      <div class="row" style="align-items:flex-start">
        <div class="grow"><div class="fact-q">${esc(f.q)}</div><div class="fact-a">${esc(f.basic)}</div></div>
        <img src="${charImg(fc, 'teach')}" style="width:84px;flex-shrink:0" alt="">
      </div>
      <button class="linkbtn" onclick="openCard('${f.id}')">もっと詳しく・図鑑に入れる ›</button>
    </div>

    <div class="card">
      <div class="row"><div class="label grow">🫙 今週のからだ貯金</div><button class="linkbtn" onclick="go('bank')">くわしく</button></div>
      <div class="statgrid">
        <div class="stat pink"><b>${tr.length}<small style="font-size:13px"> 回</small></b><span>ちょこトレ・${fmtSecs(tr.reduce((s, l) => s + logSecs(l), 0))}</span></div>
        <div class="stat green"><b>${ca.length}<small style="font-size:13px"> 回</small></b><span>ちょこケア・${fmtSecs(ca.reduce((s, l) => s + logSecs(l), 0))}</span></div>
      </div>
    </div>

    <div class="card">
      <div class="label">🗺️ 人体活動マップ（今週）</div>
      ${bodyMap('home', 'week')}
    </div>

    <div class="card">
      <div class="label">📅 次の予定</div>
      <div class="list-row"><span class="tag green tint ink">整体</span><span class="grow">${fmtDate(nextSeitai)}${nextSeitai === t ? '（今日）' : ''}</span></div>
      <div class="list-row"><span class="tag pink tint ink">ジム</span><span class="grow">${fmtDate(nextGym)}${nextGym === t ? '（今日）' : ''}</span>
        ${nextGym === t ? `<button class="btn sm" onclick="go('lab');openGym()">記録する</button>` : ''}</div>
    </div>

    ${sitTimerCard()}

    <button class="card row" style="width:100%;text-align:left" onclick="go('zukan')">
      <img src="${charImg('brain', 'normal')}" style="width:64px" alt="">
      <div class="grow"><div style="font-weight:700">📖 人体図鑑をひらく</div>
      <div class="small t2">${Object.keys(S.cardsSeen).length} / ${CARDS.length} 枚 発見済み</div></div><span class="t2">›</span>
    </button>
  </div>`;
}
function shiftDate(n) { const d = addDays(recDate(), n); if (d > today()) return; curDate = d; render(); }
function setCond(k) { const t = recDate(); S.condition[t] = S.condition[t] === k ? undefined : k; if (!S.condition[t]) delete S.condition[t]; persist(); render(); }

// 座りタイマー：自分で開始する。画面を開いている間だけ動く
let sit = {end: 0, mins: 45, iv: null};
function sitTimerCard() {
  const running = sit.end > Date.now();
  const left = running ? Math.ceil((sit.end - Date.now()) / 1000) : 0;
  return `<div class="card orange tint" id="sit-card">
    <div class="row"><div class="label grow ink">⏱ 座りタイマー（使いたい時だけ）</div></div>
    ${running ? `<div class="timer" id="sit-left">${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}</div>
      <div class="row" style="justify-content:center"><button class="btn sm" onclick="sitStop()">止める</button></div>
      <div class="small t2 center" style="margin-top:6px">アプリを開いている間だけ数えます</div>`
    : `<div class="row wrapx" style="gap:6px">${[30, 45, 60].map(m => `<button class="chip ${sit.mins === m ? 'on' : ''}" onclick="sit.mins=${m};render()">${m}分</button>`).join('')}
      <button class="btn sm primary" onclick="sitStart()">開始</button></div>`}
  </div>`;
}
function sitStart() { sit.end = Date.now() + sit.mins * 60000; sitTick(); render(); }
function sitStop() { sit.end = 0; clearInterval(sit.iv); sit.iv = null; render(); }
function sitTick() {
  clearInterval(sit.iv);
  sit.iv = setInterval(() => {
    const el = document.getElementById('sit-left');
    const left = Math.ceil((sit.end - Date.now()) / 1000);
    if (left <= 0) {
      clearInterval(sit.iv); sit.iv = null; sit.end = 0;
      if (tab === 'home') render();
      openSheet(`<div class="mc-head"><img src="${img('scapula-desk')}" alt=""><h3>ひと区切り</h3></div>
        <p class="center t2">${sit.mins}分たちました。立ち上がるだけでも大丈夫です。</p>
        <div class="actions"><button class="btn block primary" onclick="startFlow('train',{maxSecs:60})">1分以内のちょこトレを見る</button>
        <button class="btn block" onclick="closeSheet()">今はいい</button></div>`);
      return;
    }
    if (el) el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  }, 1000);
}

// ───────────── ちょこトレ・ちょこケアの流れ（指示書 7・8 章） ─────────────
let flow = null;   // {kind, menu, shown:[], maxSecs}
function startFlow(kind, opts = {}) {
  flow = {kind, shown: [], maxSecs: opts.maxSecs || 0, menu: null};
  nextMenu();
}
function nextMenu() {
  const m = pickMenu(flow.kind, {maxSecs: flow.maxSecs, exclude: flow.shown});
  if (!m) {
    if (flow.shown.length) { flow.shown = []; return nextMenu(); }
    openSheet(`<p class="empty">この条件で出せるメニューがありません。時間の条件を外すか、休養にしましょう。</p>`); return;
  }
  flow.menu = m; flow.shown.push(m.id);
  showMenu(m);
}
// 一覧から選ぶ
function openPicker(kind) {
  if (!flow || flow.kind !== kind) flow = {kind, shown: [], maxSecs: 0, menu: null};
  const loaded = recentlyLoadedParts();
  const menus = allMenus().filter(m => m.kind === kind)
    .sort((a, b) => (S.favorites.includes(b.id) - S.favorites.includes(a.id)));
  const color = kind === 'train' ? 'pink' : 'green';
  openSheet(`<div class="${color}"><h3 style="font-size:20px">${kind === 'train' ? 'ちょこトレ' : 'ちょこケア'}を選ぶ</h3>
    <div class="small t2" style="margin-bottom:10px">${fmtDate(recDate())}に記録されます</div>
    ${menus.map(m => {
      const a = amount(m), tired = m.intensity === 'strength' && m.parts.some(p => loaded.has(p));
      return `<button class="kcard" onclick="pickFromList('${m.id}')"><span style="font-size:24px">${m.icon || '•'}</span>
        <div class="grow"><div style="font-weight:700">${S.favorites.includes(m.id) ? '★ ' : ''}${esc(m.name)}</div>
        <div class="q">${m.unit === 'reps' ? a.reps + '回' : fmtSecs(a.secs)}・${m.parts.map(p => PARTS[p]).join('・')}${tired ? '・<span class="ink">最近使った部位</span>' : ''}</div></div>
        <span class="t2">›</span></button>`; }).join('')}</div>`);
}
function pickFromList(id) { const m = menuById(id); flow.menu = m; if (!flow.shown.includes(id)) flow.shown.push(id); showMenu(m); }

function showMenu(m, standalone = false) {
  if (standalone) flow = {kind: m.kind, shown: [m.id], maxSecs: 0, menu: m};
  const a = amount(m), color = m.color, ch = menuChar(m);
  const ev = m.ev ? EVIDENCE[m.ev] : null;
  const src = m.source ? SOURCES[m.source] : null;
  const fav = S.favorites.includes(m.id);
  const cond = S.condition[recDate()];
  openSheet(`<div class="${color}">
    <div class="row wrapx small" style="gap:6px;margin-bottom:4px">
      <span class="t2">時間の目安：</span>${[[0, 'こだわらない'], [30, '30秒'], [60, '1分'], [180, '3分']].map(([s, l]) =>
        `<button class="chip ${flow.maxSecs === s ? 'on' : ''}" onclick="flow.maxSecs=${s};flow.shown=[];nextMenu()">${l}</button>`).join('')}
    </div>
    <div class="mc-head"><img src="${charImg(ch, menuPose(m))}" alt="">
      <span class="tag tint ink">${m.kind === 'train' ? 'ちょこトレ' : 'ちょこケア'}</span>
      <h3>${m.icon || ''} ${esc(m.name)}</h3>
      <div class="small t2">${m.parts.map(p => PARTS[p]).join('・')}</div>
    </div>
    ${cond === 'pain' || cond === 'tired' ? `<div class="ev small" style="margin-bottom:8px">体調がすぐれない時は、やらなくて大丈夫です。動かして痛む時はすぐに中止してください。</div>` : ''}
    <div class="card center">
      ${m.unit === 'reps' ? `<div class="label t2">回数${m.perSide ? '（左右それぞれ）' : ''}　目安：${esc(m.repsRange)}</div>
        <div class="stepper"><button onclick="adjAmt('${m.id}','reps',-1)">−</button><div class="v" id="amt">${a.reps}回</div><button onclick="adjAmt('${m.id}','reps',1)">＋</button></div>`
      : `<div class="label t2">時間　目安：${esc(m.repsRange)}</div>
        <div class="stepper"><button onclick="adjAmt('${m.id}','secs',-15)">−</button><div class="v" id="amt">${fmtSecs(a.secs)}</div><button onclick="adjAmt('${m.id}','secs',15)">＋</button></div>
        <div class="timer" id="mtimer">${fmtSecs(a.secs)}</div>
        <button class="btn sm" id="mtimer-btn" onclick="toggleMenuTimer('${m.id}')">▶ タイマー</button>`}
    </div>
    <div class="sec"><div class="label">やり方</div>${esc(m.how)}</div>
    <div class="sec"><div class="label">力加減</div>${esc(m.force)}</div>
    <div class="sec"><div class="label">注意点</div>${esc(m.caution)}</div>
    ${m.inside ? `<div class="sec card tint"><div class="label ink">🔬 身体の中では？</div>${esc(m.inside)}</div>` : ''}
    ${m.effect ? `<div class="sec"><div class="label">期待できること</div>${esc(m.effect)}</div>` : ''}
    ${evidenceBox(m.ev, m.evNote, m.source)}
    ${m.cards?.length ? `<div class="sec"><div class="label">関連する人体図鑑</div><div class="row wrapx" style="gap:6px">${m.cards.map(cid => {
      const c = CARDS.find(x => x.id === cid); return c ? `<button class="chip" onclick="openCard('${cid}')">📖 ${esc(c.title)}</button>` : ''; }).join('')}</div></div>` : ''}
    <div class="row" style="justify-content:space-between;margin-top:6px">
      <button class="linkbtn" onclick="toggleFav('${m.id}')">${fav ? '★ お気に入り' : '☆ お気に入りにする'}</button>
      ${m.custom ? `<button class="linkbtn" onclick="editCustom('${m.id}')">編集</button>` : ''}
    </div>
    <div class="actions">
      <button class="done-btn" onclick="doneMenu('${m.id}')">やった！</button>
      <div class="row"><button class="btn grow" onclick="nextMenu()">別のメニュー</button><button class="btn grow" onclick="openPicker('${m.kind}')">一覧から選ぶ</button></div>
      <button class="btn block" onclick="closeSheet()">今はやらない</button>
    </div></div>`);
}
function evidenceBox(evKey, note, sourceKey) {
  const ev = evKey ? EVIDENCE[evKey] : null;
  const src = sourceKey ? SOURCES[sourceKey] : null;
  const srcHtml = src && src.verified && src.url
    ? `<a href="${esc(src.url)}" target="_blank" rel="noopener">${esc(src.name)}</a>`
    : `<b>出典未確認</b>${src ? `（参考候補：${esc(src.name)}）` : ''}`;
  return `<div class="ev sec">
    <div class="row wrapx" style="gap:6px;margin-bottom:4px"><span class="small t2">科学的根拠の確かさ</span>
      ${ev ? `<span class="tag" style="background:#fff;color:${ev.color};border:1px solid currentColor">${ev.label}</span>` : '<span class="tag" style="background:#fff">未評価</span>'}</div>
    ${note ? `<div>${esc(note)}</div>` : ''}
    <div class="small t2" style="margin-top:4px">出典：${srcHtml}</div></div>`;
}
function adjAmt(id, key, d) {
  const m = menuById(id); const a = amount(m);
  const v = Math.max(key === 'reps' ? 1 : 15, a[key] + d);
  S.overrides[id] = {...(S.overrides[id] || {}), [key]: v}; persist();
  document.getElementById('amt').textContent = key === 'reps' ? v + '回' : fmtSecs(v);
  if (key === 'secs' && !mt.iv) { const el = document.getElementById('mtimer'); if (el) el.textContent = fmtSecs(v); }
}
// メニュー用タイマー（画面表示中だけ）
let mt = {iv: null, left: 0};
function toggleMenuTimer(id) {
  const btn = document.getElementById('mtimer-btn'), el = document.getElementById('mtimer');
  if (mt.iv) { stopMenuTimer(); btn.textContent = '▶ 再開'; return; }
  if (!mt.left) mt.left = amount(menuById(id)).secs;
  btn.textContent = '❚❚ 一時停止';
  mt.iv = setInterval(() => {
    mt.left--; if (el) el.textContent = fmtSecs(Math.max(0, mt.left));
    if (mt.left <= 0) { stopMenuTimer(); mt.left = 0; if (btn) btn.textContent = '▶ もう一度'; toast('時間になりました'); }
  }, 1000);
}
function stopMenuTimer() { clearInterval(mt.iv); mt.iv = null; }
function doneMenu(id) {
  const m = menuById(id), a = amount(m);
  const secs = m.unit === 'secs' ? a.secs : m.secs;   // 回数で数えるメニューは目安時間で時間を積む
  S.logs.push({id: uid(), date: recDate(), ts: Date.now(), menuId: m.id, kind: m.kind, name: m.name,
    reps: m.unit === 'reps' ? a.reps : 0, secs, perSide: !!m.perSide, parts: [...m.parts]});
  persist(); mt.left = 0; notifyPing();
  const c = (m.cards || []).map(cid => CARDS.find(x => x.id === cid)).find(Boolean);
  openSheet(`<div class="${m.color}"><div class="mc-head"><img src="${charImg(menuChar(m), 'normal')}" alt="">
    <h3>記録しました</h3><div class="small t2">${fmtDate(recDate())}</div><div class="t2">${esc(m.name)}${m.unit === 'reps' ? `　${a.reps}回` : `　${fmtSecs(a.secs)}`}</div></div>
    <p class="center small t2">${m.parts.map(p => PARTS[p]).join('・')}に色がつきました。</p>
    ${c ? `<button class="card row" style="width:100%;text-align:left;margin-top:10px" onclick="openCard('${c.id}')"><span style="font-size:26px">📖</span>
      <div class="grow"><div class="small t2">ひとつ知る</div><b>${esc(c.q || c.title)}</b></div></button>` : ''}
    <div class="actions"><button class="btn block" onclick="startFlow('${m.kind}')">もう1つ見る</button><button class="btn block primary" onclick="closeSheet();render()">おわる</button></div></div>`);
  render();
}
function toggleFav(id) {
  const i = S.favorites.indexOf(id); i >= 0 ? S.favorites.splice(i, 1) : S.favorites.push(id); persist();
  showMenu(menuById(id), !flow);
}

// ───────────── 人体活動マップ（指示書 12 章） ─────────────
const SPOTS = {
  front: [['head', 50, 7], ['face', 50, 16], ['neck', 50, 22], ['shoulder', 31, 27], ['shoulder', 69, 27], ['chest', 50, 31],
          ['arm', 22, 40], ['arm', 78, 40], ['hand', 7, 54], ['hand', 93, 54], ['belly', 50, 44],
          ['thigh', 39, 60], ['thigh', 61, 60], ['calf', 40, 80], ['calf', 60, 80], ['foot', 40, 96], ['foot', 60, 96]],
  back:  [['head', 52, 6], ['neck', 52, 19], ['shoulder', 31, 23], ['shoulder', 73, 23], ['scapula', 42, 27], ['scapula', 62, 27],
          ['back', 52, 37], ['arm', 26, 33], ['arm', 78, 33], ['hand', 7, 50], ['hand', 93, 50], ['hip', 42, 47], ['hip', 62, 47],
          ['thigh', 40, 60], ['thigh', 63, 60], ['calf', 38, 77], ['calf', 66, 77], ['foot', 37, 96], ['foot', 67, 96]],
};
let mapSide = {home: 'front', zukan: 'front', bank: 'front'};
function partActivity(range) {
  const act = {};
  for (const p in PARTS) act[p] = {train: 0, care: 0, gym: 0};
  S.logs.filter(l => inRange(l.date, range)).forEach(l => l.parts.forEach(p => { if (act[p]) act[p][l.kind]++; }));
  S.gym.filter(g => inRange(g.date, range)).forEach(g => g.exercises.filter(e => !e.stopped && e.done.some(Boolean))
    .forEach(e => gymParts(e.name).forEach(p => { if (act[p]) act[p].gym++; })));
  return act;
}
function bodyMap(where, period) {
  const side = mapSide[where], act = partActivity(periodRange(period));
  const spots = SPOTS[side].map(([p, x, y]) => {
    const a = act[p], str = a.train + a.gym, care = a.care;
    let style = '', cls = 'off';
    if (str || care) {
      cls = 'on';
      const c = str && care ? 'linear-gradient(135deg,var(--c-pink) 50%,var(--c-green) 50%)' : str ? 'var(--c-pink)' : 'var(--c-green)';
      const op = Math.min(1, .55 + (str + care) * .08);
      style = `background:${c};opacity:${op}`;
    }
    return `<button class="spot ${cls}" style="left:${x}%;top:${y}%;${style}" onclick="openPart('${p}','${period}')" aria-label="${PARTS[p]}"></button>`;
  }).join('');
  return `<div class="row" style="justify-content:center;margin-bottom:6px"><div class="seg" style="width:180px">
      <button class="${side === 'front' ? 'on' : ''}" onclick="mapSide.${where}='front';render()">正面</button>
      <button class="${side === 'back' ? 'on' : ''}" onclick="mapSide.${where}='back';render()">背面</button></div></div>
    <div class="map"><img src="img/body-${side}.webp" alt="人体図（${side === 'front' ? '正面' : '背面'}）">${spots}</div>
    <div class="legend"><span><i style="background:var(--c-pink)"></i>筋トレ・ジム</span><span><i style="background:var(--c-green)"></i>ケア</span><span><i style="background:rgba(0,0,0,.08)"></i>まだ</span></div>
    <div class="small muted center" style="margin-top:4px">色は活動の記録です。体の健康度や治り具合を示すものではありません。部位をタップすると詳しく見られます。</div>`;
}
function openPart(p, period = 'all') {
  const range = periodRange(period);
  const logs = S.logs.filter(l => inRange(l.date, range) && l.parts.includes(p));
  const by = {};
  logs.forEach(l => { const k = l.menuId; by[k] = by[k] || {name: l.name, kind: l.kind, n: 0, reps: 0, secs: 0}; by[k].n++; by[k].reps += l.reps; by[k].secs += logSecs(l); });
  const gymN = S.gym.filter(g => inRange(g.date, range)).reduce((s, g) => s + g.exercises.filter(e => !e.stopped && e.done.some(Boolean) && gymParts(e.name).includes(p)).length, 0);
  const cards = CARDS.filter(c => c.parts.includes(p));
  const menus = allMenus().filter(m => m.parts.includes(p) && !(m.parts.includes('shoulder') && m.kind === 'train' && !m.custom));
  const plabel = PERIODS.find(x => x[0] === period)[1];
  openSheet(`<h3 style="font-size:20px">${PARTS[p]}</h3><div class="small t2">${plabel}の記録</div>
    <div class="card" style="margin-top:10px"><div class="label">実施した運動・ケア</div>
      ${Object.values(by).length ? Object.values(by).map(b => `<div class="list-row"><span class="tag ${b.kind === 'train' ? 'pink' : 'green'} tint ink">${b.kind === 'train' ? 'トレ' : 'ケア'}</span>
        <span class="grow">${esc(b.name)}</span><span class="small t2">${b.n}回${b.reps ? `・計${b.reps}回` : ''}・${fmtSecs(b.secs)}</span></div>`).join('') : '<div class="empty">この期間の記録はまだありません</div>'}
      ${gymN ? `<div class="list-row"><span class="tag pink tint ink">ジム</span><span class="grow">ジムの種目</span><span class="small t2">${gymN}種目</span></div>` : ''}
    </div>
    ${cards.length ? `<div class="label" style="margin-top:12px">関連する人体の知識</div>${cards.map(kcardHtml).join('')}` : ''}
    ${menus.length ? `<div class="label" style="margin-top:12px">この部位のメニュー</div><div class="row wrapx" style="gap:6px">${menus.map(m =>
      `<button class="chip" onclick="showMenu(menuById('${m.id}'),true)">${m.icon || ''} ${esc(m.name)}</button>`).join('')}</div>` : ''}
    ${p === 'shoulder' ? `<div class="ev small" style="margin-top:12px">肩に痛みがある時は、強い刺激を避けてください。肩のリハビリ運動は、医療機関や整体で確認したものを「研究記録 → 自分のメニュー」に登録して使えます。</div>` : ''}`);
}

// ───────────── からだ貯金（指示書 11 章）・BODY NEWS（18 章） ─────────────
let bankPeriod = 'week';
function viewBank() {
  const range = periodRange(bankPeriod);
  const logs = S.logs.filter(l => inRange(l.date, range));
  const tr = logs.filter(l => l.kind === 'train'), ca = logs.filter(l => l.kind === 'care');
  const gymN = S.gym.filter(g => inRange(g.date, range)).length, seitaiN = S.seitai.filter(s => inRange(s.date, range)).length;
  const seenN = Object.entries(S.cardsSeen).filter(([, d]) => inRange(d, range)).length;
  const per = arr => { const m = {}; arr.forEach(l => { m[l.menuId] = m[l.menuId] || {name: l.name, n: 0, reps: 0, secs: 0, unitReps: l.reps > 0}; m[l.menuId].n++; m[l.menuId].reps += l.reps; m[l.menuId].secs += logSecs(l); }); return Object.values(m).sort((a, b) => b.n - a.n); };
  const partsCount = {}; logs.forEach(l => l.parts.forEach(p => { partsCount[p] = (partsCount[p] || 0) + 1; }));
  return `<div class="wrap"><h2>🫙 からだ貯金</h2>
    <div class="seg" style="margin-bottom:12px">${PERIODS.map(([k, l]) => `<button class="${bankPeriod === k ? 'on' : ''}" onclick="bankPeriod='${k}';render()">${l}</button>`).join('')}</div>
    <div class="statgrid">
      <div class="stat pink"><b>${tr.length}<small style="font-size:13px"> 回</small></b><span>ちょこトレ・合計${fmtSecs(tr.reduce((s, l) => s + logSecs(l), 0))}</span></div>
      <div class="stat green"><b>${ca.length}<small style="font-size:13px"> 回</small></b><span>ちょこケア・合計${fmtSecs(ca.reduce((s, l) => s + logSecs(l), 0))}</span></div>
      <div class="stat pink"><b>${gymN}<small style="font-size:13px"> 回</small></b><span>ジム</span></div>
      <div class="stat green"><b>${seitaiN}<small style="font-size:13px"> 回</small></b><span>整体</span></div>
      <div class="stat purple" style="grid-column:span 2"><b>${bankPeriod === 'all' ? Object.keys(S.cardsSeen).length : seenN}<small style="font-size:13px"> 枚</small></b><span>人体図鑑で集めた知識${bankPeriod === 'all' ? `（全${CARDS.length}枚）` : ''}</span></div>
    </div>
    ${newsCard()}
    <div class="card"><div class="label ink" style="color:var(--c-pink)">💪 ちょこトレ 種目別</div>
      ${per(tr).map(b => `<div class="list-row"><span class="grow">${esc(b.name)}</span><span class="small t2">${b.n}回実施・${b.unitReps ? `計${b.reps}回` : fmtSecs(b.secs)}</span></div>`).join('') || '<div class="empty">記録はこれから積み上がります</div>'}</div>
    <div class="card"><div class="label ink" style="color:var(--c-green)">🌿 ちょこケア 種目別</div>
      ${per(ca).map(b => `<div class="list-row"><span class="grow">${esc(b.name)}</span><span class="small t2">${b.n}回・${fmtSecs(b.secs)}</span></div>`).join('') || '<div class="empty">記録はこれから積み上がります</div>'}</div>
    <div class="card"><div class="label">🗺️ 部位別の活動</div>
      ${bodyMap('bank', bankPeriod)}
      <div style="margin-top:10px">${Object.entries(partsCount).sort((a, b) => b[1] - a[1]).map(([p, n]) =>
        `<button class="chip" style="margin:0 4px 6px 0" onclick="openPart('${p}','${bankPeriod}')">${PARTS[p]} ${n}</button>`).join('')}</div></div>
    <div class="card"><div class="label">📝 記録の一覧（編集・削除）</div>
      ${logs.slice().reverse().slice(0, 60).map(l => `<div class="list-row"><span class="tag ${l.kind === 'train' ? 'pink' : 'green'} tint ink">${l.kind === 'train' ? 'トレ' : 'ケア'}</span>
        <span class="grow small">${fmtDate(l.date)}　${esc(l.name)}${l.reps ? `　${l.reps}回` : `　${fmtSecs(l.secs)}`}</span>
        <button class="btn sm" onclick="editLog('${l.id}')">編集</button></div>`).join('') || '<div class="empty">この期間の記録はありません</div>'}
    </div></div>`;
}
function editLog(id) {
  const l = S.logs.find(x => x.id === id); if (!l) return;
  openSheet(`<h3>記録を編集</h3><div class="t2 small" style="margin-bottom:10px">${esc(l.name)}</div>
    <label class="small t2">日付</label><input class="field" type="date" id="el-date" value="${l.date}">
    ${l.reps ? `<label class="small t2">回数</label><input class="field" type="number" inputmode="numeric" id="el-reps" value="${l.reps}">` : ''}
    <label class="small t2">時間（秒）</label><input class="field" type="number" inputmode="numeric" id="el-secs" value="${l.secs}">
    <div class="actions"><button class="btn block primary" onclick="saveLog('${id}')">保存</button>
    <button class="btn block" onclick="if(confirm('この記録を削除しますか？')){S.logs=S.logs.filter(x=>x.id!=='${id}');persist();closeSheet();render()}">削除</button></div>`);
}
function saveLog(id) {
  const l = S.logs.find(x => x.id === id);
  l.date = document.getElementById('el-date').value || l.date;
  const r = document.getElementById('el-reps'); if (r) l.reps = Math.max(0, parseInt(r.value) || 0);
  l.secs = Math.max(0, parseInt(document.getElementById('el-secs').value) || 0);
  persist(); closeSheet(); render(); toast('保存しました');
}

// BODY NEWS：記録に基づく事実だけ。減ったこと・やらなかったことは出さない。原因は推定しない。
function bodyNews() {
  const t = today(), news = [];
  const mStart = t.slice(0, 8) + '01';
  const pm = parseYmd(mStart); pm.setMonth(pm.getMonth() - 1); const pmStart = ymd(pm);
  const pmSameDay = ymd(new Date(pm.getFullYear(), pm.getMonth(), Math.min(parseYmd(t).getDate(), new Date(pm.getFullYear(), pm.getMonth() + 1, 0).getDate())));
  const month = S.logs.filter(l => l.date >= mStart);
  const reps = {}; month.filter(l => l.reps).forEach(l => { reps[l.name] = (reps[l.name] || 0) + l.reps; });
  Object.entries(reps).sort((a, b) => b[1] - a[1]).slice(0, 2).forEach(([n, r]) => news.push(['pink', `今月は${n}を合計${r}回行いました`]));
  const wk = weekStart(t); const care = {};
  S.logs.filter(l => l.kind === 'care' && l.date >= wk).forEach(l => { care[l.name] = (care[l.name] || 0) + 1; });
  Object.entries(care).sort((a, b) => b[1] - a[1]).slice(0, 1).forEach(([n, c]) => news.push(['green', `今週は${n}を${c}回行いました`]));
  // ジムの重量：今月と前月の最高重量
  const maxW = (from, to) => { const m = {}; S.gym.filter(g => g.date >= from && g.date <= to).forEach(g => g.exercises.filter(e => !e.stopped).forEach(e => { m[e.name] = Math.max(m[e.name] || 0, +e.weight || 0); })); return m; };
  const cur = maxW(mStart, t), prev = maxW(pmStart, addDays(mStart, -1));
  Object.keys(cur).forEach(n => { if (prev[n] && cur[n] > prev[n]) news.push(['pink', `${n}の重量が前月より${+(cur[n] - prev[n]).toFixed(1)}kg増えました`]); });
  // 前月の同じ日までと比べて、動いた回数が増えたとき
  const curN = month.length + S.gym.filter(g => g.date >= mStart).length;
  const prevN = S.logs.filter(l => l.date >= pmStart && l.date <= pmSameDay).length + S.gym.filter(g => g.date >= pmStart && g.date <= pmSameDay).length;
  if (prevN > 0 && curN > prevN) news.push(['orange', '今月は先月の同じ時期より、身体を動かす機会が増えました']);
  // 自己評価（数値が小さいほど軽い）
  const avg = (from, to, k) => { const v = S.body.filter(b => b.date >= from && b.date <= to && b[k] !== '' && b[k] != null).map(b => +b[k]); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
  [['backStiff', '背中のこわばり'], ['shoulderPain', '肩の痛み']].forEach(([k, l]) => {
    const c = avg(mStart, t, k), p = avg(pmStart, addDays(mStart, -1), k);
    if (c != null && p != null && c < p) news.push(['green', `${l}の自己評価が先月より軽くなりました`]);
  });
  const seen = Object.values(S.cardsSeen).filter(d => d >= mStart).length;
  if (seen) news.push(['purple', `今月は人体図鑑で${seen}枚の知識を集めました`]);
  return news;
}
function newsCard() {
  const n = bodyNews();
  return `<div class="card"><div class="label">📰 BODY NEWS</div>
    ${n.length ? n.map(([c, t]) => `<div class="news ${c}"><span class="tag tint ink">NEWS</span><div class="grow">${esc(t)}</div></div>`).join('')
      : '<div class="empty">記録がたまると、ここに自分の体のニュースが届きます</div>'}
    <div class="small muted" style="margin-top:6px">記録された事実だけを表示しています。体の変化の理由を推定するものではありません。</div></div>`;
}

// ───────────── 人体図鑑（指示書 14 章） ─────────────
let zukanCat = null;
function kcardHtml(c) {
  const cat = CATEGORIES.find(x => x.id === c.cat), seen = !!S.cardsSeen[c.id];
  return `<button class="kcard ${cat.color}" onclick="openCard('${c.id}')"><span class="dot ${seen ? 'seen' : ''}"></span>
    <div class="grow"><div style="font-weight:700">${esc(c.title)}</div><div class="q">${esc(c.q || '')}</div></div><span class="small t2">${seen ? '発見済み' : '未発見'}</span></button>`;
}
function viewZukan() {
  const seenN = Object.keys(S.cardsSeen).length;
  if (zukanCat) {
    const cat = CATEGORIES.find(x => x.id === zukanCat), ch = CAT_CHAR[cat.id];
    const cards = CARDS.filter(c => c.cat === cat.id);
    return `<div class="wrap"><button class="linkbtn" style="margin-top:14px" onclick="zukanCat=null;render()">‹ 図鑑のトップ</button>
      <div class="card ${cat.color} tint row" style="margin-top:8px"><img src="${charImg(ch, 'teach')}" style="width:84px" alt="">
        <div class="grow"><div class="small t2">${CHARS[ch].name}が案内します</div><h2 style="margin:2px 0" class="ink">${cat.icon} ${cat.name}</h2>
        <div class="small t2">${cards.filter(c => S.cardsSeen[c.id]).length} / ${cards.length} 枚 発見済み</div></div></div>
      ${cards.map(kcardHtml).join('')}</div>`;
  }
  return `<div class="wrap"><h2>📖 人体図鑑</h2>
    <div class="card row"><img src="${charImg('brain', 'teach')}" style="width:72px" alt="">
      <div class="grow"><b>${seenN} / ${CARDS.length} 枚</b> 発見済み<div class="small t2">運動をしなくても、自由に読めます。読んだカードが図鑑に集まります。</div></div></div>
    <div class="catgrid">${CATEGORIES.map(c => {
      const all = CARDS.filter(k => k.cat === c.id), s = all.filter(k => S.cardsSeen[k.id]).length;
      return `<button class="cat ${c.color}" onclick="zukanCat='${c.id}';render();scrollTo(0,0)"><div class="e">${c.icon}</div><b>${c.name}</b><small>${s}/${all.length}</small></button>`; }).join('')}</div>
    <div class="card" style="margin-top:12px"><div class="label">🗺️ 人体マップから探す（累計）</div>${bodyMap('zukan', 'all')}</div>
    <div class="card small t2"><b>知識の確かさについて</b><br>カードには「人体の構造」「確立された仕組み」「研究で支持」「示唆あり」「未解明」の区分をつけています。
      この版では公的機関のサイトで内容を確認できていないため、出典はすべて「出典未確認」と表示しています。</div></div>`;
}
function openCard(id) {
  const c = CARDS.find(x => x.id === id); if (!c) return;
  const first = !S.cardsSeen[id];
  if (first) { S.cardsSeen[id] = today(); persist(); }
  const cat = CATEGORIES.find(x => x.id === c.cat), ch = CAT_CHAR[c.cat];
  const menus = allMenus().filter(m => (m.cards || []).includes(id));
  openSheet(`<div class="${cat.color}">
    <div class="mc-head"><img src="${charImg(ch, 'teach')}" alt=""><span class="tag tint ink">${cat.icon} ${cat.name}</span>
      ${first ? '<div class="small ink" style="margin-top:4px">✨ 図鑑に追加されました</div>' : ''}
      <h3 style="font-size:19px">${esc(c.title)}</h3>${c.q ? `<div class="small t2">Q. ${esc(c.q)}</div>` : ''}</div>
    <div class="card">${esc(c.basic)}</div>
    <details class="card"><summary style="font-weight:700">もっと詳しく</summary><div style="margin-top:8px">${esc(c.detail)}</div></details>
    ${evidenceBox(c.ev, '', c.source)}
    <div class="sec"><div class="label">関連する身体の部位</div><div class="row wrapx" style="gap:6px">${c.parts.map(p => `<button class="chip" onclick="openPart('${p}','all')">${PARTS[p]}</button>`).join('')}</div></div>
    ${menus.length ? `<div class="sec"><div class="label">関連するメニュー</div><div class="row wrapx" style="gap:6px">${menus.map(m =>
      `<button class="chip" onclick="showMenu(menuById('${m.id}'),true)">${m.icon || ''} ${esc(m.name)}</button>`).join('')}</div></div>` : ''}
  </div>`);
  if (tab === 'zukan' || tab === 'bank') render();
}

// ───────────── 研究記録 ─────────────
function viewLab() {
  const last = S.gym.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
  const lastBody = S.body.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
  return `<div class="wrap"><h2>🔬 研究記録</h2>
    <button class="card row pink" style="width:100%;text-align:left" onclick="openGym()">
      <img src="${charImg('muscle', 'train')}" style="width:70px" alt=""><div class="grow"><b>🏋️ ジム筋トレ記録</b>
      <div class="small t2">${last ? `前回：${fmtDate(last.date)}` : 'まだ記録がありません'}</div></div><span class="t2">›</span></button>
    <button class="card row" style="width:100%;text-align:left" onclick="openSeitai()">
      <img src="${charImg('scapula', 'normal')}" style="width:70px" alt=""><div class="grow"><b>🤲 整体記録</b>
      <div class="small t2">${S.seitai.length ? `前回：${fmtDate(S.seitai.slice().sort((a, b) => b.date.localeCompare(a.date))[0].date)}` : 'まだ記録がありません'}</div></div><span class="t2">›</span></button>
    <button class="card row" style="width:100%;text-align:left" onclick="openBody()">
      <img src="${charImg('nerve', 'normal')}" style="width:70px" alt=""><div class="grow"><b>📈 身体の変化</b>
      <div class="small t2">${lastBody ? `前回：${fmtDate(lastBody.date)}` : '体重・肩の痛み・こわばりなど（すべて任意）'}</div></div><span class="t2">›</span></button>
    <button class="card row" style="width:100%;text-align:left" onclick="openMyMenus()">
      <span style="font-size:34px;width:70px;text-align:center">🩺</span><div class="grow"><b>自分のメニュー</b>
      <div class="small t2">専門家に教わったセルフケアの登録・お気に入り</div></div><span class="t2">›</span></button>
    <div class="card"><div class="label">📅 予定の曜日</div>
      <div class="row" style="margin-bottom:8px"><span class="grow">整体</span>${dowSelect('seitaiDow')}</div>
      <div class="row"><span class="grow">ジム</span>${dowSelect('gymDow')}</div></div>
    ${notifyCard()}
    <div class="card"><div class="label">💾 バックアップ</div>
      <div class="small t2" style="margin-bottom:8px">記録はこの端末の中だけに保存されています。機種変更の前などに書き出してください。</div>
      <div class="row"><button class="btn grow" onclick="exportJson()">書き出す</button>
      <label class="btn grow">読み込む<input type="file" accept="application/json,.json" style="display:none" onchange="importJson(this)"></label></div></div>
    <div class="small muted center" style="margin:8px 0 20px">このアプリは診断や治療の効果を保証するものではありません。</div></div>`;
}
function dowSelect(key) {
  return `<select class="field" style="width:auto" onchange="S.schedule.${key}=+this.value;persist();toast('保存しました')">${'日月火水木金土'.split('').map((d, i) =>
    `<option value="${i}" ${S.schedule[key] === i ? 'selected' : ''}>${d}曜日</option>`).join('')}</select>`;
}

// ── ジム（指示書 13 章）──
let gymSession = null;
function openGym() {
  const sessions = S.gym.slice().sort((a, b) => b.date.localeCompare(a.date));
  const todays = sessions.find(s => s.date === today());
  const names = [...new Set(S.gym.flatMap(g => g.exercises.map(e => e.name)))];
  openSheet(`<h3 style="font-size:20px">🏋️ ジム筋トレ記録</h3>
    <div class="actions" style="position:static;padding:10px 0"><button class="btn block primary" onclick="startGym()">${todays ? '今日の記録を開く' : '今日のジムを始める'}</button></div>
    <div class="label" style="margin-top:6px">種目ごとの記録</div>
    ${names.map(gymStatHtml).join('')}
    <div class="label" style="margin-top:12px">これまでの記録</div>
    ${sessions.map(s => `<div class="list-row"><span class="grow">${fmtDate(s.date)}</span><span class="small t2">${s.exercises.filter(e => !e.stopped).length}種目・総負荷${volume(s).toLocaleString()}kg</span>
      <button class="btn sm" onclick="editGym('${s.id}')">開く</button></div>`).join('') || '<div class="empty">まだ記録がありません</div>'}`);
}
function volume(s) { return s.exercises.filter(e => !e.stopped).reduce((sum, e) => sum + (+e.weight || 0) * (+e.reps || 0) * e.done.filter(Boolean).length, 0); }
function gymStatHtml(name) {
  const hist = S.gym.slice().sort((a, b) => a.date.localeCompare(b.date))
    .map(g => ({date: g.date, e: g.exercises.find(e => e.name === name && !e.stopped)})).filter(x => x.e);
  if (!hist.length) return '';
  const last = hist[hist.length - 1], best = Math.max(...hist.map(h => +h.e.weight || 0));
  const ws = hist.map(h => +h.e.weight || 0);
  return `<div class="ex"><div class="row"><b class="grow">${esc(name)}</b><span class="small t2">過去最高 ${best}kg</span></div>
    <div class="small t2">前回 ${fmtDate(last.date)}：${last.e.weight}kg × ${last.e.reps}回 × ${last.e.done.filter(Boolean).length}/${last.e.sets}セット${last.e.pain && last.e.pain !== 'なし' ? `・痛み${last.e.pain}` : ''}</div>
    ${ws.length > 1 ? spark(ws) : ''}</div>`;
}
function spark(vals) {
  const w = 300, h = 44, mn = Math.min(...vals), mx = Math.max(...vals), rg = mx - mn || 1;
  const pts = vals.map((v, i) => [vals.length === 1 ? w / 2 : 6 + i * (w - 12) / (vals.length - 1), h - 8 - (v - mn) / rg * (h - 16)]);
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline fill="none" stroke="var(--c-pink)" stroke-width="2" points="${pts.map(p => p.join(',')).join(' ')}"/>
    ${pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="var(--c-pink)"/>`).join('')}</svg>`;
}
function startGym() {
  let s = S.gym.find(g => g.date === today());
  if (!s) {
    s = {id: uid(), date: today(), note: '', exercises: S.gymTemplate.map(e => ({...e, done: Array(e.sets).fill(false), ease: '', pain: 'なし', stopped: false}))};
    S.gym.push(s); persist();
  }
  editGym(s.id);
}
function editGym(id) {
  gymSession = S.gym.find(g => g.id === id); if (!gymSession) return;
  const g = gymSession;
  openSheet(`<div class="pink"><h3 style="font-size:20px">${fmtDate(g.date)}のジム</h3>
    <div class="small t2" style="margin-bottom:8px">セットが終わったら丸をタップ。重さは自動では増やしません。肩に痛みが出たら「中止」にしてください。</div>
    <label class="small t2">日付</label><input class="field" type="date" value="${g.date}" onchange="gymSession.date=this.value;persist()" style="margin-bottom:10px">
    ${g.exercises.map((e, i) => {
      const prev = S.gym.filter(x => x.date < g.date).sort((a, b) => b.date.localeCompare(a.date)).map(x => x.exercises.find(y => y.name === e.name && !y.stopped)).find(Boolean);
      return `<div class="ex ${e.stopped ? 'stopped' : ''}">
      <div class="row"><input class="field grow" style="font-weight:700" value="${esc(e.name)}" onchange="gymSession.exercises[${i}].name=this.value;persist()">
        <button class="btn sm" onclick="gymStop(${i})">${e.stopped ? '再開' : '中止'}</button></div>
      ${prev ? `<div class="small t2" style="margin-top:4px">前回：${prev.weight}kg × ${prev.reps}回 × ${prev.sets}セット</div>` : ''}
      <div class="nums"><div><label>重量(kg)</label><input type="number" inputmode="decimal" step="0.5" value="${e.weight}" onchange="gymSet(${i},'weight',this.value)"></div>
        <div><label>回数</label><input type="number" inputmode="numeric" value="${e.reps}" onchange="gymSet(${i},'reps',this.value)"></div>
        <div><label>セット</label><input type="number" inputmode="numeric" value="${e.sets}" onchange="gymSet(${i},'sets',this.value)"></div></div>
      <div class="setdots">${e.done.map((d, k) => `<button class="setdot ${d ? 'ok' : ''}" onclick="gymDot(${i},${k})">${k + 1}</button>`).join('')}</div>
      <div class="small t2" style="margin-top:6px">余裕度</div>
      <div class="seg">${['余裕あり', 'ちょうど', 'きつい'].map(v => `<button class="${e.ease === v ? 'on' : ''}" onclick="gymPick(${i},'ease','${v}')">${v}</button>`).join('')}</div>
      <div class="small t2" style="margin-top:6px">痛み</div>
      <div class="seg">${['なし', '少し', 'あり'].map(v => `<button class="${e.pain === v ? 'on' : ''}" onclick="gymPick(${i},'pain','${v}')">${v}</button>`).join('')}</div>
      <div class="row" style="justify-content:flex-end;margin-top:6px"><button class="linkbtn" onclick="gymDel(${i})">この種目を外す</button></div>
    </div>`; }).join('')}
    <button class="btn block" onclick="gymAdd()">＋ 種目を追加</button>
    <label class="small t2" style="display:block;margin-top:10px">メモ</label><textarea class="field" rows="2" onchange="gymSession.note=this.value;persist()">${esc(g.note || '')}</textarea>
    <div class="small t2" style="margin-top:8px">総負荷量（重量×回数×完了セット）：<b>${volume(g).toLocaleString()} kg</b></div>
    <div class="actions"><button class="btn block primary" onclick="gymFinish()">保存して閉じる</button>
      <div class="row"><button class="btn grow" onclick="gymAsTemplate()">次回の初期値に</button>
      <button class="btn grow" onclick="if(confirm('この日の記録を削除しますか？')){S.gym=S.gym.filter(x=>x.id!==gymSession.id);persist();openGym()}">削除</button></div></div></div>`);
}
function gymSet(i, k, v) {
  const e = gymSession.exercises[i]; e[k] = Math.max(0, parseFloat(v) || 0);
  if (k === 'sets') { e.sets = Math.max(1, Math.min(10, Math.round(e.sets))); e.done = Array.from({length: e.sets}, (_, j) => e.done[j] || false); }
  persist(); editGym(gymSession.id);
}
function gymDot(i, k) { const e = gymSession.exercises[i]; e.done[k] = !e.done[k]; persist(); if (e.done[k]) notifyPing(); editGym(gymSession.id); }
function gymPick(i, k, v) { gymSession.exercises[i][k] = v; persist(); editGym(gymSession.id); }
function gymStop(i) { const e = gymSession.exercises[i]; e.stopped = !e.stopped; persist(); editGym(gymSession.id); if (e.stopped) toast('中止にしました。無理をしないでくださいね'); }
function gymDel(i) { if (!confirm('この種目を外しますか？')) return; gymSession.exercises.splice(i, 1); persist(); editGym(gymSession.id); }
function gymAdd() { const n = prompt('種目名'); if (!n) return; gymSession.exercises.push({name: n.slice(0, 30), weight: 0, reps: 10, sets: 2, done: [false, false], ease: '', pain: 'なし', stopped: false}); persist(); editGym(gymSession.id); }
function gymAsTemplate() { S.gymTemplate = gymSession.exercises.filter(e => !e.stopped).map(({name, weight, reps, sets}) => ({name, weight, reps, sets})); persist(); toast('次回の初期値にしました'); }
function gymFinish() { persist(); closeSheet(); render(); toast('保存しました'); }

// ── 整体 ──
function openSeitai() {
  const list = S.seitai.slice().sort((a, b) => b.date.localeCompare(a.date));
  openSheet(`<h3 style="font-size:20px">🤲 整体記録</h3>
    <div class="card"><label class="small t2">日付</label><input class="field" type="date" id="st-date" value="${today()}">
    <label class="small t2">メモ（教わったこと・体の感じ）</label><textarea class="field" id="st-note" rows="3"></textarea>
    <button class="btn block primary" style="margin-top:8px" onclick="addSeitai()">記録する</button></div>
    ${list.map(s => `<div class="list-row"><span class="grow"><b>${fmtDate(s.date)}</b><br><span class="small t2">${esc(s.note)}</span></span>
      <button class="btn sm" onclick="if(confirm('削除しますか？')){S.seitai=S.seitai.filter(x=>x.id!=='${s.id}');persist();openSeitai();render()}">削除</button></div>`).join('') || '<div class="empty">まだ記録がありません</div>'}`);
}
function addSeitai() {
  S.seitai.push({id: uid(), date: document.getElementById('st-date').value || today(), note: document.getElementById('st-note').value.slice(0, 500)});
  persist(); openSeitai(); render(); toast('記録しました');
}

// ── 身体の変化（指示書 17 章）──
const BODY_FIELDS = [
  ['weight', '体重', 'kg', 'num'], ['muscle', '筋肉量', 'kg', 'num'], ['fat', '体脂肪率', '%', 'num'],
  ['shoulderPain', '肩の痛み', '0〜10（0=なし）', 'scale'], ['backStiff', '背中のこわばり', '0〜10（0=なし）', 'scale'],
  ['shoulderMove', '肩の動きやすさ', '0〜10（10=とても動く）', 'scale'], ['sleep', '睡眠時間', '時間', 'num'],
  ['tension', '身体の緊張感', '0〜10（0=ゆるんでいる）', 'scale'], ['glucose', '血糖値', 'mg/dL', 'num'],
];
function openBody() {
  const list = S.body.slice().sort((a, b) => b.date.localeCompare(a.date));
  openSheet(`<h3 style="font-size:20px">📈 身体の変化</h3>
    <div class="small t2">記録はすべて任意です。体組成計の数値には測定の誤差があるため、ここでは月ごとの平均で長い流れを表示します。</div>
    <div class="card" style="margin-top:10px">
      <label class="small t2">日付</label><input class="field" type="date" id="bd-date" value="${today()}">
      ${BODY_FIELDS.map(([k, l, u, t]) => `<label class="small t2" style="display:block;margin-top:8px">${l}（${u}）</label>
        <input class="field" id="bd-${k}" type="number" inputmode="decimal" ${t === 'scale' ? 'min="0" max="10" step="1"' : 'step="0.1"'} placeholder="空欄でOK">`).join('')}
      <label class="small t2" style="display:block;margin-top:8px">体調メモ</label><textarea class="field" id="bd-memo" rows="2"></textarea>
      <button class="btn block primary" style="margin-top:10px" onclick="addBody()">記録する</button></div>
    <div class="label" style="margin-top:12px">月ごとの平均</div>${bodyTrends()}
    <div class="label" style="margin-top:12px">記録</div>
    ${list.slice(0, 40).map(b => `<div class="list-row"><span class="grow small"><b>${fmtDate(b.date)}</b><br>${BODY_FIELDS.filter(([k]) => b[k] !== '' && b[k] != null).map(([k, l]) => `${l} ${b[k]}`).join('・')}${b.memo ? `<br><span class="t2">${esc(b.memo)}</span>` : ''}</span>
      <button class="btn sm" onclick="if(confirm('削除しますか？')){S.body=S.body.filter(x=>x.id!=='${b.id}');persist();openBody();render()}">削除</button></div>`).join('') || '<div class="empty">まだ記録がありません</div>'}`);
}
function addBody() {
  const rec = {id: uid(), date: document.getElementById('bd-date').value || today(), memo: document.getElementById('bd-memo').value.slice(0, 500)};
  let any = !!rec.memo;
  BODY_FIELDS.forEach(([k]) => { const v = document.getElementById('bd-' + k).value; rec[k] = v === '' ? '' : +v; if (v !== '') any = true; });
  if (!any) { toast('記録したい項目を1つ以上入れてください'); return; }
  S.body.push(rec); persist(); openBody(); render(); toast('記録しました');
}
function bodyTrends() {
  const months = [...new Set(S.body.map(b => b.date.slice(0, 7)))].sort();
  if (!months.length) return '<div class="empty">記録が少ないため、まだ傾向は表示できません</div>';
  const rows = BODY_FIELDS.map(([k, l, u]) => {
    const vals = months.map(m => { const v = S.body.filter(b => b.date.startsWith(m) && b[k] !== '' && b[k] != null).map(b => +b[k]); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; });
    if (vals.every(v => v == null)) return '';
    const n = S.body.filter(b => b[k] !== '' && b[k] != null).length;
    return `<div class="ex"><div class="row"><b class="grow">${l}</b><span class="small t2">${n}件の記録</span></div>
      <div class="small t2">${months.map((m, i) => vals[i] == null ? '' : `${+m.slice(5)}月 ${vals[i].toFixed(1)}`).filter(Boolean).join('　')}</div>
      ${n < 3 ? '<div class="small muted">記録が少ないため、傾向はまだ判断できません</div>' : (vals.filter(v => v != null).length > 1 ? spark(vals.filter(v => v != null)) : '')}</div>`;
  }).join('');
  return rows || '<div class="empty">記録が少ないため、まだ傾向は表示できません</div>';
}

// ── 自分のメニュー ──
function openMyMenus() {
  openSheet(`<h3 style="font-size:20px">🩺 自分のメニュー</h3>
    <div class="small t2">肩のリハビリ運動などは、医療機関や整体で確認した内容を登録してください。アプリはその内容を確認していません。</div>
    <button class="btn block primary" style="margin:10px 0" onclick="editCustom()">＋ 新しく登録する</button>
    ${S.customMenus.map(m => `<div class="list-row"><span class="tag ${m.kind === 'train' ? 'pink' : 'green'} tint ink">${m.kind === 'train' ? 'トレ' : 'ケア'}</span>
      <span class="grow">${esc(m.name)}</span><button class="btn sm" onclick="showMenu(menuById('${m.id}'),true)">開く</button></div>`).join('') || '<div class="empty">まだ登録がありません</div>'}
    <div class="label" style="margin-top:14px">お気に入り</div>
    ${S.favorites.map(id => menuById(id)).filter(Boolean).map(m => `<div class="list-row"><span class="grow">${m.icon || ''} ${esc(m.name)}</span>
      <button class="btn sm" onclick="showMenu(menuById('${m.id}'),true)">開く</button></div>`).join('') || '<div class="empty">メニューの☆から登録できます</div>'}
    <div class="label" style="margin-top:14px">すべてのメニュー</div>
    ${[...TRAIN_MENUS, ...CARE_MENUS].map(m => `<div class="list-row"><span class="tag ${m.kind === 'train' ? 'pink' : 'green'} tint ink">${m.kind === 'train' ? 'トレ' : 'ケア'}</span>
      <span class="grow">${m.icon} ${esc(m.name)}</span><button class="btn sm" onclick="showMenu(menuById('${m.id}'),true)">開く</button></div>`).join('')}`);
}
function editCustom(id) {
  const m = id ? S.customMenus.find(x => x.id === id) : {...EXPERT_TEMPLATE, name: '', how: ''};
  openSheet(`<h3 style="font-size:20px">${id ? 'メニューを編集' : 'メニューを登録'}</h3>
    <label class="small t2">名前</label><input class="field" id="cm-name" value="${esc(m.name)}" placeholder="例：肩の振り子運動（整体で確認）">
    <label class="small t2">種類</label><select class="field" id="cm-kind"><option value="care" ${m.kind === 'care' ? 'selected' : ''}>ちょこケア</option><option value="train" ${m.kind === 'train' ? 'selected' : ''}>ちょこトレ</option></select>
    <label class="small t2">数え方</label><select class="field" id="cm-unit"><option value="secs" ${m.unit === 'secs' ? 'selected' : ''}>時間</option><option value="reps" ${m.unit === 'reps' ? 'selected' : ''}>回数</option></select>
    <div class="row"><div class="grow"><label class="small t2">回数</label><input class="field" id="cm-reps" type="number" value="${m.reps || 10}"></div>
      <div class="grow"><label class="small t2">時間（秒）</label><input class="field" id="cm-secs" type="number" value="${m.secs || 60}"></div></div>
    <label class="small t2">部位</label><div class="row wrapx" style="gap:6px" id="cm-parts">${Object.entries(PARTS).map(([k, l]) =>
      `<button class="chip ${m.parts.includes(k) ? 'on' : ''}" data-p="${k}" onclick="this.classList.toggle('on')">${l}</button>`).join('')}</div>
    <label class="small t2">やり方</label><textarea class="field" id="cm-how" rows="3">${esc(m.how)}</textarea>
    <label class="small t2">力加減</label><input class="field" id="cm-force" value="${esc(m.force)}">
    <label class="small t2">注意点</label><textarea class="field" id="cm-caution" rows="2">${esc(m.caution)}</textarea>
    <label class="small t2">教わった先（任意）</label><input class="field" id="cm-from" value="${esc(m.from || '')}" placeholder="例：〇〇整体院">
    <div class="actions"><button class="btn block primary" onclick="saveCustom('${id || ''}')">保存</button>
      ${id ? `<button class="btn block" onclick="if(confirm('削除しますか？')){S.customMenus=S.customMenus.filter(x=>x.id!=='${id}');persist();openMyMenus()}">削除</button>` : ''}</div>`);
}
function saveCustom(id) {
  const v = k => document.getElementById('cm-' + k).value;
  const name = v('name').trim(); if (!name) { toast('名前を入れてください'); return; }
  const parts = [...document.querySelectorAll('#cm-parts .chip.on')].map(b => b.dataset.p);
  const kind = v('kind');
  const m = {...EXPERT_TEMPLATE, id: id || 'u-' + uid(), custom: true, kind, color: kind === 'train' ? 'pink' : 'green',
    char: kind === 'train' ? 'muscle' : 'scapula', icon: '🩺', name: name.slice(0, 40), unit: v('unit'),
    reps: Math.max(1, +v('reps') || 1), secs: Math.max(15, +v('secs') || 60), repsRange: '自分で設定', parts: parts.length ? parts : ['shoulder'],
    how: v('how').slice(0, 600), force: v('force').slice(0, 200), caution: v('caution').slice(0, 400), from: v('from').slice(0, 60),
    evNote: '利用者が登録したメニューです。内容はアプリでは確認していません。' + (v('from') ? `（教わった先：${v('from').slice(0, 60)}）` : '')};
  const i = S.customMenus.findIndex(x => x.id === m.id);
  i >= 0 ? S.customMenus.splice(i, 1, m) : S.customMenus.push(m);
  delete S.overrides[m.id];
  persist(); openMyMenus(); toast('保存しました');
}

// ── お知らせ（Web Push）──
// サーバーに送るのは、端末ID・通知の宛先・最後に記録した時刻・日数だけ。記録の中身は送らない。
function isStandalone() { return navigator.standalone === true || matchMedia('(display-mode: standalone)').matches; }
function pushSupported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
function notifyCard() {
  const n = S.notify, ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  let body;
  if (!pushSupported()) {
    body = ios && !isStandalone()
      ? '<div class="small">iPhone では、Safari の共有ボタン →「ホーム画面に追加」で追加したアプリから開くと使えます。</div>'
      : '<div class="small">このブラウザでは通知を使えません。</div>';
  } else if (!n.enabled) {
    body = `<div class="small t2" style="margin-bottom:8px">決めた日数のあいだ記録がない時だけ、13時ごろに1回お知らせします。送るのは「最後に記録した時刻」だけで、記録の中身は送りません。</div>
      ${daysSeg()}<button class="btn block primary" style="margin-top:10px" onclick="enableNotify()">お知らせを受け取る</button>`;
  } else {
    body = `<div class="small" style="margin-bottom:8px">✅ オン：記録がない日が続いたら、13時ごろにお知らせします。</div>${daysSeg()}
      <div class="row" style="margin-top:10px"><button class="btn grow" onclick="testNotify()">テスト通知</button><button class="btn grow" onclick="disableNotify()">止める</button></div>`;
  }
  return `<div class="card"><div class="label">🔔 お知らせ</div>${body}</div>`;
}
function daysSeg() {
  return `<div class="small t2" style="margin-bottom:4px">何日記録がなかったら？</div><div class="seg">${[[1, '今日まだ'], [2, '2日'], [3, '3日']].map(([d, l]) =>
    `<button class="${S.notify.days === d ? 'on' : ''}" onclick="setNotifyDays(${d})">${l}</button>`).join('')}</div>`;
}
async function notifyApi(body) {
  const r = await fetch('/api/notify', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'HTTP ' + r.status);
  return d;
}
function b64ToBytes(s) { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(b, c => c.charCodeAt(0)); }
function lastRecordTs() {
  const ts = [...S.logs.map(l => l.ts || 0), ...S.gym.map(g => parseYmd(g.date).getTime() + 12 * 3600000)];
  return ts.length ? Math.min(Date.now(), Math.max(...ts)) : Date.now();
}
async function enableNotify() {
  try {
    if (await Notification.requestPermission() !== 'granted') { toast('通知が許可されませんでした（設定アプリから変更できます）'); return; }
    const reg = await navigator.serviceWorker.register('sw.js');
    await navigator.serviceWorker.ready;
    const {publicKey} = await (await fetch('/api/notify')).json();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey)});
    if (!S.notify.id) S.notify.id = (uid() + uid()).replace(/[^a-z0-9]/g, '').slice(0, 24);
    await notifyApi({action: 'subscribe', id: S.notify.id, subscription: sub.toJSON(), days: S.notify.days, last: lastRecordTs()});
    S.notify.enabled = true; persist(); render(); toast('お知らせをオンにしました');
  } catch (e) { toast('オンにできませんでした：' + e.message); }
}
async function disableNotify() {
  try {
    if (S.notify.id) await notifyApi({action: 'unsubscribe', id: S.notify.id}).catch(() => {});
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg && await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe();
  } catch (e) {}
  S.notify.enabled = false; persist(); render(); toast('お知らせを止めました');
}
async function setNotifyDays(d) {
  S.notify.days = d; persist(); render();
  if (S.notify.enabled) notifyApi({action: 'settings', id: S.notify.id, days: d}).catch(e => toast('保存できませんでした：' + e.message));
}
async function testNotify() {
  try { const r = await notifyApi({action: 'test', id: S.notify.id}); toast(r.ok ? 'テスト通知を送りました' : '送れませんでした（' + r.status + '）'); }
  catch (e) { toast('送れませんでした：' + e.message); }
}
function notifyPing() { if (S.notify.enabled && S.notify.id) notifyApi({action: 'ping', id: S.notify.id}).catch(() => {}); }

// ── バックアップ ──
function exportJson() {
  const blob = new Blob([JSON.stringify(S, null, 2)], {type: 'application/json'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `karada-lab-${today()}.json`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('書き出しました');
}
function importJson(input) {
  const f = input.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const d = JSON.parse(r.result);
      if (!d || d.v !== 1 || !Array.isArray(d.logs) || !Array.isArray(d.gym)) throw new Error('形式が違います');
      if (!confirm('今の記録を、このファイルの内容で置き換えますか？')) return;
      S = d; const f2 = freshState(); for (const k in f2) if (S[k] === undefined) S[k] = f2[k];
      persist(); render(); toast('読み込みました');
    } catch (e) { toast('読み込めませんでした：' + e.message); }
  };
  r.readAsText(f); input.value = '';
}

// ───────────── 起動 ─────────────
load();
render();
