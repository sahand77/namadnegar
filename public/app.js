const main = document.querySelector('#main');
const fa = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 1 });
const integers = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 0 });
const EMPTY = 'ناموجود';
const state = {
  view: 'symbol', symbol: new URLSearchParams(location.search).get('symbol') || 'فولاد',
  scope: 'issuer', asof: '', report: '', catalog: [], overview: null, request: 0, filter: null,
};

function readWatch() {
  try { return JSON.parse(localStorage.getItem('namadnegar.watch') || '{}'); }
  catch { return {}; }
}
let watch = readWatch();
function saveWatch() {
  localStorage.setItem('namadnegar.watch', JSON.stringify(watch));
  document.querySelector('#watch-count').textContent = Object.keys(watch).length ? integers.format(Object.keys(watch).length) : '';
}
saveWatch();
const escape = input => String(input ?? '').replace(/[&<>"']/g, ch =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const numeric = input => Number.isFinite(input);
const num = (input, fraction = true) => numeric(input) ? (fraction ? fa : integers).format(input) : EMPTY;
const percent = input => numeric(input) ? num(input) + '٪' : EMPTY;
const multiple = input => numeric(input) ? num(input) + ' برابر' : EMPTY;
const money = input => numeric(input) ? num(input / 1e7) + ' همت' : EMPTY;
const tone = input => input > 0 ? 'positive' : input < 0 ? 'negative' : '';
const link = (url, label) => url ? '<a href="' + escape(url) + '" rel="noopener" target="_blank">' + escape(label) + '</a>' : '';
const persian = input => String(input ?? '').replace(/\d/g, digit => '۰۱۲۳۴۵۶۷۸۹'[digit]);
const date = input => '<bdi>' + escape(persian(input) || EMPTY) + '</bdi>';
const watchAlertThreshold = 10;
const marketDate = input => {
  if (!input) return EMPTY;
  const parsed = new Date(input + 'T12:00:00Z');
  return Number.isNaN(parsed.valueOf()) ? input :
    new Intl.DateTimeFormat('fa-IR-u-ca-persian', { dateStyle: 'medium', timeZone: 'Asia/Tehran' }).format(parsed);
};
const monthNames = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const reportMonth = period => monthNames[Number(period.slice(5, 7)) - 1] || persian(period);
const val = (data, key, field = 'current') => data.statement?.values?.[key]?.[field];
const ratioPercent = input => numeric(input) ? percent(input * 100) : EMPTY;
const key = row => [row.market, row.name, row.unit.replace(/\s/g, '')].join('|');

async function api(path, params, onProgress) {
  const response = await fetch(path + (params ? '?' + new URLSearchParams(params) : ''));
  if (response.ok && response.headers.get('Content-Type')?.startsWith('application/x-ndjson')) {
    let pending = '';
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      const lines = (pending + chunk).split('\n');
      pending = lines.pop();
      for (const line of lines) {
        const event = JSON.parse(line);
        if (event.error) throw new Error(event.error);
        if (event.result) return event.result;
        if (event.progress) onProgress?.(event.progress);
      }
    }
    throw new Error('ارتباط هنگام دریافت دیتا قطع شد.');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function metric(topic, label, value, explanation, sources, category) {
  return '<tr id="metric-' + category + '"><th scope="row">' + topic + '</th><td class="metric-value">' +
    value + '</td><td><details><summary>' + label + '</summary><div class="metric-note"><p>' +
    explanation + '</p>' + sources + '</div></details></td></tr>';
}
function row(label, value) {
  return '<div class="info-row"><span>' + label + '</span><strong>' + value + '</strong></div>';
}
function table(headings, rows) {
  return '<div class="scroll-table" tabindex="0" role="region" aria-label="جدول ' + headings[0] + '"><table><thead><tr>' + headings.map(text => '<th scope="col">' + text + '</th>').join('') +
    '</tr></thead><tbody>' + rows.map(values => '<tr>' + values.map(value => '<td>' + value + '</td>').join('') +
      '</tr>').join('') + '</tbody></table></div>';
}
function panel(title, body, options = {}) {
  const id = options.id ? ' id="' + options.id + '"' : '';
  return '<section' + id + ' class="panel ' + (options.wide ? 'wide' : '') + '"><div class="section-top"><h2>' + title + '</h2>' +
    (options.aside || '') + '</div>' + body + '</section>';
}
function message(value, css = '') {
  return '<div class="status ' + css + '" role="status">' + escape(value) + '</div>';
}
function heading(title, text) {
  return '<div class="page-heading"><h1>' + title + '</h1><p>' + text + '</p></div>';
}

function coverage(data) {
  const issues = [];
  if (data.coverage.stale) issues.push('بخشی از دیتا از آخرین دریافت ذخیره‌شده نمایش داده می‌شود.');
  if (!data.coverage.source) issues.push('اتصال به گزارش‌های کدال برقرار نشد.');
  if (!data.coverage.market && !state.asof) issues.push('دیتای قیمت و تعداد سهام در دسترس نیست.');
  if (data.coverage.indexed || data.coverage.channel || data.coverage.news) {
    const sources = [data.coverage.indexed && 'ارزنما', data.coverage.channel && 'کدال۳۶۰',
      data.coverage.news && 'شاخص‌بان'].filter(Boolean);
    issues.push('بخشی از لینک‌های گزارش از ' + sources.join(' و ') + ' بازیابی شده‌اند. ارقام از فایل‌های اصلی کدال خوانده می‌شوند.');
  }
  if (data.coverage.saved) issues.push('فهرست زندهٔ کدال در دسترس نبود. تحلیل بر اساس گزارش‌های کدال با لینک ذخیره‌شده نمایش داده می‌شود.');
  if (data.coverage.incomplete) issues.push('بخشی از فهرست گزارش‌ها از کدال دریافت نشد.');
  if (data.coverage.unreadable) issues.push(num(data.coverage.unreadable) + ' گزارش عددی قابل استخراج نداشت.');
  if (data.coverage.latestMonth && data.recent?.period !== data.coverage.latestMonth) {
    issues.push('جدول گزارش ماهانهٔ ' + persian(data.coverage.latestMonth) + ' قابل استخراج نبود.');
  }
  if (!state.report && data.statement && data.statement.period !== data.coverage.latestStatement) {
    issues.push('آخرین صورت مالی قابل خواندن نمایش داده شده است.');
  }
  return issues.length ? message(issues.join(' '), 'coverage') : '';
}

let chartObserver;
function renderChart(history) {
  chartObserver?.disconnect();
  const canvas = document.querySelector('#monthly-chart');
  if (!canvas) return;
  const items = history.filter(report => numeric(report.sales)).slice(0, 6).toReversed();
  if (items.length < 2) { canvas.closest('.chart').hidden = true; return; }
  function draw() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width) return;
    const scale = devicePixelRatio || 1;
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.font = (width < 420 ? '12px' : '15px') + ' Vazirmatn, Tahoma';
    const highest = Math.max(1, ...items.map(report => report.sales));
    const tickSize = 10 ** Math.floor(Math.log10(highest / 4));
    const max = Math.ceil(highest / (4 * tickSize)) * 4 * tickSize;
    const min = Math.min(0, ...items.map(report => report.sales));
    const step = (width - 46) / items.length;
    const y = value => 17 + (max - value) * (height - 44) / (max - min);
    ctx.textAlign = 'right';
    for (let tick = 0; tick <= 4; tick += 1) {
      const value = min + tick * (max - min) / 4;
      ctx.strokeStyle = '#d9e1eb';
      ctx.beginPath();
      ctx.moveTo(38, y(value));
      ctx.lineTo(width - 8, y(value));
      ctx.stroke();
      ctx.fillStyle = '#516079';
      ctx.fillText(num(value / 1e7), 32, y(value) + 4);
    }
    const barWidth = step * .72;
    items.forEach((item, index) => {
      const center = 38 + step * (index + .5);
      ctx.fillStyle = '#0858c7';
      ctx.fillRect(center - barWidth / 2, Math.min(y(item.sales), y(0)), barWidth, Math.max(1, Math.abs(y(0) - y(item.sales))));
      ctx.fillStyle = '#172439';
      ctx.textAlign = 'center';
      ctx.fillText(num(item.sales / 1e7), center, Math.min(y(item.sales), y(0)) - 6, barWidth + 5);
      ctx.fillText(step >= 58 ? reportMonth(item.period) : persian(item.period.slice(2, 7)), center, height - 7);
    });
  }
  chartObserver = new ResizeObserver(draw);
  chartObserver.observe(canvas);
  draw();
}

function reportControls(data) {
  return '<form class="strip" id="report-form">' +
    '<label class="control">دامنهٔ صورت مالی<select name="scope"><option value="issuer">شرکت اصلی</option><option value="group"' +
    (data.scope === 'group' ? ' selected' : '') + '>تلفیقی</option></select></label>' +
    '<label class="control">آنچه تا این تاریخ منتشر شده<input name="asof" dir="ltr" value="' + escape(state.asof) +
    '" placeholder="آخرین گزارش‌ها" maxlength="10" inputmode="text"></label>' +
    '<button type="submit" class="button primary">نمایش گزارش‌ها</button>' +
    (state.asof || state.report ? '<button type="button" class="button" data-reset>بازگشت به آخرین گزارش</button>' : '') + '</form>';
}

function performance(data) {
  const { recent, comparable, monthlyHistory, metrics, company, portfolioReport } = data;
  if (recent?.portfolio) {
    const portfolio = recent.portfolio;
    const positions = portfolioReport?.portfolio.positions ?? [];
    const rows = monthlyHistory.filter(report => report.portfolio).map(report => [date(report.period),
      money(report.portfolio.dividends), money(report.portfolio.investmentIncome),
      money(report.portfolio.listedMarket > 0 ? report.portfolio.listedMarket : null), link(report.pdfSource ?? report.url, 'کدال')]);
    return { overview: panel('پرتفوی سرمایه‌گذاری', row('ارزش بازار سرمایه‌گذاری‌های بورسی طبق گزارش', money(portfolio.listedMarket)) +
      row('بهای تمام‌شدهٔ سرمایه‌گذاری‌های بورسی', money(portfolio.listedCost)) +
      row('بهای تمام‌شدهٔ سرمایه‌گذاری‌های غیربورسی', money(portfolio.unlistedCost)) +
      row('درآمد سود سهام شناسایی‌شده در ماه', money(portfolio.dividends)) +
      row('جمع درآمد سرمایه‌گذاری گزارش‌شده در ماه', money(portfolio.investmentIncome)),
    { id: 'sales', aside: link(recent.pdfSource ?? recent.url, 'گزارش ' + persian(recent.period)) }),
    details: panel('ترکیب و روند پرتفوی',
      (positions.length ? row('سهم بزرگ‌ترین موقعیت از ارزش پرتفوی بورسی', ratioPercent(metrics.portfolioShare)) +
        '<p class="meta">ترکیب گزارش‌شده در پایان ' + date(portfolioReport.period) + ' · ' +
        link(portfolioReport.pdfSource ?? portfolioReport.url, 'گزارش مبنا') + '</p>' +
        '<details><summary>بزرگ‌ترین موقعیت‌های بورسی</summary>' + table(['شرکت', 'درصد مالکیت', 'ارزش بازار موقعیت'],
          positions.slice(0, 5).map(item => [escape(item.name), percent(item.ownership), money(item.marketValue)])) + '</details>' :
        '<p class="muted">ارزش بازار مثبت از جدول موقعیت‌های بورسی این ماه استخراج نشد. ترکیب پرتفوی را در گزارش کدال بررسی کن.</p>') +
      '<details><summary>روند ماهانهٔ سرمایه‌گذاری</summary>' + table(['پایان دوره', 'درآمد سود سهام', 'جمع درآمد سرمایه‌گذاری',
        'ارزش بازار پرتفوی بورسی گزارش‌شده', 'منبع'], rows) + '</details>',
      { aside: link(recent.url, 'منبع ترکیب پرتفوی') }) };
  }
  if (company.industry === 'بانک') {
    const month = recent?.banking;
    const report = data.reports.find(item => item.kind === 'monthly');
    const monthlyRows = data.monthlyHistory.filter(item => item.banking).map(item => [
      date(item.period), money(item.banking.loanIncome), money(item.banking.depositExpense),
      money(item.banking.loanIncome - Math.abs(item.banking.depositExpense)), link(item.pdfSource, 'کدال'),
    ]);
    if (month) return { overview: panel('عملکرد ماهانهٔ بانک',
      row('درآمد تسهیلات اعطایی', money(month.loanIncome)) +
      row('هزینهٔ سود سپرده‌ها', money(month.depositExpense)) +
      row('درآمد تسهیلات پس از کسر سود سپرده‌ها', money(month.loanIncome - Math.abs(month.depositExpense))) +
      row('خالص کارمزد', money(numeric(month.feeIncome) && numeric(month.feeExpense) ?
        month.feeIncome - Math.abs(month.feeExpense) : null)),
      { id: 'sales', aside: link(recent.pdfSource, 'گزارش ' + persian(recent.period)) }),
    details: panel('روند ماهانهٔ درآمد و هزینهٔ سود',
      '<details><summary>مقایسهٔ ماه‌های گزارش‌شده</summary>' + table(['پایان دوره', 'درآمد تسهیلات',
        'هزینهٔ سود سپرده‌ها', 'درآمد تسهیلات پس از کسر سود سپرده‌ها', 'منبع'], monthlyRows) + '</details>') };
    return { overview: panel('عملکرد بانکی',
      row('خالص درآمد عملیاتی پس از هزینهٔ سود سپرده‌ها', money(metrics.bankInterest)) +
      row('خالص کارمزد صورت مالی', money(metrics.netFees)) +
      row('ماندهٔ سپرده‌های مشتریان در پایان دوره', money(val(data, 'bankDeposits'))) +
      (report ? '<p class="meta">' + link(report.url, 'گزارش فعالیت ماهانهٔ ' + persian(report.period)) + '</p>' : ''),
      { id: 'sales', aside: link(data.statement?.url, 'صورت مالی مبنا') }), details: '' };
  }
  if (!recent) return { overview: panel('عملکرد ماهانه',
      '<p class="muted">جدول مقدار و نرخ فروش از گزارش‌های در دسترس استخراج نشد. اطلاعیه‌های ناشر در آرشیو پایین صفحه باز می‌شوند.</p>',
    { id: 'sales' }), details: '' };
  const prior = new Map((comparable?.products || []).map(item => [key(item), item]));
  const products = recent.products.toSorted((a, b) => b.sales - a.sales);
  const productRows = products.map(item => {
    const base = prior.get(key(item));
    return [escape(item.name) + '<span class="market">' + escape(item.market) + '</span>',
      num(item.volume) + ' ' + escape(item.unit), num(item.rate, false), money(item.sales),
      percent(relative(item.sales, base?.sales))];
  });
  const sources = link(recent.url, 'گزارش ' + persian(recent.period));
  return {
    overview: panel('فروش ماهانه',
      '<div class="chart"><canvas id="monthly-chart" role="img" aria-label="نمودار مبلغ فروش ماهانه. دیتای نمودار در جدول دوره‌ها آمده است."></canvas></div>',
    { id: 'sales', aside: '<span class="panel-total"><strong>' + escape(reportMonth(recent.period)) + ' · ' +
      money(recent.sales) + '</strong></span>' }),
    details: panel('جزئیات عملکرد ماهانه',
      '<p class="meta">مبلغ به همت و نرخ به ریال برای واحد درج‌شده در گزارش · تغییر نسبت به ماه مشابه ' +
      percent(metrics.monthlyGrowth) + ' · ' + sources + '</p>' +
      '<details><summary>مقدار و نرخ فروش محصولات</summary>' + table(['محصول', 'مقدار فروش', 'نرخ فروش', 'مبلغ', 'رشد سالانه مبلغ'], productRows) +
      (comparable ? '<p class="meta">' + link(comparable.url, 'گزارش ماه مشابه سال قبل') + '</p>' : '') + '</details>' +
      '<details><summary>جدول دوره‌های ماهانه</summary>' + table(['پایان دوره', 'فروش', 'منبع'],
        monthlyHistory.map(report => [date(report.period), money(report.sales), link(report.url, 'کدال')])) + '</details>'),
  };
}

function relative(current, prior) {
  return numeric(current) && prior > 0 ? (current / prior - 1) * 100 : null;
}

function changes(data) {
  const { recent, comparable, metrics, statement } = data;
  const facts = [];
  if (recent && comparable && numeric(metrics.monthlyGrowth)) {
    facts.push('فروش ماهانه نسبت به ماه مشابه سال قبل <strong class="' + tone(metrics.monthlyGrowth) + '">' +
      percent(metrics.monthlyGrowth) + '</strong> تغییر کرده است.');
    const largest = recent.products.toSorted((a, b) => b.sales - a.sales)[0];
    const prior = largest && comparable.products.find(item => key(item) === key(largest));
    if (prior) {
      const volume = relative(largest.volume, prior.volume);
      const rate = relative(largest.rate, prior.rate);
      if (numeric(volume) && numeric(rate)) facts.push(
        'در ردیف «' + escape(largest.name) + '» (' + escape(largest.market) +
        ') مقدار فروش ' + percent(volume) + ' و نرخ فروش ' + percent(rate) + ' تغییر کرده است.');
    }
    let rateEffect = 0;
    let volumeEffect = 0;
    let matched = 0;
    const old = new Map(comparable.products.map(item => [key(item), item]));
    for (const item of recent.products) {
      const base = old.get(key(item));
      if (!(item.volume > 0) || !(base?.volume > 0)) continue;
      const oldRate = base.sales / base.volume;
      volumeEffect += (item.volume - base.volume) * oldRate;
      rateEffect += item.sales - item.volume * oldRate;
      matched += 1;
    }
    if (matched) {
      const residual = recent.sales - comparable.sales - rateEffect - volumeEffect;
      facts.push('در ردیف‌های قابل تطبیق، اثر مقدار ' + money(volumeEffect) + ' و اثر نرخ ' + money(rateEffect) +
        ' بوده است. تفاوت سایر ردیف‌ها و تعدیلات ' + money(residual) + ' بوده است.');
    }
  }
  for (const [field, label, growth] of [['sales', 'درآمد عملیاتی', metrics.salesGrowth], ['profit', 'سود خالص', metrics.profitGrowth]]) {
    const current = val(data, field);
    const prior = val(data, field, 'prior');
    if (numeric(current) && numeric(prior)) facts.push(label + ' در صورت مالی از ' + money(prior) +
      ' در دورهٔ مشابه به ' + money(current) + ' رسیده است.' +
      (numeric(growth) ? ' تغییر ' + percent(growth) + ' است.' : ' تغییر مبلغ ' + money(current - prior) + ' است.'));
  }
  if (numeric(metrics.cashConversion)) facts.push('جریان نقد عملیاتی این دوره معادل ' + ratioPercent(metrics.cashConversion) + ' سود خالص همان دوره بوده است.');
  if (numeric(metrics.margin) && numeric(metrics.priorMargin)) {
    facts.push('حاشیهٔ سود ناخالص از ' + ratioPercent(metrics.priorMargin) + ' به ' + ratioPercent(metrics.margin) +
      ' رسیده است. تغییر حاشیه ' + num((metrics.margin - metrics.priorMargin) * 100) + ' واحد درصد است.');
  }
  if (numeric(metrics.bankInterest) && numeric(metrics.bankPriorInterest)) {
    facts.push('خالص درآمد عملیاتی پس از هزینهٔ سود سپرده‌ها از ' + money(metrics.bankPriorInterest) + ' در دورهٔ مشابه به ' +
      money(metrics.bankInterest) + ' رسیده است.');
  }
  if (numeric(metrics.portfolioShare)) {
    facts.push('در پرتفوی ' + date(data.portfolioReport.period) + '، بزرگ‌ترین موقعیت بورسی «' +
      escape(data.portfolioReport.portfolio.positions[0].name) + '» بوده و ' + ratioPercent(metrics.portfolioShare) +
      ' از ارزش پرتفوی بورسی گزارش‌شده را تشکیل داده است.');
  }
  if (numeric(recent?.materials?.total) && numeric(recent.sales) && data.company.industry === 'پالایشگاه') {
    facts.push('مبلغ خرید مواد اولیه در ماه ' + money(recent.materials.total) + ' و مبلغ فروش ' + money(recent.sales) +
      ' بوده است. حاشیهٔ سود را با بهای تمام‌شده در صورت مالی دوره بررسی کن.');
  }
  return panel('چه چیزی تغییر کرده؟', facts.length ? '<ul class="facts">' + facts.map(text => '<li>' + text + '</li>').join('') +
    '</ul>' + ((statement || recent) ? '<p class="meta">' + [
      link(statement?.url, 'صورت مالی'), link(recent?.url, 'گزارش ماه جاری'), link(comparable?.url, 'گزارش ماه مشابه'),
    ].filter(Boolean).join(' · ') + '</p>' : '') :
    '<p class="muted">دیتای دو دورهٔ هم‌طول برای استخراج تغییرات در دسترس نیست.</p>');
}

function accounts(data) {
  const { statement, metrics, financialHistory, company } = data;
  if (!statement) return panel('صورت‌های مالی', '<p class="muted">برای این انتخاب، صورت مالی قابل محاسبه در آرشیو دریافت‌شده پیدا نشد.</p>', { id: 'financials', wide: true });
  const bank = company.industry === 'بانک';
  const holding = company.industry === 'هلدینگ';
  const source = link(statement.url, 'مشاهدهٔ صورت مالی');
  const summary = bank
    ? [row('بازده ۱۲ ماهه بر حقوق مالکانهٔ پایان دوره', ratioPercent(metrics.roeEnding)),
      row('سهم مطالبات غیرجاری از ماندهٔ تسهیلات', ratioPercent(statement.industry?.npl)),
      row('نسبت کفایت سرمایهٔ گزارش‌شده', ratioPercent(statement.industry?.capitalAdequacy)),
      row('ماندهٔ تسهیلات طبق گزارش تفسیری', money(statement.industry?.loans)),
      row('ماندهٔ سپرده‌های مشتریان', money(val(data, 'bankDeposits'))),
      row('خالص کارمزد', money(metrics.netFees)),
      row('درآمد تسهیلات گزارش‌شده', money(val(data, 'bankIncome'))),
      row('هزینهٔ مطالبات مشکوک‌الوصول', money(val(data, 'bankProvision'))),
      row('هزینهٔ سود سپرده‌ها', money(val(data, 'bankExpense')))]
    : holding ? [
      row('درآمد سود سهام شناسایی‌شده در صورت مالی', money(val(data, 'dividends'))),
      row('جریان نقد عملیاتی دوره', money(val(data, 'cfo'))),
      row('حقوق مالکانهٔ مبنای ارزش‌گذاری', money(metrics.equity)),
      row('جمع بدهی‌ها در پایان دوره', money(val(data, 'liabilities'))),
      row('خالص تسهیلات مالی، پس از کسر موجودی نقد', money(metrics.netDebt)),
    ] : [row('حاشیهٔ سود عملیاتی', ratioPercent(metrics.operatingMargin)),
      row('جریان نقد آزاد، پس از مخارج دارایی ثابت و نامشهودِ افشاشده', money(metrics.fcf)),
      row('خالص تسهیلات مالی، پس از کسر موجودی نقد', money(metrics.netDebt)),
      row('پوشش هزینهٔ مالی با سود عملیاتی', multiple(metrics.coverage)),
      row('سرمایه در گردش، دارایی جاری منهای بدهی جاری', money(metrics.workingCapital)),
      row('دریافتنی‌های تجاری و سایر دریافتنی‌ها', money(val(data, 'receivables'))),
      row('سایر درآمدها و هزینه‌های غیرعملیاتی', money(val(data, 'other')))];
  const history = financialHistory.map(report => [date(report.period), num(report.months) + ' ماهه',
    money(report.values.sales?.current), money(report.values.operating?.current), money(report.values.profit?.current),
    money(report.values.cfo?.current), link(report.url, 'کدال')]);
  return panel('سود، جریان نقد و ریسک مالی', '<p class="meta">دورهٔ ' + num(statement.months) + ' ماهه منتهی به ' + date(statement.period) +
    ' · انتشار ' + date(statement.published) + ' · ارقام جریان به‌صورت تجمعی دوره</p>' + summary.join('') +
    (statement.annualSource ? '<p class="meta">' + link(statement.annualSource.url, 'صورت مالی سالانهٔ مبنای سود ۱۲ ماهه') + '</p>' : '') +
    '<details><summary>روند صورت‌های مالی</summary>' + table(['پایان دوره', 'طول دوره', 'درآمد عملیاتی', 'سود عملیاتی',
    'سود خالص', 'نقد عملیاتی', 'منبع'], history) + '</details>', { id: 'financials', wide: true, aside: source });
}

function energyCosts(recent) {
  if (!recent?.energy?.length && !recent?.materials?.items.length) return '';
  const energy = recent.energy ?? [];
  const materials = recent.materials;
  const purchase = materials?.items.length ? '<details><summary>خرید مواد اولیه در ماه</summary>' +
    row('جمع خرید مواد اولیه', money(materials.total)) + table(['قلم', 'مقدار خرید', 'نرخ واحد (ریال)', 'مبلغ'], materials.items.map(item => [
      escape(item.name), num(item.quantity) + ' ' + escape(item.unit), num(item.rate, false), money(item.amount),
    ])) + '</details>' : '';
  return panel('انرژی و خوراک', (energy.length ? table(['قلم', 'مصرف گزارش‌شده', 'نرخ واحد (ریال)', 'مبلغ'], energy.map(item => [
    escape(item.name) + '<span class="market">' + escape(item.category) + '</span>',
    num(item.quantity) + ' ' + escape(item.unit), num(item.rate, false), money(item.amount),
  ])) : '') + purchase, { wide: true, aside: link(recent.url, 'گزارش ماهانهٔ ' + persian(recent.period)) });
}

function disclosures(data) {
  const entries = data.reports.slice(0, 100).map(report => [
    link(report.url, persian(report.title)),
    date(report.published),
    report.kind === 'financial' ? '<button class="button" data-report="' + escape(report.id) + '">تحلیل این گزارش</button>' : '—',
  ]);
  return panel('آرشیو گزارش‌ها و اصلاحیه‌ها', entries.length ? '<details><summary>نمایش ' + num(entries.length) +
    ' اطلاعیه</summary>' + table(['اطلاعیهٔ کدال', 'زمان انتشار', 'تحلیل'], entries) + '</details>' :
    '<p class="muted">اطلاعیه‌ای برای این انتخاب دریافت نشد.</p>', { id: 'reports', wide: true });
}

function reportContext(data) {
  const { statement, metrics } = data;
  if (!statement) return panel('مقایسه و زمینهٔ گزارش',
    '<p class="muted">صورت مالی قابل محاسبه در دسترس نیست.</p>', { id: 'report-context' });
  return panel('مقایسه و زمینهٔ گزارش',
    row('درآمد عملیاتی', money(val(data, 'sales'))) +
    row('رشد درآمد نسبت به دورهٔ مشابه', '<span class="' + tone(metrics.salesGrowth) + '">' + percent(metrics.salesGrowth) + '</span>') +
    row('سود خالص', money(val(data, 'profit'))) +
    row('رشد سود خالص نسبت به دورهٔ مشابه', '<span class="' + tone(metrics.profitGrowth) + '">' + percent(metrics.profitGrowth) + '</span>') +
    '<p class="meta context-source">' + link(statement.url, 'گزارش کدال') + '</p>', { id: 'report-context' });
}

function renderSymbol(data) {
  saveWatch();
  const { company, quote, statement, recent, metrics } = data;
  const reportLink = statement ? link(statement.url, 'منبع و دورهٔ صورت مالی') : '';
  const costRatio = company.industry === 'بانک';
  const holding = company.industry === 'هلدینگ';
  const trailingProfit = numeric(metrics.earnings);
  const priceToEarnings = numeric(metrics.pe) ? multiple(metrics.pe) :
    numeric(metrics.earnings) && metrics.earnings <= 0 ? 'سود غیرمثبت' : EMPTY;
  const scope = data.scope === 'group' ? 'تلفیقی' : 'شرکت اصلی';
  const valuationSources = [reportLink, link(quote?.url, 'منبع قیمت و ارزش بازار')].filter(Boolean).join(' · ');
  const monthly = performance(data);
  main.innerHTML = '<header class="symbol-bar"><nav class="symbol-tabs" aria-label="بخش‌های تحلیل نماد">' +
    '<a href="#financial-overview" class="selected">بنیادی</a><a href="#financials">صورت‌های مالی</a>' +
    '<a href="#sales">عملکرد ماهانه</a><a href="#reports">گزارش‌ها</a></nav>' +
    '<div class="symbol-meta"><div class="symbol-identity"><h1><bdi>' + escape(company.symbol) + '</bdi></h1><p>' +
    escape(company.name) + '</p></div><div class="symbol-quote"><strong>' +
    (numeric(quote?.price) ? num(quote.price, false) + ' <small>ریال</small>' : (state.asof ? 'نمای تاریخی گزارش‌ها' : EMPTY)) +
    '</strong>' + (quote?.price ? link(quote.url, 'قیمت پایانی ' +
      (quote.persianDate ? persian(quote.persianDate) : marketDate(quote.date)) + ' · ' + quote.source) : '') +
    '</div><button class="button" data-watch="' + escape(company.symbol) + '" aria-pressed="' +
    Object.hasOwn(watch, company.symbol) + '">' + (Object.hasOwn(watch, company.symbol) ? 'حذف از واچ‌لیست' : 'افزودن به واچ‌لیست') +
    '</button></div></header><div class="analysis-workspace"><nav class="analysis-sidebar" aria-label="دسترسی سریع به بخش‌های بنیادی">' +
    '<h2>بنیادی</h2><a class="selected" href="#financial-overview">خلاصهٔ شاخص‌ها</a>' +
    '<a href="#metric-profit">عملکرد و سودآوری</a><a href="#metric-cash">جریان نقد</a><a href="#metric-valuation">ارزش‌گذاری</a>' +
    '<a href="#sales">عملکرد ماهانه</a><a href="#financials">صورت‌های مالی</a><a href="#reports">آرشیو گزارش‌ها</a></nav>' +
    '<div class="analysis-content"><div class="report-toolbar">' + reportControls(data) +
    '<p class="report-period meta">' + (statement ? 'دورهٔ گزارش · ' + num(statement.months) + ' ماهه تا ' +
      date(statement.period) : 'صورت مالی قابل محاسبه در دسترس نیست.') + '</p></div>' +
    '<section id="financial-overview" class="financial-overview" aria-label="خلاصهٔ شاخص‌های مالی"><table class="metrics"><tbody>' +
    metric('سودآوری', costRatio ? 'بازده ۱۲ ماههٔ حقوق مالکانه' : holding ?
      (trailingProfit ? 'سود خالص ۱۲ ماهه' : 'سود خالص دوره') : 'حاشیهٔ سود ناخالص',
      holding ? money(trailingProfit ? metrics.earnings : val(data, data.scope === 'group' ? 'ownerProfit' : 'profit')) :
        ratioPercent(costRatio ? metrics.roeEnding : metrics.margin),
      costRatio ? 'سود ۱۲ ماهه نسبت به حقوق مالکانهٔ پایان دوره.' : holding ?
        (trailingProfit ? 'سود خالص ۱۲ ماههٔ ' + scope + '.' : 'رقم تجمعی صورت مالی نمایش‌داده‌شده. مبنای محاسبهٔ سود ۱۲ ماهه در دسترس نیست.') :
        'سهمی از درآمد عملیاتی که پس از کسر بهای تمام‌شده باقی می‌ماند.', reportLink, 'profit') +
    metric('جریان نقد', costRatio || holding ? 'جریان نقد عملیاتی دوره' : 'تبدیل سود به نقد',
      costRatio || holding ? money(val(data, 'cfo')) : ratioPercent(metrics.cashConversion),
      costRatio || holding ? 'خالص ورود و خروج وجه نقد ناشی از فعالیت‌های عملیاتی طی دورهٔ صورت مالی.' :
        'نقد حاصل از فعالیت‌های عملیاتی شرکت نسبت به سود خالص همان دوره.', reportLink, 'cash') +
    metric('ارزش‌گذاری', costRatio || holding ? 'نسبت ارزش بازار به حقوق مالکانه (P/B)' : 'نسبت قیمت به سود ۱۲ ماهه (P/E)',
      costRatio || holding ? multiple(metrics.pb) : priceToEarnings,
      costRatio ? 'ارزش بازار شرکت چند برابر حقوق مالکانه است. نسبت قیمت به سود بانک ' + priceToEarnings + ' است.' :
      holding ? 'این نسبت بر پایهٔ حقوق مالکانهٔ دفتری است.' :
        'ارزش بازار شرکت چند برابر سود ۱۲ ماههٔ ' + scope + ' است.', valuationSources, 'valuation') +
    '</tbody></table></section><div class="grid report-overview">' + monthly.overview + reportContext(data) +
    '</div>' + coverage(data) + '<div class="grid panels">' + monthly.details + changes(data) + accounts(data) + energyCosts(recent) +
    disclosures(data) + '</div></div></div>';
  renderChart(data.monthlyHistory);
}

function showSymbolLoading() {
  const scope = state.report ? 'گزارش انتخاب‌شده از آرشیو' :
    state.scope === 'group' ? 'صورت مالی تلفیقی' : 'صورت مالی شرکت اصلی';
  main.innerHTML = '<section class="panel symbol-loading" aria-labelledby="loading-title">' +
    '<header class="loading-header"><div><h1 id="loading-title"><bdi>' + escape(state.symbol) +
    '</bdi></h1><p>در حال آماده‌سازی تحلیل</p><p class="loading-context">' + scope + ' · ' +
    (state.asof ? 'اطلاعیه‌ها تا ' + date(state.asof) : 'آخرین اطلاعیه‌ها') +
    '</p></div><p class="loading-time">زمان سپری‌شده <strong>۰ ثانیه</strong></p></header><ul class="loading-steps" aria-live="polite">' +
    '<li><strong>آرشیو گزارش‌ها</strong><span data-loading-archive>در حال بررسی اطلاعیه‌های کدال…</span></li>' +
    '<li><strong>قیمت و تعداد سهام</strong><span data-loading-market>' +
    (state.asof ? 'برای تحلیل تاریخی استفاده نمی‌شود.' : 'در حال بررسی دیتای بازار…') + '</span></li>' +
    '<li><strong>استخراج ارقام گزارش‌ها</strong><span data-loading-reports>در انتظار فهرست گزارش‌ها</span></li>' +
    '</ul><progress class="loading-progress" aria-label="پیشرفت بررسی گزارش‌ها" hidden></progress></section>';

  const card = main.querySelector('.symbol-loading');
  const archive = card.querySelector('[data-loading-archive]');
  const market = card.querySelector('[data-loading-market]');
  const reports = card.querySelector('[data-loading-reports]');
  const progress = card.querySelector('progress');
  const clock = card.querySelector('.loading-time strong');
  const start = window.performance.now();
  const historical = Boolean(state.asof);
  const timer = setInterval(() => {
    if (!card.isConnected) return clearInterval(timer);
    clock.textContent = num(Math.floor((window.performance.now() - start) / 1000), false) + ' ثانیه';
  }, 1000);
  return {
    stop: () => clearInterval(timer),
    update(event) {
      if (!card.isConnected) return;
      if (event.step === 'archiveChecked') archive.textContent = 'بررسی فهرست اطلاعیه‌ها پایان یافت.';
      if (event.step === 'marketChecked') market.textContent = 'بررسی دیتای بازار پایان یافت.';
      if (event.step === 'sources') {
        archive.textContent = event.archiveAvailable ? num(event.reports, false) + ' اطلاعیه پیدا شد' +
          (event.saved ? '، با استفاده از فهرست ذخیره‌شده' : event.indexed ? '، با استفاده از فهرست ارزنما' : '') + '.' :
          'آرشیو گزارش‌ها در دسترس نبود.';
        if (!historical) market.textContent = event.marketAvailable ?
          'قیمت و تعداد سهام آماده است.' : 'قیمت یا تعداد سهام در دسترس نبود.';
      }
      if (event.step === 'reports') {
        reports.textContent = event.total ? num(event.checked, false) + ' از ' + num(event.total, false) +
          ' گزارش بررسی شد' + (event.unreadable ? '، ' + num(event.unreadable, false) + ' گزارش بدون ارقام قابل استخراج' : '') + '.' :
          'گزارشی برای استخراج ارقام پیدا نشد.';
        progress.hidden = !event.total;
        if (event.total) {
          progress.max = event.total;
          progress.value = event.checked;
        }
      }
    },
  };
}

async function openSymbol(symbol, options = {}) {
  state.view = 'symbol';
  state.symbol = symbol.trim();
  if (!options.keep) Object.assign(state, { asof: '', scope: 'issuer', report: '' });
  setNavigation();
  const request = ++state.request;
  const loading = showSymbolLoading();
  const url = new URL(location.href);
  url.searchParams.set('symbol', state.symbol);
  url.searchParams.delete('symbols');
  history.replaceState(null, '', url);
  try {
    const response = await api('/api/overview', {
      symbol: state.symbol, asof: state.asof, detail: 1, scope: state.scope, report: state.report, progress: 1,
    }, loading.update);
    if (request !== state.request) return;
    state.symbol = response.company.symbol;
    state.overview = response;
    state.scope = response.scope;
    renderSymbol(response);
  } catch (error) {
    if (request === state.request) main.innerHTML = message(error.message, 'error') +
      '<button class="button" data-retry>تلاش دوباره</button>';
  } finally {
    loading.stop();
  }
}

function setNavigation() {
  for (const button of document.querySelectorAll('[data-view]')) {
    if (button.dataset.view === state.view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}

function median(items) {
  const values = items.filter(numeric).sort((a, b) => a - b);
  const size = values.length;
  if (!size) return null;
  return (values[Math.floor(size / 2)] + values[Math.floor((size - 1) / 2)]) / 2;
}

const defaultCompare = { industry: 'فولاد', symbols: '', growth: '', margin: '', cash: false };
function comparisonForm(filters) {
  const industries = [...new Set(state.catalog.map(company => company.industry))];
  return '<form class="strip" id="filter-form"><label class="control">صنعت<select name="industry">' +
    industries.map(item => '<option' + (item === filters.industry ? ' selected' : '') + '>' + escape(item) + '</option>').join('') +
    '</select></label><label class="control">نمادهای دلخواه<input name="symbols" maxlength="160" placeholder="فولاد، فخوز" value="' +
    escape(filters.symbols) + '"></label><label class="control">حداقل رشد فروش (٪)<input name="growth" type="number" step="any" value="' + escape(filters.growth) +
    '"></label><label class="control">حداقل حاشیهٔ ناخالص (٪)<input name="margin" type="number" step="any" value="' + escape(filters.margin) +
    '"></label><label class="control checkbox"><input name="cash" type="checkbox"' +
    (filters.cash ? ' checked' : '') + '>رشد مثبت نقد عملیاتی</label><button class="button primary">مقایسه</button></form>';
}

async function compare(filters = state.filter ?? defaultCompare) {
  state.view = 'compare';
  state.filter = filters;
  setNavigation();
  const request = ++state.request;
  const intro = heading('دیده‌بان بازار', 'هم‌گروهی‌ها را با سودآوری، جریان نقد و ارزش‌گذاری مقایسه کن.') + comparisonForm(filters);
  const custom = [...new Set((filters.symbols ?? '').split(/[,،]/).map(symbol => symbol.trim()).filter(Boolean))];
  const url = new URL(location.href);
  if (custom.length) url.searchParams.set('symbols', custom.join(','));
  else url.searchParams.delete('symbols');
  history.replaceState(null, '', url);
  const title = custom.length ? 'نمادهای انتخابی' : filters.industry;
  main.innerHTML = intro + '<div id="compare-content">' + message('در حال دریافت دیتا برای مقایسهٔ ' + title + '…') + '</div>';
  if (custom.length > 10) {
    document.querySelector('#compare-content').innerHTML = message('حداکثر ۱۰ نماد برای مقایسه وارد کن.', 'error');
    return;
  }
  const companies = custom.length ? custom.map(symbol => ({ symbol })) :
    state.catalog.filter(company => company.industry === filters.industry);
  const results = await Promise.allSettled(companies.map(company => api('/api/overview', { symbol: company.symbol })));
  if (request !== state.request) return;
  const available = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
  const best = available.find(item => item.company.symbol === state.symbol && item.statement) ?? available.find(item => item.statement);
  const relevant = available.filter(item => item.statement && item.company.industry === best?.company.industry && item.scope === best?.scope &&
    item.statement.period.slice(0, 7) === best.statement.period.slice(0, 7) && item.statement.months === best.statement.months);
  const peMedian = relevant.length >= 2 && relevant.filter(item => numeric(item.metrics.pe)).length >= 2 ?
    median(relevant.map(item => item.metrics.pe)) : null;
  const pbMedian = relevant.length >= 2 && relevant.filter(item => numeric(item.metrics.pb)).length >= 2 ?
    median(relevant.map(item => item.metrics.pb)) : null;
  const filtered = available.filter(item => {
    const metrics = item.metrics;
    return (!filters.growth || (numeric(metrics.salesGrowth) && metrics.salesGrowth >= Number(filters.growth))) &&
      (!filters.margin || (numeric(metrics.margin) && metrics.margin * 100 >= Number(filters.margin))) &&
      (!filters.cash || metrics.cashGrowth > 0);
  });
  const rows = filtered.map(item => [
    '<button class="button" data-symbol="' + escape(item.company.symbol) + '">' + escape(item.company.symbol) + '</button>',
    escape(item.company.industry),
    item.statement ? date(item.statement.period) + ' · ' + num(item.statement.months) + ' ماهه · ' + (item.scope === 'group' ? 'تلفیقی' : 'اصلی') : EMPTY,
    money(item.metrics.marketCap), percent(item.metrics.salesGrowth), percent(item.metrics.profitGrowth),
    ratioPercent(item.metrics.margin), percent(item.metrics.cashGrowth), multiple(item.metrics.pe),
    multiple(item.metrics.pb), [link(item.statement?.url, 'کدال'), link(item.quote?.url, item.quote?.source)].filter(Boolean).join(' · ') || '—',
  ]);
  document.querySelector('#compare-content').innerHTML = panel('مقایسهٔ ' + escape(title),
    '<p class="meta">میانه بر اساس گزارش‌های هم‌صنعت، هم‌دوره، هم‌طول و هم‌دامنه محاسبه می‌شود. دورهٔ مبنا ' +
      (best?.statement ? date(best.statement.period) : EMPTY) + '</p>' +
      row('میانهٔ نسبت P/E', multiple(peMedian)) + row('میانهٔ نسبت P/B', multiple(pbMedian)) +
      (rows.length ? table(['نماد', 'گروه', 'دورهٔ صورت مالی', 'ارزش بازار', 'رشد درآمد', 'رشد سود خالص',
        'حاشیهٔ ناخالص', 'رشد نقد عملیاتی', 'نسبت P/E', 'نسبت P/B', 'منبع'], rows) :
        message('نمادی با این فیلترها پیدا نشد.')) +
      (available.some(item => !item.statement || !item.coverage.market) || available.length < companies.length ?
        '<p class="meta">برای ' + num(companies.length - available.filter(item => item.statement && item.coverage.market).length) +
        ' نماد صورت مالی یا دیتای بازار قابل استفاده نبود.</p>' : ''));
}

function updateWatch(data) {
  const registry = Object.hasOwn(watch, data.company.symbol) ? watch[data.company.symbol] : null;
  if (!registry) return;
  const newest = data.newest;
  const same = newest?.serial && registry.latest?.serial === newest.serial;
  const newer = newest && !same && (!registry.latest || newest.published > registry.latest.published ||
    (newest.published === registry.latest.published && Number(newest.id) > Number(registry.latest.id)));
  if (newer) {
    registry.latest = newest;
    if (registry.seen && registry.seen !== newest.id) registry.unread = true;
    if (!registry.seen) registry.seen = newest.id;
  }
  if (data.recent && numeric(data.metrics.monthlyGrowth) &&
      (!registry.monthly || data.recent.period > registry.monthly.period ||
        (data.recent.period === registry.monthly.period && data.recent.published > registry.monthly.published))) {
    const change = data.metrics.monthlyGrowth - registry.growth;
    if (Math.abs(change) >= watchAlertThreshold) registry.growthAlert = change;
    registry.growth = data.metrics.monthlyGrowth;
    registry.monthly = { period: data.recent.period, published: data.recent.published };
  }
  saveWatch();
}

function watchRows() {
  const rows = Object.entries(watch).map(([symbol, entry]) => [
    '<button class="button" data-symbol="' + escape(symbol) + '">' + escape(symbol) + '</button>',
    entry.latest ? link(entry.latest.url, persian(entry.latest.title)) : EMPTY,
    date(entry.latest?.published),
    percent(entry.growth),
    entry.unread || numeric(entry.growthAlert) ? '<button class="button" data-read="' + escape(symbol) +
      '">' + (numeric(entry.growthAlert) ? 'تغییر رشد فروش ' + num(entry.growthAlert) + ' واحد درصد' :
        entry.latest?.revised ? 'اصلاحیهٔ تازه' : 'گزارش تازه') + ' · خواندم</button>' : '—',
  ]);
  return rows.length ? table(['نماد', 'آخرین اطلاعیه', 'انتشار', 'رشد فروش ماهانه', 'هشدار'], rows) :
    message('برای پیگیری، از صفحهٔ نماد شرکت را به واچ‌لیست اضافه کن.');
}

async function showWatch(refresh = true) {
  state.view = 'watch';
  setNavigation();
  const request = ++state.request;
  main.innerHTML = heading('واچ‌لیست', 'گزارش‌ها و اصلاحیه‌های تازهٔ نمادهای ذخیره‌شده را پیگیری کن.') +
    panel('نمادهای ذخیره‌شده', '<div id="watch-list">' + watchRows() + '</div>' +
    '<p class="meta">هشدار تغییر رشد فروش با اختلاف دست‌کم ' + num(watchAlertThreshold) + ' واحد درصد نسبت به آخرین بررسی نمایش داده می‌شود.</p>' +
    '<p class="meta" id="watch-status" role="status">بررسی گزارش‌ها هنگام باز بودن صفحه و با دکمهٔ به‌روزرسانی انجام می‌شود.</p>',
    { aside: '<button class="button" data-refresh-watch>به‌روزرسانی گزارش‌ها</button>' });
  if (!refresh || !Object.keys(watch).length) return;
  document.querySelector('#watch-status').textContent = 'در حال بررسی آخرین اطلاعیه‌ها…';
  const results = await Promise.allSettled(Object.keys(watch).map(symbol => api('/api/overview', { symbol })));
  results.forEach(result => { if (result.status === 'fulfilled') updateWatch(result.value); });
  if (request !== state.request) return;
  document.querySelector('#watch-list').innerHTML = watchRows();
  const errors = results.filter(result => result.status === 'rejected' || !result.value.coverage.source || result.value.coverage.stale).length;
  document.querySelector('#watch-status').textContent = errors ? 'تازگی گزارش‌های ' + num(errors) + ' نماد تأیید نشد.' :
    'بررسی آخرین اطلاعیه‌ها انجام شد.';
}

const navigate = { symbol: () => openSymbol(state.symbol, { keep: true }), compare: () => compare(), watch: () => showWatch() };
document.querySelector('.navigation').addEventListener('click', event => {
  const view = event.target.closest('[data-view]')?.dataset.view;
  if (view) navigate[view]();
});
document.querySelector('#search-form').addEventListener('submit', event => {
  event.preventDefault();
  const input = event.currentTarget.elements.symbol;
  if (input.value.trim()) openSymbol(input.value);
});
main.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.hasAttribute('data-reset')) openSymbol(state.symbol);
  if (button.hasAttribute('data-retry')) openSymbol(state.symbol, { keep: true });
  if (button.dataset.symbol) openSymbol(button.dataset.symbol);
  if (button.dataset.report) {
    state.report = button.dataset.report;
    openSymbol(state.symbol, { keep: true });
    main.scrollIntoView();
  }
  if (button.dataset.watch && state.overview?.company.symbol === button.dataset.watch) {
    const symbol = button.dataset.watch;
    if (Object.hasOwn(watch, symbol)) delete watch[symbol];
    else {
      watch[symbol] = {};
      if (!state.asof) updateWatch(state.overview);
    }
    const saved = Object.hasOwn(watch, symbol);
    saveWatch();
    button.setAttribute('aria-pressed', saved);
    button.textContent = saved ? 'حذف از واچ‌لیست' : 'افزودن به واچ‌لیست';
  }
  if (button.dataset.read && Object.hasOwn(watch, button.dataset.read)) {
    const entry = watch[button.dataset.read];
    if (entry.latest) entry.seen = entry.latest.id;
    entry.unread = false;
    delete entry.growthAlert;
    saveWatch();
    showWatch(false);
  }
  if (button.hasAttribute('data-refresh-watch')) showWatch();
});
main.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  const values = Object.fromEntries(new FormData(form));
  if (form.id === 'filter-form') compare({ ...values, cash: values.cash === 'on' });
  if (form.id === 'report-form') {
    Object.assign(state, { scope: values.scope, asof: values.asof.trim(), report: '' });
    openSymbol(state.symbol, { keep: true });
  }
});

setInterval(() => {
  if (document.visibilityState === 'visible' && state.view === 'watch') showWatch();
}, 5 * 60_000);

const catalogReady = api('/api/catalog').then(catalog => {
  state.catalog = catalog;
}).catch(() => {});
api('/api/symbols').then(directory => {
  document.querySelector('#symbols').innerHTML = directory.map(company => '<option value="' + escape(company.symbol) + '">' +
    escape(company.name) + '</option>').join('');
}).catch(() => {});
const comparisonSymbols = new URLSearchParams(location.search).get('symbols');
if (comparisonSymbols) catalogReady.then(() => compare({ ...defaultCompare, symbols: comparisonSymbols }));
else openSymbol(state.symbol);
