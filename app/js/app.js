/* ============================================================
   오늘의이슈 v0.1 — 정적 웹 앱 (외부 빌드 0 · 의존성 0)
   · 4탭: 지금 화제 · 연예 · 사회 · 일상
   · 카드: 순위 · 카테고리 · NEW/급상승 · ‘왜 떴지?’ 아코디언 · 근거 배지 · 태그 · 원문 링크
   · 저장(북마크)·읽음 흐림·키워드 검색·신고 숨김(localStorage) · 딥링크 ?tab=&id=
   · GA4 스텁(analytics.js) 훅: issue_expand · outbound_click · share · bookmark · family_nav
   ============================================================ */

import {
  initAnalytics, trackPageview, trackTabChange, trackIssueExpand, trackOutboundClick,
  trackShare, trackBookmark, trackFamilyNav, trackSearch, trackReport,
} from './analytics.js';

const CAT_LABEL = { ent: '연예', soc: '사회', life: '일상' };
const TAB_LABEL = { hot: '지금 화제', ent: '연예', soc: '사회', life: '일상' };
const TAB_KEYS = ['hot', 'ent', 'soc', 'life'];

const LS = {
  theme: 'oneulissue.theme.v1',
  saved: 'oneulissue.saved.v1',
  read: 'oneulissue.read.v1',
  hidden: 'oneulissue.hidden.v1',
  lastVisit: 'oneulissue.lastVisit.v1',
};

const $ = (id) => document.getElementById(id);
const el = {
  html: document.documentElement,
  metaTheme: document.querySelector('meta[name="theme-color"]'),
  feed: $('feed'),
  statLine: $('statLine'),
  liveDot: $('liveDot'),
  tabs: $('tabs'),
  tabsIndicator: $('tabsIndicator'),
  searchToggleBtn: $('searchToggleBtn'),
  searchPanel: $('searchPanel'),
  searchInput: $('searchInput'),
  searchClearBtn: $('searchClearBtn'),
  searchStatus: $('searchStatus'),
  openSavedBtn: $('openSavedBtn'),
  savedBadge: $('savedBadge'),
  themeToggleBtn: $('themeToggleBtn'),
  refreshBtn: $('refreshBtn'),
  backTopBtn: $('backTopBtn'),
  savedBackdrop: $('savedBackdrop'),
  savedSheet: $('savedSheet'),
  savedCloseBtn: $('savedCloseBtn'),
  savedList: $('savedList'),
  toast: $('toast'),
  dock: $('dock'),
};

const state = {
  feed: null,
  items: [],
  tab: 'hot',
  query: '',
  searchOpen: false,
  loading: true,
  error: null,
  saved: new Map(),        // id -> { item, savedAt }
  read: new Set(),
  hidden: new Set(),
  expanded: new Set(),
  newMap: new Map(),
  prevVisit: null,
  savedSheetOpen: false,
  lastFocus: null,
  toastTimer: null,
  searchTrackTimer: null,
  deepId: null,
  requestSeq: 0,
};

const reduceMotion = () => {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

/* ───────────── 저장소 (전부 기기 로컬 · 서버 0) ───────────── */
function lsGet(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return fallback;
    return JSON.parse(raw);
  } catch { return fallback; }
}
function lsSet(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
}
function lsSetRaw(key, value) {
  try { localStorage.setItem(key, value); } catch { /* ignore */ }
}
function lsGetRaw(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function loadStored() {
  const savedArr = lsGet(LS.saved, []);
  if (Array.isArray(savedArr)) {
    for (const row of savedArr) {
      if (row && row.item && row.item.id) state.saved.set(row.item.id, row);
    }
  }
  const readArr = lsGet(LS.read, []);
  if (Array.isArray(readArr)) for (const id of readArr) if (typeof id === 'string') state.read.add(id);
  const hiddenArr = lsGet(LS.hidden, []);
  if (Array.isArray(hiddenArr)) for (const id of hiddenArr) if (typeof id === 'string') state.hidden.add(id);
  const prev = lsGet(LS.lastVisit, null);
  state.prevVisit = typeof prev === 'number' && Number.isFinite(prev) ? prev : null;
}

function persistSaved() {
  const arr = [...state.saved.values()].slice(0, 60);
  lsSet(LS.saved, arr);
  updateSavedBadge();
}
function persistRead() { lsSet(LS.read, [...state.read].slice(-200)); }
function persistHidden() { lsSet(LS.hidden, [...state.hidden].slice(-200)); }

/* ───────────── 유틸 ───────────── */
function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function escRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function highlightTags(text, tags) {
  let html = esc(text);
  const list = (tags || []).filter((t) => t && t.length >= 2).slice().sort((a, b) => b.length - a.length);
  for (const tag of list) {
    try {
      const re = new RegExp(`(${escRe(esc(tag))})`, 'g');
      html = html.replace(re, '<mark class="kw">$1</mark>');
    } catch { /* ignore */ }
  }
  return html;
}

function firstSentence(why) {
  const text = String(why || '').trim();
  if (!text) return '';
  const firstLine = text.split('\n')[0].trim();
  const m = firstLine.match(/^.*?[.!?](?=\s|$)/);
  return (m ? m[0] : firstLine).trim();
}
function fullWhy(why) {
  return String(why || '').replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim();
}

function kstTime(iso) {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Seoul' }).format(d);
  } catch { return ''; }
}
function kstDateTime(iso) {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Seoul' }).format(d);
  } catch { return ''; }
}
function publishedLabel(item, feed) {
  const pub = item.publishedAt || '';
  const m = /^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})/.exec(pub);
  if (!m) return pub;
  const gen = feed?.meta?.dateKst || '';
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (date === gen) return `${m[4]}:${m[5]}`;
  return `${Number(m[2])}.${Number(m[3])} ${m[4]}:${m[5]}`;
}

function impactLine(item) {
  const s = item.signals || {};
  const hasTrend = !!s.trend;
  const comm = Number(s.communitySites) || 0;
  const rel = Number(s.related) || 1;
  if (hasTrend && comm > 0) return '검색 관심과 커뮤니티 반응이 함께 오르고 있어요.';
  if (hasTrend) return '오늘 검색 관심이 빠르게 올라 지금 확인해 볼 만해요.';
  if (comm >= 3) return '여러 커뮤니티에서 동시에 회자되고 있어요.';
  if (comm > 0) return '커뮤니티에서도 관련 이야기가 오가고 있어요.';
  if (rel >= 2) return '여러 매체가 같은 시각에 보도하고 있어요.';
  return `오늘 ${item.categoryLabel || CAT_LABEL[item.category] || ''} 쪽에서 새로 올라온 소식이에요.`;
}

function communityUrl(keyword) {
  const k = encodeURIComponent(keyword || '오늘');
  return `https://oneultop.vercel.app/?q=${k}&utm_source=oneulissue&utm_medium=community_badge`;
}
function issueShareUrl(item) {
  try {
    const u = new URL(location.href);
    u.search = '';
    u.hash = '';
    u.searchParams.set('tab', item.category);
    u.searchParams.set('id', item.id);
    return u.toString();
  } catch { return location.href; }
}

function computeNewMap(feed) {
  const map = new Map();
  const gen = Date.parse(feed?.meta?.generatedAt || '') || Date.now();
  const prev = state.prevVisit;
  for (const it of feed.items || []) {
    const pub = Date.parse(it.publishedAtIso || '') || 0;
    if (!pub) { map.set(it.id, false); continue; }
    if (prev) map.set(it.id, pub > prev);
    else map.set(it.id, gen - pub > 0 && gen - pub <= 2 * 60 * 60 * 1000);
  }
  return map;
}

/* ───────────── 테마 ───────────── */
const mqDark = (() => { try { return window.matchMedia('(prefers-color-scheme: dark)'); } catch { return null; } })();
function storedTheme() {
  const v = lsGetRaw(LS.theme);
  return v === 'light' || v === 'dark' ? v : null;
}
function effectiveTheme() {
  const s = storedTheme();
  if (s) return s;
  return mqDark && mqDark.matches ? 'dark' : 'light';
}
function applyTheme(theme) {
  el.html.setAttribute('data-theme', theme);
  if (el.metaTheme) el.metaTheme.setAttribute('content', theme === 'dark' ? '#000000' : '#F5F5F7');
  el.themeToggleBtn.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
  el.themeToggleBtn.setAttribute('aria-label', theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환');
}
function setupTheme() {
  applyTheme(effectiveTheme());
  el.themeToggleBtn.addEventListener('click', () => {
    const next = effectiveTheme() === 'dark' ? 'light' : 'dark';
    lsSetRaw(LS.theme, next);
    applyTheme(next);
  });
  if (mqDark && typeof mqDark.addEventListener === 'function') {
    mqDark.addEventListener('change', (e) => {
      if (!storedTheme()) applyTheme(e.matches ? 'dark' : 'light');
    });
  }
}

/* ───────────── 토스트 ───────────── */
function showToast(message, opts = {}) {
  const { undoLabel = '되돌리기', onUndo = null, duration = 2800 } = opts;
  clearTimeout(state.toastTimer);
  el.toast.textContent = '';
  const span = document.createElement('span');
  span.textContent = message;
  el.toast.appendChild(span);
  if (typeof onUndo === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-undo';
    btn.textContent = undoLabel;
    btn.addEventListener('click', () => {
      hideToast();
      try { onUndo(); } catch { /* ignore */ }
    }, { once: true });
    el.toast.appendChild(btn);
  }
  el.toast.classList.add('is-show');
  state.toastTimer = setTimeout(hideToast, duration);
}
function hideToast() {
  clearTimeout(state.toastTimer);
  el.toast.classList.remove('is-show');
}

/* ───────────── 피드 불러오기 ───────────── */
async function loadFeed({ manual = false } = {}) {
  const seq = ++state.requestSeq;
  if (!state.feed) {
    state.loading = true;
    state.error = null;
    renderList();
    renderStat();
  }
  if (manual) el.refreshBtn.classList.add('is-spinning');
  try {
    const res = await fetch(`./data/feed.json?ts=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const feed = await res.json();
    if (!feed || feed.meta?.app !== 'oneulissue' || !Array.isArray(feed.items)) throw new Error('invalid feed');
    if (seq !== state.requestSeq) return;
    state.feed = feed;
    state.items = feed.items;
    state.error = null;
    state.loading = false;
    state.newMap = computeNewMap(feed);
    state.expanded.clear();
    renderAll();
    // 마지막 방문 시각 저장 (다음 방문의 NEW 판정 기준)
    try { lsSet(LS.lastVisit, Date.now()); } catch { /* ignore */ }
    state.prevVisit = state.prevVisit || null;
    if (manual) showToast('최신 이슈를 불러왔어요');
    applyDeepLink();
  } catch (err) {
    if (seq !== state.requestSeq) return;
    state.loading = false;
    state.error = err;
    renderStat();
    renderList();
    if (manual || state.feed) showToast('새 이슈를 불러오지 못했어요');
  } finally {
    if (manual) {
      setTimeout(() => el.refreshBtn.classList.remove('is-spinning'), 500);
    }
  }
}

/* ───────────── 렌더 ───────────── */
function renderAll() {
  renderStat();
  renderTabs();
  renderList();
  updateSavedBadge();
  renderSavedSheet();
}

function renderStat() {
  if (state.loading && !state.feed) {
    el.statLine.textContent = '불러오는 중…';
    el.liveDot.classList.remove('is-error');
    return;
  }
  if (state.error && !state.feed) {
    el.statLine.textContent = '불러오기 실패';
    el.liveDot.classList.add('is-error');
    return;
  }
  const feed = state.feed;
  if (!feed) return;
  const total = feed.items.length;
  const time = kstTime(feed.meta.generatedAt);
  const date = kstDateTime(feed.meta.generatedAt);
  el.statLine.textContent = `${total}건 · ${time} 갱신`;
  el.statLine.title = date ? `${date} 기준` : '';
  el.liveDot.classList.toggle('is-error', !!state.error);
}

function renderTabs() {
  const idx = Math.max(0, TAB_KEYS.indexOf(state.tab));
  for (const btn of el.tabs.querySelectorAll('.tab')) {
    const on = btn.dataset.tab === state.tab;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
    btn.tabIndex = on ? 0 : -1;
  }
  el.tabsIndicator.style.transform = `translateX(${idx * 100}%)`;
}

function visibleItems() {
  let list = state.items.filter((it) => !state.hidden.has(it.id));
  if (state.tab !== 'hot') list = list.filter((it) => it.category === state.tab);
  const q = state.query.trim().toLowerCase();
  if (q) {
    const tokens = q.split(/\s+/).filter(Boolean);
    list = list.filter((it) => {
      const hay = [
        it.title, it.why, (it.tags || []).join(' '), it.categoryLabel,
        it.signals?.trend?.keyword || '', (it.signals?.sources || []).join(' '),
        (it.signals?.feeds || []).join(' '),
      ].join(' ').toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }
  return list;
}

function skeletonHTML() {
  const one = `
    <div class="card skeleton-card" aria-hidden="true">
      <div class="sk-row"><div class="sk sk-chip"></div><div class="sk sk-chip sm"></div></div>
      <div class="sk sk-title"></div>
      <div class="sk sk-title w70"></div>
      <div class="sk sk-why"></div>
      <div class="sk sk-tags"></div>
      <div class="sk sk-foot"></div>
    </div>`;
  return one.repeat(4);
}

function errorHTML() {
  return `
    <div class="error-state" role="alert">
      <div class="em-ico" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8v5"/><circle cx="12" cy="16.5" r=".8" fill="currentColor"/><path d="M10.3 3.8L2.8 17a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0z"/></svg>
      </div>
      <strong>이슈를 불러오지 못했어요</strong>
      <span>네트워크를 확인하고 잠시 후 다시 시도해 주세요.</span>
      <button class="empty-btn" type="button" data-action="retry">다시 불러오기</button>
    </div>`;
}

function emptyHTML(tabKey) {
  if (state.query.trim()) {
    return `
      <div class="empty-state">
        <div class="em-ico" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>
        </div>
        <strong>‘${esc(state.query.trim())}’ 검색 결과가 없어요</strong>
        <span>다른 키워드로 찾아보거나 검색어를 지워 보세요.</span>
        <button class="empty-btn" type="button" data-action="clear-search">검색어 지우기</button>
      </div>`;
  }
  return `
    <div class="empty-state">
      <div class="em-ico" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/><path d="M8 9h8M8 12.5h8M8 16h5"/></svg>
      </div>
      <strong>지금은 ${esc(TAB_LABEL[tabKey] || '')} 쪽에 올라온 이슈가 없어요</strong>
      <span>잠시 뒤 새로고침하거나 지금 화제를 확인해 보세요.</span>
      <button class="empty-btn" type="button" data-action="go-hot">지금 화제 보기</button>
    </div>`;
}

function cardHTML(item, index, isFirst) {
  const cat = item.category;
  const catLabel = item.categoryLabel || CAT_LABEL[cat] || '';
  const tags = (item.tags || []).filter(Boolean).slice(0, 3);
  const s = item.signals || {};
  const isSaved = state.saved.has(item.id);
  const isRead = state.read.has(item.id);
  const isNew = !!state.newMap.get(item.id);
  const isRising = !!s.trend;
  const isOpen = state.expanded.has(item.id);
  const whyPreview = firstSentence(item.why);
  const whyFull = fullWhy(item.why);
  const commKeyword = (tags[0] || s.trend?.keyword || catLabel);
  const links = Array.isArray(item.links) ? item.links.slice(0, 3) : [];
  const classes = ['card', `cat-${cat}`];
  if (isFirst) classes.push('is-hero');
  if (isSaved) classes.push('is-saved');
  if (isRead) classes.push('is-read');
  if (isOpen) classes.push('is-open-card');

  const badges = [];
  if (isNew) badges.push('<span class="badge-new">NEW</span>');
  if (isRising) badges.push('<span class="badge-rise" title="오늘 구글 트렌드 급상승"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="M6 11l6-6 6 6"/></svg>급상승</span>');

  const evidence = [];
  if (s.trend) {
    evidence.push(`<span class="ev-badge is-trend"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c1.5 3 4.5 4.2 4.5 8.2A4.5 4.5 0 0 1 12 16a4.5 4.5 0 0 1-4.5-4.8C7.5 8 10 6.5 12 3z"/></svg>트렌드 ${esc(s.trend.traffic || '')}</span>`);
  }
  evidence.push(`<span class="ev-badge"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 5h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/><path d="M8 9h8M8 12.5h8"/></svg>관련기사 ${Number(s.related) || 1}</span>`);
  if ((Number(s.communitySites) || 0) > 0) {
    evidence.push(`<a class="ev-btn is-comm" href="${esc(communityUrl(commKeyword))}" target="_blank" rel="noopener" data-action="family-community" data-family="oneultop" data-keyword="${esc(commKeyword)}">커뮤니티 ${Number(s.communitySites)}곳에서도 화제 <span aria-hidden="true">↗</span></a>`);
  }
  if ((s.sources || []).length) {
    evidence.push(`<span class="ev-badge">출처 ${esc((s.sources || []).slice(0, 2).join(' · '))}</span>`);
  }

  const linkHTML = links.map((l, i) => {
    const label = i === 0 ? `원문 보기 · ${l.name || '기사'}` : `${l.name || '기사'}`;
    return `<a class="source-link${i === 0 ? ' is-primary' : ''}" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" data-action="outbound" data-id="${esc(item.id)}" data-source="${esc(l.name || '')}">${esc(label)}<span class="ext" aria-hidden="true">↗</span></a>`;
  }).join('');

  const commLinkHTML = (Number(s.communitySites) || 0) > 0
    ? `<a class="source-link comm-link" href="${esc(communityUrl(commKeyword))}" target="_blank" rel="noopener" data-action="family-community" data-family="oneultop" data-keyword="${esc(commKeyword)}"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19V9l8-5 8 5v10"/><path d="M9 19v-6h6v6"/></svg>커뮤니티 ${Number(s.communitySites)}곳에서도 화제<span class="ext" aria-hidden="true">↗</span></a>`
    : '';

  return `
  <article class="${classes.join(' ')}" id="issue-${esc(item.id)}" data-id="${esc(item.id)}" data-cat="${esc(cat)}" style="--i:${Math.min(index, 8)}">
    <span class="card-accent" aria-hidden="true"></span>
    <div class="card-top">
      <span class="rank-badge" aria-label="${esc(item.rank)}위">${esc(item.rank)}</span>
      <span class="cat-chip">${esc(catLabel)}</span>
      <span class="card-top-badges">${badges.join('')}</span>
      <div class="card-actions">
        <button class="act-btn${isSaved ? ' is-saved' : ''}" type="button" data-action="bookmark" data-id="${esc(item.id)}" aria-label="${isSaved ? '저장 해제' : '저장'}" aria-pressed="${isSaved ? 'true' : 'false'}" title="${isSaved ? '저장 해제' : '저장'}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.2L5 21V4a1 1 0 0 1 1-1z"/></svg>
        </button>
        <button class="act-btn" type="button" data-action="share" data-id="${esc(item.id)}" aria-label="공유" title="공유">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7a1 1 0 0 0-1-1h-1"/></svg>
        </button>
      </div>
    </div>
    <h2 class="card-title">${esc(item.title)}</h2>
    <div class="why${isOpen ? ' is-open' : ''}" data-why>
      <button class="why-toggle" type="button" data-action="toggle-why" data-id="${esc(item.id)}" aria-expanded="${isOpen ? 'true' : 'false'}" aria-controls="why-${esc(item.id)}">
        <span class="why-label">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.7 4.6L18 9.3l-4.3 1.7L12 15.6l-1.7-4.6L6 9.3l4.3-1.7L12 3z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z"/></svg>
          왜 떴지?
        </span>
        <span class="why-preview">${esc(whyPreview)}</span>
        <svg class="why-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
      </button>
      <div class="why-body" id="why-${esc(item.id)}">
        <div class="why-inner">
          <div class="why-content">
            <p class="why-summary">${highlightTags(whyFull, tags)}</p>
            <p class="why-impact"><strong>오늘 영향</strong>${esc(impactLine(item))}</p>
            <div class="why-evidence">${evidence.join('')}</div>
          </div>
        </div>
      </div>
    </div>
    <div class="tags">${tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
    <div class="links">${linkHTML}${commLinkHTML}</div>
    <div class="card-foot">
      <span class="time">${esc(publishedLabel(item, state.feed))}</span>
      <span class="dot" aria-hidden="true">·</span>
      <span>${esc(catLabel)}</span>
      <button class="report-btn" type="button" data-action="report" data-id="${esc(item.id)}" aria-label="이 이슈 신고">이 이슈 신고</button>
    </div>
  </article>`;
}

function renderList() {
  if (state.loading && !state.feed) {
    el.feed.setAttribute('aria-busy', 'true');
    el.feed.innerHTML = skeletonHTML();
    updateSearchStatus(0);
    return;
  }
  if (state.error && !state.feed) {
    el.feed.setAttribute('aria-busy', 'false');
    el.feed.innerHTML = errorHTML();
    updateSearchStatus(0);
    return;
  }
  const list = visibleItems();
  el.feed.setAttribute('aria-busy', 'false');
  updateSearchStatus(list.length);
  if (!list.length) {
    el.feed.innerHTML = emptyHTML(state.tab);
    return;
  }
  el.feed.innerHTML = list.map((it, i) => cardHTML(it, i, i === 0)).join('');
}

function updateSearchStatus(count) {
  const q = state.query.trim();
  if (q) {
    el.searchStatus.hidden = false;
    el.searchStatus.textContent = `‘${q}’ 검색 결과 ${count}건 · ${TAB_LABEL[state.tab]} 탭에서 찾았어요`;
  } else {
    el.searchStatus.hidden = true;
    el.searchStatus.textContent = '';
  }
}

/* ───────────── 저장함 시트 ───────────── */
function updateSavedBadge() {
  const n = state.saved.size;
  el.savedBadge.hidden = n === 0;
  el.savedBadge.textContent = n > 99 ? '99+' : String(n);
}

function renderSavedSheet() {
  if (!state.savedSheetOpen) return;
  const rows = [...state.saved.values()].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  if (!rows.length) {
    el.savedList.innerHTML = `<div class="saved-empty"><strong>아직 저장한 이슈가 없어요</strong>카드 오른쪽의 북마크를 누르면<br>여기에 모아 볼 수 있어요.</div>`;
    return;
  }
  el.savedList.innerHTML = rows.map(({ item }) => {
    const cat = item.category;
    const label = item.categoryLabel || CAT_LABEL[cat] || '';
    const url = item.links?.[0]?.url || issueShareUrl(item);
    return `
      <div class="saved-item cat-${esc(cat)}" data-id="${esc(item.id)}">
        <div class="saved-main">
          <div class="saved-top"><span class="cat-chip">${esc(label)}</span></div>
          <div class="saved-title">${esc(item.title)}</div>
        </div>
        <div class="saved-actions">
          <a class="saved-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-action="saved-open" data-id="${esc(item.id)}">원문 ↗</a>
          <button class="saved-remove" type="button" data-action="saved-remove" data-id="${esc(item.id)}">빼기</button>
        </div>
      </div>`;
  }).join('');
}

function openSavedSheet() {
  state.lastFocus = document.activeElement;
  state.savedSheetOpen = true;
  renderSavedSheet();
  el.savedBackdrop.hidden = false;
  el.savedSheet.hidden = false;
  requestAnimationFrame(() => {
    el.savedBackdrop.classList.add('is-open');
    el.savedSheet.classList.add('is-open');
  });
  document.body.classList.add('sheet-open');
  setTimeout(() => { try { el.savedCloseBtn.focus(); } catch { /* ignore */ } }, 60);
}
function closeSavedSheet() {
  if (!state.savedSheetOpen) return;
  state.savedSheetOpen = false;
  el.savedBackdrop.classList.remove('is-open');
  el.savedSheet.classList.remove('is-open');
  document.body.classList.remove('sheet-open');
  setTimeout(() => {
    if (!state.savedSheetOpen) {
      el.savedBackdrop.hidden = true;
      el.savedSheet.hidden = true;
    }
  }, reduceMotion() ? 0 : 440);
  try { state.lastFocus?.focus?.(); } catch { /* ignore */ }
}

/* ───────────── 액션 ───────────── */
function getItem(id) {
  return state.items.find((it) => it.id === id) || state.saved.get(id)?.item || null;
}

function toggleWhy(id, card) {
  const item = getItem(id);
  const why = card?.querySelector('[data-why]');
  const btn = card?.querySelector('[data-action="toggle-why"]');
  if (!why || !btn) return;
  const open = !state.expanded.has(id);
  if (open) state.expanded.add(id); else state.expanded.delete(id);
  why.classList.toggle('is-open', open);
  btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open && item) trackIssueExpand(item);
}

function toggleBookmark(id) {
  const item = getItem(id);
  if (!item) return;
  let savedNow;
  if (state.saved.has(id)) {
    state.saved.delete(id);
    savedNow = false;
    showToast('저장을 풀었어요');
  } else {
    state.saved.set(id, { item, savedAt: Date.now() });
    savedNow = true;
    showToast('저장했어요 · 오른쪽 위 북마크에서 다시 볼 수 있어요');
  }
  persistSaved();
  trackBookmark(item, savedNow ? 'add' : 'remove');
  for (const btn of document.querySelectorAll(`[data-action="bookmark"][data-id="${cssEscape(id)}"]`)) {
    btn.classList.toggle('is-saved', savedNow);
    btn.setAttribute('aria-pressed', savedNow ? 'true' : 'false');
    btn.setAttribute('aria-label', savedNow ? '저장 해제' : '저장');
    btn.title = savedNow ? '저장 해제' : '저장';
    const card = btn.closest('.card');
    if (card) card.classList.toggle('is-saved', savedNow);
  }
  if (state.savedSheetOpen) renderSavedSheet();
}
function cssEscape(s) {
  try { return window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&'); } catch { return String(s).replace(/["\\]/g, '\\$&'); }
}

function markRead(id) {
  if (!id || state.read.has(id)) return;
  state.read.add(id);
  persistRead();
  const card = document.getElementById(`issue-${id}`) || document.querySelector(`.card[data-id="${cssEscape(id)}"]`);
  if (card) card.classList.add('is-read');
}

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

async function shareItem(id) {
  const item = getItem(id);
  if (!item) return;
  const url = issueShareUrl(item);
  const title = `오늘의이슈 · ${item.title}`;
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text: `${item.title} — 오늘의이슈`, url });
      trackShare(item, 'native');
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return; // 사용자가 취소
    }
  }
  const ok = await copyText(url);
  trackShare(item, ok ? 'clipboard' : 'failed');
  if (ok) showToast('링크를 복사했어요');
  else showToast('링크를 복사하지 못했어요');
}

function reportItem(id) {
  const item = getItem(id);
  if (!item) return;
  state.hidden.add(id);
  persistHidden();
  trackReport(item);
  renderList();
  showToast('신고 접수 · 이 기기에서 이 이슈를 숨겼어요', {
    undoLabel: '되돌리기',
    onUndo: () => {
      state.hidden.delete(id);
      persistHidden();
      renderList();
      showToast('되돌렸어요');
    },
    duration: 3600,
  });
}

function setTab(tab, { fromUrl = false, scroll = true } = {}) {
  if (!TAB_KEYS.includes(tab)) tab = 'hot';
  if (state.tab === tab && !fromUrl) return;
  state.tab = tab;
  renderTabs();
  renderList();
  if (!fromUrl) {
    trackTabChange(tab);
    try {
      const u = new URL(location.href);
      u.searchParams.delete('id');
      if (tab === 'hot') u.searchParams.delete('tab'); else u.searchParams.set('tab', tab);
      history.replaceState(null, '', u.pathname + u.search);
    } catch { /* ignore */ }
  }
  if (scroll && window.scrollY > 140) {
    window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
  }
}

function toggleSearch(force) {
  const next = typeof force === 'boolean' ? force : !state.searchOpen;
  state.searchOpen = next;
  el.searchPanel.classList.toggle('is-open', next);
  el.searchPanel.setAttribute('aria-hidden', next ? 'false' : 'true');
  el.searchToggleBtn.setAttribute('aria-expanded', next ? 'true' : 'false');
  if (next) {
    setTimeout(() => { try { el.searchInput.focus(); } catch { /* ignore */ } }, 120);
  } else {
    el.searchInput.value = '';
    if (state.query) { state.query = ''; renderList(); }
    el.searchClearBtn.hidden = true;
    try { el.searchToggleBtn.focus(); } catch { /* ignore */ }
  }
}

function clearSearch() {
  el.searchInput.value = '';
  state.query = '';
  el.searchClearBtn.hidden = true;
  renderList();
  try { el.searchInput.focus(); } catch { /* ignore */ }
}

function applyDeepLink() {
  const id = state.deepId;
  if (!id) return;
  const item = state.items.find((it) => it.id === id);
  if (!item) return;
  // 현재 탭에 없으면 해당 카테고리 탭으로 전환
  if (state.tab !== 'hot' && state.tab !== item.category) {
    state.tab = item.category;
    renderTabs();
    renderList();
  }
  if (state.hidden.has(id)) { state.hidden.delete(id); persistHidden(); renderList(); }
  const card = document.getElementById(`issue-${id}`);
  if (!card) return;
  state.expanded.add(id);
  const why = card.querySelector('[data-why]');
  const btn = card.querySelector('[data-action="toggle-why"]');
  if (why) why.classList.add('is-open');
  if (btn) btn.setAttribute('aria-expanded', 'true');
  card.classList.add('flash');
  setTimeout(() => {
    try { card.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' }); } catch { /* ignore */ }
  }, 120);
  setTimeout(() => card.classList.remove('flash'), 1800);
  state.deepId = null;
}

/* ───────────── 이벤트 ───────────── */
function onFeedClick(e) {
  const actionEl = e.target.closest('[data-action]');
  if (actionEl) {
    const action = actionEl.dataset.action;
    const id = actionEl.dataset.id;
    if (action === 'toggle-why') {
      const card = actionEl.closest('.card');
      if (card) toggleWhy(id, card);
      return;
    }
    if (action === 'bookmark') { toggleBookmark(id); return; }
    if (action === 'share') { shareItem(id); return; }
    if (action === 'report') { reportItem(id); return; }
    if (action === 'outbound') {
      const item = getItem(id);
      if (item) trackOutboundClick(item, { name: actionEl.dataset.source || '' });
      markRead(id);
      return; // 기본 동작으로 새 탭 열기 유지
    }
    if (action === 'family-community') {
      trackFamilyNav('oneultop');
      return;
    }
    if (action === 'retry') { state.error = null; loadFeed({ manual: true }); return; }
    if (action === 'clear-search') { clearSearch(); return; }
    if (action === 'go-hot') { setTab('hot'); return; }
  }
}

function onFeedKeydown(e) {
  // why-toggle 버튼은 기본 button 동작(Enter/Space → click)으로 처리됨
}

function bindEvents() {
  el.feed.addEventListener('click', onFeedClick);
  el.feed.addEventListener('keydown', onFeedKeydown);

  el.tabs.addEventListener('click', (e) => {
    const btn = e.target.closest('.tab');
    if (!btn) return;
    setTab(btn.dataset.tab);
  });
  el.tabs.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const idx = TAB_KEYS.indexOf(state.tab);
    let next = idx;
    if (e.key === 'ArrowLeft') next = (idx - 1 + TAB_KEYS.length) % TAB_KEYS.length;
    if (e.key === 'ArrowRight') next = (idx + 1) % TAB_KEYS.length;
    if (e.key === 'Home') next = 0;
    if (e.key === 'End') next = TAB_KEYS.length - 1;
    e.preventDefault();
    setTab(TAB_KEYS[next]);
    const btn = el.tabs.querySelector(`.tab[data-tab="${TAB_KEYS[next]}"]`);
    if (btn) btn.focus();
  });

  el.searchToggleBtn.addEventListener('click', () => toggleSearch());
  el.searchInput.addEventListener('input', () => {
    state.query = el.searchInput.value || '';
    el.searchClearBtn.hidden = !state.query;
    renderList();
    clearTimeout(state.searchTrackTimer);
    const q = state.query.trim();
    if (q) {
      state.searchTrackTimer = setTimeout(() => trackSearch(q, visibleItems().length), 600);
    }
  });
  el.searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); toggleSearch(false); }
    if (e.key === 'Enter') { e.preventDefault(); el.searchInput.blur(); }
  });
  el.searchClearBtn.addEventListener('click', clearSearch);

  el.openSavedBtn.addEventListener('click', openSavedSheet);
  el.savedCloseBtn.addEventListener('click', closeSavedSheet);
  el.savedBackdrop.addEventListener('click', closeSavedSheet);
  el.savedList.addEventListener('click', (e) => {
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const id = actionEl.dataset.id;
    if (actionEl.dataset.action === 'saved-remove') {
      if (state.saved.has(id)) {
        const item = state.saved.get(id)?.item;
        state.saved.delete(id);
        persistSaved();
        if (item) trackBookmark(item, 'remove');
        renderSavedSheet();
      }
      // 카드도 갱신
      for (const btn of document.querySelectorAll(`[data-action="bookmark"][data-id="${cssEscape(id)}"]`)) {
        btn.classList.remove('is-saved');
        btn.setAttribute('aria-pressed', 'false');
        const card = btn.closest('.card');
        if (card) card.classList.remove('is-saved');
      }
      return;
    }
    if (actionEl.dataset.action === 'saved-open') {
      const item = getItem(id);
      if (item) { trackOutboundClick(item, { name: item.links?.[0]?.name || 'saved' }); markRead(id); }
      closeSavedSheet();
    }
  });

  el.refreshBtn.addEventListener('click', () => loadFeed({ manual: true }));

  el.backTopBtn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
  });
  window.addEventListener('scroll', () => {
    const show = window.scrollY > 480;
    el.backTopBtn.classList.toggle('is-visible', show);
    el.backTopBtn.setAttribute('aria-hidden', show ? 'false' : 'true');
    el.backTopBtn.tabIndex = show ? 0 : -1;
  }, { passive: true });

  el.dock.addEventListener('click', (e) => {
    const a = e.target.closest('[data-family]');
    if (a) trackFamilyNav(a.dataset.family);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.savedSheetOpen) { e.preventDefault(); closeSavedSheet(); }
  });
}

/* ───────────── 시작 ───────────── */
function init() {
  loadStored();
  setupTheme();
  initAnalytics();
  bindEvents();

  // 딥링크 ?tab=&id=
  try {
    const params = new URLSearchParams(location.search);
    const t = params.get('tab');
    if (t) {
      const norm = t === 'all' ? 'hot' : t;
      if (TAB_KEYS.includes(norm)) state.tab = norm;
    }
    state.deepId = params.get('id') || null;
  } catch { /* ignore */ }

  renderTabs();
  renderStat();
  renderList();
  trackPageview({ tab: state.tab });
  loadFeed();
}

init();
