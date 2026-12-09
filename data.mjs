import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { bankMonthly, financial, growth, holdings, listedHoldingsPdf, monthly, normalize, reportMeta } from './finance.mjs';
import { channelIndex, indexedReport, newsIndex, reportIndexId, reportSerial, secondaryIndex } from './disclosure-index.mjs';
import { listedQuote } from './market-fallback.mjs';
import savedIndex from './report-index.json' with { type: 'json' };

const cacheDir = new URL('./.data/cache/', import.meta.url);
const network = new Map();
const parsed = new Map();
const marketHost = 'https://cdn.tsetmc.com/api';
const codalHost = 'https://search.codal.ir/api/search/v2/q';
const marketWatchRoute = '/ClosingPrice/GetMarketWatch?market=0&industrialGroup=&paperTypes%5B0%5D=1&showTraded=false&withBestLimits=false';
const minute = 60_000;
const jalali = new Intl.DateTimeFormat('en-u-ca-persian', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Tehran',
});
function jalaliDate(instant) {
  const parts = Object.fromEntries(jalali.formatToParts(instant).map(part => [part.type, part.value]));
  return [parts.year, parts.month, parts.day].join('/');
}
let fetching = 0;
let codalRetryAt = 0;
const waiters = [];

async function requestSource(url, format) {
  if (fetching >= 5) await new Promise(resolve => waiters.push(resolve));
  else fetching += 1;
  try {
    const isCodalSearch = url.startsWith(codalHost + '?');
    if (isCodalSearch && Date.now() < codalRetryAt) throw new Error('Codal search is rate limited');
    const timeout = url.startsWith(marketHost + '/') ? 4_000 : 11_000;
    const response = await fetch(url, { signal: AbortSignal.timeout(timeout), redirect: 'error' });
    if (isCodalSearch && response.status === 429) {
      const retryAfter = response.headers.get('Retry-After');
      const delay = /^\d+$/.test(retryAfter ?? '') ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
      codalRetryAt = Date.now() + Math.max(minute, Number.isFinite(delay) ? delay : 0);
    }
    if (!response.ok) throw new Error('HTTP ' + response.status);
    if (format !== 'pdf') return await response.text();
    const body = Buffer.from(await response.arrayBuffer());
    if (body.length > 12_000_000 || body.subarray(0, 5).toString() !== '%PDF-') throw new Error('Invalid PDF response');
    return await new Promise((resolve, reject) => {
      const child = execFile('pdftotext', ['-layout', '-enc', 'UTF-8', '-', '-'],
        { timeout: 4_000, maxBuffer: 2_000_000, windowsHide: true },
        (error, stdout) => error ? reject(error) : resolve(stdout));
      child.stdin.on('error', () => {});
      child.stdin.end(body);
    });
  } finally {
    const next = waiters.shift();
    if (next) next();
    else fetching -= 1;
  }
}

export const catalog = [
  ['فولاد', 'فولاد مبارکه اصفهان', 'فولاد'],
  ['فخوز', 'فولاد خوزستان', 'فولاد'],
  ['کاوه', 'فولاد کاوه جنوب کیش', 'فولاد'],
  ['فجهان', 'جهان فولاد سیرجان', 'فولاد'],
  ['فخاس', 'مجتمع فولاد خراسان', 'فولاد'],
  ['کگل', 'معدنی و صنعتی گل‌گهر', 'معدن'],
  ['کچاد', 'معدنی و صنعتی چادرملو', 'معدن'],
  ['فملی', 'ملی صنایع مس ایران', 'فلزات غیرآهنی'],
  ['نوری', 'پتروشیمی نوری', 'پتروشیمی'],
  ['شپدیس', 'پتروشیمی پردیس', 'پتروشیمی'],
  ['بوعلی', 'پتروشیمی بوعلی سینا', 'پتروشیمی'],
  ['وبملت', 'بانک ملت', 'بانک'],
  ['وتجارت', 'بانک تجارت', 'بانک'],
  ['وبصادر', 'بانک صادرات ایران', 'بانک'],
  ['شستا', 'سرمایه‌گذاری تأمین اجتماعی', 'هلدینگ'],
  ['وغدیر', 'سرمایه‌گذاری غدیر', 'هلدینگ'],
  ['وامید', 'گروه مدیریت سرمایه‌گذاری امید', 'هلدینگ'],
].map(([symbol, name, industry]) => ({ symbol, name, industry }));

async function load(url, format, ttl) {
  const cached = network.get(url);
  if (cached?.expires > Date.now()) return cached.promise;
  const promise = fromSource(url, format, ttl);
  if (network.size >= 400) network.delete(network.keys().next().value);
  network.set(url, { expires: Date.now() + ttl, promise });
  try {
    const result = await promise;
    if (result.stale) network.delete(url);
    return result;
  } catch (error) {
    network.delete(url);
    throw error;
  }
}

async function fromSource(url, format, ttl) {
  const hash = createHash('sha256').update(url).digest('hex');
  const path = new URL(hash + '.json', cacheDir);
  const previous = await readFile(path, 'utf8').then(JSON.parse).catch(() => null);
  if (previous && Date.now() - previous.fetched < ttl) return { ...previous, stale: false };
  try {
    const body = await requestSource(url, format);
    if (body.length > 12_000_000) throw new Error('Response exceeds size limit');
    const result = { fetched: Date.now(), value: format === 'json' ? JSON.parse(body) : body };
    try {
      await mkdir(cacheDir, { recursive: true });
      const temp = new URL(hash + '.' + crypto.randomUUID() + '.tmp', cacheDir);
      await writeFile(temp, JSON.stringify(result));
      await rename(temp, path);
    } catch (error) {
      console.warn('Cache write:', error.code);
    }
    return { ...result, stale: false };
  } catch (error) {
    if (previous) return { ...previous, stale: true };
    throw error;
  }
}

function codal(symbol, filters) {
  return load(codalHost + '?' + new URLSearchParams({ Symbol: symbol, PageNumber: '1', ...filters }), 'json', 15 * minute);
}

function exchange(route) {
  return load(marketHost + route, 'json', 5 * minute);
}

function directoryUrl(symbol) {
  return 'https://arznama.com/symbol/' + encodeURIComponent(symbol) + '/';
}

export async function symbolDirectory() {
  const result = await exchange(marketWatchRoute).catch(() => null);
  const listed = (result?.value?.marketwatch ?? []).filter(row =>
    [300, 303].includes(row.yVal) && [1, 2].includes(row.flow) && /^(?:IRO1|IRO3).+1$/.test(row.insID ?? ''));
  const index = new Map(catalog.map(company => [company.symbol, { symbol: company.symbol, name: company.name }]));
  for (const row of listed) {
    const symbol = normalize(row.lva);
    if (symbol && !index.has(symbol)) index.set(symbol, { symbol, name: normalize(row.lvc) });
  }
  return [...index.values()].sort((one, two) => one.symbol.localeCompare(two.symbol, 'fa'));
}

async function instrument(symbol) {
  const result = await exchange('/Instrument/GetInstrumentSearch/' + encodeURIComponent(symbol));
  return result.value.instrumentSearch?.find(row => normalize(row.lVal18AFC) === symbol && /^N[12]$/.test(row.cgrValCot)) ??
    result.value.instrumentSearch?.find(row => normalize(row.lVal18AFC) === symbol && row.flow < 3);
}

async function exchangeQuote(symbol) {
  const item = await instrument(symbol);
  if (!item || !/^\d+$/.test(item.insCode)) return null;
  const [detail, price] = await Promise.all([
    exchange('/Instrument/GetInstrumentInfo/' + item.insCode),
    exchange('/ClosingPrice/GetClosingPriceInfo/' + item.insCode),
  ]);
  const info = detail.value.instrumentInfo;
  const closing = price.value.closingPriceInfo;
  const day = closing?.qTotTran5J > 0 ? closing.dEven : closing?.finalLastDate;
  return {
    price: closing?.pClosing > 0 ? closing.pClosing : null,
    shares: info?.zTitad > 0 ? info.zTitad : null,
    date: day ? String(day).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') : null,
    industry: normalize(info?.sector?.lSecVal), name: normalize(item.lVal30),
    stale: price.stale || detail.stale, source: 'TSETMC', url: 'https://www.tsetmc.com/instInfo/' + item.insCode,
  };
}

async function market(symbol) {
  const official = await exchangeQuote(symbol).catch(() => null);
  if (official?.price && official.shares && !official.stale) return official;
  const url = directoryUrl(symbol);
  const fallback = await load(url, 'text', 5 * minute)
    .then(page => listedQuote(page.value, symbol, url, page.stale)).catch(() => null);
  const officialDate = official?.date ? new Date(official.date) : null;
  if (!fallback || (official?.price && Number.isFinite(officialDate?.getTime()) &&
      jalaliDate(officialDate) >= fallback.persianDate)) return official ?? fallback;
  return fallback;
}

async function archive(symbol, asof, detail) {
  const first = await Promise.allSettled([
    codal(symbol, { LetterType: '6', ToDate: asof }),
    codal(symbol, { LetterType: '58', ToDate: asof }),
    codal(symbol, { ToDate: asof }),
  ]);
  const pages = first.flatMap(item => item.status === 'fulfilled' ? [item.value] : []);
  if (asof && pages.length < 3) {
    const fallback = await Promise.allSettled([
      codal(symbol, { LetterType: '6', ToDate: '' }),
      codal(symbol, { LetterType: '58', ToDate: '' }),
      codal(symbol, { ToDate: '' }),
    ]);
    pages.push(...fallback.flatMap(item => item.status === 'fulfilled' ? [item.value] : []));
  }
  const stale = pages.some(page => page.stale);
  const letters = new Map();
  let issuerName = '';
  function collect(page) {
    for (const letter of page.value.Letters ?? []) {
      if (normalize(letter.Symbol) !== symbol) continue;
      issuerName ||= normalize(letter.CompanyName);
      const meta = reportMeta(letter);
      if (!meta || !meta.published || (asof && meta.published.slice(0, 10) > asof)) continue;
      letters.set(meta.id, { ...meta, serial: reportSerial(meta.url), excel: letter.ExcelUrl });
    }
  }
  pages.forEach(collect);
  const year = asof ? Number(asof.slice(0, 4)) : Number(new Intl.DateTimeFormat('en-u-ca-persian', { year: 'numeric', timeZone: 'Asia/Tehran' }).formatToParts(new Date()).find(part => part.type === 'year')?.value);
  const continuation = await Promise.allSettled([2, 3].map(page => codal(symbol, {
    LetterType: '6', ToDate: asof, PageNumber: String(page),
  })).concat(detail ? [1, 2, 3].map(offset => codal(symbol, {
    LetterType: '6', FromDate: (year - offset) + '/01/01', ToDate: (year - offset + 1) + '/01/01',
  })) : []));
  continuation.forEach(item => { if (item.status === 'fulfilled') collect(item.value); });
  if (asof && ![...letters.values()].some(report => report.kind === 'financial')) {
    const fallback = await Promise.allSettled([2, 3].map(page =>
      codal(symbol, { LetterType: '6', ToDate: '', PageNumber: String(page) })));
    fallback.forEach(item => { if (item.status === 'fulfilled') collect(item.value); });
  }
  let indexed = false;
  let channel = false;
  let news = false;
  let saved = false;
  const primary = [...letters.values()];
  if (['financial', 'monthly'].some(kind => !primary.some(report => report.kind === kind && report.excel))) {
    const known = new Set(primary.map(report => report.serial));
    const archivedReports = Object.hasOwn(savedIndex, symbol) ? savedIndex[symbol].map(indexedReport).filter(Boolean) : [];
    for (const report of archivedReports) {
      if (known.has(report.serial) || (asof && report.published > asof)) continue;
      letters.set(report.id, report);
      known.add(report.serial);
      saved = true;
    }
    const hasKind = kind => [...letters.values()].some(report => report.kind === kind && report.excel);
    if (['financial', 'monthly'].some(kind => !hasKind(kind))) {
      const directory = await load(directoryUrl(symbol), 'text', 5 * minute)
        .catch(() => null);
      for (const report of directory ? secondaryIndex(directory.value, directory.fetched) : []) {
        if (known.has(report.serial) || (asof && report.published > asof)) continue;
        letters.set(report.id, report);
        known.add(report.serial);
        indexed = true;
      }
    }
    if (!hasKind('financial')) {
      const url = 'https://t.me/s/Codal360_ir?' + new URLSearchParams({ q: '#' + symbol });
      const newsUrl = 'https://www.shakhesban.com/markets/stock/' + encodeURIComponent(symbol) + '/news';
      const [page, newsPage] = await Promise.all([url, newsUrl].map(address => load(address, 'text', 15 * minute).catch(() => null)));
      for (const report of page ? channelIndex(page.value, symbol) : []) {
        if (known.has(report.serial) || (asof && report.published.slice(0, 10) > asof)) continue;
        letters.set(report.id, report);
        known.add(report.serial);
        channel = true;
      }
      for (const report of newsPage ? newsIndex(newsPage.value) : []) {
        if (known.has(report.serial) || (asof && report.published > asof)) continue;
        letters.set(report.id, report);
        known.add(report.serial);
        news = true;
      }
    }
  }
  if (!pages.length && !letters.size) throw new Error('Codal is unavailable');
  return {
    stale: stale || continuation.some(item => item.status === 'fulfilled' && item.value.stale),
    incomplete: first.some(item => item.status === 'rejected') || continuation.some(item => item.status === 'rejected'),
    indexed, saved, channel, news, issuerName,
    reports: [...letters.values()].sort((a, b) => b.published.slice(0, 10).localeCompare(a.published.slice(0, 10)) ||
      Number(Boolean(a.indexed)) - Number(Boolean(b.indexed)) || b.published.localeCompare(a.published) ||
      (a.indexed || b.indexed ? 0 : Number(b.id) - Number(a.id))),
  };
}

const publicReport = ({ excel, ...report }) => report;

async function parse(report, banking, latestMonth) {
  const url = report.excel && URL.parse(report.excel);
  const document = url?.origin === 'https://excel.codal.ir' && url.pathname.startsWith('/service/Excel/GetAll/') ?
    await load(url.href, 'text', 24 * 60 * minute).catch(() => null) : null;
  const key = report.id + '/' + document?.fetched + '/' + (report.kind === 'monthly' && report.period === latestMonth);
  if (!parsed.has(key)) {
    if (parsed.size >= 300) parsed.delete(parsed.keys().next().value);
    let data = document && (report.kind === 'monthly' ? monthly(document.value) ?? holdings(document.value) : financial(document.value, report));
    const missingBankTable = !data && banking && report.kind === 'monthly';
    const emptyPortfolio = data?.portfolio?.listedMarket === 0 && report.period === latestMonth;
    if (report.serial && (missingBankTable || emptyPortfolio)) {
      const pdfSource = 'https://www.codal.ir/DownloadFile.aspx?' +
        new URLSearchParams({ hs: report.serial, ft: '1005', let: missingBankTable ? '58' : '8' });
      const pdf = await load(pdfSource, 'pdf', 24 * 60 * minute).catch(() => null);
      if (pdf && missingBankTable) {
        const result = bankMonthly(pdf.value, report.period);
        if (result) data = { ...result, pdfSource };
      }
      if (pdf && emptyPortfolio) {
        const result = listedHoldingsPdf(pdf.value, report.period);
        if (result) data = { ...data, portfolio: { ...data.portfolio, ...result }, pdfSource };
      }
    }
    if (data) {
      const result = { ...publicReport(report), ...data };
      if (!emptyPortfolio || result.pdfSource) parsed.set(key, result);
      return result;
    }
  }
  return parsed.get(key) ?? null;
}

function periods(reports) {
  return [...new Map(reports.toReversed().map(report => [report.period, report])).values()]
    .sort((a, b) => b.period.localeCompare(a.period));
}

const divide = (left, right) => left != null && right > 0 ? left / right : null;
const combine = (items, calculate) => items.every(value => value != null) ? calculate(...items) : null;
const previousMonthYear = period => String(Number(period.slice(0, 4)) - 1) + period.slice(4, 7);
function sectorFor(quote, name, recent, statement) {
  if (statement?.values.bankIncome || statement?.industry.loans || /^بانک(?: |$)/.test(name)) return 'بانک';
  if (recent?.portfolio || /هلدینگ|چند\s*رشته|سرمایه گذاری/.test(name)) return 'هلدینگ';
  if (/پالایش نفت/.test(name) || recent?.materials?.items.some(item => /نفت خام/.test(item.name))) return 'پالایشگاه';
  const industry = quote?.industry || 'سایر';
  if (industry.includes('بانک')) return 'بانک';
  if (/چند\s*رشته|سرمایه گذاری/.test(industry)) return 'هلدینگ';
  return industry;
}

export async function overview(symbol, { asof = '', scope = 'issuer', selected = '', detail = false, onProgress } = {}) {
  const [source, quoteResult] = await Promise.allSettled([
    archive(symbol, asof, detail).finally(() => onProgress?.({ step: 'archiveChecked' })),
    asof ? null : market(symbol).finally(() => onProgress?.({ step: 'marketChecked' })),
  ]);
  const quote = quoteResult.status === 'fulfilled' ? quoteResult.value : null;
  if (source.status === 'rejected' && !quote) throw new Error('Sources unavailable');
  const reports = source.status === 'fulfilled' ? source.value.reports : [];
  onProgress?.({
    step: 'sources', reports: reports.length, archiveAvailable: source.status === 'fulfilled',
    saved: Boolean(source.value?.saved), indexed: Boolean(source.value?.indexed),
    marketAvailable: Boolean(quote?.price && quote?.shares),
  });
  const bankFormat = catalog.find(item => item.symbol === symbol)?.industry === 'بانک' ||
    sectorFor(quote, source.value?.issuerName || quote?.name || symbol) === 'بانک';
  const eligible = reports.filter(row => row.period && (row.excel || (bankFormat && row.kind === 'monthly' && row.serial)));
  const allFinancial = eligible.filter(row => row.kind === 'financial');
  const requested = allFinancial.find(row => row.id === selected ||
    (selected?.startsWith('i') && row.serial && reportIndexId(row.serial) === selected));
  const options = allFinancial.filter(row => row.scope === (requested?.scope ?? scope));
  const actualScope = options.length ? options[0].scope : allFinancial[0]?.scope ?? scope;
  const incomeReports = periods(allFinancial.filter(row => row.scope === actualScope));
  const monthlyReports = periods(eligible.filter(row => row.kind === 'monthly'));
  const chosen = requested ?? incomeReports[0];
  const latestMonth = monthlyReports[0]?.period;
  const priorMonth = latestMonth && monthlyReports.find(row => row.period.startsWith(previousMonthYear(latestMonth)));
  const precedingMonths = monthlyReports.slice(0, detail ? (bankFormat ? 6 : 14) : 2);
  const requestedReports = new Map([
    ...(chosen ? [chosen] : []),
    ...(!selected ? incomeReports.slice(0, 3) : []),
    ...incomeReports.filter(row => row.months === 12 && (!chosen || row.period <= chosen.period)).slice(0, 2),
    ...(detail ? [...incomeReports.filter(row => row.months === 12).slice(0, 4), ...incomeReports.slice(0, 9)] : []),
    ...precedingMonths,
    ...(priorMonth ? [priorMonth] : []),
  ].map(row => [row.id, row]));
  const parsedReports = new Map();
  const queue = [...requestedReports.values()];
  const total = queue.length;
  let unreadable = 0;
  onProgress?.({ step: 'reports', total, checked: 0, unreadable });
  await Promise.all(Array.from({ length: Math.min(5, queue.length) }, async () => {
    while (queue.length) {
      const row = queue.shift();
      const result = await parse(row, bankFormat, latestMonth).catch(() => null);
      if (result) parsedReports.set(row.id, result);
      else unreadable += 1;
      onProgress?.({ step: 'reports', total, checked: parsedReports.size + unreadable, unreadable });
    }
  }));
  let statement = (selected ? parsedReports.get(chosen?.id) :
    incomeReports.map(row => parsedReports.get(row.id)).find(Boolean)) ?? null;
  const precedingAnnual = statement?.months < 12 ? incomeReports.find(row => row.months === 12 &&
    row.period < statement.period && row.period > previousMonthYear(statement.period) + '/31') : null;
  const annualStatement = parsedReports.get(precedingAnnual?.id);
  if (statement && annualStatement) {
    const supplemented = Object.fromEntries(['sales', 'operating', 'profit', 'ownerProfit'].flatMap(key => {
      const reported = statement.values[key];
      const lastYear = annualStatement.values[key]?.current;
      return reported?.ttm === null && reported.prior !== null && lastYear != null ?
        [[key, { ...reported, annual: lastYear, ttm: lastYear + reported.current - reported.prior }]] : [];
    }));
    if (Object.keys(supplemented).length) statement = {
      ...statement, values: { ...statement.values, ...supplemented }, annualSource: publicReport(precedingAnnual),
    };
  }
  const recent = precedingMonths.map(row => parsedReports.get(row.id)).find(Boolean) ?? null;
  const portfolioReport = precedingMonths.map(row => parsedReports.get(row.id))
    .find(report => report?.portfolio?.listedMarket > 0) ?? null;
  const comparable = recent?.period === latestMonth ? parsedReports.get(priorMonth?.id) ?? null : null;
  const name = source.value?.issuerName || quote?.name || symbol;
  const company = catalog.find(item => item.symbol === symbol) ?? {
    symbol, name, industry: sectorFor(quote, name, recent, statement),
  };
  const value = (key, measure = 'current') => statement?.values[key]?.[measure] ?? null;
  const bank = company.industry === 'بانک';
  const equity = actualScope === 'group' ? value('ownerEquity') : value('equity');
  const earnings = actualScope === 'group' ? value('ownerProfit', 'ttm') : value('profit', 'ttm');
  const cap = quote?.marketCap ?? combine([quote?.price, quote?.shares], (price, shares) => price * shares / 1e6);
  const metrics = {
    salesGrowth: growth(value('sales'), value('sales', 'prior')),
    profitGrowth: growth(value('profit'), value('profit', 'prior')),
    margin: divide(value('gross'), value('sales')),
    priorMargin: divide(value('gross', 'prior'), value('sales', 'prior')),
    operatingMargin: divide(value('operating'), value('sales')),
    cashConversion: bank ? null : divide(value('cfo'), value('profit')),
    fcf: bank ? null : combine([value('cfo'), value('capex')], (cash, capex) => cash + capex + (value('intangible') ?? 0)),
    netDebt: bank ? null : combine([value('debtShort'), value('debtLong'), value('cash')], (short, long, cash) => short + long - cash),
    coverage: bank ? null : divide(value('operating'), Math.abs(value('finance') ?? 0)),
    workingCapital: bank ? null : combine([value('currentAssets'), value('currentLiabilities')], (assets, liabilities) => assets - liabilities),
    cashGrowth: bank ? null : growth(value('cfo'), value('cfo', 'prior')),
    marketCap: cap,
    pe: divide(cap, earnings),
    pb: divide(cap, equity),
    earnings, equity,
    roeEnding: divide(earnings, equity),
    bankInterest: bank ? combine([value('sales'), value('bankExpense')], (income, expense) => income - Math.abs(expense)) : null,
    bankPriorInterest: bank ? combine([value('sales', 'prior'), value('bankExpense', 'prior')], (income, expense) => income - Math.abs(expense)) : null,
    netFees: bank ? combine([value('bankFees'), value('bankFeeExpense')], (income, expense) => income - Math.abs(expense)) : null,
    portfolioShare: divide(portfolioReport?.portfolio.positions?.[0]?.marketValue, portfolioReport?.portfolio.listedMarket),
    monthlyGrowth: growth(recent?.sales, comparable?.sales),
  };
  return {
    company, quote, metrics, scope: actualScope, statement, recent, comparable, portfolioReport,
    reports: detail ? reports.map(publicReport) : [],
    financialHistory: detail ? incomeReports.map(row => parsedReports.get(row.id)).filter(Boolean) : [],
    monthlyHistory: detail ? precedingMonths.map(row => parsedReports.get(row.id)).filter(Boolean) : [],
    newest: reports[0] ? publicReport(reports[0]) : null,
    coverage: {
      source: source.status === 'fulfilled', market: Boolean(quote?.price && quote?.shares), stale: Boolean(source.value?.stale || quote?.stale),
      incomplete: Boolean(source.value?.incomplete), indexed: Boolean(source.value?.indexed),
      saved: Boolean(source.value?.saved), channel: Boolean(source.value?.channel), news: Boolean(source.value?.news), unreadable,
      latestStatement: chosen?.period ?? null, latestMonth: latestMonth ?? null,
    },
  };
}
