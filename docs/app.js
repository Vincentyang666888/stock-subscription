'use strict';
const $ = (s) => document.querySelector(s);
const PAGE = 50;
let data = { items: [], prices: {} }, limit = PAGE;
let gifts = null, giftLimit = PAGE;
let txo = null, txoLimit = PAGE;

// 一律用 textContent 建立元素，外部資料不會被當成 HTML
function el(tag, cls, ...kids) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids.filter((k) => k != null));
  return n;
}
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const md = (d) => (d ? `${+d.slice(5, 7)}/${+d.slice(8)}` : '--');
const n = (v, digits = 2) => (v == null ? '--' : v.toLocaleString('zh-TW', { maximumFractionDigits: digits }));
const signed = (v, digits = 2) => (v > 0 ? '+' : '') + n(v, digits);
const tone = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');

function status(x) {
  const t = today();
  if (x.cancelled) return 'cancelled';
  if (t < x.start) return 'soon';
  if (t <= x.end) return 'open';
  return t <= x.draw ? 'waiting' : 'done';
}
// 實際承銷價公布後優先採用；截止前多半只有暫定價
function spread(x) {
  const p = data.prices[x.code], cost = x.finalPrice ?? x.price;
  if (!p || !cost) return null;
  return { market: p, cost, diff: p.value - cost, pct: (p.value / cost - 1) * 100 };
}

function row(x, date, meta, big, small, cls, open = showDetail) {
  const b = el('button', 'row', date, el('div', '', el('div', 'name', el('small', '', x.code), x.name), el('div', 'meta', meta)),
    el('div', 'num', el('b', cls, big), el('span', '', small)));
  b.type = 'button';
  b.onclick = () => open(x);
  return b;
}
function dateBlock(label, d, hot) {
  return el('div', 'date' + (hot ? ' hot' : ''), label, el('b', '', md(d)));
}

function renderNow() {
  const groups = { open: [], soon: [], waiting: [] }, t = today();
  for (const x of data.items) groups[status(x)]?.push(x);
  groups.open.sort((a, b) => a.end.localeCompare(b.end));
  groups.soon.sort((a, b) => a.start.localeCompare(b.start));
  groups.waiting.sort((a, b) => a.draw.localeCompare(b.draw));
  const conf = [['open', '申購中', '截止', 'end'], ['soon', '即將開始', '開始', 'start'], ['waiting', '等待抽籤', '抽籤', 'draw']];
  $('#view-now').replaceChildren(...conf.flatMap(([key, title, label, field]) => {
    const list = groups[key];
    if (!list.length) return key === 'open' ? [el('h2', '', title), el('p', 'empty', '目前沒有可申購的股票。')] : [];
    return [el('h2', '', title, el('span', '', String(list.length))), el('div', 'list', ...list.map((x) => {
      const s = spread(x), isToday = x[field] === t;
      const rate = key === 'waiting' && x.rate != null ? `\n中籤率 ${n(x.rate)}%` : '';
      return row(x, dateBlock(isToday ? '今天' + label : label, x[field], isToday),
        `承銷 ${n(x.finalPrice ?? x.price)}　市價 ${n(s?.market.value)}\n可申購 ${n(x.unit / 1000)} 張　共 ${n(x.shares / 1000)} 張${rate}`,
        s ? signed(s.pct, 1) + '%' : '--', s ? `價差 ${signed(s.diff)}` : '尚無市價', s && tone(s.pct));
    }))];
  }));
}

function renderHistory() {
  const q = $('#q').value.trim().toLowerCase(), y = $('#year').value;
  const list = data.items.filter((x) => (x.rate != null || ['done', 'cancelled'].includes(status(x))) &&
    (!y || x.draw.startsWith(y)) && (!q || x.code.toLowerCase().includes(q) || x.name.toLowerCase().includes(q)));
  const rates = list.filter((x) => !x.cancelled && x.rate != null).map((x) => x.rate).sort((a, b) => a - b);
  const m = rates.length >> 1, median = rates.length % 2 ? rates[m] : (rates[m - 1] + rates[m]) / 2;
  $('#summary').textContent = list.length ? `共 ${list.length} 筆` + (rates.length ? `，中籤率中位數 ${n(median)}%` : '') : '找不到符合的紀錄，請換個代號、名稱或年份。';
  $('#history').className = list.length ? 'list' : '';
  $('#history').replaceChildren(...list.slice(0, limit).map((x) => {
    const d = dateBlock(x.draw.slice(0, 4), x.draw);
    return x.cancelled ? row(x, d, x.market, '已取消', '')
      : row(x, d, `${x.market}　承銷 ${n(x.finalPrice ?? x.price)}`, x.rate == null ? '--' : n(x.rate) + '%', '中籤率');
  }));
  $('#more').hidden = list.length <= limit;
}

function showDetail(x) {
  const s = ['done', 'cancelled'].includes(status(x)) ? null : spread(x);
  const past = data.items.filter((o) => o.code === x.code && o.id !== x.id && o.rate != null && o.draw < x.draw);
  const rows = [
    ['狀態', { cancelled: '已取消', soon: '即將開始', open: '申購中', waiting: '等待抽籤', done: '已抽籤' }[status(x)]],
    ['發行市場', x.market],
    ['申購期間', `${md(x.start)} – ${md(x.end)}`], ['抽籤日', md(x.draw)], ['撥券日', md(x.listing)],
    ['承銷價', n(x.price)], x.finalPrice != null && x.finalPrice !== x.price && ['實際承銷價', n(x.finalPrice)],
    s && [`市價（${s.market.market} ${md(s.market.date)}）`, n(s.market.value)],
    s && ['每次中籤價差', `${signed(s.diff * x.unit, 0)} 元`],
    ['可申購張數', n(x.unit / 1000)], ['總承銷張數', n(x.shares / 1000)],
    ['總合格件', n(x.applicants)], ['中籤率', x.rate == null ? '尚未公布' : n(x.rate) + '%'], ['主辦券商', x.broker],
    ...past.map((o) => [`過去中籤率（${o.draw.slice(0, 4)}/${md(o.draw)}）`, n(o.rate) + '%']),
  ].filter(Boolean);
  if (x.cancelled) rows.splice(rows.findIndex((r) => r[0] === '中籤率'), 1);
  showSheet(`${x.code} ${x.name}`, rows);
}
function showSheet(title, rows) {
  openSheet(title, el('dl', '', ...rows.map(([k, v]) => el('div', '', el('dt', '', k), el('dd', '', v)))));
}
function openSheet(title, ...content) {
  const close = el('button', 'close', '完成'), h = el('h2', '', title), dlg = $('#detail');
  close.type = 'button'; close.onclick = () => dlg.close(); h.id = 'detail-title';
  dlg.replaceChildren(el('div', 'sheet-head', h, close), ...content);
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}

// gift：有內容＝紀念品名稱，空字串＝不發放，null＝公告沒寫，沒有這個欄位＝還沒讀到公告內文
const giftText = (x) => x.gift || (x.gift === '' ? '不發放紀念品' : x.gift === undefined ? '尚無紀念品資料，請看官方公告' : x.date < today() ? '公告未載明紀念品' : '紀念品尚未公告');
const canBuy = (x) => x.lastBuy && x.lastBuy >= today();

function renderGifts() {
  if (!gifts) return;
  const q = $('#gq').value.trim().toLowerCase(), scope = $('#gscope').value, t = today();
  const inScope = (x) => scope === 'all' || (scope === 'buy' ? canBuy(x) : x.date >= t);
  const hit = (x) => [x.code, x.name, x.gift || ''].some((s) => s.toLowerCase().includes(q));
  // 沒搜尋時只列有紀念品的；搜尋時連不發放的也列，才查得到答案
  const list = gifts.items.filter((x) => inScope(x) && (q ? hit(x) : x.gift));
  const key = (x) => (scope === 'buy' ? x.lastBuy : x.date);
  list.sort((a, b) => (scope === 'all' ? -1 : 1) * key(a).localeCompare(key(b)) || a.code.localeCompare(b.code));
  const pending = gifts.items.filter((x) => inScope(x) && x.date >= t && x.gift == null).length;
  $('#gsummary').textContent = list.length ? `共 ${list.length} 場` + (!q && pending ? `，另有 ${pending} 場尚無紀念品資料` : '')
    : q ? '找不到符合的股東會' + (scope === 'all' ? '。' : '，可改選「全部紀錄」再查。')
      : `目前沒有符合且發放紀念品的股東會${pending ? `，另有 ${pending} 場尚無資料` : ''}。`;
  $('#gifts').className = list.length ? 'list' : '';
  $('#gifts').replaceChildren(...list.slice(0, giftLimit).map((x) => {
    const past = x.date < t, buy = canBuy(x);
    return row(x, dateBlock(x.date === t ? '今天開會' : scope === 'all' ? x.date.slice(0, 4) : '開會', x.date, x.date === t),
      giftText(x), past ? '已開會' : x.lastBuy ? md(x.lastBuy) : '--', past ? x.type : buy ? '最後買進' : '已過買進日',
      'when' + (buy && x.gift ? ' up' : ''), showGift);
  }));
  $('#gmore').hidden = list.length <= giftLimit;
}

function showGift(x) {
  const full = (d) => (d ? `${d.slice(0, 4)}/${md(d)}` : '--');
  const others = gifts.items.filter((o) => o.code === x.code && o.id !== x.id);
  const link = el('a', '', '公開資訊觀測站');
  link.href = 'https://mops.twse.com.tw/mops/#/web/t108sb16_q1'; link.target = '_blank'; link.rel = 'noopener';
  showSheet(`${x.code} ${x.name}`, [
    ['紀念品', giftText(x)], x.rule && ['領取條件', x.rule],
    ['最後買進日（推算）', full(x.lastBuy)], ['停止過戶起日', full(x.stop)],
    ['股東會', `${full(x.date)}　${x.type}`], ['發行市場', x.market],
    x.vote.length === 2 && ['電子投票', `${md(x.vote[0])} – ${md(x.vote[1])}`],
    ['開會地點', x.place], ['股務單位', x.agent], ['股務電話', x.agentTel], ['官方公告', link],
    ...others.map((o) => [`${full(o.date)} ${o.type}`, giftText(o)]),
  ].filter(Boolean));
}

async function loadGifts() {
  if (!gifts) $('#gsummary').textContent = '載入中…';
  try {
    const r = await fetch('data/gifts.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    gifts = await r.json();
    renderGifts();
  } catch (e) {
    console.error(e);
    if (!gifts) $('#gsummary').textContent = '紀念品資料載入失敗，請檢查網路後再點一次「紀念品」。';
  }
}

// ---- 台指選擇權：區間由 scripts/txo.py 算好，這裡只負責顯示
const pts = (v) => n(v, 0);
const range = (e) => `${pts(e.low)} – ${pts(e.high)}`;
const halfPct = (e) => `±${n((e.high - e.low) / 2 / e.base * 100, 1)}%`;
const txoKind = (id) => (id.includes('W') ? '週三週選' : id.includes('F') ? '週五週選' : '月選');
const isHit = (e, settle) => settle >= e.low && settle <= e.high;
function hitRate(days, from = '') {
  const list = txo.history.filter((x) => x.expiry >= from && x.settle != null && x.est[days]);
  const hits = list.filter((x) => isHit(x.est[days], x.settle)).length;
  return { total: list.length, hits, pct: list.length ? hits / list.length * 100 : null };
}
const rateText = (r) => (r.total ? `${r.total} 次中 ${r.hits} 次（${n(r.pct, 0)}%）` : '尚無紀錄');

function txoRow(date, name, meta, big, small, cls, open) {
  const b = el('button', 'row', date, el('div', '', el('div', 'name', name), el('div', 'meta', meta)), el('div', 'num', el('b', cls, big), el('span', '', small)));
  b.type = 'button'; b.onclick = open;
  return b;
}
function renderTxo() {
  if (!txo) return;
  const t = today(), list = txo.contracts.filter((c) => c.expiry >= t);
  $('#txo').replaceChildren(el('h2', '', '預估結算區間', el('span', '', `依 ${md(txo.asOf)} 收盤`)),
    list.length ? el('div', 'list', ...list.map((c) => txoRow(dateBlock(c.expiry === t ? '今天結算' : '結算', c.expiry, c.expiry === t),
      range(c), `${txoKind(c.id)}　提前 ${c.days} 個交易日`, halfPct(c), '預估幅度', '', () => showTxo(c))))
      : el('p', 'empty', '目前沒有 5 個交易日內結算的合約，或資料尚未更新。'));
  const days = $('#tdays').value, year = t.slice(0, 4);
  const past = txo.history.filter((x) => x.est[days] && x.expiry <= t).sort((a, b) => b.expiry.localeCompare(a.expiry));
  $('#tsummary').textContent = past.length ? `今年 ${rateText(hitRate(days, year))}；${past.at(-1).expiry.slice(0, 4)} 年以來 ${rateText(hitRate(days))}` : '尚無紀錄。';
  $('#thistory').className = past.length ? 'list' : '';
  $('#thistory').replaceChildren(...past.slice(0, txoLimit).map((x) => {
    const e = x.est[days], s = x.settle, hit = s != null && isHit(e, s);
    const miss = s > e.high ? `高出 ${pts(s - e.high)} 點` : `低於 ${pts(e.low - s)} 點`;
    return txoRow(dateBlock(x.expiry.slice(0, 4), x.expiry), s == null ? '等待結算價' : `結算 ${pts(s)}`, `預估 ${range(e)}`,
      s == null ? '--' : hit ? '命中' : '超出', s == null ? '' : hit ? '在區間內' : miss, 'when' + (s != null && !hit ? ' up' : ''), () => showTxoPast(x));
  }));
  $('#tmore').hidden = past.length <= txoLimit;
}
function showTxo(c) {
  const wall = (w) => (w ? `${pts(w.strike)}（${n(w.oi, 0)} 口）` : '--');
  showSheet(`${txoKind(c.id)} ${md(c.expiry)} 結算`, [
    ['預估區間', range(c)], ['預估幅度', halfPct(c)], ['計算基準（選擇權隱含指數）', pts(c.base)],
    ['採用履約價', pts(c.strike)], ['買權＋賣權價格', `${n(c.straddle, 1)} 點`],
    [`過去提前 ${c.days} 天的命中率`, rateText(hitRate(c.days))],
    ['買權最大未平倉', wall(c.callWall)], ['賣權最大未平倉', wall(c.putWall)],
    ['未平倉說明', '常被稱為壓力與支撐，僅供參考。回測顯示沒有預測力，守住的機率和同距離的其他價位差不多。'],
  ]);
}
function showTxoPast(x) {
  showSheet(`${txoKind(x.id)} ${x.expiry.slice(0, 4)}/${md(x.expiry)}`, [
    ['結算價', x.settle == null ? '尚未公布' : pts(x.settle)],
    ...Object.entries(x.est).sort((a, b) => b[0] - a[0]).map(([d, e]) =>
      [`前 ${d} 天（${md(e.date)}）`, `${range(e)}${x.settle == null ? '' : isHit(e, x.settle) ? '　命中' : '　超出'}`]),
  ]);
}
async function loadTxo() {
  if (!txo) $('#tsummary').textContent = '載入中…';
  try {
    const r = await fetch('data/txo.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    // 檔案裡用陣列省空間：[日期, 基準, 下緣, 上緣]
    for (const x of d.history) for (const k in x.est) { const [date, base, low, high] = x.est[k]; x.est[k] = { date, base, low, high }; }
    txo = d;
    renderTxo();
  } catch (e) {
    console.error(e);
    if (!txo) $('#tsummary').textContent = '台指資料載入失敗，請檢查網路後再點一次「台指」。';
  }
}

function render() { renderNow(); renderHistory(); }
async function load() {
  try {
    const r = await fetch('data/data.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.status);
    data = await r.json();
    const u = new Date(data.updated), old = Date.now() - u > 4 * 864e5;
    $('#updated').textContent = '更新於 ' + u.toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) + (old ? '，資料可能已過期' : '');
    const sel = $('#year'), keep = sel.value;
    sel.replaceChildren(new Option('全部年份', ''), ...[...new Set(data.items.filter((x) => x.draw <= today()).map((x) => x.draw.slice(0, 4)))].map((y) => new Option(y, y)));
    sel.value = keep;
    render();
  } catch (e) {
    console.error(e);
    $('#updated').textContent = data.items.length ? '更新失敗，顯示先前資料' : '資料載入失敗，請檢查網路後重新開啟';
  }
}

document.querySelectorAll('nav button').forEach((b) => (b.onclick = () => {
  const tab = b.dataset.tab;
  document.querySelectorAll('nav button').forEach((o) => o.removeAttribute('aria-current'));
  b.setAttribute('aria-current', 'page');
  for (const k of ['now', 'history', 'gifts', 'txo']) $('#view-' + k).hidden = k !== tab;
  $('#title').textContent = { now: '申購', history: '歷史紀錄', gifts: '股東會紀念品', txo: '台指選擇權' }[tab];
  if (tab === 'gifts') loadGifts(); // 檔案較大，點進來才下載
  if (tab === 'txo') loadTxo();
  scrollTo(0, 0);
}));
$('#q').oninput = $('#year').onchange = () => { limit = PAGE; renderHistory(); };
$('#more').onclick = () => { limit += PAGE; renderHistory(); };
$('#gq').oninput = $('#gscope').onchange = () => { giftLimit = PAGE; renderGifts(); };
$('#gmore').onclick = () => { giftLimit += PAGE; renderGifts(); };
$('#tdays').onchange = () => { txoLimit = PAGE; renderTxo(); };
$('#tmore').onclick = () => { txoLimit += PAGE; renderTxo(); };
$('#detail').onclick = (e) => { if (e.target === e.currentTarget && e.offsetY < 0) e.currentTarget.close(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) return; load(); if (gifts) loadGifts(); if (txo) loadTxo(); });
load();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);

// ---- 推播通知：把這台裝置登記到雲端服務，由排程發送
let pushKey = null, pushApi = null; // 先載入，按下按鈕時才能立刻要求權限（iPhone 的限制）
const pushReady = Promise.all(['push-key.txt', 'push-api.txt'].map((f) =>
  fetch(f, { cache: 'no-cache' }).then((r) => (r.ok ? r.text() : '')).then((t) => t.trim()).catch(() => ''))).then(([k, a]) => { pushKey = k; pushApi = a; });

async function callApi(path, body) {
  const r = await fetch(pushApi + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path} ${r.status}`);
}
async function currentSubscription() {
  const reg = await navigator.serviceWorker.getRegistration();
  return reg && Notification.permission === 'granted' ? reg.pushManager.getSubscription() : null;
}
// 每天重新登記一次，系統換了推播網址時才不會斷掉
async function refreshPush() {
  await pushReady;
  if (pushProblem()) return;
  const sub = await currentSubscription();
  if (!sub || localStorage.getItem('pushDay') === today()) return;
  await callApi('/subscribe', sub);
  localStorage.setItem('pushDay', today());
}
refreshPush().catch(console.error);

function action(label, fn) {
  const b = el('button', 'action', label);
  b.type = 'button'; b.onclick = () => fn(b);
  return b;
}
function pushProblem() {
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) {
    return '這裡還不能開通知。iPhone 請先用 Safari 的「分享 → 加入主畫面」，再從主畫面的圖示打開；Mac 請用 Safari 的「檔案 → 加入 Dock」。';
  }
  if (Notification.permission === 'denied') return '通知被關閉了。請到系統設定的「通知」找到「股票申購」並允許，再回來重試。';
  return pushKey && pushApi ? '' : '通知服務還沒設定好，或目前沒有網路。';
}
async function showNotify() {
  await pushReady;
  const problem = pushProblem();
  if (problem) return openSheet('通知', el('p', '', problem));
  if (await currentSubscription()) return showEnabled();
  openSheet('通知', el('p', '', '開啟後，申購開始、截止、抽籤、中籤率公布，以及有新的股東會紀念品時，這台裝置會跳出通知。'), action('開啟通知', enablePush));
}
async function enablePush(b) {
  b.disabled = true;
  try {
    if (await Notification.requestPermission() !== 'granted') return openSheet('通知', el('p', '', pushProblem() || '沒有允許通知，需要時再按一次「通知」。'));
    const reg = await navigator.serviceWorker.ready;
    const raw = atob(pushKey.replace(/-/g, '+').replace(/_/g, '/'));
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)) });
    try { await callApi('/subscribe', sub); } catch (e) { await sub.unsubscribe(); throw e; } // 沒登記成功就不要顯示成已開啟
    localStorage.setItem('pushDay', today());
    showEnabled();
  } catch (e) {
    console.error(e);
    openSheet('通知', el('p', '', '開啟失敗，請檢查網路後重試。'), action('重試', enablePush));
  }
}
function showEnabled() {
  openSheet('通知', el('p', '', '這台裝置已開啟通知。平日大約 08:17、16:43 和 20:43 檢查，有新資訊才會跳出。'),
    action('試跳一則', async () => (await navigator.serviceWorker.ready).showNotification('通知測試', { body: '看到這則就表示這台裝置可以顯示通知。', icon: 'icon-192.png' })),
    action('關閉通知', disablePush));
}
async function disablePush(b) {
  b.disabled = true;
  try {
    const sub = await currentSubscription();
    if (sub) { await callApi('/unsubscribe', { endpoint: sub.endpoint }); await sub.unsubscribe(); }
    localStorage.removeItem('pushDay');
    openSheet('通知', el('p', '', '已關閉，這台裝置不會再收到通知。'));
  } catch (e) {
    console.error(e);
    b.disabled = false; b.textContent = '關閉失敗，請檢查網路後再按一次';
  }
}
$('#bell').onclick = showNotify;

// 點通知時直接打開對應的分頁
function openTab(tab) { $('#detail').close(); document.querySelector(`nav [data-tab="${tab === 'gifts' ? 'gifts' : 'now'}"]`).click(); }
if (location.hash === '#gifts') openTab('gifts');
navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.tab) openTab(e.data.tab); });
