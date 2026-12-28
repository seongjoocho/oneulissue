// 오늘의이슈 필터 v2 이식 단위 테스트 — node --test collector/
import test from 'node:test';
import assert from 'node:assert/strict';
import { RULES_V2, RULE_ORDER, RULE_COUNT, firstBlock, isBlocked, blockReasons } from './filter.mjs';

test('필터 v2: 7묶음 390패턴이 정확히 이식됐다', () => {
  assert.equal(RULE_COUNT, 390);
  const counts = Object.fromEntries(RULE_ORDER.map((c) => [c, RULES_V2[c].length]));
  assert.deepEqual(counts, {
    '정치': 113,
    '사건사고·재난': 115,
    '국제·전쟁': 47,
    '경제·공포': 55,
    '혐오·성인': 23,
    '지역·비이슈(품질컷)': 19,
    '스포츠(범위 밖)': 18,
  });
  assert.equal(sum(Object.values(counts)), 390);
  function sum(a) { return a.reduce((x, y) => x + y, 0); }
});

test('필터 v2: 정치·사건·전쟁·경제·혐오·스포츠·지역 차단', () => {
  const cases = [
    ['트럼프 쿠바 공습', '국제·전쟁'],
    ['조희대 대법원장 탄핵심판', '정치'],
    ['민주당 대표 기자회견', '정치'],
    ['강남 클럽 마약 71명 검거', '사건사고·재난'],
    ['아파트 화재로 3명 사망', '사건사고·재난'],
    ['코스피 폭락에 개인 투자자 한숨', '경제·공포'],
    ['비트코인 급등', '경제·공포'],
    ['극우 커뮤니티 발언', '혐오·성인'],
    ['프로농구 원주 db 대 수원 kt', '스포츠(범위 밖)'],
    ['KBO 한국시리즈 일정', '스포츠(범위 밖)'],
    ['데일리대구경북뉴스 보도', '지역·비이슈(품질컷)'],
  ];
  for (const [text, cat] of cases) {
    const b = firstBlock(text);
    assert.ok(b, `차단돼야 함: ${text}`);
    assert.equal(b.category, cat, `묶음 불일치: ${text}`);
  }
});

test('필터 v2: 안전 통과(연예·사회·일상·트렌드)', () => {
  const ok = [
    '카리나, 세계에서 가장 아름다운 얼굴 2위…로제 8위·장원영 22위',
    '이상순, 미주신경 기능 저하 후유증 고백…라디오 외엔 누워 지내',
    "‘어벤져스: 둠스데이’ 400만명 돌파…‘듄: 파트 3’은 100만 넘어",
    '이삭토스트 매출 72% 뛴 역주행',
    '영하권 빙판길…화요일 출근길 비상',
    '우유팩, 새해부터 따로 배출해야',
    '제주 첫 상급종합병원 지정',
    '소비자원 보온 물주머니 5종 주의',
    '배우 이정현 결혼 발표',       // v1 오탐 제거
    '갤럭시S27 색상 유출',         // v2에서 오탐 제거
    '수입', '이하늬',
  ];
  for (const text of ok) {
    assert.equal(isBlocked(text), false, `통과해야 함: ${text}`);
    assert.equal(firstBlock(text), null);
  }
});

test('blockReasons: 여러 묶음에 걸치면 복수 반환', () => {
  const r = blockReasons('트럼프 탄핵 정국에 코스피 폭락');
  assert.ok(r.includes('정치'));
  assert.ok(r.includes('국제·전쟁'));
  assert.ok(r.includes('경제·공포'));
});
