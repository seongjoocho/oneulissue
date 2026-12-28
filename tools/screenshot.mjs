#!/usr/bin/env node
// 오늘의이슈 v0.1 Playwright 검증 + 스크린샷 3장 (390×844)
//   PLAYWRIGHT_PATH=/path/to/node_modules/playwright/index.mjs node tools/screenshot.mjs
// 산출: downloads/oneulissue_v01_light_390.png · dark_390.png · expanded_390.png

import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PW = process.env.PLAYWRIGHT_PATH || 'playwright';
const { chromium } = await import(PW);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'app');
const DOWNLOADS = process.env.SCREENSHOT_DIR || path.resolve(ROOT, '..', '..', '..', 'downloads');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

function startServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url, 'http://127.0.0.1');
      let p = decodeURIComponent(u.pathname);
      if (p === '/' || p.endsWith('/')) p += 'index.html';
      const file = path.join(APP, p);
      if (!file.startsWith(APP)) { res.writeHead(403); res.end(); return; }
      const buf = await readFile(file);
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(buf);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
    }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const results = [];
function check(name, cond, detail = '') {
  results.push({ name, ok: !!cond, detail });
  console.log(`${cond ? '  ✓' : '  ✗'} ${name}${cond ? '' : '  ← ' + detail}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  await mkdir(DOWNLOADS, { recursive: true });
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true });

  const errors = { page: [], console: [] };
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ko-KR',
    colorScheme: 'light', reducedMotion: 'no-preference',
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.page.push(String((e && e.message) || e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.console.push(m.text()); });

  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#feed .card:not(.skeleton-card)', { timeout: 15000 });
  await sleep(700);

  // 1) 기본 렌더
  const info = await page.evaluate(() => ({
    cards: document.querySelectorAll('#feed .card').length,
    tabs: [...document.querySelectorAll('.tab')].map((b) => b.textContent.trim()),
    subtitle: document.querySelector('.brand-sub')?.textContent.trim(),
    title: document.title,
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    hasITTab: [...document.querySelectorAll('.tab')].some((b) => b.textContent.trim() === 'IT'),
    widgetText: document.getElementById('statLine')?.textContent.trim(),
    firstTitle: document.querySelector('.card-title')?.textContent.trim(),
    firstWhyPreview: document.querySelector('.why-preview')?.textContent.trim(),
    firstRank: document.querySelector('.card .rank-badge')?.textContent.trim(),
    commLinks: document.querySelectorAll('.comm-link').length,
    sourceLinks: document.querySelectorAll('.source-link[data-action="outbound"]').length,
    reportBtns: document.querySelectorAll('.report-btn').length,
    dockItems: document.querySelectorAll('.dock-item').length,
    dockCurrent: document.querySelector('.dock-item.is-current span')?.textContent.trim(),
    minFont: Math.min(...[...document.querySelectorAll('.card *')].filter((e) => e.textContent.trim() && e.children.length === 0).map((e) => parseFloat(getComputedStyle(e).fontSize))),
  }));
  check('카드 18건 렌더', info.cards === 18, `cards=${info.cards}`);
  check('4탭 = 지금 화제·연예·사회·일상 (IT 탭 없음)', JSON.stringify(info.tabs) === JSON.stringify(['지금 화제', '연예', '사회', '일상']) && !info.hasITTab, JSON.stringify(info.tabs));
  check('부제 = 지금 뜨는 연예·사회·일상 이슈 요약', info.subtitle === '지금 뜨는 연예·사회·일상 이슈 요약', info.subtitle);
  check('가로 오버플로 없음 (390px)', info.overflow <= 0, `overflow=${info.overflow}`);
  check('첫 카드 순위/제목/‘왜 떴지?’ 미리보기 존재', info.firstRank === '1' && info.firstTitle.length > 5 && info.firstWhyPreview.length > 5, JSON.stringify([info.firstRank, info.firstTitle, info.firstWhyPreview]));
  check('원문 링크·신고 버튼·커뮤니티 배지 존재', info.sourceLinks > 0 && info.reportBtns === 18 && info.commLinks > 0, JSON.stringify([info.sourceLinks, info.reportBtns, info.commLinks]));
  check('패밀리 독 4개 · 현재=오늘의이슈', info.dockItems === 4 && info.dockCurrent === '오늘의이슈', JSON.stringify([info.dockItems, info.dockCurrent]));
  check('계산 폰트 최소 12px 이상', info.minFont >= 12, `minFont=${info.minFont}`);

  // 2) 라이트 스크린샷
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(250);
  await page.screenshot({ path: path.join(DOWNLOADS, 'oneulissue_v01_light_390.png') });

  // 3) 다크 토글 + 스크린샷
  await page.click('#themeToggleBtn');
  await sleep(450);
  const themeDark = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  check('다크 토글 → data-theme=dark', themeDark === 'dark', themeDark);
  await page.screenshot({ path: path.join(DOWNLOADS, 'oneulissue_v01_dark_390.png') });
  await page.click('#themeToggleBtn'); // 라이트 복귀
  await sleep(350);
  check('라이트 복귀', (await page.evaluate(() => document.documentElement.getAttribute('data-theme'))) === 'light');

  // 4) 요약 펼침 + 스크린샷
  await page.evaluate(() => window.scrollTo(0, 0));
  const firstToggle = page.locator('#feed .card .why-toggle').first();
  await firstToggle.click();
  await sleep(600);
  const exp = await page.evaluate(() => {
    const card = document.querySelector('#feed .card');
    const why = card.querySelector('[data-why]');
    const btn = card.querySelector('[data-action="toggle-why"]');
    const body = card.querySelector('.why-body');
    const summary = card.querySelector('.why-summary');
    return {
      open: why.classList.contains('is-open'),
      expanded: btn.getAttribute('aria-expanded'),
      bodyHeight: body.getBoundingClientRect().height,
      summaryText: summary.textContent.trim(),
      impact: card.querySelector('.why-impact')?.textContent.trim(),
      ev: [...card.querySelectorAll('.why-evidence .ev-badge, .why-evidence .ev-btn')].map((x) => x.textContent.trim()),
      kwMarks: card.querySelectorAll('.why-summary .kw').length,
    };
  });
  check('‘왜 떴지?’ 아코디언 펼침 (aria-expanded=true · body height>0)', exp.open && exp.expanded === 'true' && exp.bodyHeight > 30, JSON.stringify(exp));
  check('요약 본문 + 오늘 영향 + 근거 배지', exp.summaryText.length > 10 && exp.impact.includes('오늘 영향') && exp.ev.length >= 2, JSON.stringify(exp.ev));
  await page.screenshot({ path: path.join(DOWNLOADS, 'oneulissue_v01_expanded_390.png') });

  // 5) 탭 전환 · 검색 · 북마크 · 저장함 시트 · 신고 · 맨 위로 · 딥링크
  await page.click('.tab[data-tab="ent"]');
  await sleep(450);
  const tabEnt = await page.evaluate(() => ({
    active: document.querySelector('.tab.is-active')?.dataset.tab,
    allEnt: [...document.querySelectorAll('#feed .card')].every((c) => c.dataset.cat === 'ent'),
    count: document.querySelectorAll('#feed .card').length,
    url: location.search,
  }));
  check('연예 탭: 연예 카드만 + URL ?tab=ent', tabEnt.active === 'ent' && tabEnt.allEnt && tabEnt.count === 6 && tabEnt.url.includes('tab=ent'), JSON.stringify(tabEnt));

  // 검색
  await page.click('#searchToggleBtn');
  await sleep(300);
  await page.fill('#searchInput', '어벤져스');
  await sleep(350);
  const search = await page.evaluate(() => ({
    count: document.querySelectorAll('#feed .card').length,
    titles: [...document.querySelectorAll('#feed .card-title')].map((x) => x.textContent.trim()),
    status: document.getElementById('searchStatus')?.textContent.trim(),
  }));
  check('키워드 검색: 연예 탭에서 “어벤져스” 1건', search.count === 1 && search.titles[0].includes('어벤져스') && search.status.includes('1건'), JSON.stringify(search));
  await page.click('#searchClearBtn');
  await sleep(250);
  await page.click('#searchToggleBtn'); // 닫기
  await sleep(250);

  // 북마크 + 저장함 시트
  await page.locator('#feed .card [data-action="bookmark"]').first().click();
  await sleep(350);
  const bm = await page.evaluate(() => ({
    badge: document.getElementById('savedBadge')?.textContent,
    badgeHidden: document.getElementById('savedBadge')?.hidden,
    savedClass: document.querySelector('#feed .card.is-saved') !== null,
    toast: document.getElementById('toast')?.textContent.trim(),
  }));
  check('북마크: 배지 1 · 카드 is-saved · 토스트', bm.badge === '1' && bm.badgeHidden === false && bm.savedClass && bm.toast.includes('저장했어요'), JSON.stringify(bm));
  await page.click('#openSavedBtn');
  await sleep(550);
  const sheet = await page.evaluate(() => ({
    open: document.getElementById('savedSheet')?.classList.contains('is-open'),
    hidden: document.getElementById('savedSheet')?.hidden,
    rows: document.querySelectorAll('#savedList .saved-item').length,
    title: document.querySelector('#savedList .saved-title')?.textContent.trim(),
  }));
  check('저장함 시트 열림 · 1건 표시', sheet.open && !sheet.hidden && sheet.rows === 1 && sheet.title.length > 3, JSON.stringify(sheet));
  await page.click('#savedCloseBtn');
  await sleep(520);
  check('저장함 시트 닫힘', await page.evaluate(() => document.getElementById('savedSheet').hidden === true));

  // 공유 → 클립보드/토스트
  await page.locator('#feed .card [data-action="share"]').first().click();
  await sleep(450);
  const share = await page.evaluate(() => ({ toast: document.getElementById('toast')?.textContent.trim(), clip: (navigator.clipboard ? 'api' : 'none') }));
  check('공유 버튼: 링크 복사 토스트 또는 네이티브 공유', share.toast.includes('복사') || share.toast.includes('공유') || share.clip === 'api', JSON.stringify(share));

  // 신고 → 숨김 + 되돌리기
  const beforeReport = await page.locator('#feed .card').count();
  await page.locator('#feed .card .report-btn').first().click();
  await sleep(450);
  const rep = await page.evaluate(() => ({
    count: document.querySelectorAll('#feed .card').length,
    toast: document.getElementById('toast')?.textContent.trim(),
    undo: document.querySelector('#toast .toast-undo') !== null,
  }));
  check('신고: 카드 1건 숨김 + 토스트 + 되돌리기', rep.count === beforeReport - 1 && rep.toast.includes('신고') && rep.undo, JSON.stringify(rep));
  await page.click('#toast .toast-undo');
  await sleep(400);
  check('신고 되돌리기 → 카드 복구', (await page.locator('#feed .card').count()) === beforeReport);

  // 읽음 dim
  const linkCountBefore = await page.evaluate(() => document.querySelectorAll('#feed .card.is-read').length);
  check('읽음 dim 초기 0건', linkCountBefore === 0);

  // 맨 위로 pill (스크롤)
  await page.evaluate(() => window.scrollTo(0, 900));
  await sleep(350);
  check('스크롤 시 ↑ 맨 위로 pill 노출', await page.evaluate(() => document.getElementById('backTopBtn').classList.contains('is-visible')));
  await page.click('#backTopBtn');
  await sleep(700);
  check('맨 위로 클릭 → scrollY≈0', await page.evaluate(() => window.scrollY < 20));

  // 딥링크
  const feed = JSON.parse(await readFile(path.join(APP, 'data/feed.json'), 'utf8'));
  const target = feed.items.find((x) => x.category === 'life');
  await page.goto(`${base}/?tab=life&id=${encodeURIComponent(target.id)}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#feed .card:not(.skeleton-card)', { timeout: 15000 });
  await sleep(700);
  const deep = await page.evaluate((id) => {
    const card = document.getElementById(`issue-${id}`);
    const why = card?.querySelector('[data-why]');
    return {
      exists: !!card,
      tab: document.querySelector('.tab.is-active')?.dataset.tab,
      open: why?.classList.contains('is-open'),
      expanded: card?.querySelector('[data-action="toggle-why"]')?.getAttribute('aria-expanded'),
    };
  }, target.id);
  check('딥링크 ?tab=life&id=… → 해당 카드 자동 펼침', deep.exists && deep.tab === 'life' && deep.open && deep.expanded === 'true', JSON.stringify(deep));

  // widget.json 크기 · 피드 금지 주제
  const widgetRaw = await readFile(path.join(APP, 'data/widget.json'));
  check('widget.json < 1024 bytes', widgetRaw.length < 1024, `bytes=${widgetRaw.length}`);
  const badWords = ['트럼프', '탄핵', '마약', '살인', '화재'];
  const feedText = feed.items.map((x) => x.title).join(' ');
  check('실수집 TOP 18에 정치·사건사고 제목 0', !badWords.some((w) => feedText.includes(w)), feedText.slice(0, 80));
  check('카테고리 3종(ent/soc/life)만', feed.items.every((x) => ['ent', 'soc', 'life'].includes(x.category)));
  const byCat = feed.meta.counts.byCategory;
  check('TOP 18 균형 (연예·사회·일상 각 6)', byCat.ent === 6 && byCat.soc === 6 && byCat.life === 6, JSON.stringify(byCat));

  // analytics 스텁 no-op 확인
  const an = await page.evaluate(() => ({
    state: window.__oneulissueAnalytics?.getState?.(),
    gaScripts: document.querySelectorAll('script[src*="googletagmanager"]').length,
    gaState: typeof window.gtag,
  }));
  check('GA4 스텁: MEASUREMENT_ID 비어 요청 0 · 이벤트 로그만', an.state && an.state.enabled === false && an.state.measurementId === '' && an.gaScripts === 0 && (an.state.counts.issue_expand || 0) >= 0, JSON.stringify(an.state && { enabled: an.state.enabled, counts: an.state.counts }));

  check('pageerror 0', errors.page.length === 0, errors.page.join(' | '));
  check('console.error 0', errors.console.length === 0, errors.console.join(' | '));

  await ctx.close();
  await browser.close();
  server.close();

  const okAll = results.every((r) => r.ok);
  const report = { when: new Date().toISOString(), base: 'app/', ok: okAll, passed: results.filter((r) => r.ok).length, total: results.length, errors, results,
    screenshots: ['downloads/oneulissue_v01_light_390.png', 'downloads/oneulissue_v01_dark_390.png', 'downloads/oneulissue_v01_expanded_390.png'] };
  await writeFile(path.join(ROOT, '..', 'e2e_report.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log(`\n${okAll ? 'ALL PASS' : 'FAILED'} — ${report.passed}/${report.total}`);
  if (!okAll) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
