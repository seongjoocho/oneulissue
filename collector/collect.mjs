#!/usr/bin/env node
// 오늘의이슈 수집기 v0.1 — 상업 안전 기본 소스(공개 RSS) + 필터 v2 + 유사 클러스터링 + 오늘의탑 교차 + 결정론적 요약
//
// 기본 소스 (Google News RSS는 기본 OFF · ENABLE_GOOGLE_NEWS=1일 때만):
//   · 연합뉴스 섹션 RSS: entertainment(연예) · society(사회) · culture(문화) · health(건강) · economy(생활경제)
//   · 한겨레 RSS
//   · Google Trends KR RSS
//   · 오늘의탑 공개 feed.json (제목 교차매칭 — 이슈로 출력하지 않고 화제성 신호로만 사용)
// 산출물: app/data/feed.json (상위 15~20건) · app/data/widget.json (TOP 5, ≤1KB)
// 사용: node collector/collect.mjs   (환경변수: ENABLE_GOOGLE_NEWS=1, GEMINI_API_KEY, GROQ_API_KEY 선택)

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { firstBlock, blockReasons, RULE_COUNT } from './filter.mjs';
import {
  parseRss, parseTrends, cleanText, parsePubDate, dateKst, isoKst, formatKst, trafficValue,
} from './rss.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DATA = path.resolve(__dirname, '..', 'app', 'data');

export const APP_VERSION = 'v0.1.0';
export const CATEGORY_LABEL = Object.freeze({ ent: '연예', soc: '사회', life: '일상' });
export const CATEGORIES = Object.freeze(['ent', 'soc', 'life']);

const UA = 'Mozilla/5.0 (compatible; OneulIssueBot/0.1; +https://github.com/seongjoocho/oneulissue)';

// ─────────────────────────── 기본 수집 소스 (IT 제외) ───────────────────────────
export const SOURCES = Object.freeze([
  { id: 'yna_ent', kind: 'rss', label: '연합뉴스 연예', url: 'https://www.yna.co.kr/rss/entertainment.xml', sourceName: '연합뉴스', hint: 'ent' },
  { id: 'yna_soc', kind: 'rss', label: '연합뉴스 사회', url: 'https://www.yna.co.kr/rss/society.xml', sourceName: '연합뉴스', hint: 'soc' },
  { id: 'yna_culture', kind: 'rss', label: '연합뉴스 문화', url: 'https://www.yna.co.kr/rss/culture.xml', sourceName: '연합뉴스', hint: 'life' },
  { id: 'yna_health', kind: 'rss', label: '연합뉴스 건강', url: 'https://www.yna.co.kr/rss/health.xml', sourceName: '연합뉴스', hint: 'life' },
  { id: 'yna_economy', kind: 'rss', label: '연합뉴스 생활경제', url: 'https://www.yna.co.kr/rss/economy.xml', sourceName: '연합뉴스', hint: 'life' },
  { id: 'hani', kind: 'rss', label: '한겨레', url: 'https://www.hani.co.kr/rss', sourceName: '한겨레', hint: 'soc' },
  { id: 'trends', kind: 'trends', label: 'Google Trends KR', url: 'https://trends.google.com/trending/rss?geo=KR', sourceName: 'Google Trends' },
  { id: 'oneultop', kind: 'json', label: '오늘의탑 교차', url: 'https://raw.githubusercontent.com/seongjoocho/oneultop/feed/app/data/feed.json', sourceName: '오늘의탑' },
]);

// Google News RSS는 <copyright>가 개인·비상업 피드리더 한정 → 기본 OFF. ENABLE_GOOGLE_NEWS=1일 때만 사용.
export const GOOGLE_NEWS_SOURCES = Object.freeze([
  { id: 'gnews_ent', kind: 'rss', label: 'Google News 연예', url: 'https://news.google.com/rss/headlines/section/topic/ENTERTAINMENT?hl=ko&gl=KR&ceid=KR:ko', sourceName: '', hint: 'ent', gapAfterMs: 20000 },
  { id: 'gnews_health', kind: 'rss', label: 'Google News 건강', url: 'https://news.google.com/rss/topics/CAAqIQgKIhtDQkFTRGdvSUwyMHZNR3QwTlRFU0FtdHZLQUFQAQ?hl=ko&gl=KR&ceid=KR:ko', sourceName: '', hint: 'life', gapAfterMs: 20000 },
  { id: 'gnews_sci', kind: 'rss', label: 'Google News 과학', url: 'https://news.google.com/rss/topics/CAAqJggKIiBDQkFTRWdvSUwyMHZNRFp0Y1RjU0FtdHZHZ0pMVWlnQVAB?hl=ko&gl=KR&ceid=KR:ko', sourceName: '', hint: 'life', gapAfterMs: 20000 },
  { id: 'gnews_nation', kind: 'rss', label: 'Google News 대한민국', url: 'https://news.google.com/rss/topics/CAAqIQgKIhtDQkFTRGdvSUwyMHZNRFp4WkRNU0FtdHZLQUFQAQ?hl=ko&gl=KR&ceid=KR:ko', sourceName: '', hint: 'soc', gapAfterMs: 20000 },
  { id: 'gnews_biz', kind: 'rss', label: 'Google News 비즈니스', url: 'https://news.google.com/rss/topics/CAAqJggKIiBDQkFTRWdvSUwyMHZNRGx6TVdZU0FtdHZHZ0pMVWlnQVAB?hl=ko&gl=KR&ceid=KR:ko', sourceName: '', hint: 'life', gapAfterMs: 20000 },
]);

// ─────────────────────────── 제목 토큰 · 유사도 ───────────────────────────
export const STOPWORDS = new Set([
  '오늘', '내일', '어제', '지난', '이번', '올해', '내년', '최초', '최대', '최고', '역대', '공개', '발표', '확인', '예정',
  '가능', '관련', '단독', '속보', '종합', '영상', '사진', '인터뷰', '기자', '뉴스', '보도', '소식', '화제', '이슈', '정리',
  '방법', '이유', '대한', '위해', '통해', '대해', '에서', '까지', '부터', '보다', '처럼', '만에', '동안', '우리', '그런',
  '이런', '어떤', '모두', '다시', '가장', '정말', '너무', '매우', '아주', '더욱', '함께', '그리고', '하지만', '그런데', '때문에',
  '있다', '없다', '한다', '했다', '된다', '됐다', '이다', '아니다', '하는', '되는', '있는', '없는', '위한', '오늘의', '한국',
  '미국', '중국', '일본', '서울', '부산', '전국', '지금', '오전', '오후', '경기', '선수', '감독', '팬', '반응', '댓글', '현장',
  '주의', '안내', '공지', '이벤트', '당첨', '예고', '티저', '모음', '추천', '후기', '비교', '총정리', '레전드', '대박', '근황',
  '진짜', '파트', '외엔', '라디오', '누워', '지내', '기능', '저하', '고백', '썼다', '쓰는', '아니', '제가', '만에', '위로',
  '때', '것', '수', '등', '및', '후', '전', '중', '내', '외', '더', '또', '왜', '어떻게', '무엇', '누가', '언제', '어디',
  '요즘', '이제', '사람', '사람들', '분들', '남자', '여자', '여성', '있어', '이게', '그냥', '아니라', '없이', '보는', '만든', '이거',
  '대표', '직원', '선물', '발언', '연말', '무료', '대학생', '학생들', '학생', '청년', '대학', '아파트', '모델', '게임', '세트',
  '분야', '평가', '정상', '간판', '소감', '출연', '사는', '곳에서', '받게', '한다더니', '돌볼', '돈도', '없어', '멀다', '지닌',
  '살라고', '피우', '위로받아', '고민', '양자', '대사', '모순', '작성', '간소화', '연장', '신고', '개막', '모바일', '온라인', '서비스', '시스템',
  '데이터', '정보', '콘텐츠', '이벤트', '혜택', '구매', '사용', '이용', '전역서', '곳곳', '출신', '눈물', '후배들에게', '과도한',
  '선정', '수상', '공개', '개최', '운영', '진행', '확대', '도입', '마련', '추진', '발생', '증가', '감소', '기록', '돌파', '눈앞',
  '제품', '일부', '친구들', '이야기', '인물', '선택', '기준', '시간', '사이', '장면', '모습', '순간', '경우', '문제', '결과', '내용',
  '상황', '느낌', '생각', '마음', '하루', '아침', '저녁', '주말', '평일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일',
  '일요일', '자주', '조금', '가끔', '굳이', '느껴', '보람', '끌려요', '뚜렷해져', '위로받았죠', '위로받아', '건강해질', '넘어', '출산', '꿈에',
  '새해', '첫', '두', '세', '네', '다섯', '전국', '전역', '지역', '국내', '해외', '글로벌', '공식', '단독', '최신', '속보', '인기', '화제',
  '노사', '쟁의', '교섭', '잠정합의', '임단협', '지정', '도입', '운영', '절차', '서비스', '확인', '예고', '공개', '발표',
  '이상', '이하', '정도', '가량', '내외', '안팎', '대비', '동안', '자체', '기준', '전체', '일반', '주요', '핵심', '비결', '이유',
  '다소', '추워져', '끼를', '꺾인', '최종', '자주', '조금', '가끔',
]);

const VERB_SUFFIX = /(한다|했다|된다|됐다|하다|하는|되는|있는|없는|하며|하고|해서|해도|지만|면서|는데|더니|라고|으며|하게|받게|피우|지닌|살라고|없어|멀다|사는|보는|만든|있어|않는|않다|같은|위한|통한|따른|인한|의한|했고|하고$)/;

const KOREAN_PARTICLES = [
  '에서는', '에서도', '으로는', '으로도', '이라는', '하다는', '했다는', '는다는', '는다고', '라고는', '까지는', '부터는',
  '보다는', '처럼은', '에게는', '한테는', '에서는', '으로', '에서', '에게', '한테', '까지', '부터', '보다', '처럼', '라고',
  '라는', '이다', '에는', '에도', '와는', '과는', '로는', '은', '는', '을', '를', '의', '에', '도', '만', '와', '과', '로',
];

function stripParticleToken(word, { forTag = false } = {}) {
  if (!/[가-힣]/.test(word)) return word;
  // 3글자 미만은 조사 제거를 보수적으로 (사과→사, 아이→아 같은 손실 방지)
  if (word.length < 3) return word;
  for (const p of KOREAN_PARTICLES) {
    if (word.length - p.length < 2) continue;
    if (word.endsWith(p)) return word.slice(0, -p.length);
  }
  // '이'는 받침 있는 앞 글자 + 4글자 이상일 때만 (장원영이→장원영 · 고양이/아이는 보존)
  if (!forTag && word.length >= 4 && word.endsWith('이')) {
    const prev = word.charCodeAt(word.length - 2) - 0xac00;
    if (prev >= 0 && prev < 11172 && prev % 28 !== 0) return word.slice(0, -1);
  }
  if (forTag && word.length >= 4 && word.endsWith('이')) {
    const prev = word.charCodeAt(word.length - 2) - 0xac00;
    if (prev >= 0 && prev < 11172 && prev % 28 !== 0) return word.slice(0, -1);
  }
  return word;
}

export function normalizeTitle(title) {
  return cleanText(title)
    .replace(/^\[[^\]]{1,16}\]\s*/, '')
    .replace(/\s*\((종합|속보|\d+보)\)\s*$/g, '')
    .replace(/[_‘’“”"'`·…,:;!?~\-–—()[\]{}<>《》「」『』|]/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** 제목 → 유사도용 토큰 집합 (조사 제거 · 불용어 제거 · 2글자 이상). */
export function titleTokens(title) {
  const set = new Set();
  for (const raw of normalizeTitle(title).split(' ')) {
    const w0 = raw.replace(/[^0-9a-z가-힣]/g, '');
    if (w0.length < 2) continue;
    if (/\d/.test(w0)) continue; // 날짜·수치·개수 토큰 제외 (2027년 · 2월 · 400만명 등)
    const w = stripParticleToken(w0);
    if (w.length < 2) continue;
    if (STOPWORDS.has(w) || STOPWORDS.has(w0)) continue;
    if (VERB_SUFFIX.test(w) || VERB_SUFFIX.test(w0)) continue;
    if (/^\d+$/.test(w)) continue;
    set.add(w);
  }
  return set;
}

export function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

export function cleanTitle(title) {
  return cleanText(title)
    .replace(/^\[(가요소식|게시판|표|그래픽|일지|모집|부고|인사|동정|정정|사과문|속보|종합|단독|영상|포토|카툰|만화|칼럼|사설|기고)\]\s*/, '')
    .replace(/\s*\((종합|속보|\d+보)\)\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// ─────────────────────────── 카테고리 분류 (연예 · 사회 · 일상) ───────────────────────────
export const ENT_RE = /(연예|아이돌|걸그룹|보이그룹|가수|배우|드라마|영화|예능|앨범|컴백|뮤직비디오|뮤비|콘서트|공연|뮤지컬|시상식|연예대상|박스오피스|개봉|예매|흥행|주연|출연|캐스팅|열애|열애설|이혼|데뷔|팬미팅|팬사인회|빌보드|OST|웹툰|넷플릭스|디즈니|티빙|웨이브|방영|시청률|정규|미니앨범|싱글|타이틀곡|타이틀|MV|KBS|SBS|MBC|JTBC|tvN|ENA|채널A|MBN|TV조선|라디오|성우|모델|미스코리아|이효리|이상순|카리나|장원영|로제|아이유|블랙핑크|방탄|BTS|에스파|뉴진스|르세라핌|트와이스|세븐틴|엑소|임영웅|유재석|강호동|백종원|뮤직|무대|앵콜|팬콘|쇼케이스|리메이크|드라마틱|스타|배역|감독|시나리오|극장가|영화제|레드카펫|솔로|신곡|음원|차트|음악|방송|예능인|연기자|탤런트|개그맨|코미디언|일문일답|제작발표회|시사회|크랭크인|캐릭터|대본|촬영|출연 소감|양자|이하늬|수지|박진영|장나라|김혜윤|염정아|문가영|이진욱|권진아|빅뱅|에이티즈|악뮤|더보이즈|핑클|리사|봉준호|마동석|하정우|이병헌|송혜교|전지현|김수현|이정재|정호연|박은빈|김태리|한소희|차은우|변우석|송중기|현빈|손예진|드라마|영화)/i;

export const SOC_RE = /(날씨|기상|한파|폭설|폭우|호우|대설|빙판|도로|교통|지하철|버스|기차|운행|출근길|퇴근길|안전|소방|구조|응급|재활용|분리배출|배출|쓰레기|환경|미세먼지|황사|산불|정전|단수|수도|전기|가스|공공|주민|마을|학교|학생|교육|교사|입시|대학|장학|복지|지원금|수당|병역|군대|병무|119|지진|태풍|해일|안개|결빙|제설|제설차|도로공사|고속도로|철도|KTX|SRT|공항|결항|지연|운전|면허|차량|주차|단속|과태료|범칙금|민원|행정|우편|택배|반려|유기견|보호소|봉사|기부|나눔|주거|임대|청약|입주|이사|재개발|재건축|정비|공원|산책|축제|불꽃|해맞이|성탄|연말|새해|명절|설날|추석|휴일|공휴일|대체공휴일)/;

export const LIFE_RE = /(건강|병원|의사|의학|질환|증상|다이어트|영양|식품|음식|레시피|요리|카페|디저트|커피|맛집|여행|숙소|호텔|항공|배달|쇼핑|소비|할인|세일|트렌드|생활|육아|반려동물|강아지|고양이|인테리어|청소|세탁|가전|스마트폰|웨어러블|웰니스|운동|헬스|수면|스트레스|우울|식단|제철|과일|채소|빵|편의점|신제품|출시|판매|매출|브랜드|팝업|전시|책|도서|계절|겨울|여름|봄|가을|환절기|감기|독감|눈 건강|치아|구강|피부|화장품|패션|뷰티|향수|명품|가격|월급|연봉|저축|적금|연금|카드|포인트|전기요금|가스요금|통신요금|요금제|음료|주류|맥주|와인|점심|저녁|아침|간식|야식|명절|설날|크리스마스|연말|신년|새해|휴가|명소|관광|캠핑|등산|바다|해수욕장|온천|스파|마사지|명상|요가|필라테스|물동량|항만|컨테이너|수출|수입|무역|소상공인|자영업|창업|프랜차이즈|유통|소비자|가성비|가심비|세일즈|판촉|상권|시장|중고|경매|공방|플리마켓|도서관|독서|문화|공연장|미술관|박물관|축제|전통시장|로컬|힐링|취미|낚시|러닝|자전거|인라인|스키|보드|서핑|출간|신간|문학|소설|에세이|작가|웹툰)/i;

export const SOC_STRONG_RE = /(날씨|기상|한파|폭설|폭우|호우|대설|빙판|도로|교통|지하철|버스|기차|운행|개통|출근길|퇴근길|안전|소방|구조|응급|재활용|분리배출|배출|쓰레기|환경|미세먼지|황사|산불|정전|단수|수도|공공|주민|마을|학교|학생|교육|교사|입시|대학|장학|복지|지원금|수당|병역|군대|병무|119|지진|안개|결빙|제설|고속도로|철도|KTX|공항|결항|운전|면허|차량|주차|단속|범칙금|민원|행정|우편|택배|주거|임대|청약|입주|이사|재개발|재건축|공원|축제|불꽃|해맞이|성탄|새해|명절|휴일|공휴일|기온|추워|더워|영하|영상|건조|상급종합병원|권역응급의료|응급실|간병|진료지원|비대면진료|건강생활실천지원금|급식|영양표시|의료비|산후조리|출산축하금|임신축하금|요양병원|심평원|탕전실|공공의료|돌봄|병원 지정|의료.*지원|임상·건강정보|국민 .*건강정보)/;

function categoryForMember(feedId, title) {
  const t = String(title ?? '');
  if (feedId === 'yna_ent' || feedId === 'gnews_ent') return 'ent';
  if (feedId === 'yna_health' || feedId === 'gnews_health' || feedId === 'gnews_sci' || feedId === 'gnews_biz') {
    if (ENT_RE.test(t)) return 'ent';
    if (SOC_STRONG_RE.test(t)) return 'soc'; // 병원 지정 · 간병 · 비대면진료 · 급식 등 의료·복지 제도
    return 'life';
  }
  if (feedId === 'yna_economy') return ENT_RE.test(t) ? 'ent' : 'life';
  if (feedId === 'yna_culture') {
    if (ENT_RE.test(t)) return 'ent';
    if (SOC_STRONG_RE.test(t)) return 'soc'; // 수요응답형 버스 등
    return 'life';
  }
  if (feedId === 'yna_soc' || feedId === 'gnews_nation') return ENT_RE.test(t) ? 'ent' : 'soc';
  // 한겨레 · 트렌드 · 기타 일반 피드
  if (ENT_RE.test(t)) return 'ent';
  if (SOC_STRONG_RE.test(t)) return 'soc';
  if (LIFE_RE.test(t)) return 'life';
  if (SOC_RE.test(t)) return 'soc';
  return 'soc';
}

export function classifyCategory(members, trendKeyword = '') {
  const votes = { ent: 0, soc: 0, life: 0 };
  for (const m of members) votes[categoryForMember(m.feedId, m.title)] += 1;
  if (trendKeyword) votes[categoryForMember('trends', trendKeyword)] += 1;
  const order = ['ent', 'soc', 'life'];
  let best = 'soc';
  let bestV = -1;
  for (const c of order) {
    if (votes[c] > bestV) { best = c; bestV = votes[c]; }
  }
  // 동률이면 대표 기사의 피드가 속한 카테고리
  if (members.length) {
    const counts = order.map((c) => [c, votes[c]]);
    const max = Math.max(...counts.map((x) => x[1]));
    const tied = counts.filter((x) => x[1] === max).map((x) => x[0]);
    if (tied.length > 1) {
      const repCat = categoryForMember(members[0].feedId, members[0].title);
      if (tied.includes(repCat)) return repCat;
    }
  }
  return best;
}

// ─────────────────────────── 2차 품질컷 (필터 v2 통과분 대상 · 별도 집계) ───────────────────────────
// 필터 v2는 그대로 두고, v2에 없는 스포츠·사고 누출·군사·IT/산업·지자체 보도자료를 한 겹 더 걸러낸다.
// (IT는 오늘의AI 전담 · 경제는 생활·소비 트렌드만 · 지자체 홍보성 기사 제외)
const Q = {
  bracketPR: /^\[(인사|패트롤|경제스냅|바이오스냅|부고|동정|정정|사과문|게시판|모집|알림|공지|픽!|동포의 창)\]|^\[[가-힣]{1,5}(소식|스냅)\]|^\[연합뉴스/, // [가요소식] 등은 제외
  sports: /탁구|종합선수권|축구|테니스|배드민턴|복싱|격투|UFC|MMA|올림픽|패럴림픽|월드컵|챔피언스리그|프로야구|프로축구|NBA|NFL|EPL|PGA|LPGA|마라톤|씨름|역도|태권도|펜싱|양궁|쇼트트랙|스피드스케이팅|피겨|컬링|핸드볼|체육상|체육대상|체육협회|체육회|홈런|타점|완투|구단|이적료|감독 경질|시즌권|경기장|선수권|승강|K리그|KBO|V리그|WKBL/i,
  accident: /숨져|숨지|추돌|폐사|인명피해|화재|불…|불이 났|불이 나|대피|입건|해경|참변|마지막 길|빈소|발인|영결식|세 남매|네 남매|누출|유출|매몰|추락|고립|부상자|부상으로|중상|사상자|피습|테러|폭탄|흉기|칼부림|실종|익사|변사|시신|자살|성범죄|학대|마약|음주운전|성폭행|성추행|사기|횡령|배임|절도|강도|살인|살해|폭행|사망|별세|부고|구속|체포|검거|영장|압수수색|기소|재판|선고|징역|집행유예|항소|상고|무죄|유죄|고발|고소|소송|손배소|손해배상|의혹|논란/i,
  military: /해군|육군|공군|해병|구축함|취역|전투기|방산|군함|함정|합동훈련|핵무력|3축체계|무기체계|국방/i,
  techBiz: /(^|[^A-Za-z])AI([^A-Za-z]|$)|인공지능|R&D|(^|[^A-Za-z])IT([^A-Za-z]|$)|IT서|소프트웨어|플랫폼|스타트업|반도체|로봇|자율주행|전기차|배터리|클라우드|빅데이터|메타버스|가상자산|핀테크|블록체인|데이터센터|스마트폰|갤럭시|아이폰|온라인 승정원|상표|특허|지재처|지식재산|암호체계|인터넷뱅킹|카드결제|미래모빌리티|인공태양|핵융합|티맵|내비|우회전|보행자 신호|배출권|온실가스 거래|삼성바이오|바이오|바이오스냅/i,
  politicsExtra: /박홍근|박균택|유승민|김용현|권성동|송언석|이진숙|최상목|한덕수|김건희|명태균|이진우|여인형|문상호|홍장원|조지호|김봉식|목현태|백종태|이상민|장관|의원|대변인|원내대표|당대표|위원장|도지사|교육감|후보|출마|당선|개각|청문회/i,
  localPR: /^[가-힣]{2,5}(시|군|구)[,\s]|[가-힣]{2,4}(시|군),|시정|군정|구정|청렴도|평가 석권|최우수|우수기관|감사패|업무협약|맞손|성과 가시화|체류형 관광|재개장|첫 삽|준공식|착공식|선포식|출범식|기념식|간담회|공론화|도시공사|상공회의소|상공계|연구원|진흥원|공단|복지관|협의회|추진단|지원센터|시범사업|조성 박차|개통식|현장행보|반디키움센터|향토|군민|주민투표|안전체험마을|체험마을|한지테마파크|이 시각|헤드라인|과학상|학술상|예술상|문화상|영재학교|특목고|미용예술고|기탁자|장학금 전달|방송·미디어기관/i,
  finance: /은행|금융|캐피탈|증권|보험|외환|환율|주가|증시|채권|금리|대출|예금|적금|펀드|투자|자산|코인|가상자산|상공회의소|상공계|회관|산업|기업|수주|계약 체결|채용|조직개편|인사|토지거래|LH|분양|아파트|재건축|재개발|입주|외국환|시세|스와프|유동성|저축은행|대부업|결제|뱅킹|송금/i,
  pharma: /제약|바이오|셀트리온|휴젤|대웅|녹십자|임상|품목허가|허가 획득|JP모건|사이버|유출|계약 체결|인사|조직|공장|수출|매출|실적|특허|신약|바이오스냅/i,
  opinion: /그림판|사설|칼럼|만평|오피니언|\[기고\]|\[투고\]/,
};

/** 품질컷 사유를 반환 (통과면 null). v2 필터와 별개 단계. */
export function qualityDrop(title, feedId = '') {
  const raw = String(title ?? '').replace(/\s+/g, ' ').trim();
  if (Q.bracketPR.test(raw)) return 'bracket-pr'; // cleanTitle 전에 원본으로 검사 ([인사] 등)
  const t = cleanTitle(raw);
  if (Q.politicsExtra.test(t)) return 'politics-extra';
  if (Q.sports.test(t)) return 'sports';
  if (Q.accident.test(t)) return 'accident';
  if (Q.military.test(t)) return 'military';
  if (Q.techBiz.test(t)) return 'tech-biz';
  if (Q.localPR.test(t)) return 'local-pr';
  if (Q.finance.test(t)) return 'finance';
  if (feedId === 'yna_economy' && !LIFE_RE.test(t)) return 'economy-not-life';
  if (feedId === 'yna_health' && Q.pharma.test(t)) return 'pharma-biz';
  if (feedId === 'yna_culture' && Q.finance.test(t)) return 'finance';
  if (feedId === 'hani' && Q.opinion.test(t)) return 'opinion';
  return null;
}

// ─────────────────────────── 태그 · 폴백 요약 ───────────────────────────
const TAG_HARD_STOP = new Set([
  '오늘', '내일', '어제', '지난', '이번', '올해', '내년', '최초', '최대', '최고', '역대', '관련', '단독', '속보', '종합', '영상', '사진',
  '기자', '뉴스', '보도', '소식', '화제', '이슈', '대한', '위해', '통해', '대해', '에서', '까지', '부터', '보다', '처럼', '만에', '동안',
  '우리', '그런', '이런', '어떤', '모두', '다시', '가장', '정말', '너무', '매우', '아주', '더욱', '함께', '그리고', '하지만', '그런데',
  '때문에', '있다', '없다', '한다', '했다', '된다', '됐다', '이다', '아니다', '하는', '되는', '있는', '없는', '위한', '오늘의', '한국',
  '미국', '중국', '일본', '서울', '부산', '전국', '지금', '오전', '오후', '이상', '이하', '정도', '가량', '내외', '안팎', '대비', '자체', '전체',
  '일반', '주요', '새해', '첫', '두', '세', '네', '사람', '사람들', '분들', '이제', '요즘', '그냥', '이거', '이게', '있어', '없어',
  '돌파', '기록', '인기', '화제', '공개', '발표', '확대', '운영', '진행', '지원', '도입', '마련', '추진', '선정', '수상', '개최',
  '파트', '원작', '브랜드', '초과', '유치', '모집', '최종', '다소', '꺾인', '끼를',
]);

export function extractTags(title, trendKeyword = '', max = 3) {
  const out = [];
  if (trendKeyword) {
    const k = cleanText(trendKeyword).replace(/[‘’“”"']/g, '').trim();
    if (k.length >= 2 && k.length <= 16) out.push(k);
  }
  const norm = normalizeTitle(title);
  const pass = (hardOnly) => {
    for (const raw of norm.split(' ')) {
      if (out.length >= max) break;
      const w0 = raw.replace(/[^0-9a-z가-힣]/g, '');
      if (w0.length < 2) continue;
      if (/\d/.test(w0)) continue; // '500만', '1위', '22위', '2027년' 등 수치·연도 제외
      if (hardOnly) { if (TAG_HARD_STOP.has(w0)) continue; }
      else if (STOPWORDS.has(w0)) continue;
      const w = stripParticleToken(w0, { forTag: true });
      if (w.length < 2) continue;
      if (VERB_SUFFIX.test(w) && !/[가-힣]하게$/.test(w)) continue;
      if (hardOnly) { if (TAG_HARD_STOP.has(w)) continue; }
      else if (STOPWORDS.has(w)) continue;
      if (!out.includes(w)) out.push(w);
    }
  };
  pass(false);
  if (out.length < max) pass(true); // 태그가 모자라면 부드러운 불용어도 허용해 3개까지 채움
  return out.slice(0, max);
}

export function buildFallbackWhy({ tags, categoryLabel, signals, sourceNames }) {
  const tag = tags[0] || '이 이슈';
  const trend = signals.trend;
  const sites = signals.communitySites || 0;
  const related = signals.related || 1;
  const src = (sourceNames && sourceNames[0]) || '주요 매체';

  let primary;
  let s1;
  if (trend) {
    primary = 'trend';
    s1 = `구글 트렌드 KR에 ‘${trend.keyword}’가 ${trend.traffic}로 오르며 관심이 쏠렸어요.`;
  } else if (sites > 0) {
    primary = 'community';
    s1 = `커뮤니티 ${sites}곳에서 ‘${tag}’ 관련 글이 함께 올라오고 있어요.`;
  } else if (related >= 2) {
    primary = 'related';
    s1 = `‘${tag}’ 관련 기사가 ${related}건 이어지며 여러 매체가 함께 다뤘어요.`;
  } else {
    primary = 'source';
    s1 = `${src}에서 ‘${tag}’ 관련 소식이 올라오며 오늘의 ${categoryLabel} 이슈로 눈에 띄었어요.`;
  }

  const secondary = [];
  if (primary !== 'trend' && trend) secondary.push(`구글 트렌드 KR ${trend.traffic}`);
  if (primary !== 'community' && sites > 0) secondary.push(`커뮤니티 ${sites}곳 반응`);
  if (primary !== 'related' && related >= 2) secondary.push(`관련 기사 ${related}건`);
  if (!secondary.length) return s1; // 1문장으로 충분
  const s2 = `${secondary.join(', ')}도 함께 확인돼요.`;
  return `${s1}\n${s2}`;
}

// ─────────────────────────── 클러스터링 ───────────────────────────
function titleQuality(title, feedId) {
  const t = cleanTitle(title);
  const feedPriority = { yna_ent: 12, yna_soc: 12, yna_health: 12, yna_economy: 12, yna_culture: 11, hani: 10, trends: 7 };
  let q = feedPriority[feedId] ?? 5;
  if (/^\[/.test(title)) q -= 8;
  if (t.length >= 16 && t.length <= 60) q += 6;
  else if (t.length > 60) q += 2;
  return q + Math.min(t.length, 50) * 0.1;
}

function dedupeKey(item) {
  if (item.link) return `u:${item.link}`;
  return `t:${normalizeTitle(item.title)}`;
}

/** Jaccard ≥ threshold(기본 0.45) 그리디 클러스터링. */
export function clusterItems(items, threshold = 0.45) {
  const clusters = [];
  for (const item of items) {
    const tokens = titleTokens(item.title);
    let best = null;
    let bestScore = 0;
    for (const c of clusters) {
      const jac = jaccard(tokens, c.seedTokens);
      // Jaccard≥0.45 기본. 짧은 제목에서 3개 이상 핵심 토큰이 겹치고 포함관계(≥0.6)면 같은 이슈로 묶는다.
      let inter = 0;
      for (const x of tokens) if (c.seedTokens.has(x)) inter += 1;
      const minSize = Math.min(tokens.size, c.seedTokens.size);
      const overlap = minSize ? inter / minSize : 0;
      const score = (jac >= threshold || (inter >= 2 && overlap >= 0.65)) ? Math.max(jac, threshold + overlap * 0.01) : 0;
      if (score > bestScore) { best = c; bestScore = score; }
    }
    if (best) {
      const key = dedupeKey(item);
      if (!best.items.some((x) => dedupeKey(x) === key)) best.items.push(item);
      if (!best.itemKeys.has(key)) { best.itemKeys.add(key); }
    } else {
      clusters.push({ seedTokens: tokens, items: [item], itemKeys: new Set([dedupeKey(item)]) });
    }
  }
  for (const c of clusters.slice()) {
    // 대표 기사 선택
    let rep = c.items[0];
    let bestQ = -Infinity;
    for (const it of c.items) {
      const q = titleQuality(it.title, it.feedId);
      if (q > bestQ) { bestQ = q; rep = it; }
    }
    c.rep = rep;
    c.members = c.items.slice().sort((a, b) => titleQuality(b.title, b.feedId) - titleQuality(a.title, a.feedId));
  }
  return clusters;
}

// ─────────────────────────── 오늘의탑 교차 인덱스 ───────────────────────────
export function buildCommunityIndex(topItems, crossHotTopics = null) {
  const siteNames = new Map();
  for (const it of topItems || []) {
    if (it?.site) siteNames.set(it.site, it.siteName || it.site);
  }
  const topics = [];
  const tokToTopics = new Map();
  const seenKw = new Set();
  for (const t of crossHotTopics || []) {
    const keyword = cleanText(String(t?.keyword ?? ''));
    if (!keyword || keyword.length < 2) continue;
    if (seenKw.has(keyword)) continue;
    if (firstBlock(keyword)) continue; // 정치·사건·혐오 키워드 제외
    if (STOPWORDS.has(keyword) || STOPWORDS.has(stripParticleToken(keyword))) continue;
    const toks = titleTokens(keyword);
    if (!toks.size) continue;
    if ([...toks].every((x) => x.length < 2)) continue;
    const sites = [...new Set(t.sites || [])];
    if (sites.length < 2) continue;
    seenKw.add(keyword);
    const idx = topics.length;
    topics.push({
      keyword,
      tokens: toks,
      sites,
      names: sites.map((s) => siteNames.get(s) || s),
      sitesCount: sites.length,
      posts: Number(t.posts) || Number(t.count) || sites.length,
    });
    for (const tok of toks) {
      let arr = tokToTopics.get(tok);
      if (!arr) { arr = []; tokToTopics.set(tok, arr); }
      arr.push(idx);
    }
  }
  return { topics, tokToTopics, siteNames, hasCrossHot: Array.isArray(crossHotTopics) };
}

/**
 * 오늘의탑 '교차 화제(crossHot)' 기반 커뮤니티 교차.
 * crossHot은 이미 2곳 이상 커뮤니티에서 동시에 언급된 키워드만 포함하므로
 * 일반어 한 단어로 수십 곳이 잡히는 노이즈가 없다.
 */
export function matchCommunity(tokens, trendKeyword, communityIndex) {
  const query = new Set(tokens);
  if (trendKeyword) for (const t of titleTokens(trendKeyword)) query.add(t);
  const matchedTopics = new Set();
  const usedTokens = [];
  for (const tok of query) {
    if (tok.length < 2) continue;
    const arr = communityIndex.tokToTopics.get(tok);
    if (!arr) continue;
    usedTokens.push(tok);
    for (const ti of arr) matchedTopics.add(ti);
  }
  const sites = new Set();
  const names = [];
  let posts = 0;
  const keywords = [];
  for (const ti of matchedTopics) {
    const tp = communityIndex.topics[ti];
    keywords.push(tp.keyword);
    posts += tp.posts;
    for (const s of tp.sites) {
      if (!sites.has(s)) { sites.add(s); names.push(communityIndex.siteNames.get(s) || s); }
    }
  }
  return { sites: sites.size, posts, siteNames: names.slice(0, 6), tokens: usedTokens, keywords: keywords.slice(0, 6) };
}

/** 트렌드 키워드가 제목에 실제로 등장하는지 (단어 단위 · 조사 제거). */
export function trendMatchesTitle(keyword, title) {
  const kwParts = normalizeTitle(keyword).split(' ').map((w) => stripParticleToken(w)).filter(Boolean);
  if (!kwParts.length) return false;
  const titleWords = new Set(normalizeTitle(title).split(' ').map((w) => stripParticleToken(w)).filter(Boolean));
  return kwParts.every((p) => titleWords.has(p));
}

/** 같은 트렌드 키워드에 걸린 클러스터들을 하나로 합친다 (예: 이하늬 — 연합뉴스 + 트렌드 관련기사 2건). */
export function mergeTrendClusters(clusters, trendPassed) {
  let list = clusters.slice();
  for (const tr of trendPassed || []) {
    const hit = list.filter((c) => c.items.some((m) => trendMatchesTitle(tr.keyword, m.title)));
    if (hit.length < 2) continue;
    const merged = { seedTokens: hit[0].seedTokens, items: [], itemKeys: new Set(), mergedTrend: tr.keyword };
    for (const c of hit) {
      for (const it of c.items) {
        const k = dedupeKey(it);
        if (merged.itemKeys.has(k)) continue;
        merged.itemKeys.add(k);
        merged.items.push(it);
      }
    }
    let rep = merged.items[0];
    let bestQ = -Infinity;
    for (const it of merged.items) {
      const q = titleQuality(it.title, it.feedId);
      if (q > bestQ) { bestQ = q; rep = it; }
    }
    merged.rep = rep;
    merged.members = merged.items.slice().sort((a, b) => titleQuality(b.title, b.feedId) - titleQuality(a.title, a.feedId));
    list = list.filter((c) => !hit.includes(c));
    list.push(merged);
  }
  return list;
}

// ─────────────────────────── 점수 · 균형 선별 ───────────────────────────
export function computeHeat({ trend, related, communitySites, feedCount }) {
  const h = 30 * (trend ? 1 : 0)
    + 20 * Math.min(1, related / 5)
    + 30 * Math.min(1, communitySites / 4)
    + 20 * Math.min(1, feedCount / 2);
  return Math.round(h * 10) / 10;
}

export function selectBalanced(pool, { target = 18, perCategoryMax = 7, minPerCategory = 6 } = {}) {
  const byCat = new Map(CATEGORIES.map((c) => [c, []]));
  const rest = [];
  for (const x of pool) {
    if (byCat.has(x.category)) byCat.get(x.category).push(x);
    else rest.push(x);
  }
  const cmp = (a, b) => (b.heat - a.heat)
    || ((Date.parse(b.publishedAtIso || 0) || 0) - (Date.parse(a.publishedAtIso || 0) || 0))
    || a.title.localeCompare(b.title, 'ko');
  for (const arr of byCat.values()) arr.sort(cmp);
  rest.sort(cmp);

  const chosen = [];
  const pickedIds = new Set();
  const counts = { ent: 0, soc: 0, life: 0 };
  const add = (x) => {
    if (!x || pickedIds.has(x._key)) return false;
    if (counts[x.category] >= perCategoryMax) return false;
    chosen.push(x); pickedIds.add(x._key); counts[x.category] += 1; return true;
  };
  // 1) 각 카테고리 최소 보장
  for (const c of CATEGORIES) {
    for (const x of byCat.get(c).slice(0, Math.min(minPerCategory, perCategoryMax))) add(x);
  }
  // 2) 남은 자리는 heat 순으로, 카테고리 상한(7) 지키며 채움
  const others = [...CATEGORIES.flatMap((c) => byCat.get(c)), ...rest].sort(cmp);
  for (const x of others) {
    if (chosen.length >= target) break;
    add(x);
  }
  // 3) target에 못 미치면 상한을 풀고 더 채움 (게재할 기사가 적은 날 대비)
  if (chosen.length < target) {
    for (const x of others) {
      if (chosen.length >= target) break;
      if (!pickedIds.has(x._key)) { chosen.push(x); pickedIds.add(x._key); counts[x.category] = (counts[x.category] || 0) + 1; }
    }
  }
  chosen.sort(cmp);
  return chosen;
}

// ─────────────────────────── 위젯 (TOP 5 · ≤1024B) ───────────────────────────
const C_KO = { ent: '연예', soc: '사회', life: '일상' };

function charTruncate(s, max) {
  const chars = [...String(s ?? '')];
  if (chars.length <= max) return chars.join('');
  return chars.slice(0, Math.max(1, max - 1)).join('') + '…';
}

export function buildWidget(feed, updatedIso) {
  // TOP 5 (카테고리 쏠림 방지: 각 카테고리 최대 2건)
  const shorts = [];
  const picked = new Set();
  const perCat = { ent: 0, soc: 0, life: 0 };
  for (const pass of [2, 99]) {
    for (const it of feed.items) {
      if (shorts.length >= 5) break;
      if (picked.has(it.id)) continue;
      if ((perCat[it.category] || 0) >= pass) continue;
      shorts.push(it); picked.add(it.id); perCat[it.category] = (perCat[it.category] || 0) + 1;
    }
  }
  let widget;
  for (const lim of [22, 20, 18, 16, 14, 12]) {
    widget = {
      v: 1,
      date: feed.meta.dateKst,
      updated: updatedIso || feed.meta.generatedAt,
      items: shorts.map((it, i) => {
        const t = charTruncate(String(it.title).replace(/[‘’“”"']/g, ''), lim);
        let sub = it.tags && it.tags.length >= 2
          ? it.tags.slice(1, 3).join('·')
          : (it.signals?.trend ? `트렌드 ${it.signals.trend.traffic}` : (it.signals?.communitySites ? `커뮤니티 ${it.signals.communitySites}곳` : `관련 기사 ${it.signals?.related ?? 1}건`));
        const s = charTruncate(sub, lim + 2);
        const k = charTruncate(it.tags?.[0] || it.signals?.trend?.keyword || it.categoryLabel, 12);
        return { r: i + 1, c: C_KO[it.category] || it.categoryLabel, t, s, k };
      }),
    };
    if (Buffer.byteLength(JSON.stringify(widget), 'utf8') <= 1024) break;
  }
  return widget;
}

// ─────────────────────────── AI 요약 (선택 · 실패 시 폴백) ───────────────────────────
function parseAiJson(text) {
  let t = String(text ?? '').trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
  const m = /\{[\s\S]*\}/.exec(t);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

function buildAiPrompt(item) {
  return [
    '너는 한국 뉴스 요약 편집자다. 아래 이슈를 "왜 떴지?" 2문장으로 요약하라.',
    '규칙:',
    '1) why는 2문장, 총 40~90자 한국어. 제목과 관련기사에 없는 사실은 추측하지 말 것.',
    '2) 감정·판단·조롱 금지. 정치인·정당·사건 피해자 이름 금지.',
    '3) 정치·사건사고·재난·전쟁·경제공포·혐오·스포츠 이슈면 {"drop":true}만 출력.',
    '4) 아니면 카테고리는 ent(연예)·soc(사회)·life(일상) 중 하나.',
    '5) tags는 제목에 나온 핵심 키워드 3개. 출력은 JSON만: {"why":"...","tags":["...","...","..."],"category":"ent|soc|life"}',
    '',
    `제목: ${item.title}`,
    `현재 카테고리: ${item.categoryLabel}`,
    `관련 기사 ${item.signals?.related ?? 1}건 · 커뮤니티 ${item.signals?.communitySites ?? 0}곳 · 트렌드 ${item.signals?.trend ? item.signals.trend.keyword + ' ' + item.signals.trend.traffic : '없음'}`,
  ].join('\n');
}

async function callGemini(apiKey, prompt, fetchImpl) {
  const res = await fetchImpl(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: 256 },
      }),
    },
  );
  if (!res.ok) throw new Error(`gemini HTTP ${res.status}`);
  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
}

async function callGroq(apiKey, prompt, fetchImpl) {
  const res = await fetchImpl('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      model: 'llama-3.1-8b-instant',
      temperature: 0.2,
      max_tokens: 256,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (!res.ok) throw new Error(`groq HTTP ${res.status}`);
  const data = await res.json();
  return data?.choices?.[0]?.message?.content || '';
}

export async function aiSummarizeItem(item, env, fetchImpl) {
  const gemini = env?.GEMINI_API_KEY;
  const groq = env?.GROQ_API_KEY;
  if (!gemini && !groq) return null;
  const prompt = buildAiPrompt(item);
  let raw = '';
  try {
    raw = gemini ? await callGemini(gemini, prompt, fetchImpl) : await callGroq(groq, prompt, fetchImpl);
  } catch (e) {
    if (gemini && groq) {
      try { raw = await callGroq(groq, prompt, fetchImpl); } catch { return null; }
    } else {
      return null;
    }
  }
  const j = parseAiJson(raw);
  if (!j) return null;
  if (j.drop === true) return { drop: true };
  const why = cleanText(String(j.why ?? '')).replace(/\s*\n\s*/g, '\n');
  if (why.length < 15 || why.length > 220) return null;
  if (firstBlock(why)) return null; // 2차 안전망: 요약문에 정치·사건·혐오 단어가 있으면 폐기
  const category = CATEGORIES.includes(j.category) ? j.category : null;
  const tags = Array.isArray(j.tags)
    ? j.tags.map((t) => cleanText(String(t)).replace(/^#/, '')).filter((t) => t.length >= 1 && t.length <= 18).slice(0, 3)
    : null;
  return { drop: false, why, category, tags: tags && tags.length ? tags : null };
}

// ─────────────────────────── 수집 (HTTP) ───────────────────────────
async function fetchTextWithRetry(url, { fetchImpl, attempts = 3, timeoutMs = 15000, baseDelayMs = 700, headers = {} } = {}) {
  let lastErr;
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetchImpl(url, {
        headers: { 'User-Agent': UA, 'Accept-Language': 'ko-KR,ko;q=0.9', ...headers },
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      const text = await res.text();
      return { text, status: res.status, bytes: Buffer.byteLength(text, 'utf8') };
    } catch (e) {
      lastErr = e;
      if (i < attempts - 1) {
        const delay = (e && e.status === 429 ? baseDelayMs * 4 : baseDelayMs) * (2 ** i);
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }
  throw lastErr;
}

async function fetchSource(src, { fetchImpl, env, rawDumpDir, log }) {
  const url = src.url;
  try {
    const { text, status, bytes } = await fetchTextWithRetry(url, {
      fetchImpl,
      attempts: src.kind === 'json' ? 2 : 3,
      timeoutMs: src.kind === 'json' ? 25000 : 15000,
    });
    if (rawDumpDir) {
      try {
        await mkdir(rawDumpDir, { recursive: true });
        const ext = src.kind === 'json' ? 'json' : 'xml';
        await writeFile(path.join(rawDumpDir, `${src.id}.${ext}`), text, 'utf8');
      } catch { /* 원본 덤프 실패는 수집에 영향 없음 */ }
    }
    return { status: 'ok', http: status, bytes, text };
  } catch (e) {
    if (log) log(`  ! ${src.label} 실패: ${e?.message || e}`);
    return { status: 'error', http: e?.status || null, error: String(e?.message || e) };
  }
}

// ─────────────────────────── 메인 collect ───────────────────────────
export async function collect(options = {}) {
  const env = options.env || process.env;
  const now = options.now instanceof Date ? options.now : new Date();
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const log = options.log || (() => {});
  const rawDumpDir = options.rawDumpDir ?? env.RAW_DUMP_DIR ?? null;

  const useGoogleNews = env.ENABLE_GOOGLE_NEWS === '1' || options.enableGoogleNews === true;
  const sources = options.sources || [
    ...SOURCES,
    ...(useGoogleNews ? GOOGLE_NEWS_SOURCES : []),
  ];

  const sourceStatus = [];
  const newsItems = [];
  const trendPassed = [];
  const trendStats = { collected: 0, passed: 0, blocked: 0, qualityBlocked: 0, blockedItems: [] };
  const topItemsRaw = [];
  let oneultopMeta = null;
  let oneultopStats = { collected: 0, passed: 0, blocked: 0 };

  for (let i = 0; i < sources.length; i += 1) {
    const src = sources[i];
    const r = await fetchSource(src, { fetchImpl, env, rawDumpDir, log });
    if (r.status !== 'ok') {
      sourceStatus.push({ id: src.id, label: src.label, status: 'error', error: r.error, items: 0 });
      continue;
    }
    let parsedCount = 0;
    if (src.kind === 'rss') {
      const items = parseRss(r.text, { sourceName: src.sourceName });
      parsedCount = items.length;
      for (const it of items) {
        const source = it.source || src.sourceName || '';
        newsItems.push({
          title: it.title,
          link: it.link,
          pubDate: it.pubDate,
          source,
          feedId: src.id,
          feedLabel: src.label,
          hint: src.hint,
        });
      }
      sourceStatus.push({ id: src.id, label: src.label, status: 'ok', http: r.http, bytes: r.bytes, items: items.length });
    } else if (src.kind === 'trends') {
      const trends = parseTrends(r.text);
      parsedCount = trends.length;
      trendStats.collected += trends.length;
      for (const tr of trends) {
        const joined = `${tr.keyword} ${tr.news.map((n) => n.title).join(' ')}`;
        const b = firstBlock(joined);
        if (b) {
          trendStats.blocked += 1;
          trendStats.blockedItems.push({ keyword: tr.keyword, by: `${b.category}:${b.match}` });
          continue;
        }
        // 트렌드도 2차 품질컷: 정치인·IT/산업·지자체 홍보·금융 등이거나 관련기사가 전부 걸러지면 제외
        const kwQ = qualityDrop(tr.keyword, 'trends');
        const keptNews = tr.news.filter((n) => n.title && !firstBlock(n.title) && !qualityDrop(n.title, 'trends'));
        if (kwQ || keptNews.length === 0) {
          trendStats.qualityBlocked += 1;
          trendStats.blockedItems.push({ keyword: tr.keyword, by: `품질컷:${kwQ || 'related-dropped'}` });
          continue;
        }
        trendStats.passed += 1;
        trendPassed.push({
          keyword: tr.keyword,
          traffic: tr.traffic || '',
          trafficValue: trafficValue(tr.traffic),
          pubDate: tr.pubDate,
          news: keptNews,
        });
      }
      sourceStatus.push({ id: src.id, label: src.label, status: 'ok', http: r.http, bytes: r.bytes, items: trends.length });
    } else if (src.kind === 'json') {
      let data = null;
      try { data = JSON.parse(r.text); } catch { data = null; }
      if (data && Array.isArray(data.items)) {
        parsedCount = data.items.length;
        oneultopMeta = data.meta || null;
        for (const it of data.items) {
          const title = cleanText(it.title || '');
          if (!title) continue;
          oneultopStats.collected += 1;
          if (firstBlock(`${title} ${it.siteName || it.site || ''}`)) oneultopStats.blocked += 1;
          else {
            oneultopStats.passed += 1;
            topItemsRaw.push({ ...it, title });
          }
        }
        sourceStatus.push({
          id: src.id, label: src.label, status: 'ok', http: r.http, bytes: r.bytes, items: data.items.length,
          updatedAtKst: oneultopMeta?.updatedAtKst || null,
        });
      } else {
        sourceStatus.push({ id: src.id, label: src.label, status: 'error', error: 'invalid json shape', items: 0 });
      }
    }
    if (src.gapAfterMs) await new Promise((res) => setTimeout(res, src.gapAfterMs));
    else if (options.gapMs ?? 350) await new Promise((res) => setTimeout(res, options.gapMs ?? 350));
  }

  // ── 1) 필터 v2: 뉴스 기사 → 2차 품질컷(스포츠·사고 누출·IT/산업·지자체 홍보 등) ──
  const blockedByCategory = {};
  const passedV2 = [];
  for (const it of newsItems) {
    const b = firstBlock(`${it.title} ${it.source}`);
    if (b) {
      blockedByCategory[b.category] = (blockedByCategory[b.category] || 0) + 1;
    } else {
      passedV2.push(it);
    }
  }
  const qualityDroppedBy = {};
  const passedNews = [];
  for (const it of passedV2) {
    const q = qualityDrop(it.title, it.feedId);
    if (q) qualityDroppedBy[q] = (qualityDroppedBy[q] || 0) + 1;
    else passedNews.push(it);
  }
  const filterStats = {
    ruleVersion: 'v2',
    patternCount: RULE_COUNT,
    collected: newsItems.length,
    passed: passedNews.length,
    blocked: newsItems.length - passedV2.length, // 필터 v2 차단 수 (품질컷과 별도)
    blockedByCategory,
    v2Passed: passedV2.length,
    qualityDropped: passedV2.length - passedNews.length,
    qualityDroppedBy, 
    trends: {
      collected: trendStats.collected, passed: trendStats.passed, blocked: trendStats.blocked,
      qualityBlocked: trendStats.qualityBlocked,
      passedKeywords: trendPassed.map((t) => `${t.keyword} ${t.traffic}`.trim()),
      blockedItems: trendStats.blockedItems,
    },
    oneultop: {
      collected: oneultopStats.collected, passed: oneultopStats.passed, blocked: oneultopStats.blocked,
      updatedAtKst: oneultopMeta?.updatedAtKst || null,
    },
  };

  // ── 2) 클러스터링 후보: 통과 뉴스 + 통과 트렌드의 관련기사(키워드가 제목에 실제 등장하는 것만) ──
  const candidates = [...passedNews];
  for (const tr of trendPassed) {
    const pub = parsePubDate(tr.pubDate);
    for (const n of tr.news) {
      if (!n.title) continue;
      if (!trendMatchesTitle(tr.keyword, n.title)) continue;
      if (qualityDrop(n.title, 'trends')) continue;
      candidates.push({
        title: n.title,
        link: n.url || '',
        pubDate: tr.pubDate,
        source: n.source || 'Google Trends',
        feedId: 'trends',
        feedLabel: 'Google Trends KR',
        trend: { keyword: tr.keyword, traffic: tr.traffic, trafficValue: tr.trafficValue },
        trendDate: pub ? formatKst(pub) : null,
      });
    }
  }

  const rawClusters = clusterItems(candidates, options.jaccardThreshold ?? 0.45);
  const clusters = mergeTrendClusters(rawClusters, trendPassed);
  const communityIndex = buildCommunityIndex(topItemsRaw, oneultopMeta?.crossHot?.topics || null);

  // ── 3) 클러스터별 신호 · 카테고리 · 요약 · 점수 ──
  const pool = [];
  let keyCounter = 0;
  for (const c of clusters) {
    const members = c.members;
    const rep = c.rep;

    // 트렌드 부착: 트렌드 키워드가 제목에 실제로 등장하는 클러스터에만 (단어 단위 · 조사 제거)
    let trend = null;
    const trendExtraNews = [];
    for (const tr of trendPassed) {
      const matched = members.some((m) => trendMatchesTitle(tr.keyword, m.title));
      if (!matched) continue;
      if (!trend || tr.trafficValue > trend.trafficValue) trend = tr;
      for (const n of tr.news) {
        if (n.title && n.url && trendMatchesTitle(tr.keyword, n.title) && !qualityDrop(n.title, 'trends')) {
          trendExtraNews.push({ name: n.source || 'Google Trends', url: n.url, source: n.title });
        }
      }
    }

    // 카테고리
    const category = classifyCategory(members, trend ? trend.keyword : '');

    // 링크: 기사 멤버(중복 URL 제거) + 트렌드 관련기사, 최대 3개 (출처명 다양하게)
    const linkList = [];
    const seenUrl = new Set();
    const addLink = (name, url) => {
      if (!url || seenUrl.has(url)) return;
      if (linkList.some((l) => l.url === url)) return;
      seenUrl.add(url);
      linkList.push({ name: cleanText(name || '기사'), url });
    };
    for (const m of members) addLink(m.source, m.link);
    for (const l of trendExtraNews) addLink(l.name, l.url);
    const links = linkList.slice(0, 3);

    // 커뮤니티 교차: 멤버 제목 토큰 합집합 + 트렌드 키워드
    const tokenUnion = new Set();
    for (const m of members) for (const t of titleTokens(m.title)) tokenUnion.add(t);
    const comm = matchCommunity(tokenUnion, trend ? trend.keyword : '', communityIndex);

    // 관련 기사 수: 고유 URL 기준 (URL 없으면 제목 기준)
    const related = new Set(members.map((m) => dedupeKey(m))).size;
    const feedSet = new Set(members.map((m) => m.feedId).filter((f) => f !== 'trends'));
    const feedLabels = [...new Set(members.filter((m) => m.feedId !== 'trends').map((m) => m.feedLabel))];
    const sourceNames = [...new Set(members.map((m) => m.source).filter(Boolean))];

    const signals = {
      trend: trend ? { keyword: trend.keyword, traffic: trend.traffic } : null,
      related,
      communitySites: comm.sites,
      communityPosts: comm.posts,
      communityNames: comm.siteNames,
      communityKeywords: comm.keywords || [],
      feeds: feedLabels,
      sources: sourceNames,
    };

    const cleanT = cleanTitle(rep.title);
    const tags = extractTags(cleanT, trend ? trend.keyword : '');
    const why = buildFallbackWhy({ tags, categoryLabel: CATEGORY_LABEL[category], signals, sourceNames });
    const heat = computeHeat({ trend: trend ? 1 : 0, related, communitySites: comm.sites, feedCount: feedSet.size });

    const pub = parsePubDate(rep.pubDate) || parsePubDate(members.map((m) => m.pubDate).find(Boolean)) || now;
    const heatValue = Math.round(heat * 10) / 10;

    pool.push({
      _key: `c${keyCounter++}`,
      category,
      categoryLabel: CATEGORY_LABEL[category],
      title: cleanT,
      rawTitle: rep.title,
      why,
      tags,
      links,
      heat: heatValue,
      publishedAt: formatKst(pub),
      publishedAtIso: pub.toISOString(),
      publishedDate: pub,
      signals,
    });
  }

  // ── 4) 균형 선별 (15~20건 · 카테고리당 최대 7건 내외) ──
  const target = options.target ?? 18;
  let chosen = selectBalanced(pool, { target, perCategoryMax: 7, minPerCategory: 6 });

  // ── 5) AI 요약 (키가 있을 때만) — 실패/드롭 시 결정론적 폴백 유지 ──
  const hasAiKey = Boolean(env.GEMINI_API_KEY || env.GROQ_API_KEY);
  if (hasAiKey && !options.disableAi) {
    const usedKeys = new Set();
    const nextChosen = [];
    const restPool = pool.filter((x) => !chosen.includes(x)).sort((a, b) => b.heat - a.heat);
    let restIdx = 0;
    for (const it of chosen) {
      const ai = await aiSummarizeItem(it, env, fetchImpl);
      if (ai && ai.drop) continue; // 정치·사건 등 2차 판정으로 제외
      if (ai && !ai.drop) {
        it.why = ai.why;
        if (ai.tags) it.tags = ai.tags;
        if (ai.category) { it.category = ai.category; it.categoryLabel = CATEGORY_LABEL[ai.category]; }
      }
      usedKeys.add(it._key);
      nextChosen.push(it);
    }
    chosen = nextChosen;
    if (chosen.length < target) {
      for (const cand of restPool) {
        if (chosen.length >= target) break;
        if (usedKeys.has(cand._key)) continue;
        const ai = await aiSummarizeItem(cand, env, fetchImpl);
        if (ai && ai.drop) continue;
        if (ai && !ai.drop) {
          cand.why = ai.why;
          if (ai.tags) cand.tags = ai.tags;
          if (ai.category) { cand.category = ai.category; cand.categoryLabel = CATEGORY_LABEL[ai.category]; }
        }
        usedKeys.add(cand._key);
        chosen.push(cand);
      }
    }
    chosen.sort((a, b) => (b.heat - a.heat) || (b.publishedDate - a.publishedDate));
  }

  // ── 6) feed.json 조립 ──
  const seq = { ent: 0, soc: 0, life: 0 };
  const dk = dateKst(now);
  const feedItems = chosen.map((it, i) => {
    const n = (seq[it.category] = (seq[it.category] || 0) + 1);
    return {
      id: `${dk}-${it.category}-${String(n).padStart(2, '0')}`,
      rank: i + 1,
      category: it.category,
      categoryLabel: it.categoryLabel,
      title: it.title,
      why: it.why,
      tags: it.tags,
      links: it.links,
      heat: it.heat,
      publishedAt: it.publishedAt,
      publishedAtIso: it.publishedAtIso,
      signals: {
        trend: it.signals.trend,
        related: it.signals.related,
        communitySites: it.signals.communitySites,
        communityPosts: it.signals.communityPosts,
        feeds: it.signals.feeds,
        sources: it.signals.sources,
      },
    };
  });

  const byCategory = { ent: 0, soc: 0, life: 0 };
  for (const it of feedItems) byCategory[it.category] += 1;

  const okSources = sourceStatus.filter((s) => s.status === 'ok').map((s) => s.id);
  const feed = {
    meta: {
      app: 'oneulissue',
      schema: 1,
      version: APP_VERSION,
      generatedAt: isoKst(now),
      dateKst: dk,
      counts: { total: feedItems.length, byCategory },
      sources: okSources,
      filter: filterStats,
      sourceStatus,
      widgetUrl: './widget.json',
      googleNewsEnabled: useGoogleNews,
      aiSummary: hasAiKey && !options.disableAi ? 'enabled' : 'deterministic-fallback',
    },
    items: feedItems,
  };
  const widget = buildWidget(feed, isoKst(now));

  const poolByCategory = { ent: 0, soc: 0, life: 0 };
  for (const x of pool) poolByCategory[x.category] += 1;
  const stats = {
    sourceStatus,
    filter: filterStats,
    clusters: clusters.length,
    pool: pool.length,
    poolByCategory,
    selected: feedItems.length,
    byCategory,
    widgetBytes: Buffer.byteLength(JSON.stringify(widget), 'utf8'),
    feedBytes: Buffer.byteLength(JSON.stringify(feed, null, 2) + '\n', 'utf8'),
    items: feedItems,
  };
  if (options.debug) {
    stats.poolItems = pool.slice().sort((a, b) => b.heat - a.heat).map((x) => ({
      category: x.category, heat: x.heat, title: x.title, tags: x.tags,
      trend: x.signals.trend, related: x.signals.related, community: x.signals.communitySites,
    }));
  }

  // 수집 결과가 0건이면 기존 피드(전일·직전 사이클)를 그대로 유지한다.
  const fallbackFeedPath = options.fallbackFeedPath || env.PREV_FEED_PATH || null;
  const fallbackWidgetPath = options.fallbackWidgetPath || env.PREV_WIDGET_PATH || null;
  if (feedItems.length === 0 && fallbackFeedPath) {
    try {
      const prev = JSON.parse(await readFile(fallbackFeedPath, 'utf8'));
      if (prev?.meta?.app === 'oneulissue' && Array.isArray(prev.items) && prev.items.length) {
        let prevWidget = null;
        if (fallbackWidgetPath) {
          try { prevWidget = JSON.parse(await readFile(fallbackWidgetPath, 'utf8')); } catch { prevWidget = null; }
        }
        if (!prevWidget) prevWidget = buildWidget(prev, prev.meta.generatedAt);
        if (log) log('수집 0건 — 기존 피드를 유지합니다 (fallback)');
        return { feed: prev, widget: prevWidget, stats: { ...stats, fallback: true, selected: prev.items.length, widgetBytes: Buffer.byteLength(JSON.stringify(prevWidget), 'utf8') } };
      }
    } catch { /* 폴백도 실패하면 빈 피드로 진행 */ }
  }

  if (!options.dryRun) {
    const outDir = options.outDir || APP_DATA;
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, 'feed.json'), JSON.stringify(feed, null, 2) + '\n', 'utf8');
    await writeFile(path.join(outDir, 'widget.json'), JSON.stringify(widget), 'utf8');
  }

  return { feed, widget, stats };
}

// ─────────────────────────── CLI ───────────────────────────
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const t0 = Date.now();
  const log = (s) => console.log(s);
  collect({ log })
    .then(({ feed, widget, stats }) => {
      log(`\n오늘의이슈 수집 완료 — ${feed.meta.generatedAt} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      log('소스 상태:');
      for (const s of stats.sourceStatus) {
        log(`  ${s.status === 'ok' ? '✓' : '✗'} ${s.label.padEnd(18)} ${s.status === 'ok' ? `HTTP ${s.http} · ${s.bytes ?? 0}B · ${s.items}건` : s.error}`);
      }
      const f = stats.filter;
      log(`필터 v2: 수집 ${f.collected} → 차단 ${f.blocked} / 통과 ${f.passed} | ${JSON.stringify(f.blockedByCategory)}`);
      log(`트렌드: ${f.trends.collected} → 통과 ${f.trends.passed} / 차단 ${f.trends.blocked} / 품질컷 ${f.trends.qualityBlocked} | 통과: ${f.trends.passedKeywords.join(', ')} | 오늘의탑: ${f.oneultop.collected} → 통과 ${f.oneultop.passed}`);
      log(`클러스터 ${stats.clusters} → 후보 ${stats.pool} (${JSON.stringify(stats.poolByCategory)}) → 선별 ${stats.selected} (${JSON.stringify(stats.byCategory)})`);
      log(`feed.json ${stats.feedBytes}B · widget.json ${stats.widgetBytes}B`);
      log('\nTOP 10:');
      for (const it of stats.items.slice(0, 10)) {
        log(`  ${String(it.rank).padStart(2)}. [${it.categoryLabel}] ${it.title}  (heat ${it.heat})`);
      }
      if (!(stats.widgetBytes <= 1024)) {
        console.error(`widget.json이 1024B를 초과했습니다: ${stats.widgetBytes}B`);
        process.exitCode = 1;
      }
    })
    .catch((e) => {
      console.error('수집 실패:', e);
      process.exitCode = 1;
    });
}
