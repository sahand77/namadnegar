import assert from 'node:assert/strict';
import test from 'node:test';
import { bankMonthly, financial, listedHoldingsPdf, monthly, number, reportMeta } from './finance.mjs';
import { indexedReport, newsIndex, secondaryIndex } from './disclosure-index.mjs';
import { listedQuote } from './market-fallback.mjs';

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

test('گزارش بانکی مبلغ ماه را از ستون تجمعی و اصلاحیه جدا می‌کند', () => {
  const text = [
    'گزارش فعالیت ماهانه منتهی به ۱۴۰۵/۰۸/۳۰', 'درآمدهای عملیاتی محقق شده',
    '۱٬۰۰۰ ۱۰۰ ۹۰۰ ۱۰ ۸۹۰ درآمد', 'تسهیلات', 'اعطایی',
    '۲۰۰ ۳۰ ۱۷۰ ۰ ۱۷۰ درآمد کارمزد', 'وضعیت تسهیلات اعطایی', 'هزینه های مرتبط با عملیات',
    '۵۰۰ ۶۰ ۴۴۰ ۰ ۴۴۰ هزینه سود', 'سپرده ها',
    '۸۰ ۱۲ ۶۸ ۰ ۶۸ هزینه کارمزد', 'وضعیت سپرده ها',
  ].join('\n');
  assert.equal(bankMonthly(text, '1405/08/30').banking.loanIncome, 100);
  assert.equal(bankMonthly(text, '1405/08/30').banking.depositExpense, 60);
  assert.equal(bankMonthly(text.replace('۱۰۰ ۹۰۰', '۱۰۱ ۹۰۰'), '1405/08/30'), null);
  assert.equal(bankMonthly(text, '1405/07/30'), null);
});

test('قیمت جایگزین همراه تاریخ دوره و تطبیق نماد و قیمت پایانی خوانده می‌شود', () => {
  const html = '<div class="az-symhead"><h1>نمونه</h1>پایانی <b>۱٬۲۳۴</b><section>' +
    '<data data-panel="history"><div class="az-table__row az-num">' +
    '<span>۱۴۰۵/۰۹/۱۸</span><span>۱</span><span>۲</span><span>۳</span><span>۱٬۲۳۴</span></div></section>' +
    '<span>ارزش بازار</span><span class="az-meta">پایانی × سهام</span></div><div class="az-kpi__value"><span>۲۰ <small>همت</small>';
  const source = 'https://arznama.com/symbol/example/';
  assert.equal(listedQuote(html, 'نمونه', source, false).marketCap, 2e8);
  assert.equal(listedQuote(html, 'نمونه', source, false).persianDate, '1405/09/18');
  assert.equal(listedQuote(html, 'نماد دیگر', source, false), null);
  assert.equal(listedQuote(html.replace('<b>۱٬۲۳۴', '<b>۱٬۲۳۵'), 'نمونه', source, false), null);
});

test('فهرست اطلاعیه فقط به صورت مالی ناشر در کدال ارجاع می‌دهد', () => {
  const item = (title, host) => '<li class="reports-item"><a href="https://' + host +
    '/Reports/Decision.aspx?LetterSerial=aaaa%3d%3d"><h3>' + title + '</h3></a><small>۱۴۰۵/۰۴/۳۰</small></li>';
  const title = 'اطلاعات و صورت‌های مالی دوره ۹ ماهه منتهی به ۱۴۰۵/۰۳/۳۱ (حسابرسی نشده)';
  const reports = newsIndex(item(title, 'codal.ir') + item(title + ' (شرکت تابعه)', 'codal.ir') +
    item(title, 'example.com'));
  assert.equal(reports.length, 1);
  assert.equal(reports[0].period, '1405/03/31');
  assert.equal(reports[0].indexSource, 'شاخص‌بان');
});

test('جمع ارزش بازار و موقعیت‌های پرتفوی از یک جدول PDF هم‌دوره خوانده می‌شوند', () => {
  const text = [
    'صورت وضعیت پورتفوی 1 ماهه منتهی به ۱۴۰۵/۰۸/۳۰',
    'صورت وضعیت پرتفوی سهام قابل معامله در بازار سرمایه',
    'انتهای دوره تغییرات ابتدای دوره ارزش اسمی هر سهم )ریال( سرمایه )میلیون ریال( نام شرکت',
    '۴۵ ۱۱ ۲ ۵۰ ۵ ۱۲٫۵ ۰ ۰ ۰ ۵۰ ۵ ۳ ۱٬۰۰۰ ۴ شرکت یک',
    '۴۰ ۵ ۱ ۴۵ ۵ ۲ ۰ ۰ ۰ ۴۵ ۵ ۲ ۱٬۰۰۰ ۸ شرکت دو',
    '۸۵ ۹۵ ۱۰ ۰ ۰ ۹۵ ۱۰ جمع',
    'صورت وضعیت پرتفوی سهام سایر شرکتها',
  ].join('\n');
  const portfolio = listedHoldingsPdf(text, '1405/08/30');
  assert.equal(portfolio.listedMarket, 95);
  assert.deepEqual(portfolio.positions[0], { name: 'شرکت یک', marketValue: 50, ownership: 12.5 });
  assert.deepEqual(listedHoldingsPdf(text.replace('۴۰ ۵ ۱ ۴۵', '۴۰ ۵ ۱ ۳۰'), '1405/08/30').positions, []);
  assert.equal(listedHoldingsPdf(text, '1405/07/30'), null);
});
