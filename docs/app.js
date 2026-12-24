'use strict';
const $ = (s) => document.querySelector(s);
const PAGE = 50;
let data = { items: [], prices: {} }, limit = PAGE;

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

function row(x, date, meta, big, small, cls) {
  const b = el('button', 'row', date, el('div', '', el('div', 'name', el('small', '', x.code), x.name), el('div', 'meta', meta)),
    el('div', 'num', el('b', cls, big), el('span', '', small)));
  b.type = 'button';
  b.onclick = () => showDetail(x);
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
  const close = el('button', 'close', '完成'), h = el('h2', '', `${x.code} ${x.name}`), dlg = $('#detail');
  close.type = 'button'; close.onclick = () => dlg.close(); h.id = 'detail-title';
  dlg.replaceChildren(el('div', 'sheet-head', h, close), el('dl', '', ...rows.map(([k, v]) => el('div', '', el('dt', '', k), el('dd', '', v)))));
  dlg.showModal(); dlg.scrollTop = 0;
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
  const now = b.dataset.tab === 'now';
  document.querySelectorAll('nav button').forEach((o) => o.removeAttribute('aria-current'));
  b.setAttribute('aria-current', 'page');
  $('#view-now').hidden = !now; $('#view-history').hidden = now;
  $('#title').textContent = now ? '申購' : '歷史紀錄';
  scrollTo(0, 0);
}));
$('#q').oninput = $('#year').onchange = () => { limit = PAGE; renderHistory(); };
$('#more').onclick = () => { limit += PAGE; renderHistory(); };
$('#detail').onclick = (e) => { if (e.target === e.currentTarget && e.offsetY < 0) e.currentTarget.close(); };
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
load();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
