# 오늘의이슈

**지금 뜨는 연예·사회·일상 이슈 요약** — 사진 없이 제목·3초 요약·원문 링크만 담은 가벼운 이슈 앱.

- 웹(정적): `app/` (순수 HTML/CSS/JS · 빌드 도구 없음 · Vercel Root `app`)
- 수집기: `collector/` (Node 22 · 외부 패키지 0)
- 패밀리: [오늘의탑](https://oneultop.vercel.app) · [오늘의쇼핑](https://oneulshopping-app.vercel.app) · [오늘의AI](https://oneulai-app.vercel.app) · **오늘의이슈**

---

## 무엇을 보여 주나

| 탭 | 내용 | 포인트 컬러 |
|---|---|---|
| **지금 화제** | 오늘 TOP 18 (연예·사회·일상 균형 6·6·6) | — |
| **연예** | 연예 이슈 | 핑크 |
| **사회** |사회·제도·날씨·교통·의료 | 그린 |
| **일상** | 건강·소비·문화·여행·음식 | 오렌지 |

- 카드: 순위 배지 · 카테고리 칩 · 제목(2줄) · **‘왜 떴지?’** 아코디언(1줄 미리보기 → 탭하면 요약 1~2줄 + **오늘 영향** + 근거 배지 `트렌드 500+` · `관련기사 N` · `커뮤니티 N곳에서도 화제`) · 태그 3개 · **원문 기사 아웃링크** · 공유 · 북마크 · **이 이슈 신고**
- **사진 0장**: 썸네일·og:image를 쓰지 않고 제목 + 자체 요약 + 원문 링크만 표시

### 편의 기능 (전부 기기 로컬 · 로그인 0)

- **저장(북마크)**: 카드의 북마크 → 헤더 북마크 버튼으로 **저장한 이슈 시트**에서 모아 보기 (`localStorage`)
- **읽은 글 흐림**: 원문을 연 이슈는 카드가 은은하게 dim 처리
- **키워드 빠른 검색**: 돋보기 토글 → 제목·태그·요약 실시간 필터
- **`NEW` / `급상승 ▲` 배지**: 이전 방문 이후 새 글 / 구글 트렌드 급상승
- **`커뮤니티 N곳에서도 화제 ↗`**: 누르면 오늘의탑의 해당 키워드 검색으로 이동
- **공유**: `navigator.share` 우선 → 실패 시 클립보드 복사 + 토스트 `링크를 복사했어요`
- **`이 이슈 신고`**: 그 기기에서 카드 숨김(되돌리기 토스트 포함)
- **↑ 맨 위로 미니 pill**, 스켈레톤 로딩, 스프링 탭 인디케이터·아코디언, 눌림 scale 피드백
- **라이트/다크 자동 + 수동 토글**, Pretendard, 애플 톤
- **딥링크**: `?tab=ent|soc|life&id=2026-12-28-ent-01`
- **GA4 스텁**: `app/js/analytics.js`의 `MEASUREMENT_ID = ''` — 비어 있으면 요청 0. ID만 넣으면 즉시 ON. `issue_expand` · `outbound_click` · `share` · `bookmark` · `family_nav` 훅 내장

---

## 수집 소스 (상업 안전 기본 세트)

| id | 소스 | 용도 |
|---|---|---|
| `yna_ent` | 연합뉴스 연예 RSS (`yna.co.kr/rss/entertainment.xml`) | 연예 |
| `yna_soc` | 연합뉴스 사회 RSS (`society.xml`) | 사회 |
| `yna_culture` | 연합뉴스 문화 RSS (`culture.xml`) | 공연·전시·책·생활 |
| `yna_health` | 연합뉴스 건강 RSS (`health.xml`) | 건강·의료 제도 |
| `yna_economy` | 연합뉴스 경제 RSS (`economy.xml`) | 생활·소비 트렌드만 통과 |
| `hani` | 한겨레 RSS (`hani.co.kr/rss`) | 사회·일상 보강 |
| `trends` | Google Trends KR RSS (`trends.google.com/trending/rss?geo=KR`) | 급상승 신호 |
| `oneultop` | 오늘의탑 공개 `feed.json` (`seongjoocho/oneultop` feed 브랜치) | 커뮤니티 교차 화제(`crossHot`) 신호 |

- **Google News RSS는 기본 OFF** — `<copyright>`가 “개인·비상업 피드리더 한정”이므로 코드상 `ENABLE_GOOGLE_NEWS=1` 옵션으로만 분리해 두었습니다.
- **사진·본문 무단 전재 0장** — 제목·자체 요약·원문 링크만 저장합니다.
- 피드 간 간격(350ms, Google News 옵션 시 20초) · 15초 타임아웃 · 지수 백오프 재시도(최대 3회) · 실패 시 나머지 소스로 계속 · **결과 0건이면 직전 피드 유지** (`PREV_FEED_PATH`)

---

## 필터 v2 + 2차 품질컷

1. **필터 v2 (`collector/filter.mjs`)**: 7묶음 **390패턴**을 원본 `work/oneulissue/filter_v2.py`에서 정확히 이식
   - 정치(113) · 사건사고·재난(115) · 국제·전쟁(47) · 경제·공포(55) · 혐오·성인(23) · 지역·비이슈(19) · 스포츠(18)
   - 차단 우선(recall) · 원본 Python 정규식 그대로 `new RegExp`
2. **2차 품질컷 (`qualityDrop`)**: v2에 없는 누출만 한 겹 더
   - 스포츠 누출(탁구·종합선수권 등) · 사고 누출(`숨져`·`불…` 등) · 군사 누출 · 테크·산업 기사 · 지자체 보도자료·`[인사]`·`[OO소식]` · 금융/기업 · 제약/바이오 · 정치인 실명 누출
   - `yna_economy`는 생활·소비 키워드가 있는 기사만 통과
3. **트렌드도 같은 품질컷**: 정치인·상표·지자체 관련기사가 전부 걸러지면 트렌드 제외

실제 2026-12-28 23:52 KST 수집 예시: 원본 630건 → v2 차단 208 / v2 통과 422 → 품질컷 197 → 최종 통과 225건 → 클러스터 201 → TOP 18(연예 6·사회 6·일상 6)

---

## 파이프라인

```
RSS·Trends·오늘의탑 수집
  → 필터 v2(390패턴) → 2차 품질컷
  → 제목 토큰 Jaccard≥0.45 클러스터링 (+ 짧은 제목 2토큰 겹침 시 포함관계≥0.65 병합)
  → 같은 트렌드 키워드 클러스터 병합 (예: 이하늬 — 연합뉴스 + 트렌드 관련기사)
  → 오늘의탑 crossHot(2곳 이상 커뮤니티) 교차 → communitySites·posts
  → 카테고리 투표(ent·soc·life) · 태그 3개 · ‘왜 떴지?’ 요약
  → heat = 30×트렌드 + 20×min(1, 관련기사/5) + 30×min(1, 커뮤니티/4) + 20×min(1, 노출피드/2)
  → 카테고리 균형 선별(각 6건 · 최대 7건, 총 18건)
  → app/data/feed.json + app/data/widget.json
```

### ‘왜 떴지?’ 요약

- **AI 키가 있으면**(`GEMINI_API_KEY` → `GROQ_API_KEY` 폴백): 제목·근거를 주고 2문장 요약·태그 3개·카테고리를 JSON으로 받아 검증합니다. 응답에 정치·사건·혐오 단어가 있으면 폐기(`firstBlock`), AI가 `{"drop":true}`를 주면 제외.
- **키가 없으면**: 결정론적 안전 폴백 — 트렌드/커뮤니티/관련기사 수/출처에 근거한 자연스러운 한국어 1~2문장(제목에 없는 사실을 지어내지 않음).
- 현재 저장소의 실데이터는 키 없이 생성된 **결정론적 폴백** 요약입니다.

### `widget.json` (≤1KB)

TOP 5 (카테고리 쏠림 방지: 각 최대 2건) · 1글자 필드명

```json
{"v":1,"date":"2026-12-28","updated":"…+09:00","items":[{"r":1,"c":"연예","t":"제목≤22자","s":"한줄≤24자","k":"키워드"}]}
```

### `feed.json` 스키마 (요약)

```jsonc
{
  "meta": {
    "app": "oneulissue", "schema": 1, "version": "v0.1.0",
    "generatedAt": "2026-12-28T23:52:00+09:00", "dateKst": "2026-12-28",
    "counts": { "total": 18, "byCategory": { "ent": 6, "soc": 6, "life": 6 } },
    "sources": ["yna_ent", "…"], "filter": { "ruleVersion": "v2", "patternCount": 390, "…": "…" },
    "sourceStatus": [], "widgetUrl": "./widget.json", "aiSummary": "deterministic-fallback"
  },
  "items": [{
    "id": "2026-12-28-ent-01", "rank": 1, "category": "ent", "categoryLabel": "연예",
    "title": "…", "why": "2문장(\\n 구분)", "tags": ["…","…","…"],
    "links": [{ "name": "연합뉴스", "url": "https://…" }],
    "heat": 44, "publishedAt": "2026-12-28 21:10 KST", "publishedAtIso": "…+09:00",
    "signals": { "trend": { "keyword": "이하늬", "traffic": "1000+" }, "related": 3,
                 "communitySites": 0, "communityPosts": 0, "feeds": ["연합뉴스 연예"], "sources": ["연합뉴스"] }
  }]
}
```

---

## 실행 · 테스트

```bash
# 1) 라이브 수집 (app/data/feed.json · widget.json 갱신)
node collector/collect.mjs
#   선택 환경변수: ENABLE_GOOGLE_NEWS=1, GEMINI_API_KEY, GROQ_API_KEY, RAW_DUMP_DIR, PREV_FEED_PATH

# 2) 단위·통합 테스트 (필터 390패턴 · 클러스터링 · 품질컷 · 요약 · 위젯 · 가짜 fetch 통합)
node --test collector/*.test.mjs

# 3) 로컬 미리보기
python3 -m http.server 8080 --directory app
#   http://127.0.0.1:8080/?tab=ent
```

---

## 자동 수집 워크플로

- `.github/workflows/collect.yml` — **매시 20분** cron + `workflow_dispatch`
  - 테스트 → 수집 → 변경 시 **`feed` 브랜치에만** 커밋·푸시(`main` 커밋 없음 → Vercel 재배포 0)
  - `app/vercel.json`에서 `git.deploymentEnabled.feed = false`
- GitHub 토큰이 `.github/workflows/*.yml` 푸시를 거부하면 `collector/collect.workflow.yml` 내용을 GitHub 웹에서 `.github/workflows/collect.yml` 새 파일로 1회 등록하면 됩니다.
- `GEMINI_API_KEY` / `GROQ_API_KEY`는 저장소 Secrets에 넣으면 자동으로 AI 요약이 켜지고, 없으면 폴백으로 돕니다.

---

## 배포 (Vercel)

1. `vercel.com/new` → `seongjoocho/oneulissue` 선택
2. **Root Directory: `app`** · **Framework Preset: `Other`** · Build Command 없음 · Output `app`
3. Deploy → `https://oneulissue-app.vercel.app` (원하는 도메인으로 변경 가능)

---

## 파일 구조

```
app/
  index.html            4탭 · 카드 · 아코디언 · 저장함 시트 · 패밀리 독
  css/styles.css        애플 톤 라이트/다크 · 카테고리 컬러 · 스프링 모션
  js/app.js             렌더 · 딥링크 · 검색 · 북마크 · 읽음 · 신고 · 공유
  js/analytics.js       GA4 스텁 (MEASUREMENT_ID = '')
  privacy.html          개인정보처리방침 (회원·수집 없음)
  manifest.webmanifest · app-ads.txt · robots.txt · vercel.json
  icons/ · fonts/PretendardVariable.woff2
  data/feed.json · data/widget.json   ← 실수집 산출물
collector/
  filter.mjs            필터 v2 (7묶음 390패턴)
  rss.mjs               RSS/Atom · Trends 파서 · KST 날짜 유틸
  collect.mjs           수집·클러스터·교차·요약·균형·위젯
  filter.test.mjs · collect.test.mjs
  collect.workflow.yml  워크플로 템플릿
tools/
  make_icons.py · screenshot.mjs
```
