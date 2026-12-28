/* ============================================================
   오늘의이슈 — GA4 분석 스텁 (no-op 안전)
   · MEASUREMENT_ID 가 비어 있으면 요청 0 · 콘솔 오류 0 으로 아무 일도 하지 않는다.
   · 아래 한 줄에 GA4 측정 ID('G-XXXXXXXXXX')만 넣으면 즉시 ON.
   · 주요 이벤트 훅: issue_expand · outbound_click · share · bookmark · family_nav
     (+ pageview · tab_change · search · report · theme)
   ============================================================ */

export const MEASUREMENT_ID = '';

export const ANALYTICS_CONFIG = {
  ga4: MEASUREMENT_ID,
};

const GA_ORIGIN = 'https://www.googletagmanager.com';
const LOG_MAX = 40;

const state = {
  inited: false,
  enabled: false,
  counts: Object.create(null),
  log: [],
};

function isValidGaId(id) {
  return /^G-[A-Z0-9]{4,20}$/i.test(String(id || '').trim());
}

function sanitize(params) {
  const out = {};
  if (!params || typeof params !== 'object') return out;
  for (const [k, v] of Object.entries(params)) {
    if (v == null) continue;
    if (typeof v === 'string') out[k] = v.slice(0, 120);
    else if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
  }
  return out;
}

function loadGa4(id) {
  try {
    if (typeof document === 'undefined') return false;
    window.dataLayer = window.dataLayer || [];
    if (typeof window.gtag !== 'function') {
      window.gtag = function gtag() { window.dataLayer.push(arguments); };
    }
    window.gtag('js', new Date());
    window.gtag('config', id, { send_page_view: false });
    if (document.querySelector(`script[src^="${GA_ORIGIN}/gtag/js"]`)) return true;
    const s = document.createElement('script');
    s.async = true;
    s.src = `${GA_ORIGIN}/gtag/js?id=${encodeURIComponent(id)}`;
    s.onerror = () => { state.enabled = false; };
    document.head.appendChild(s);
    return true;
  } catch {
    return false;
  }
}

/** 앱 시작 때 1회. ID가 비어 있으면 아무 요청도 보내지 않는다. */
export function initAnalytics(config = ANALYTICS_CONFIG) {
  try {
    if (state.inited) return api;
    state.inited = true;
    const id = String(config?.ga4 ?? '').trim();
    if (isValidGaId(id)) {
      state.enabled = loadGa4(id);
    } else {
      state.enabled = false;
    }
    try { window.__oneulissueAnalytics = api; } catch { /* ignore */ }
    return api;
  } catch {
    return api;
  }
}

/** 이벤트 기록. 꺼져 있으면 로컬 로그만 남기고 어떤 요청도 보내지 않는다. */
export function track(event, params = {}) {
  try {
    const name = String(event || '').trim();
    if (!name) return;
    const data = sanitize(params);
    state.counts[name] = (state.counts[name] || 0) + 1;
    state.log.push({ event: name, params: data, at: Date.now() });
    if (state.log.length > LOG_MAX) state.log.shift();
    if (state.enabled && typeof window.gtag === 'function') {
      window.gtag('event', name, data);
    }
  } catch { /* 어떤 실패도 밖으로 내보내지 않는다 */ }
}

export const trackPageview = (p = {}) => track('pageview', p);
export const trackTabChange = (tab) => track('tab_change', { tab: String(tab || '') });
export const trackIssueExpand = (item) => track('issue_expand', {
  issue_id: String(item?.id || ''),
  category: String(item?.category || ''),
  rank: Number(item?.rank) || null,
});
export const trackOutboundClick = (item, link) => track('outbound_click', {
  issue_id: String(item?.id || ''),
  category: String(item?.category || ''),
  rank: Number(item?.rank) || null,
  source: String(link?.name || ''),
});
export const trackShare = (item, method) => track('share', {
  issue_id: String(item?.id || ''),
  category: String(item?.category || ''),
  method: String(method || ''),
});
export const trackBookmark = (item, action) => track('bookmark', {
  issue_id: String(item?.id || ''),
  category: String(item?.category || ''),
  action: String(action || ''),
});
export const trackFamilyNav = (target) => track('family_nav', { target: String(target || '') });
export const trackSearch = (query, results) => track('search', { query: String(query || '').slice(0, 60), results: Number(results) || 0 });
export const trackReport = (item) => track('report', { issue_id: String(item?.id || ''), category: String(item?.category || '') });

export function getAnalyticsState() {
  return {
    inited: state.inited,
    enabled: state.enabled,
    measurementId: MEASUREMENT_ID,
    counts: { ...state.counts },
    log: state.log.slice(),
  };
}

const api = {
  config: ANALYTICS_CONFIG,
  measurementId: MEASUREMENT_ID,
  init: initAnalytics,
  track,
  getState: getAnalyticsState,
  trackPageview,
  trackTabChange,
  trackIssueExpand,
  trackOutboundClick,
  trackShare,
  trackBookmark,
  trackFamilyNav,
  trackSearch,
  trackReport,
};
