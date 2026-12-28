// 오늘의이슈 수집기 — 외부 의존성 없는 RSS/Atom · Google Trends · 날짜 유틸.

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  hellip: '…', middot: '·', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  ndash: '–', mdash: '—', copy: '©', reg: '®', trade: '™',
};

export function decodeXmlEntities(input) {
  return String(input ?? '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, code) => {
    if (code[0] === '#') {
      const hex = code[1] === 'x' || code[1] === 'X';
      const n = parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (Number.isFinite(n) && n > 0 && n <= 0x10ffff) {
        try { return String.fromCodePoint(n); } catch { return m; }
      }
      return m;
    }
    const v = NAMED_ENTITIES[code.toLowerCase()];
    return v === undefined ? m : v;
  });
}

export function stripTags(input) {
  return String(input ?? '').replace(/<[^>]*>/g, ' ');
}

export function cleanText(input) {
  return decodeXmlEntities(stripTags(decodeXmlEntities(input)))
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function unwrapCdata(s) {
  let out = String(s ?? '').trim();
  // <![CDATA[ ... ]]> (여러 조각이 이어지는 경우 포함)
  out = out.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  return out;
}

function extractTag(block, tagName) {
  // 정확히 <tag> ... </tag> 또는 <tag attr="..."> ... </tag>만 매칭 (ht:news_item_title 같은 다른 태그 제외)
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = re.exec(block);
  return m ? m[1] : '';
}

function extractAttrLink(block) {
  // Atom 스타일 <link href="..."/>
  const m = /<link\b[^>]*\bhref=["']([^"']+)["']/i.exec(block);
  return m ? decodeXmlEntities(m[1]) : '';
}

/** RSS 2.0 / Atom 피드를 파싱해 기사 배열로 반환. */
export function parseRss(xml, defaults = {}) {
  const text = String(xml ?? '');
  const blocks = [...text.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map((m) => m[1]);
  const out = [];
  for (const block of blocks) {
    const title = cleanText(unwrapCdata(extractTag(block, 'title')));
    if (!title) continue;
    let link = cleanText(unwrapCdata(extractTag(block, 'link')));
    if (!link) link = extractAttrLink(block);
    if (!link) link = cleanText(extractTag(block, 'guid'));
    const pubDateRaw = cleanText(extractTag(block, 'pubDate')) || cleanText(extractTag(block, 'published')) || cleanText(extractTag(block, 'updated'));
    const sourceTag = cleanText(unwrapCdata(extractTag(block, 'source')));
    const desc = cleanText(unwrapCdata(extractTag(block, 'description')));
    out.push({
      title,
      link,
      pubDate: pubDateRaw,
      source: sourceTag || defaults.sourceName || '',
      description: desc,
    });
  }
  return out;
}

/** Google Trends KR RSS (ht:news_item 포함) 파싱. */
export function parseTrends(xml) {
  const text = String(xml ?? '');
  const blocks = [...text.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map((m) => m[1]);
  const out = [];
  for (const block of blocks) {
    const keyword = cleanText(unwrapCdata(extractTag(block, 'title')));
    if (!keyword) continue;
    const traffic = cleanText(unwrapCdata(extractTag(block, 'ht:approx_traffic')));
    const pubDate = cleanText(extractTag(block, 'pubDate'));
    const news = [];
    for (const nm of block.matchAll(/<ht:news_item>([\s\S]*?)<\/ht:news_item>/gi)) {
      const nb = nm[1];
      const title = cleanText(unwrapCdata(extractTag(nb, 'ht:news_item_title')));
      const url = cleanText(unwrapCdata(extractTag(nb, 'ht:news_item_url')));
      const source = cleanText(unwrapCdata(extractTag(nb, 'ht:news_item_source')));
      if (title) news.push({ title, url, source });
    }
    out.push({ keyword, traffic, pubDate, news });
  }
  return out;
}

/** 다양한 pubDate 문자열을 Date로. 실패 시 null. */
export function parsePubDate(s) {
  if (!s) return null;
  if (s instanceof Date) return Number.isNaN(s.getTime()) ? null : s;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

function kstParts(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  const t = new Date(d.getTime() + KST_OFFSET_MS);
  const p = (n) => String(n).padStart(2, '0');
  return {
    y: t.getUTCFullYear(), mo: p(t.getUTCMonth() + 1), d: p(t.getUTCDate()),
    h: p(t.getUTCHours()), mi: p(t.getUTCMinutes()), s: p(t.getUTCSeconds()),
  };
}

export function dateKst(date = new Date()) {
  const p = kstParts(date);
  return p ? `${p.y}-${p.mo}-${p.d}` : '';
}

export function isoKst(date = new Date()) {
  const p = kstParts(date);
  return p ? `${p.y}-${p.mo}-${p.d}T${p.h}:${p.mi}:${p.s}+09:00` : '';
}

export function formatKst(date) {
  const p = kstParts(date);
  return p ? `${p.y}-${p.mo}-${p.d} ${p.h}:${p.mi} KST` : '';
}

/** "500+" 같은 approx_traffic 문자열 → 숫자(정렬용). 실패 시 0. */
export function trafficValue(traffic) {
  const m = /([0-9][0-9,]*)/.exec(String(traffic ?? ''));
  return m ? Number(m[1].replace(/,/g, '')) : 0;
}
