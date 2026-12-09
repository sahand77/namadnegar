import { createHash } from 'node:crypto';
import { normalize, reportMeta } from './finance.mjs';

const months = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const calendar = new Intl.DateTimeFormat('en-u-ca-persian', {
  year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'Asia/Tehran',
});

function publication(label, fetchedAt) {
  const [day, month] = normalize(label).split(' ');
  const monthNumber = months.indexOf(month) + 1;
  if (!/^\d{1,2}$/.test(day) || Number(day) < 1 || Number(day) > 31 || !monthNumber) return null;
  const today = Object.fromEntries(calendar.formatToParts(new Date(fetchedAt))
    .map(part => [part.type, Number(part.value)]));
  const afterToday = monthNumber > today.month || (monthNumber === today.month && Number(day) > today.day);
  return [today.year - Number(afterToday), String(monthNumber).padStart(2, '0'), day.padStart(2, '0')].join('/');
}

export function reportSerial(url) {
  return new URL(url, 'https://www.codal.ir').searchParams.get('LetterSerial');
}

export function reportIndexId(serial) {
  return 'i' + createHash('sha256').update(serial).digest('hex').slice(0, 20);
}

export function indexedReport(letter) {
  let url;
  try { url = new URL(letter.Url.replace(/&(?:amp|#0*38);/g, '&'), 'https://www.codal.ir'); }
  catch { return null; }
  if (url.origin !== 'https://www.codal.ir' || url.pathname !== '/Reports/Decision.aspx') return null;
  const serial = reportSerial(url);
  if (!serial || !/^[A-Za-z0-9+/]+={0,2}$/.test(serial)) return null;
  const meta = reportMeta({ ...letter, Url: url.href, TracingNo: reportIndexId(serial) });
  if (!meta || !['financial', 'monthly'].includes(meta.kind) || !meta.period || meta.published < meta.period) return null;
  const encodedSerial = encodeURIComponent(serial).replace(/%[0-9A-F]{2}/g, percent => percent.toLowerCase());
  return {
    ...meta, serial, indexed: true,
    excel: 'https://excel.codal.ir/service/Excel/GetAll/' + encodedSerial + '/0',
  };
}

export function secondaryIndex(html, fetchedAt) {
  const start = html.match(/\bdata-panel=["']codal["'][^>]*>/i);
  if (!start) return [];
  const panel = html.slice(start.index + start[0].length).split('</section>', 1)[0];
  const rows = panel.matchAll(/<div\s+class="az-list__row"[^>]*>\s*<a\s+href="([^"]+)"[^>]*>([^<]+)<span[^>]*>([^<]+)<\/span>\s*<\/a>\s*<span\s+class="az-meta"[^>]*>([^<]+)<\/span>/gi);
  const reports = [];
  for (const [, href, title, code, label] of rows) {
    const published = publication(label, fetchedAt);
    if (!published) continue;
    const report = indexedReport({ Title: title, LetterCode: code.trim(), PublishDateTime: published, Url: href });
    if (report) reports.push(report);
  }
  return reports;
}
