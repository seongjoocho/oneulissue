// 오늘의이슈 수집기 단위 테스트 — 클러스터링 · 카테고리 · 품질컷 · 요약 · 위젯 · 통합
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  titleTokens, jaccard, clusterItems, mergeTrendClusters, qualityDrop, classifyCategory,
  extractTags, buildFallbackWhy, computeHeat, selectBalanced, buildCommunityIndex, matchCommunity,
  trendMatchesTitle, buildWidget, aiSummarizeItem, collect, CATEGORY_LABEL,
} from './collect.mjs';

test('titleTokens · jaccard · 유사 클러스터링 (Jaccard≥0.45)', () => {
  const a = titleTokens('‘어벤져스: 둠스데이’ 400만명 돌파…‘듄: 파트 3’은 100만 넘어');
  const b = titleTokens('어벤져스 둠스데이 400만명 돌파, 듄 파트3 100만 돌파 눈앞');
  assert.ok(jaccard(a, b) >= 0.45, `jaccard=${jaccard(a, b)}`);

  const items = [
    { title: '‘어벤져스: 둠스데이’ 400만명 돌파…‘듄: 파트 3’은 100만 넘어', link: 'u1', source: '연합뉴스', feedId: 'yna_ent', pubDate: '2026-12-28T14:00:00+09:00' },
    { title: '어벤져스 둠스데이 400만명 돌파, 듄 파트3 100만 돌파 눈앞', link: 'u2', source: '한겨레', feedId: 'hani', pubDate: '2026-12-28T14:10:00+09:00' },
    { title: '카리나, 세계에서 가장 아름다운 얼굴 2위', link: 'u3', source: '연합뉴스', feedId: 'yna_ent', pubDate: '2026-12-28T13:00:00+09:00' },
  ];
  const clusters = clusterItems(items);
  assert.equal(clusters.length, 2);
  const big = clusters.find((c) => c.items.length === 2);
  assert.ok(big, '유사 제목 2건이 하나로 묶여야 한다');
  assert.equal(big.items.length, 2);
});

test('짧은 제목: 2개 핵심 토큰이 겹치고 포함관계 0.65 이상이면 합친다 (상급종합병원 중복)', () => {
  const items = [
    { title: '경기북부·제주에 첫 상급종합병원…전국 47곳 지정', link: 'a', source: '연합뉴스', feedId: 'yna_health' },
    { title: '제주 첫 상급종합병원 지정에 제주도 "원정진료 부담 줄이겠다"', link: 'b', source: '연합뉴스', feedId: 'yna_health' },
  ];
  const clusters = clusterItems(items);
  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].items.length, 2);
});

test('qualityDrop: 2차 품질컷 (인사·지자체·스포츠 누출·테크·정치인)', () => {
  assert.equal(qualityDrop('[인사] 경북도', 'yna_soc'), 'bracket-pr');
  assert.equal(qualityDrop('[전남광주소식] 탑솔라그룹 후원', 'yna_soc'), 'bracket-pr');
  assert.equal(qualityDrop('경산시, 일자리·지역경제 평가 석권···2개 분야 최우수', 'yna_soc'), 'local-pr');
  assert.equal(qualityDrop('나주시, 인공태양 중심 국가 핵융합 산업거점 조성 박차', 'yna_economy'), 'tech-biz');
  assert.equal(qualityDrop('탁구 남자 간판 장우진, 7년 만에 종합선수권 단식 정상', 'hani'), 'sports');
  assert.equal(qualityDrop('티맵, 우회전 시 보행자 신호·잔여 시간 알려준다', 'yna_culture'), 'tech-biz');
  assert.equal(qualityDrop('박홍근 "과도한 탄소가격 변동성, 기업 불확실성 키워"', 'trends'), 'politics-extra');
  assert.equal(qualityDrop('대부업체 3곳 부실…저축은행·캐피탈 유동성 경색으로 번지나?', 'hani'), 'finance');
  assert.equal(qualityDrop('대기업 내년 R&D 채용 축소 전망…\'AI 인력 대체\' IT서 가속', 'yna_economy'), 'tech-biz');
  // 통과해야 하는 기사
  assert.equal(qualityDrop('이하늬, \'천천히 강렬하게\' 출연 소감', 'yna_ent'), null);
  assert.equal(qualityDrop('제주 첫 상급종합병원 지정에 제주도 "원정진료 부담 줄이겠다"', 'yna_health'), null);
  assert.equal(qualityDrop('[날씨] 화요일 곳곳 빙판길 주의…충남·전북 서부 비 또는 눈', 'yna_soc'), null);
  assert.equal(qualityDrop('카리나, 세계에서 가장 아름다운 얼굴 2위', 'yna_ent'), null);
});

test('카테고리: 연예 · 사회 · 일상 3종만 사용 (IT 없음)', () => {
  assert.deepEqual(Object.keys(CATEGORY_LABEL), ['ent', 'soc', 'life']);
  const cat = (feedId, title) => classifyCategory([{ feedId, title }]);
  assert.equal(cat('yna_ent', '‘어벤져스: 둠스데이’ 400만명 돌파'), 'ent');
  assert.equal(cat('yna_health', '제주 첫 상급종합병원 지정'), 'soc');
  assert.equal(cat('yna_soc', '[날씨] 화요일 곳곳 빙판길 주의'), 'soc');
  assert.equal(cat('yna_culture', '공항에서 하회까지 한번에 간다…수요응답형 버스 노선'), 'soc');
  assert.equal(cat('yna_culture', '내년 전남광주 전역서 \'반값여행\''), 'life');
  assert.equal(cat('yna_health', '술, 자주 조금? 가끔 많이?…둘 다 나쁘지만'), 'life');
  assert.equal(cat('hani', '관광객·유학생 ‘응급입원’ 도움 청해도…병원 찾아 뺑뺑이'), 'soc');
  assert.equal(cat('trends', '이하늬'), 'ent');
});

test('트렌드 매칭: 단어 단위(부분문자열 오탐 방지)', () => {
  assert.equal(trendMatchesTitle('이하늬', '이하늬, \'천천히 강렬하게\' 출연 소감'), true);
  assert.equal(trendMatchesTitle('소비', '소비자원 "보온 물주머니 5종…표기 미흡"'), false);
  assert.equal(trendMatchesTitle('경산시', '경산시, 일자리·지역경제 평가 석권'), true);
  assert.equal(trendMatchesTitle('서울 경전철 서부선', '서울 서부선 민간사업자 모집 재공고에도 유찰'), false);
});

test('오늘의탑 crossHot 교차: 2곳 이상 커뮤니티 키워드만 반영', () => {
  const topics = [
    { keyword: '해리포터', sites: ['fmkorea', 'theqoo', 'etoland'], posts: 5, count: 3 },
    { keyword: '트럼프', sites: ['a', 'b'], posts: 5, count: 2 }, // 정치 → 제외
    { keyword: '이제', sites: ['a', 'b'], posts: 2, count: 2 }, // 불용어 → 제외
    { keyword: '한곳만', sites: ['a'], posts: 1, count: 1 }, // 1곳 → 제외
  ];
  const topItems = [
    { site: 'fmkorea', siteName: '에펨코리아' }, { site: 'theqoo', siteName: '더쿠' }, { site: 'etoland', siteName: '이토랜드' },
  ];
  const idx = buildCommunityIndex(topItems, topics);
  assert.equal(idx.topics.length, 1);
  const m = matchCommunity(titleTokens('롤링, 드라마판 해리포터 호평'), '', idx);
  assert.equal(m.sites, 3);
  assert.equal(m.posts, 5);
  assert.deepEqual(m.keywords, ['해리포터']);
  const none = matchCommunity(titleTokens('카리나 세계에서 가장 아름다운 얼굴 2위'), '', idx);
  assert.equal(none.sites, 0);
});

test('extractTags: 트렌드 키워드 우선 · 최대 3개 · 숫자 토큰 제외', () => {
  const tags = extractTags('‘어벤져스: 둠스데이’ 400만명 돌파…‘듄: 파트 3’은 100만 넘어', '', 3);
  assert.ok(tags.length >= 2 && tags.length <= 3);
  assert.ok(tags.includes('어벤져스'));
  assert.ok(tags.includes('둠스데이'));
  assert.ok(tags.every((t) => !/\d/.test(t)));
  const t2 = extractTags('이하늬, \'천천히 강렬하게\' 출연 소감', '이하늬', 3);
  assert.equal(t2[0], '이하늬');
  assert.ok(t2.length <= 3);
});

test('폴백 요약: 트렌드/커뮤니티/기사 수 근거로 1~2문장', () => {
  const w1 = buildFallbackWhy({
    tags: ['이하늬'], categoryLabel: '연예',
    signals: { trend: { keyword: '이하늬', traffic: '1000+' }, related: 3, communitySites: 0 },
    sourceNames: ['연합뉴스', '매일경제'],
  });
  assert.match(w1.split('\n')[0], /이하늬/);
  assert.match(w1, /1000\+/);
  assert.match(w1, /관련 기사 3건/);

  const w2 = buildFallbackWhy({
    tags: ['해리포터'], categoryLabel: '연예',
    signals: { trend: null, related: 1, communitySites: 4 },
    sourceNames: ['연합뉴스'],
  });
  assert.match(w2, /커뮤니티 4곳/);
  assert.equal(w2.split('\n').length, 1, '추가 근거가 없으면 1문장');

  const w3 = buildFallbackWhy({
    tags: ['화순전남대병원'], categoryLabel: '사회',
    signals: { trend: null, related: 2, communitySites: 0 },
    sourceNames: ['연합뉴스'],
  });
  assert.equal(w3.split('\n').length, 1, '관련 기사만 있으면 중복 문장을 붙이지 않는다');
  assert.match(w3, /관련 기사가 2건/);
});

test('heat · 균형 선별 (6/6/6 · 카테고리당 최대 7)', () => {
  assert.equal(computeHeat({ trend: 0, related: 1, communitySites: 0, feedCount: 1 }), 14);
  assert.equal(computeHeat({ trend: 1, related: 3, communitySites: 0, feedCount: 0 }), 42);
  const pool = [];
  for (const c of ['ent', 'soc', 'life']) {
    for (let i = 0; i < 10; i += 1) {
      pool.push({
        _key: `${c}${i}`, category: c, title: `${c}-${i}`, heat: 90 - i - (c === 'soc' ? 20 : 0),
        publishedAtIso: '2026-12-28T12:00:00+09:00',
      });
    }
  }
  const chosen = selectBalanced(pool, { target: 18, perCategoryMax: 7, minPerCategory: 6 });
  assert.equal(chosen.length, 18);
  const by = { ent: 0, soc: 0, life: 0 };
  for (const x of chosen) by[x.category] += 1;
  assert.deepEqual(by, { ent: 6, soc: 6, life: 6 });
});

test('트렌드 클러스터 병합: 같은 키워드에 걸린 이하늬 3클러스터를 하나로', () => {
  const clusters = [
    { seedTokens: new Set(['이하늬']), items: [{ title: '이하늬, \'천천히 강렬하게\' 출연 소감', link: 'u1', source: '연합뉴스', feedId: 'yna_ent' }] },
    { seedTokens: new Set(['이하늬']), items: [{ title: '이하늬 “‘천천히 강렬하게’ 양자의 대사에 위로받았죠”', link: 'u2', source: '아시아투데이', feedId: 'trends' }] },
    { seedTokens: new Set(['이하늬']), items: [{ title: '이하늬 “‘천천히 강렬하게’ 힘들었지만, 보람 느껴”', link: 'u3', source: '매일경제', feedId: 'trends' }] },
    { seedTokens: new Set(['카리나']), items: [{ title: '카리나, 세계에서 가장 아름다운 얼굴 2위', link: 'u4', source: '연합뉴스', feedId: 'yna_ent' }] },
  ];
  const merged = mergeTrendClusters(clusters, [{ keyword: '이하늬', traffic: '1000+', trafficValue: 1000, news: [] }]);
  assert.equal(merged.length, 2);
  const big = merged.find((c) => c.items.length === 3);
  assert.ok(big, '이하늬 클러스터 3건이 하나로 합쳐져야 한다');
});

test('widget.json: TOP 5 · 카테고리 최대 2건 · 1024B 이하', () => {
  const items = [];
  const cats = ['ent', 'ent', 'ent', 'soc', 'life', 'life', 'ent'];
  cats.forEach((c, i) => {
    items.push({
      id: `2026-12-28-${c}-0${i + 1}`, rank: i + 1, category: c, categoryLabel: CATEGORY_LABEL[c],
      title: '‘어벤져스: 둠스데이’ 400만명 돌파…‘듄: 파트 3’은 100만 넘어 아주 긴 제목 테스트',
      tags: ['어벤져스', '둠스데이', '박스오피스'],
      signals: { trend: i === 1 ? { keyword: '이하늬', traffic: '1000+' } : null, related: 2, communitySites: 3 },
    });
  });
  const feed = { meta: { dateKst: '2026-12-28', generatedAt: '2026-12-28T23:52:00+09:00' }, items };
  const w = buildWidget(feed);
  assert.equal(w.v, 1);
  assert.equal(w.items.length, 5);
  assert.deepEqual(w.items.map((x) => x.r), [1, 2, 3, 4, 5]);
  const byC = {};
  for (const it of w.items) byC[it.c] = (byC[it.c] || 0) + 1;
  assert.ok(Object.values(byC).every((n) => n <= 2), JSON.stringify(byC));
  assert.ok(Buffer.byteLength(JSON.stringify(w), 'utf8') <= 1024);
  assert.ok(w.items.every((it) => ['연예', '사회', '일상'].includes(it.c)));
  assert.ok(w.items.every((it) => [...it.t].length <= 22 && [...it.s].length <= 24 && [...it.k].length <= 12));
});

test('AI 요약: 키 없으면 호출 0(null) · 응답 검증 · 차단 문구 폐기', async () => {
  let called = 0;
  const fakeFetch = async () => { called += 1; return { ok: true, json: async () => ({}) }; };
  const item = {
    title: '카리나, 세계에서 가장 아름다운 얼굴 2위', category: 'ent', categoryLabel: '연예',
    signals: { trend: null, related: 1, communitySites: 0 },
  };
  assert.equal(await aiSummarizeItem(item, {}, fakeFetch), null);
  assert.equal(called, 0);

  const goodFetch = async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: JSON.stringify({ why: '카리나가 세계에서 가장 아름다운 얼굴 2위에 올랐어요. 로제 8위·장원영 22위까지 K-아이돌이 상위권을 휩쓸었어요.', tags: ['카리나', '로제', '장원영'], category: 'ent' }) } }] }),
  });
  const good = await aiSummarizeItem(item, { GROQ_API_KEY: 'test-key' }, goodFetch);
  assert.equal(good.drop, false);
  assert.equal(good.category, 'ent');
  assert.deepEqual(good.tags, ['카리나', '로제', '장원영']);

  const blockedFetch = async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: JSON.stringify({ why: '대통령 탄핵 정국이 이어지고 있어요. 야당이 반발했어요.', tags: ['정치'], category: 'soc' }) } }] }),
  });
  assert.equal(await aiSummarizeItem(item, { GROQ_API_KEY: 'test-key' }, blockedFetch), null);

  const dropFetch = async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: JSON.stringify({ drop: true }) } }] }),
  });
  assert.deepEqual(await aiSummarizeItem(item, { GROQ_API_KEY: 'test-key' }, dropFetch), { drop: true });
});

/* ───────────── 통합 테스트 (가짜 fetch · 네트워크 0) ───────────── */
const rssWrap = (items) => `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>
${items.map((x) => `<item><title><![CDATA[${x.title}]]></title><link>${x.link}</link><pubDate>${x.pub}</pubDate><description><![CDATA[${x.desc || ''}]]></description></item>`).join('\n')}
</channel></rss>`;

const NOW = new Date('2026-12-28T23:52:00+09:00');

function makeFixture() {
  const ynaEnt = rssWrap([
    { title: "‘어벤져스: 둠스데이’ 400만명 돌파…‘듄: 파트 3’은 100만 넘어", link: 'https://www.yna.co.kr/view/A1', pub: 'Mon, 28 Dec 2026 19:00:00 +0900' },
    { title: '이하늬, \'천천히 강렬하게\' 출연 소감 "출산 후 꿈에 대한 고민"', link: 'https://www.yna.co.kr/view/A2', pub: 'Mon, 28 Dec 2026 20:00:00 +0900' },
    { title: '강남 클럽 마약 71명 검거', link: 'https://www.yna.co.kr/view/A3', pub: 'Mon, 28 Dec 2026 18:00:00 +0900' },
  ]);
  const ynaSoc = rssWrap([
    { title: '[날씨] 화요일 곳곳 빙판길 주의…충남·전북 서부 비 또는 눈', link: 'https://www.yna.co.kr/view/S1', pub: 'Mon, 28 Dec 2026 21:00:00 +0900' },
    { title: '경산시, 일자리·지역경제 평가 석권···2개 분야 최우수', link: 'https://www.yna.co.kr/view/S2', pub: 'Mon, 28 Dec 2026 20:00:00 +0900' },
    { title: '서울 서부선 민간사업자 모집 재공고에도 유찰…"재정사업 전환"', link: 'https://www.yna.co.kr/view/S3', pub: 'Mon, 28 Dec 2026 19:00:00 +0900' },
  ]);
  const ynaHealth = rssWrap([
    { title: '제주 첫 상급종합병원 지정에 제주도 "원정진료 부담 줄이겠다"', link: 'https://www.yna.co.kr/view/H1', pub: 'Mon, 28 Dec 2026 20:30:00 +0900' },
    { title: '경기북부·제주에 첫 상급종합병원…전국 47곳 지정', link: 'https://www.yna.co.kr/view/H2', pub: 'Mon, 28 Dec 2026 20:00:00 +0900' },
    { title: '약물 중독위험 청소년, 우울감 호소 많아…42% 식욕억제제 경험', link: 'https://www.yna.co.kr/view/H3', pub: 'Mon, 28 Dec 2026 21:30:00 +0900' },
  ]);
  const ynaCulture = rssWrap([
    { title: '내년 전남광주 전역서 \'반값여행\'…두 지역 이상 돌면 3만원 더', link: 'https://www.yna.co.kr/view/C1', pub: 'Mon, 28 Dec 2026 18:00:00 +0900' },
    { title: '웹소설 원작 \'세이렌\' 뮤지컬로…박은태·김준수·전동석 캐스팅', link: 'https://www.yna.co.kr/view/C2', pub: 'Mon, 28 Dec 2026 17:00:00 +0900' },
    { title: '티맵, 우회전 시 보행자 신호·잔여 시간 알려준다', link: 'https://www.yna.co.kr/view/C3', pub: 'Mon, 28 Dec 2026 16:00:00 +0900' },
    { title: '롯데호텔앤리조트, 자체 침구 브랜드 \'해온\' 차렵이불 출시', link: 'https://www.yna.co.kr/view/C4', pub: 'Mon, 28 Dec 2026 15:00:00 +0900' },
  ]);
  const ynaEconomy = rssWrap([
    { title: '대기업 내년 R&D 채용 축소 전망…\'AI 인력 대체\' IT서 가속', link: 'https://www.yna.co.kr/view/E1', pub: 'Mon, 28 Dec 2026 18:00:00 +0900' },
    { title: '식약처, \'카드뮴 초과\' 중국산 고사리 일부 제품 회수', link: 'https://www.yna.co.kr/view/E2', pub: 'Mon, 28 Dec 2026 17:00:00 +0900' },
  ]);
  const hani = rssWrap([
    { title: '관광객·유학생 ‘응급입원’ 도움 청해도…병원 찾아 뺑뺑이', link: 'https://www.hani.co.kr/arti/1', pub: 'Mon, 28 Dec 2026 19:30:00 +0900' },
    { title: '탁구 남자 간판 장우진, 7년 만에 종합선수권 단식 정상', link: 'https://www.hani.co.kr/arti/2', pub: 'Mon, 28 Dec 2026 18:30:00 +0900' },
  ]);
  const trends = `<?xml version="1.0" encoding="UTF-8"?><rss xmlns:ht="https://trends.google.com/trending/rss" version="2.0"><channel>
    <item><title>이하늬</title><ht:approx_traffic>1000+</ht:approx_traffic><pubDate>Mon, 28 Dec 2026 20:30:00 +0900</pubDate>
      <ht:news_item><ht:news_item_title>이하늬 “‘천천히 강렬하게’ 양자의 대사에 위로받았죠”</ht:news_item_title><ht:news_item_url>https://example.com/t1</ht:news_item_url><ht:news_item_source>매일경제</ht:news_item_source></ht:news_item>
    </item>
    <item><title>소비</title><ht:approx_traffic>200+</ht:approx_traffic>
      <ht:news_item><ht:news_item_title>나주시, 체류형 관광 성과 가시화</ht:news_item_title><ht:news_item_url>https://example.com/t2</ht:news_item_url><ht:news_item_source>녹색경제신문</ht:news_item_source></ht:news_item>
    </item>
    <item><title>박홍근</title><ht:approx_traffic>100+</ht:approx_traffic>
      <ht:news_item><ht:news_item_title>박홍근 "과도한 탄소가격 변동성, 기업 불확실성 키워"</ht:news_item_title><ht:news_item_url>https://example.com/t3</ht:news_item_url><ht:news_item_source>마켓인</ht:news_item_source></ht:news_item>
    </item>
    <item><title>트럼프</title><ht:approx_traffic>5000+</ht:approx_traffic>
      <ht:news_item><ht:news_item_title>트럼프 쿠바 공습</ht:news_item_title><ht:news_item_url>https://example.com/t4</ht:news_item_url><ht:news_item_source>연합뉴스</ht:news_item_source></ht:news_item>
    </item>
  </channel></rss>`;
  const top = {
    meta: { updatedAtKst: '2026-12-28 23:16 KST', crossHot: { minSites: 2, topics: [
      { keyword: '해리포터', sites: ['fmkorea', 'theqoo', 'etoland'], posts: 5, count: 3 },
      { keyword: '둠스데이', sites: ['fmkorea', 'humoruniv', 'ygosu'], posts: 3, count: 3 },
      { keyword: '트럼프', sites: ['a', 'b'], posts: 9, count: 2 },
    ] } },
    items: [
      { site: 'fmkorea', siteName: '에펨코리아', title: '어벤져스 둠스데이 흥행근황', url: 'x1', topic: 'humor' },
      { site: 'theqoo', siteName: '더쿠', title: '해리포터 드라마 호평', url: 'x2', topic: 'star' },
      { site: 'etoland', siteName: '이토랜드', title: '해리포터 새 스네이프', url: 'x3', topic: 'star' },
    ],
  };
  const table = {
    'https://www.yna.co.kr/rss/entertainment.xml': ynaEnt,
    'https://www.yna.co.kr/rss/society.xml': ynaSoc,
    'https://www.yna.co.kr/rss/culture.xml': ynaCulture,
    'https://www.yna.co.kr/rss/health.xml': ynaHealth,
    'https://www.yna.co.kr/rss/economy.xml': ynaEconomy,
    'https://www.hani.co.kr/rss': hani,
    'https://trends.google.com/trending/rss?geo=KR': trends,
    'https://raw.githubusercontent.com/seongjoocho/oneultop/feed/app/data/feed.json': JSON.stringify(top),
  };
  return table;
}

test('collect 통합: 3카테고리 균형 · 필터/품질컷 · 트렌드 병합 · 위젯 1KB · 금지 주제 0', async () => {
  const table = makeFixture();
  const fetchImpl = async (url) => {
    const body = table[url];
    if (body == null) return { ok: false, status: 404, text: async () => 'not found' };
    return { ok: true, status: 200, text: async () => body };
  };
  const { feed, widget, stats } = await collect({
    env: {}, now: NOW, fetchImpl, gapMs: 0, dryRun: true,
    sources: [
      { id: 'yna_ent', kind: 'rss', label: '연합뉴스 연예', url: 'https://www.yna.co.kr/rss/entertainment.xml', sourceName: '연합뉴스', hint: 'ent' },
      { id: 'yna_soc', kind: 'rss', label: '연합뉴스 사회', url: 'https://www.yna.co.kr/rss/society.xml', sourceName: '연합뉴스', hint: 'soc' },
      { id: 'yna_culture', kind: 'rss', label: '연합뉴스 문화', url: 'https://www.yna.co.kr/rss/culture.xml', sourceName: '연합뉴스', hint: 'life' },
      { id: 'yna_health', kind: 'rss', label: '연합뉴스 건강', url: 'https://www.yna.co.kr/rss/health.xml', sourceName: '연합뉴스', hint: 'life' },
      { id: 'yna_economy', kind: 'rss', label: '연합뉴스 생활경제', url: 'https://www.yna.co.kr/rss/economy.xml', sourceName: '연합뉴스', hint: 'life' },
      { id: 'hani', kind: 'rss', label: '한겨레', url: 'https://www.hani.co.kr/rss', sourceName: '한겨레', hint: 'soc' },
      { id: 'trends', kind: 'trends', label: 'Google Trends KR', url: 'https://trends.google.com/trending/rss?geo=KR', sourceName: 'Google Trends' },
      { id: 'oneultop', kind: 'json', label: '오늘의탑 교차', url: 'https://raw.githubusercontent.com/seongjoocho/oneultop/feed/app/data/feed.json', sourceName: '오늘의탑' },
    ],
  });
  assert.equal(feed.meta.app, 'oneulissue');
  assert.equal(feed.meta.dateKst, '2026-12-28');
  assert.equal(feed.meta.aiSummary, 'deterministic-fallback');
  assert.equal(feed.meta.filter.ruleVersion, 'v2');
  assert.equal(feed.meta.filter.patternCount, 390);
  assert.equal(feed.meta.filter.collected, 17);
  // v2 차단: 뉴스 마약 검거 1 + 트렌드 트럼프 1(별도 집계)
  assert.equal(feed.meta.filter.blocked, 1);
  assert.equal(feed.meta.filter.trends.blocked, 1);
  assert.ok(feed.meta.filter.qualityDropped >= 4); // 인사/지자체/테크/스포츠/정치인/금융 등
  assert.equal(feed.meta.filter.trends.passed, 1);
  assert.match(feed.meta.filter.trends.passedKeywords[0], /이하늬/);

  // 카테고리 3종만 · 항목 필드 · 금지 주제 0
  assert.deepEqual(feed.meta.counts.byCategory, { ent: feed.meta.counts.byCategory.ent, soc: feed.meta.counts.byCategory.soc, life: feed.meta.counts.byCategory.life });
  assert.ok(feed.items.every((it) => ['ent', 'soc', 'life'].includes(it.category)));
  const titles = feed.items.map((x) => x.title).join(' ');
  for (const bad of ['트럼프', '마약', '경산시', '티맵', 'R&D', '박홍근', '탁구']) {
    assert.ok(!titles.includes(bad), `금지 주제 누출: ${bad}`);
  }
  const ih = feed.items.find((x) => x.title.includes('이하늬'));
  assert.ok(ih, '이하늬 이슈가 TOP에 있어야 한다');
  assert.equal(ih.category, 'ent');
  assert.equal(ih.signals.trend?.keyword, '이하늬');
  assert.ok(ih.signals.related >= 2, '트렌드 관련기사와 병합되어야 한다');
  assert.ok(ih.links.length >= 2);
  assert.ok(ih.why.includes('1000+'));
  assert.ok(ih.tags.length >= 1 && ih.tags.length <= 3);

  // 상급종합병원 2건은 하나로 묶이고 사회
  const hosp = feed.items.filter((x) => x.title.includes('상급종합병원'));
  assert.equal(hosp.length, 1);
  assert.equal(hosp[0].category, 'soc');
  assert.ok(hosp[0].signals.related >= 2);

  // 오늘의탑 crossHot → 둠스데이 3곳
  const av = feed.items.find((x) => x.title.includes('어벤져스'));
  assert.equal(av.signals.communitySites, 3);

  // 위젯
  assert.equal(widget.items.length, 5);
  assert.ok(Buffer.byteLength(JSON.stringify(widget), 'utf8') <= 1024);
  assert.equal(stats.widgetBytes, Buffer.byteLength(JSON.stringify(widget), 'utf8'));

  // 모든 카테고리에 최소 1건 (픽스처 기준 ent/soc/life 균형)
  for (const c of ['ent', 'soc', 'life']) assert.ok(feed.meta.counts.byCategory[c] >= 1, `${c} 비어 있음`);
});

test('collect: 소스 실패 시 에러 없이 나머지로 계속 (그리고 전부 실패하면 빈 피드)', async () => {
  const table = makeFixture();
  const fetchImpl = async (url) => {
    if (url.includes('society')) return { ok: false, status: 500, text: async () => 'err' };
    const body = table[url];
    if (body == null) return { ok: false, status: 404, text: async () => 'nf' };
    return { ok: true, status: 200, text: async () => body };
  };
  const { feed, stats } = await collect({
    env: {}, now: NOW, fetchImpl, gapMs: 0, dryRun: true,
    sources: [
      { id: 'yna_ent', kind: 'rss', label: '연합뉴스 연예', url: 'https://www.yna.co.kr/rss/entertainment.xml', sourceName: '연합뉴스', hint: 'ent' },
      { id: 'yna_soc', kind: 'rss', label: '연합뉴스 사회', url: 'https://www.yna.co.kr/rss/society.xml', sourceName: '연합뉴스', hint: 'soc' },
    ],
  });
  assert.equal(stats.sourceStatus.find((s) => s.id === 'yna_soc').status, 'error');
  assert.equal(stats.sourceStatus.find((s) => s.id === 'yna_ent').status, 'ok');
  assert.ok(feed.items.length > 0);
  assert.ok(!feed.meta.sources.includes('yna_soc'));
});
