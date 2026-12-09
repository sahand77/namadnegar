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
  if (!['https://www.codal.ir', 'https://codal.ir'].includes(url.origin) || url.pathname !== '/Reports/Decision.aspx') return null;
  url.hostname = 'www.codal.ir';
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

export function channelIndex(html, symbol) {
  const reports = [];
  for (const message of html.split('<div class="tgme_widget_message_wrap ').slice(1)) {
    const body = message.match(/class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/)?.[1];
    if (!body) continue;
    const [tag, rawTitle] = body.split(/<br\s*\/?>/i).map(line => normalize(line.replace(/<[^>]*>/g, '')));
    if (tag !== '#' + symbol || !rawTitle) continue;
    const title = normalize(rawTitle.split(/ شرکت #/)[0].replace(/#/g, '').replace(/_/g, ' '));
    const timestamp = body.match(/(1\d{3})-(\d{2})-(\d{2}) (\d{2}:\d{2}:\d{2})\s*<i>\(\d+\)<\/i>/);
    const href = message.match(/href="(https:\/\/(?:www\.)?codal\.ir\/Reports\/Decision\.aspx\?[^"]+)"/i)?.[1];
    if (!timestamp || !href || !/^(?:اطلاعات و صورت|صورت|گزارش فعالیت ماهانه)/.test(title)) continue;
    const published = timestamp.slice(1, 4).join('/') + ' ' + timestamp[4];
    const report = indexedReport({ Title: title, PublishDateTime: published, Url: href });
    if (report) reports.push({ ...report, indexSource: 'کدال۳۶۰' });
  }
  return reports;
}

export function newsIndex(html) {
  const rows = html.matchAll(/<li class="reports-item">\s*<a href="([^"]+)"[^>]*>\s*<h3>([^<]+)<\/h3><\/a>[\s\S]*?<small>([^<]+)<\/small><\/li>/g);
  return [...rows].flatMap(([, Url, Title, published]) => {
    const PublishDateTime = normalize(published);
    if (!/^1\d{3}\/\d{2}\/\d{2}$/.test(PublishDateTime) ||
        !/^(?:اطلاعات و صورت|صورت|گزارش فعالیت ماهانه)/.test(normalize(Title))) return [];
    const report = indexedReport({ Url, Title, PublishDateTime });
    return report ? [{ ...report, indexSource: 'شاخص‌بان' }] : [];
  });
}
