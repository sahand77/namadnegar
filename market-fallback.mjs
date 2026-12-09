import { digits, normalize, number } from './finance.mjs';

export function listedQuote(html, symbol, url, stale) {
  const header = html.match(/<div class="az-symhead">([\s\S]*?)<section\b/)?.[1] ?? '';
  if (normalize(header.match(/<h1\b[^>]*>([^<]+)<\/h1>/)?.[1]) !== symbol) return null;
  const history = html.match(/data-panel="history"[^>]*>([\s\S]*?)<\/section>/)?.[1] ?? '';
  const last = history.match(/<div class="az-table__row az-num">\s*<span>([^<]+)<\/span>\s*(?:<span>[^<]+<\/span>\s*){3}<span>([^<]+)<\/span>/);
  const date = digits(last?.[1]);
  const price = number(header.match(/پایانی\s*<b[^>]*>([^<]+)<\/b>/)?.[1]);
  const cap = number(html.match(/<span>ارزش بازار<\/span><span class="az-meta">پایانی × سهام<\/span><\/div><div class="az-kpi__value"><span>([^<]+)<small>همت<\/small>/)?.[1]);
  if (!(price > 0) || price !== number(last?.[2]) || !/^1\d{3}\/\d{2}\/\d{2}$/.test(date)) return null;
  const shares = number(html.match(/<span>سهام شناور<\/span><span class="az-meta">([^<]+?)\s+میلیارد سهم<\/span>/)?.[1]);
  return {
    price, persianDate: date, marketCap: cap > 0 ? cap * 1e7 : null,
    shares: shares > 0 ? shares * 1e9 : null, approximateShares: shares > 0,
    industry: normalize(header.match(/<span class="az-pill">([^<·]+)\s*·/)?.[1]),
    name: normalize(header.match(/<div class="az-meta">([^<·]+)\s*·/)?.[1]),
    source: 'ارزنما', url, stale,
  };
}
