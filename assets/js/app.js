'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hm = d => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
const addDays = (n, from = new Date()) => { const d = new Date(from); d.setDate(d.getDate() + n); return ymd(d); };
const today = () => ymd(new Date());
const md = day => `${+day.slice(5, 7)}/${+day.slice(8)}`;
const WD = '日月火水木金土';
const clockHtml = d => `${String(d.getHours()).padStart(2, '0')}<span class="colon">:</span>${String(d.getMinutes()).padStart(2, '0')}`;
const validUrl = u => /^https:\/\/script\.google\.com\/(a\/(macros\/)?[^/]+\/)?(macros\/)?s\/[\w-]+\/exec$/.test(u);
/* 画面に html を入れる(変化がなければ触らない) */
const put = (sel, html) => { const el = $(sel); if (el._html !== html) { el._html = html; el.innerHTML = html; } };

const demo = new URLSearchParams(location.search).has('demo');
let conn = load('conn2', { url: '', token: '' });
let cache = demo ? demoData() : load('cache2', { day: '', items: [], events: [], syncedAt: '', syncError: '' });
const OUTFITS = ['いつもの服', 'おでかけ', '和装'];
let outfit = load('outfit', 1);
if (![1, 2, 3].includes(outfit)) outfit = 1;
const BGS = { heart: 'ハート', ribbon: 'リボン', check: 'チェック', plain: 'シンプル', room: '部屋', snow: '雪の街', park: '公園', bar: 'バー' };
const PICTURES = ['room', 'snow', 'park', 'bar'];
let backdrop = load('backdrop', 'heart');
let hidden = load('hiddenStatus', []);
const bgImage = (k, thumb) => k === 'plain' ? 'none' : PICTURES.includes(k) ? `url(assets/bg/${thumb ? 'th' : 'bg'}_${k}.webp)` : `url(assets/bg/pat_${k}.svg)`;
let view = 'home', month = new Date(), picked = today(), talk = 0, pending = 0, queue = Promise.resolve();
let kindFilter = 'all', eventFilter = 'all', busy = 0;
const months = {};

/* ---------- お試し用の架空データ ---------- */
function demoData() {
  const at = (n, h, m = 0) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(h, m, 0, 0); return d.toISOString(); };
  const it = (key, kind, title, project, n, x = {}) => ({ key, kind, title, project, due: n === null ? null : addDays(n), status: kind === 'manual' ? '' : '未対応', priority: kind === 'issue' ? '中' : '', url: kind === 'manual' ? '' : 'https://example.backlog.jp/view/' + key, role: 'assigned', done: null, todayMark: false, handled: false, memo: '', ...x });
  const ev = (title, n, h, m, len, work) => ({ title, allDay: false, start: at(n, h, m), end: at(n, h, m + len), ...(work ? { work } : {}) });
  const w = (code, env, mine) => ({ code, env, period: md(today()) + ' 18:00〜19:00', requester: 'sato', worker: mine ? 'demo' : 'suzuki', note: 'サンプルの説明です。\n手順書のとおりに適用します。', mine });
  return {
    day: today(), syncedAt: new Date().toISOString(), syncError: '',
    items: [
      it('DEMO-12', 'issue', 'ログイン画面の表示崩れを直す', 'サンプル案件A', -3, { priority: '高', status: '処理中' }),
      it('DEMO-18', 'issue', '月次レポートの出力項目を追加', 'サンプル案件B', 0),
      it('DEMO-21', 'issue', '検証環境の証明書を更新する', 'サンプル案件A', 4),
      it('DEMO-25', 'issue', '手順書の見直し', '社内', null, { status: '処理済み' }),
      it('DEMO/web#7', 'pr', '検索条件の保存に対応', 'web', null, { status: 'Open' }),
      it('DEMO/web#9', 'pr', '一覧の読み込みを速くする', 'web', null, { status: 'Open', role: 'created' }),
      it('m1', 'manual', '見積書を送る', 'C社', 0, { todayMark: true }),
      it('m2', 'manual', 'メール返信', 'B社', 0, { done: today() }),
      it('m3', 'manual', '打ち合わせ日程の調整', 'C社', 2),
    ],
    events: [
      ev('朝会', 0, 10, 0, 15), ev('定例ミーティング', 0, 14, 0, 60), ev('レビュー会', 0, 16, 30, 30),
      ev('【サンプル様】KEN環境適用作業', 0, 18, 0, 60, w('DEMO-30', 'KEN', true)),
      ev('【見本様】HON環境適用作業', 0, 19, 0, 30, w('DEMO-31', 'HON', false)),
      ev('打ち合わせ', 1, 11, 0, 30), { title: '全社休業日', allDay: true, start: addDays(10), end: addDays(10) },
    ],
  };
}

/* ---------- 通信: 画面を先に書き換え、順番に送る ---------- */
async function request(body) {
  const res = await fetch(conn.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...body, token: conn.token }) });
  const r = await res.json();
  if (!res.ok || !r.ok || !Array.isArray(r.items)) throw new Error(r.error || 'HTTP ' + res.status);
  return r;
}
function adopt(r) {
  cache = { day: today(), items: r.items, events: r.events, syncedAt: r.syncedAt, syncError: r.syncError };
  save('cache2', cache); render();
}
const connected = () => conn.url && conn.token;
const errorText = e => e.message === 'auth' ? '合言葉が違います。設定を確認してください' : '接続できませんでした。前回の内容を表示しています';
function setBusy(n) { busy += n; $('#app').classList.toggle('busy', busy > 0); }
async function refresh(op = 'data', say = false) {
  if (demo || !connected() || pending || busy) return;
  const used = conn;
  setBusy(1);
  if (say) toast('更新しています…', 60000);
  try {
    const r = await request({ op });
    if (used === conn && !pending) { Object.keys(months).forEach(k => delete months[k]); adopt(r); }
    if (say) toast(r.syncError ? 'Backlog の取得に失敗しました。前回の内容です' : '最新にしました');
  } catch (e) { if (used === conn) toast(errorText(e)); }
  finally { setBusy(-1); }
}
function send(body, change) {
  change(); render();
  if (demo) return;
  save('cache2', cache); pending++;
  const used = conn;
  queue = queue.then(async () => {
    try { const r = await request(body); pending--; if (!pending && used === conn) adopt(r); }
    catch (e) { pending--; toast(e.message === 'auth' ? errorText(e) : '保存できませんでした。通信を確認してください'); if (!pending) refresh(); }
  });
}
let toastTimer;
function toast(text, ms = 2800) { const t = $('#toast'); t.textContent = text; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, ms); }

/* ---------- 状態 ---------- */
/* 日付が変わったら「今日やる」「今日は対応した」は戻る */
function items() {
  const fresh = cache.day === today();
  return cache.items.filter(i => !(i.kind === 'issue' && hidden.includes(i.status)))
    .map(i => fresh ? i : { ...i, todayMark: false, handled: false });
}
const isDone = i => !!i.done || i.handled;
const isLate = i => !isDone(i) && i.due && i.due < today();
const isReview = i => !isDone(i) && i.kind === 'pr' && i.role === 'assigned';
const forToday = i => i.todayMark || i.due === today();
const byDue = (a, b) => (a.due || '9').localeCompare(b.due || '9') || a.title.localeCompare(b.title, 'ja');
function summary() {
  const all = items(), list = all.filter(i => forToday(i) || i.done === today() || i.handled);
  return { total: list.length, done: list.filter(isDone).length, late: all.filter(isLate).length, review: all.filter(isReview).length };
}
const eventDay = e => e.allDay ? e.start : ymd(new Date(e.start));
const onDay = (e, day) => e.allDay ? e.start <= day && day <= (e.end || e.start) : eventDay(e) === day;
const eventsOn = (day, events = cache.events) => events.filter(e => onDay(e, day)).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start));
const isPast = e => e.allDay ? (e.end || e.start) < today() : new Date(e.end) < new Date();
const timeText = e => e.allDay ? '終日' : `${hm(new Date(e.start))}〜${hm(new Date(e.end))}`;
const nextEvent = () => eventsOn(today()).find(e => !e.allDay && !isPast(e));

function lines() {
  if (!demo && !connected()) return ['はじめまして！\n設定から接続してくださいね'];
  const s = summary(), now = new Date(), h = now.getHours(), n = nextEvent(), out = [];
  if (n) {
    const min = Math.ceil((new Date(n.start) - now) / 60000);
    if (min > 0 && min <= 15) out.push(`あと${min}分で予定です！\n${n.title}`);
  }
  if (s.total && s.done === s.total) out.push('今日の分は全部終わりましたね！\nおつかれさまです♪', 'すごいです！\nゆっくり休んでくださいね');
  else {
    if (s.late) out.push('期限切れが ' + s.late + '件あります\nひとつずつ片付けましょう');
    if (s.review) out.push('レビュー待ちが ' + s.review + '件！\n忘れないうちに見ましょう');
    if (s.total - s.done) out.push('今日の分は あと' + (s.total - s.done) + '件\n一緒にがんばりましょ♪');
    out.push(h < 11 ? 'おはようございます！\n今日もがんばりましょ♪' : h >= 18 ? '今日も一日\nおつかれさまです♪' : '自分のペースで\n進めていきましょ♪', 'こまめに休憩も\n忘れないでくださいね');
  }
  return out;
}
/* 1:いつも 2:期限切れ 3:完了 4:18時以降 */
function pose() {
  const s = summary();
  return s.total && s.done === s.total ? 3 : s.late ? 2 : new Date().getHours() >= 18 ? 4 : 1;
}

/* ---------- 部品 ---------- */
function dueTag(i) {
  if (isDone(i)) return `<span class="tag">${i.done ? '完了' : '対応済み'}</span>`;
  if (!i.due) return isReview(i) ? '<span class="tag today">レビュー</span>' : '';
  const days = Math.round((new Date(i.due) - new Date(today())) / 864e5);
  return days < 0 ? `<span class="tag late">${md(i.due)} 期限切れ</span>` : `<span class="tag ${days === 0 ? 'today' : ''}">${days === 0 ? '今日' : days === 1 ? '明日' : md(i.due)}</span>`;
}
const checkButton = i => `<button class="ck" data-check="${esc(i.key)}" aria-label="${isDone(i) ? '元に戻す' : i.kind === 'manual' ? '完了にする' : '今日は対応した'}: ${esc(i.title)}"><img src="assets/ui/${isDone(i) ? 'check_on' : 'check_off'}.webp" alt=""></button>`;
function row(i) {
  const meta = i.kind === 'manual' ? i.project : [i.kind === 'pr' ? (i.role === 'created' ? '自分のPR' : 'PR') : i.key, i.status, i.project].filter(Boolean).join(' ・ ');
  return `<div class="fr card task ${isDone(i) ? 'done' : ''}">${checkButton(i)}
    <button class="tx" data-open="${esc(i.key)}"><span class="t">${esc(i.title)}</span><span class="p"><img src="assets/icons/i_${i.kind}.webp" alt=""><span>${esc(meta)}${i.memo ? ' ・ メモあり' : ''}</span></span></button>
    <div class="end">${dueTag(i)}<button class="star ${i.todayMark ? 'on' : ''}" data-star="${esc(i.key)}" aria-pressed="${i.todayMark}" aria-label="今日やる: ${esc(i.title)}"><img src="assets/icons/i_star.webp" alt=""></button></div></div>`;
}
const eventRef = e => esc([e.start, e.end, e.title].join('|'));
function eventCard(e) {
  const w = e.work;
  return `<button class="fr card ev ${w && w.mine ? 'mine' : ''} ${isPast(e) ? 'past' : ''}" data-event="${eventRef(e)}">
    <img src="assets/icons/i_${w ? 'work' : 'meeting'}.webp" alt="${w ? '作業' : '予定'}">
    <span class="tx"><span class="t">${esc(e.title)}</span><span class="p">${timeText(e)}${w ? ' ・ 作業者 ' + esc(w.worker) : ''}</span></span>
    ${w && w.mine ? '<span class="tag mine">自分</span>' : ''}</button>`;
}
function groups(list) {
  const rest = [...list].sort(byDue);
  const take = test => { const hit = rest.filter(test); hit.forEach(i => rest.splice(rest.indexOf(i), 1)); return hit; };
  const done = take(isDone);
  return [['今日やる', take(forToday)], ['期限切れ', take(isLate), 'late'], ['レビュー待ち', take(isReview)], ['これから', take(i => i.due)], ['期限なし', rest.splice(0)], ['完了・今日は対応した', done]];
}

/* ---------- 描画 ---------- */
function renderChrome() {
  const now = new Date(), s = summary(), full = s.total ? Math.floor(s.done / s.total * 5) : 0;
  $('#date').textContent = `${now.getMonth() + 1}月${now.getDate()}日 (${WD[now.getDay()]})`;
  put('#hearts', Array.from({ length: 5 }, (_, i) => `<img src="assets/ui/${i < full ? 'heart_on' : 'heart_off'}.webp" alt="">`).join(''));
  $('#hearts').setAttribute('aria-label', `今日の進み ${s.done}/${s.total}`);
  $('.face').style.backgroundImage = `url(assets/chara/o${outfit}_3.webp)`;
  for (const sel of ['#dressface', '#wdressface']) $(sel).style.backgroundImage = `url(assets/chara/o${outfit % 3 + 1}_3.webp)`;
  const b = $('#navbadge'); b.hidden = !s.late; b.textContent = s.late;
}
/* キャラの動き: まばたき・口パクの差分画像があるポーズだけで動く(なければ静止画のまま) */
const loaded = {};
/* 差分画像を置いたポーズだけ書く。v=あるパーツ(まばたきが要らないポーズは外す)、
   hair=前の髪の絵の位置と大きさ(900×900の元絵の中のピクセル)。後ろ髪だけは全ポーズ共通 */
const ANIM = {
  o1_1: { v: ['blink', 'm1', 'm2'], hair: { x: 275, y: 188, w: 402, h: 369 } },
  o1_2: { v: ['blink', 'm1', 'm2'], hair: { x: 275, y: 180, w: 399, h: 374 } },
  o1_3: { v: ['m1', 'm2'], hair: { x: 250, y: 137, w: 409, h: 402 } },
  o1_4: { v: ['blink', 'm1', 'm2'], hair: { x: 274, y: 137, w: 399, h: 415 } },
};
const baseFile = () => `assets/chara/o${outfit}_${pose()}`;
const poseKey = () => baseFile().split('/').pop();
/* 髪は3層: 後ろ髪(体の後ろ・共通)・体(静止)・前の髪(体の前・ポーズごと)。髪の2層だけコードで動かす */
const BACK = { cls: 'back', src: 'assets/chara/o1_1_back.webp', x: 281, y: 109, w: 386, h: 442, amp: 0.6, lag: 1.7 };
const HAIRS = {};
const hairOf = k => ANIM[k] ? (HAIRS[k] ||= { cls: 'hair', src: `assets/chara/${k}_hair.webp`, wsrc: `assets/chara/${k}_hair_w.png`, ...ANIM[k].hair, amp: 1, lag: 2.1 }) : null;
const layerOf = cv => cv.classList.contains('back') ? BACK : hairOf(poseKey());
const hairReady = k => !!(BACK.ok && hairOf(k)?.ok);
function loadLayer(L) {
  if (L.loading) return; L.loading = true;
  const done = () => { L.ok = !!L.imgOk && (!L.wsrc || !!L.wd); if (L.ok) still(); };
  L.img = new Image(); L.img.onload = () => { L.imgOk = true; done(); }; L.img.src = L.src;
  if (L.wsrc) {  // 顔・首に近い前の髪ほど動かさない目印(タイルごとの0〜255)
    const w = new Image();
    w.onload = () => { const c = document.createElement('canvas'); c.width = w.width; c.height = w.height; const g = c.getContext('2d'); g.drawImage(w, 0, 0); L.wd = g.getImageData(0, 0, w.width, w.height).data; L.ww = w.width; done(); };
    w.src = L.wsrc;
  }
}
function preload() {
  const k = poseKey(), a = ANIM[k]; if (!a) return;
  loadLayer(BACK); loadLayer(hairOf(k));
  ['', ...a.v.map(x => '_' + x)].forEach(x => ['', '_nh'].forEach(nh => {
    const f = `${baseFile()}${nh}${x}.webp`; if (f in loaded || (!nh && !x)) return;
    loaded[f] = false; const im = new Image(); im.onload = () => { loaded[f] = true; still(); }; im.src = f;
  }));
}
let frame = '';
/* 髪の絵の置き場所をポーズに合わせる(大きさが変わると中身は消える) */
function fit(cv, L) {
  if (cv.dataset.k === L.src) return;
  cv.dataset.k = L.src; cv.width = L.w; cv.height = L.h;
  Object.assign(cv.style, { left: L.x / 9 + '%', top: L.y / 9 + '%', width: L.w / 9 + '%', height: L.h / 9 + '%' });
}
/* 髪だけ別の絵にして、体は静止・髪はコードで揺らす(対応するポーズだけ) */
function setChara(sel) {
  preload();
  const img = $(sel + ' img'), base = baseFile(), k = poseKey();
  const nh = !!ANIM[k] && hairReady(k) && loaded[`${base}_nh.webp`];
  const part = frame && loaded[`${base}${nh ? '_nh' : ''}_${frame}.webp`] ? '_' + frame : '';
  const f = `${base}${nh ? '_nh' : ''}${part}.webp`;
  if (img.getAttribute('src') !== f) img.src = f;
  document.querySelectorAll(sel + ' canvas').forEach(c => { c.hidden = !nh; if (nh) fit(c, layerOf(c)); });
}
/* 髪のなびき: 髪の絵を小さなタイルに分け、根元から毛先へ波が伝わるようにずらす(さらさら) */
const HAIR_AMP = 14;  // 揺れの大きさ(髪の絵のピクセル数)。大きいほどよく揺れる
const TILE = { w: 8, h: 4 };
function makeTiles(L) {
  const c = document.createElement('canvas'); c.width = L.w; c.height = L.h;
  const g = c.getContext('2d'); g.drawImage(L.img, 0, 0);
  const px = g.getImageData(0, 0, L.w, L.h).data;
  L.tiles = [];
  for (let y = 0; y < L.h; y += TILE.h) for (let x = 0; x < L.w; x += TILE.w) {
    let any = false;
    for (let yy = y; yy < Math.min(y + TILE.h, L.h) && !any; yy++) for (let xx = x; xx < Math.min(x + TILE.w, L.w); xx++) if (px[(yy * L.w + xx) * 4 + 3] > 3) { any = true; break; }
    if (any) L.tiles.push([x, y, y / L.h, x / L.w, L.wd ? L.wd[((y >> 2) * L.ww + (x >> 3)) * 4] / 255 : 1]);
  }
}
function drawHair(cv, t) {
  const L = layerOf(cv);
  if (!L || cv.hidden || !L.ok || !cv.offsetParent) return;
  if (!L.tiles) makeTiles(L);
  fit(cv, L);
  const g = cv.getContext('2d'), amp = reduced.matches ? 0 : HAIR_AMP * L.amp;
  g.clearRect(0, 0, L.w, L.h);
  const gust = 0.7 + 0.3 * Math.sin(t / 3700);   // ときどき強く、ときどき弱く
  for (const [x, y, k, xn, free] of L.tiles) {
    const lag = k * L.lag - xn * 1.3;               // 根元から毛先へ、遅れて伝わる
    const wave = 0.68 * Math.sin(t / 760 - lag) + 0.32 * Math.sin(t / 330 - lag * 2.2 + 1);
    const dx = amp * gust * free * Math.pow(k, 1.1) * wave;
    g.drawImage(L.img, x, y, TILE.w + 1, TILE.h + 1, x + dx, y, TILE.w + 1, TILE.h + 1);
  }
}
let lastDraw = 0;
function hairLoop(t) {
  if (!document.hidden && t - lastDraw > (reduced.matches ? 1000 : 33)) { lastDraw = t; document.querySelectorAll('canvas.hair, canvas.back').forEach(c => drawHair(c, t)); }
  requestAnimationFrame(hairLoop);
}
const still = () => ['#chara', '#wchara'].forEach(setChara);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
function play(seq, ms) {
  if (reduced.matches || document.hidden) return;
  const my = playing = {}; let n = 0;
  (function step() { if (playing !== my) return; frame = seq[n++] ?? ''; still(); if (n <= seq.length) setTimeout(step, ms); else playing = null; })();
}
let playing = null;
const blink = () => { if (!playing) play(['blink', ''], 160); setTimeout(blink, 3000 + Math.random() * 3500); };
const speak = () => play(['m1', 'm2', 'm1', 'm2', 'm1', '', 'm1', 'm2', 'm1', ''], 130);
const sayLine = () => { const l = lines(); return l[talk % l.length]; };
let lastLine = null;
function noteLine(text) { if (lastLine !== null && lastLine !== text) speak(); lastLine = text; }
function renderHome() {
  const s = summary(), now = new Date();
  put('#clock', clockHtml(now));
  put('#count', `<div class="row">今日のタスク<b>${s.done}/${s.total}</b></div><div class="bar"><i style="width:${s.total ? s.done / s.total * 100 : 0}%"></i></div>`);
  const n = nextEvent(), works = eventsOn(today()).filter(e => e.work), mine = works.filter(e => e.work.mine).length;
  put('#next', (n ? `<b>${hm(new Date(n.start))}</b>${esc(n.title)}` : 'このあとの予定はありません') + (works.length && !n ? `（今日の作業 ${works.length}件${mine ? '・自分 ' + mine : ''}）` : ''));
  for (const [sel, count] of [['#alert', s.late], ['#review', s.review]]) { const el = $(sel); el.hidden = !count; el.querySelector('.badge').textContent = count; }
  const k = BGS[backdrop] ? backdrop : 'heart', fx = $('#bgfx'), pic = PICTURES.includes(k);
  fx.hidden = k === 'plain';
  Object.assign(fx.style, { backgroundImage: bgImage(k), backgroundSize: pic ? 'cover' : '', backgroundPosition: pic ? 'center' : '', inset: pic ? '0' : '', animation: pic ? 'none' : '' });
  setChara('#chara');
  { const t = sayLine(); $('#line').textContent = t; noteLine(t); }
}
function renderWide() {
  const s = summary(), now = new Date();
  setChara('#wchara');
  put('#wclock', `${now.getMonth() + 1}月${now.getDate()}日 (${WD[now.getDay()]})<b>${clockHtml(now)}</b>`);
  { const t = sayLine(); $('#wline').textContent = t; noteLine(t); }
  put('#wstat', [s.late ? `<button class="alert" data-go="tasks">期限切れ ${s.late}件</button>` : '', s.review ? `<button data-go="tasks">レビュー待ち ${s.review}件</button>` : ''].join(''));
  $('#wdate').textContent = `${md(today())} (${WD[now.getDay()]})`;
  put('#wevents', eventsOn(today()).map(e => `<button class="wev ${e.work && e.work.mine ? 'mine' : ''} ${isPast(e) ? 'past' : ''}" data-event="${eventRef(e)}"><small>${timeText(e)}${e.work ? (e.work.mine ? ' ・ 自分の作業' : ' ・ 作業') : ''}</small>${esc(e.title)}</button>`).join('') || '<p class="empty">今日の予定はありません</p>');
  put('#wprog', `<div class="bar"><i style="width:${s.total ? s.done / s.total * 100 : 0}%"></i></div>${s.done}/${s.total}`);
  const all = items();
  const list = [...all.filter(i => !isDone(i) && forToday(i)).sort(byDue), ...all.filter(i => isLate(i) && !forToday(i)).sort((a, b) => b.due.localeCompare(a.due)), ...all.filter(i => isReview(i) && !forToday(i) && !isLate(i)), ...all.filter(i => i.done === today() || i.handled)];
  put('#wlist', list.map(i => `<div class="wrow ${isDone(i) ? 'done' : ''}">${checkButton(i)}<button class="tx" data-open="${esc(i.key)}"><span class="t">${esc(i.title)}</span></button>${isLate(i) ? '<span class="tag late">切</span>' : ''}</div>`).join('') || '<p class="empty">今日のタスクはありません</p>');
}
const closeButton = () => '<button class="closebtn" data-go="home">閉じる</button>';
function renderTasks() {
  const all = items().filter(i => kindFilter === 'all' || i.kind === kindFilter);
  const chips = [['all', 'すべて'], ['issue', '課題'], ['pr', 'プルリク'], ['manual', '手入力']].map(([k, n]) => `<button class="${kindFilter === k ? 'on' : ''}" data-kind="${k}">${n}</button>`).join('');
  put('#tasks', closeButton() + `<div class="filters">${chips}</div><div class="center"><button class="btn pink" data-act="new"><span>＋ タスクを追加</span></button></div>` +
    (groups(all).map(([name, list, cls]) => list.length ? `<h2 class="${cls || ''}">${name}（${list.length}）</h2>${list.map(row).join('')}` : '').join('') || '<p class="empty">タスクはありません</p>'));
}
/* 表示中の月が、ふだん受け取る範囲の外なら、その月の予定を取りに行く */
function eventsFor(y, m) {
  const first = ymd(new Date(y, m, 1)), last = ymd(new Date(y, m + 1, 0));
  if (demo || !connected() || (first >= addDays(-7) && last <= addDays(45))) return cache.events;
  const key = first.slice(0, 7);
  if (!months[key]) {
    months[key] = { events: null };
    request({ op: 'data', from: first, to: last }).then(r => { months[key].events = r.events; render(); }).catch(e => { delete months[key]; toast(errorText(e)); });
  }
  return months[key].events || cache.events;
}
function shownEvents() {
  return eventsFor(month.getFullYear(), month.getMonth()).filter(e => eventFilter === 'all' || (eventFilter === 'work') === !!e.work);
}
function renderCalendar() {
  const y = month.getFullYear(), m = month.getMonth();
  const first = new Date(y, m, 1).getDay(), len = new Date(y, m + 1, 0).getDate();
  const all = items(), dues = new Set(all.filter(i => !isDone(i)).map(i => i.due)), events = shownEvents();
  let cells = [...WD].map(w => `<small>${w}</small>`).join('') + '<span></span>'.repeat(first);
  for (let d = 1; d <= len; d++) {
    const k = ymd(new Date(y, m, d));
    const mine = events.some(e => e.work && e.work.mine && onDay(e, k));
    cells += `<button class="day ${k === today() ? 'today' : ''} ${k === picked ? 'sel' : ''}" data-day="${k}">${d}${mine ? '<i class="mine"></i>' : dues.has(k) ? '<i></i>' : ''}</button>`;
  }
  const chips = [['all', 'すべて'], ['work', '作業'], ['meet', '会議など']].map(([k, n]) => `<button class="${eventFilter === k ? 'on' : ''}" data-evfilter="${k}">${n}</button>`).join('');
  const dayEvents = eventsOn(picked, events), due = all.filter(i => i.due === picked);
  put('#calendar', closeButton() + `<div class="filters">${chips}</div>
    <div class="calside"><div class="fr card cal"><div class="calhead"><button data-month="-1" aria-label="前の月">‹</button>${y}年${m + 1}月<button data-month="1" aria-label="次の月">›</button></div><div class="grid">${cells}</div></div>
    <p class="note" style="text-align:center">赤い線は自分の作業、点はタスクの締切</p></div>
    <div class="daylist"><h2>${md(picked)} (${WD[new Date(picked + 'T00:00').getDay()]}) の予定</h2>${dayEvents.map(eventCard).join('') || '<p class="empty">予定はありません</p>'}
    ${due.length ? `<h2>この日が締切</h2>${due.map(row).join('')}` : ''}
    <div class="center"><button class="btn pink" data-new="${picked}"><span>＋ この日に追加</span></button></div></div>`);
}
function renderSettings() {
  if ($('#settings').contains(document.activeElement)) return;
  const statuses = [...new Set(cache.items.filter(i => i.kind === 'issue').map(i => i.status))].sort();
  const synced = cache.syncedAt ? new Date(cache.syncedAt) : null;
  put('#settings', closeButton() + `<div class="fr card panel" style="margin:0 auto;max-height:none"><div class="scroll">
    <h3>接続</h3>
    <label for="api">GAS の URL（/exec で終わるもの）</label>
    <input type="url" id="api" autocomplete="off" placeholder="https://script.google.com/…/exec" value="${esc(conn.url)}">
    <label for="token">合言葉（スクリプトプロパティの APP_TOKEN）</label>
    <input type="password" id="token" autocomplete="off" value="${esc(conn.token)}">
    <p class="note">この端末の中だけに保存します。チャットや公開の場所に貼らないでください。</p>
    <div class="center"><button class="btn pink" data-act="connect"><span>接続する</span></button>
    ${demo ? '<button class="btn white" data-act="leave"><span>お試しを終了</span></button>' : connected() ? '<button class="btn white" data-act="forget"><span>接続を解除</span></button>' : '<button class="btn white" data-act="trial"><span>お試しで見る</span></button>'}</div>
    ${connected() ? '<div class="center" style="margin-top:6px"><button class="btn white" data-act="sync"><span>Backlogを今すぐ取り直す</span></button></div><p class="note">Backlog は10分ごとに自動で取り込まれます。取り直しは数十秒かかります。</p>' : ''}
    ${synced ? `<p class="note">Backlog の最終取得: ${synced.getMonth() + 1}/${synced.getDate()} ${hm(synced)}</p>` : ''}
    ${cache.syncError ? `<p class="note err">取得エラー: ${esc(cache.syncError)}</p>` : ''}
    ${statuses.length ? `<h3 style="margin-top:18px">表示する課題の状態</h3><div class="chips">${statuses.map(x => `<button class="${hidden.includes(x) ? 'off' : ''}" data-status="${esc(x)}" aria-pressed="${!hidden.includes(x)}">${esc(x)}</button>`).join('')}</div><p class="note">タップで隠します。この端末だけの設定で、ウィジェットの件数は変わりません。</p>` : ''}
  </div></div>`);
}
const isWide = () => innerWidth >= 700 && innerWidth / innerHeight >= 1.5;
function layout() {
  const wide = isWide();
  document.body.classList.toggle('wide', wide);
  if (wide) $('#app').style.setProperty('--scale', Math.min(innerWidth / 1200, innerHeight / 500, 1.8));
}
function render() {
  const wide = document.body.classList.contains('wide');
  renderChrome();
  $('#home').hidden = view !== 'home';
  ['tasks', 'calendar', 'settings'].forEach(v => $('#' + v).hidden = v !== view);
  document.querySelectorAll('nav button').forEach(n => n.classList.toggle('on', n.dataset.go === view));
  if (wide) renderWide(); else if (view === 'home') renderHome();
  if (view !== 'home') ({ tasks: renderTasks, calendar: renderCalendar, settings: renderSettings })[view]();
}

/* ---------- シート ---------- */
function openSheet(html) { const s = $('#sheet'); s.innerHTML = `<div class="fr card panel" role="dialog" aria-modal="true"><div class="scroll">${html}</div></div>`; s.hidden = false; }
const closeSheet = () => { $('#sheet').hidden = true; $('#sheet').innerHTML = ''; };
const patch = (key, change) => () => cache.items = cache.items.map(i => i.key === key ? { ...i, ...change } : i);
/* 追加直後の仮IDは、サーバーの返事が来るまで操作しない */
function find(key) {
  if (!demo && key.startsWith('new:')) { toast('保存中です。少し待ってください'); return null; }
  return items().find(i => i.key === key);
}
/* 日付をまたいだ古いキャッシュに印を付けるときは、先に今日のものにそろえる */
function freshen() { if (cache.day !== today()) { cache.items = cache.items.map(i => ({ ...i, todayMark: false, handled: false })); cache.day = today(); } }
function toggleDone(i) {
  freshen();
  if (i.kind === 'manual') { const done = i.done ? '' : today(); send({ op: 'toggle', id: i.key, done }, patch(i.key, { done: done || null })); }
  else send({ op: 'mark', key: i.key, done: !i.handled }, patch(i.key, { handled: !i.handled }));
}
function toggleStar(i) { freshen(); send({ op: 'mark', key: i.key, today: !i.todayMark }, patch(i.key, { todayMark: !i.todayMark })); }

function formFields(v) {
  return `<label for="f-title">タスク名</label><input type="text" id="f-title" maxlength="500" required value="${esc(v.title)}">
    <label for="f-project">案件・プロジェクト名</label><input type="text" id="f-project" maxlength="500" value="${esc(v.project)}">
    <label for="f-due">締め切り</label><input type="date" id="f-due" value="${esc(v.due || '')}">
    <div class="chips">${[['今日', 0], ['明日', 1], ['来週', 7], ['なし', '']].map(([n, d]) => `<button type="button" data-due="${d === '' ? '' : addDays(d)}">${n}</button>`).join('')}</div>`;
}
function openNew(due) {
  openSheet(`<form autocomplete="off"><h3>タスクを追加</h3>${formFields({ title: '', project: '', due: due || today() })}
    <div class="center"><button class="btn pink" type="submit"><span>追加</span></button><button class="btn white" type="button" data-act="close"><span>やめる</span></button></div></form>`);
  $('#f-title').focus();
  $('#sheet form').onsubmit = e => {
    e.preventDefault();
    const title = $('#f-title').value.trim(), project = $('#f-project').value.trim(), date = $('#f-due').value;
    if (!title) return;
    if (!demo && !connected()) return toast('先に設定から接続してください');
    closeSheet();
    send({ op: 'add', title, project, due: date }, () => cache.items = [...cache.items, { key: 'new:' + Date.now(), kind: 'manual', title, project, due: date || null, done: null, todayMark: false, handled: false, memo: '' }]);
  };
}
function openItem(i) {
  const manual = i.kind === 'manual';
  const info = manual ? '' : `<h3>${esc(i.title)}</h3><dl>${[[i.kind === 'pr' ? 'プルリク' : '課題', i.key], ['プロジェクト', i.project], ['状態', i.status], ['優先度', i.priority], ['締切', i.due ? md(i.due) : ''], ['役割', i.kind === 'pr' ? (i.role === 'created' ? '自分が出した' : 'レビュー担当') : '']].filter(x => x[1]).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    ${/^https:\/\//.test(i.url) ? `<div class="center"><a class="btn white" href="${esc(i.url)}" target="_blank" rel="noopener noreferrer"><span>Backlogで開く ↗</span></a></div>` : ''}`;
  openSheet(`<form autocomplete="off">${manual ? '<h3>タスクの編集</h3>' + formFields(i) : info}
    <label for="f-memo">メモ（自分だけ）</label><textarea id="f-memo" maxlength="500">${esc(i.memo)}</textarea>
    <div class="chips"><button type="button" data-sheet="done">${isDone(i) ? '元に戻す' : manual ? '完了にする' : '今日は対応した'}</button><button type="button" data-sheet="star">${i.todayMark ? '「今日やる」を外す' : '★ 今日やる'}</button>${manual ? '<button type="button" data-sheet="delete">削除</button>' : ''}</div>
    ${manual ? '' : '<p class="note">Backlog は書き換えません。「対応した」は翌日に戻ります。</p>'}
    <div class="center"><button class="btn pink" type="submit"><span>保存</span></button><button class="btn white" type="button" data-act="close"><span>閉じる</span></button></div></form>`);
  let sure = false;
  const form = $('#sheet form');
  /* 入力中の内容を保存してから、ボタンの操作をする */
  const saveEdits = () => {
    const memo = $('#f-memo').value.trim(), now = find(i.key);
    if (!now) return false;
    if (manual) {
      const title = $('#f-title').value.trim(), project = $('#f-project').value.trim(), date = $('#f-due').value;
      if (!title) { toast('タスク名を入れてください'); return false; }
      if (title !== now.title || project !== now.project || date !== (now.due || '')) send({ op: 'update', id: i.key, title, project, due: date }, patch(i.key, { title, project, due: date || null }));
    }
    if (memo !== now.memo) { freshen(); send({ op: 'mark', key: i.key, memo }, patch(i.key, { memo })); }
    return true;
  };
  form.onsubmit = e => { e.preventDefault(); if (saveEdits()) closeSheet(); };
  form.querySelectorAll('[data-sheet]').forEach(b => b.onclick = () => {
    const what = b.dataset.sheet;
    if (what === 'delete') {
      if (!sure) { sure = true; b.textContent = '本当に削除'; return; }
      closeSheet(); return send({ op: 'delete', id: i.key }, () => cache.items = cache.items.filter(x => x.key !== i.key));
    }
    if (!saveEdits()) return;
    const now = find(i.key);
    closeSheet();
    if (what === 'done') toggleDone(now); else toggleStar(now);
  });
}
function openEvent(ref) {
  const all = [cache.events, ...Object.values(months).map(m => m.events || [])].flat();
  const e = all.find(x => [x.start, x.end, x.title].join('|') === ref);
  if (!e) return;
  const w = e.work;
  const rows = [['日時', `${md(eventDay(e))} ${timeText(e)}`], ...(w ? [['案件番号', w.code], ['環境', w.env], ['期間', w.period], ['依頼者', w.requester], ['作業者', w.worker && w.worker + (w.mine ? '（自分）' : '')], ['説明', w.note]] : [])];
  openSheet(`<h3>${esc(e.title)}</h3><dl>${rows.filter(x => x[1]).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    <div class="center"><button class="btn white" data-act="close"><span>閉じる</span></button></div>`);
}
function openWardrobe() {
  openSheet(`<h3>きせかえ</h3><div class="outfits">${OUTFITS.map((name, n) => `<button class="${outfit === n + 1 ? 'on' : ''}" data-outfit="${n + 1}"><img src="assets/chara/o${n + 1}_1.webp" alt="">${name}</button>`).join('')}</div>
    <h3 style="margin:14px 0 10px">はいけい（スマホ版）</h3><div class="bgs">${Object.entries(BGS).map(([k, name]) => `<button class="${backdrop === k ? 'on' : ''} ${PICTURES.includes(k) ? 'pic' : ''}" data-bg="${k}" style="background-image:${bgImage(k, true)}">${name}</button>`).join('')}</div>`);
}

/* ---------- 操作 ---------- */
const ACTIONS = {
  talk: () => { talk++; render(); },
  new: () => openNew(),
  dress: openWardrobe,
  close: closeSheet,
  refresh: () => { if (demo) return toast('お試し中です'); if (!connected()) { view = 'settings'; return render(); } refresh('data', true); },
  sync: () => { if (!connected()) return; refresh('sync', true); },
  connect: () => {
    const url = $('#api').value.trim(), token = $('#token').value.trim();
    if (!validUrl(url)) return toast('URLの形が違います。/exec で終わるURLを貼ってください');
    if (!token) return toast('合言葉を入れてください');
    conn = { url, token }; save('conn2', conn);
    if (demo) { location.href = location.pathname; return; }
    cache = { day: '', items: [], events: [], syncedAt: '', syncError: '' }; save('cache2', cache);
    document.activeElement.blur(); view = 'home'; render(); toast('読み込んでいます…', 60000);
    refresh('data', true);
  },
  forget: () => {
    conn = { url: '', token: '' }; cache = { day: '', items: [], events: [], syncedAt: '', syncError: '' };
    save('conn2', conn); save('cache2', cache); Object.keys(months).forEach(k => delete months[k]);
    document.activeElement.blur(); $('#settings')._html = ''; render(); toast('解除しました');
  },
  trial: () => location.href = location.pathname + '?demo',
  leave: () => location.href = location.pathname,
};
document.addEventListener('click', e => {
  if (e.target.id === 'sheet') return closeSheet();
  const el = e.target.closest('button, [data-act]');
  if (!el) return;
  const d = el.dataset;
  if (d.act) ACTIONS[d.act]();
  else if (d.go) { view = d.go; render(); }
  else if (d.check) { const i = find(d.check); if (i) toggleDone(i); }
  else if (d.star) { const i = find(d.star); if (i) toggleStar(i); }
  else if (d.open) { const i = find(d.open); if (i) openItem(i); }
  else if (d.event) openEvent(d.event);
  else if (d.outfit) { outfit = +d.outfit; save('outfit', outfit); closeSheet(); render(); }
  else if (d.bg) { backdrop = d.bg; save('backdrop', backdrop); closeSheet(); render(); }
  else if (d.kind) { kindFilter = d.kind; render(); }
  else if (d.evfilter) { eventFilter = d.evfilter; render(); }
  else if (d.day) { picked = d.day; render(); }
  else if (d.month) { month = new Date(month.getFullYear(), month.getMonth() + +d.month, 1); picked = ymd(month) <= today() && today().startsWith(ymd(month).slice(0, 7)) ? today() : ymd(month); render(); }
  else if (d.new !== undefined) openNew(d.new);
  else if (d.due !== undefined) $('#f-due').value = d.due;
  else if (d.status !== undefined) {
    hidden = hidden.includes(d.status) ? hidden.filter(x => x !== d.status) : [...hidden, d.status];
    save('hiddenStatus', hidden); el.blur(); render();
  }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('#sheet').hidden) closeSheet(); else if (view !== 'home') { view = 'home'; render(); } } });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); refresh(); } });
addEventListener('resize', () => { layout(); render(); });
setInterval(() => { if (!document.hidden) render(); }, 15000);
setInterval(() => { if (!document.hidden) refresh(); }, 5 * 60000);

if (!connected() && !demo) view = 'settings';
layout(); render(); refresh(); setTimeout(blink, 2500); requestAnimationFrame(hairLoop);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
