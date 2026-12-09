import assert from 'node:assert/strict';
import test from 'node:test';
import { financial, monthly, number, reportMeta } from './finance.mjs';
import { indexedReport, secondaryIndex } from './disclosure-index.mjs';

const table = rows => '<table>' + rows.map(row => '<tr>' +
  row.map(cell => '<td>' + cell + '</td>').join('') + '</tr>').join('') + '</table>';

test('گزارش ناشر، اصلاحیه و صورت مالی زیرمجموعه تشخیص داده می‌شوند', () => {
  const letter = {
    Title: 'اطلاعات و صورت‌های مالی میاندوره‌ای دوره ۶ ماهه منتهی به ۱۴۰۵/۰۶/۳۱ (حسابرسی نشده)(اصلاحیه)',
    TracingNo: 12, Url: '/Reports/Decision.aspx?let=6', PublishDateTime: '۱۴۰۵/۰۷/۱۵ ۱۲:۰۰:۰۰',
  };
  const meta = reportMeta(letter);
  assert.equal(meta.kind, 'financial');
  assert.equal(meta.months, 6);
  assert.equal(meta.revised, true);
  assert.equal(meta.period, '1405/06/31');
  assert.equal(reportMeta({ ...letter, Title: letter.Title + ' (شرکت تابعه)' }).kind, 'disclosure');
});

test('رقم تجمعی و سود ۱۲ ماهه بر اساس ستون‌های مقایسهٔ صحیح محاسبه می‌شوند', () => {
  const sheet = table([
    ['شرح', 'دوره منتهی به', 'دوره مالی منتهی به', 'سال مالی منتهی به'],
    ['۱۴۰۵/۰۶/۳۱', '۱۴۰۴/۰۶/۳۱', '۱۴۰۴/۱۲/۲۹'],
    ['جمع درآمدهای عملیاتی', '۱۰۰', '۸۰', '۱۵۰'],
    ['سود(زیان) عملیاتی', '۵۰', '۳۰', '۴۰'],
    ['سود(زیان) خالص', '(۲۰)', '۱۰', '۴۰'],
  ]);
  const parsed = financial('<table></table>' + sheet, { period: '1405/06/31', months: 6 });
  assert.deepEqual(parsed.values.profit, { current: -20, prior: 10, annual: 40, ttm: 10 });
  assert.equal(parsed.values.sales.ttm, 170);
  assert.equal(number('−۱۲٫۵'), -12.5);
  assert.equal(number('—'), null);
});

test('گزارش ماهانه فقط ستون همان ماه را می‌خواند', () => {
  const labels = ['مقدار تولید', 'مقدار فروش', 'نرخ فروش (ریال)', 'مبلغ فروش (میلیون ریال)'];
  const html = '<table><tr><td colspan="2">شرح</td><td colspan="4">از ابتدای سال</td>' +
    '<td colspan="4">دوره یک ماهه منتهی به ۱۴۰۵/۰۸/۳۰</td></tr>' +
    '<tr><td>نام محصول</td><td>واحد</td>' + [...labels, ...labels].map(cell => '<td>' + cell + '</td>').join('') +
    '</tr><tr><td>فروش داخلی:</td></tr>' +
    '<tr><td>تختال</td><td>تن</td><td>۱۰۰</td><td>۲۵</td><td>۴۵</td><td>۱۰۰</td><td>۲</td><td>۳</td><td>۴</td><td>۱۲</td></tr>' +
    '<tr><td>جمع</td><td></td><td></td><td></td><td></td><td>۱۰۰</td><td></td><td></td><td></td><td>۱۲</td></tr></table>';
  assert.deepEqual(monthly(html), {
    sales: 12, products: [{ name: 'تختال', unit: 'تن', market: 'فروش داخلی', sales: 12, volume: 3, rate: 4 }], energy: [],
  });
});

test('فهرست جایگزین فقط لینک اطلاعیهٔ اصلی و تاریخ انتشار قابل تشخیص را وارد می‌کند', () => {
  const row = (url, date) => '<div class="az-list__row"><a href="' + url + '">' +
    'گزارش فعالیت ماهانه دوره ۱ ماهه منتهی به ۱۴۰۵/۰۸/۳۰ <span>ن-۳۰</span></a>' +
    '<span class="az-meta">' + date + '</span></div>';
  const official = 'https://www.codal.ir/Reports/Decision.aspx?LetterSerial=abcd%3d%3d&#038;let=58';
  const html = '<section data-panel="codal">' + row(official, '۷ آذر') +
    row(official, 'دیروز') + row('https://example.com/Reports/Decision.aspx?LetterSerial=abcd', '۷ آذر') + '</section>';
  const reports = secondaryIndex(html, Date.parse('2026-12-09T08:00:00+03:30'));
  assert.equal(reports.length, 1);
  assert.equal(reports[0].published, '1405/09/07');
  assert.equal(reports[0].excel, 'https://excel.codal.ir/service/Excel/GetAll/abcd%3d%3d/0');
  assert.equal(indexedReport({ Url: 'http://[' }), null);
});
