export function digits(value = '') {
  return String(value).replace(/[۰-۹٠-٩]/g, ch => String(ch.charCodeAt(0) & 15));
}

export function normalize(value = '') {
  return digits(value).replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[\u200c\u200d\u200e\u200f\u00ad]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function number(value = '') {
  const clean = digits(value).trim().replace(/[,٬\s]/g, '').replace('٫', '.')
    .replace(/^\((.+)\)$/, '-$1').replace('−', '-');
  return /^-?\d+(?:\.\d+)?$/.test(clean) ? Number(clean) : null;
}

const entities = { amp: '&', lt: '<', gt: '>', nbsp: ' ', zwnj: ' ', quot: '"', apos: "'" };
function cellText(html) {
  return normalize(html.replace(/<[^>]*>/g, ' ').replace(/&(#x[a-f\d]+|#\d+|\w+);/gi, (match, code) => {
    if (code[0] !== '#') return entities[code] ?? match;
    const point = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point <= 0x10ffff ? String.fromCodePoint(point) : match;
  }));
}

function tables(html) {
  return Array.from(html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi), table =>
    Array.from(table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi), row => {
      const cells = [];
      for (const [, attributes, body] of row[1].matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)<\/t[dh]>/gi)) {
        const span = Math.min(64, Number(attributes.match(/\bcolspan\s*=\s*["']?(\d+)/i)?.[1] ?? 1));
        cells.push(cellText(body), ...Array(Math.max(0, span - 1)).fill(''));
      }
      return cells;
    }).filter(row => row.length));
}

const datePattern = /\b1\d{3}\/\d{2}\/\d{2}\b/;
const monthlyPeriod = /دوره (?:یک|1)\s*ماهه منتهی/;
export function reportMeta(letter) {
  const title = normalize(letter.Title);
  const period = title.match(datePattern)?.[0] ?? null;
  const duration = title.match(/دوره\s+(\d+)\s+ماه/)?.[1];
  const annotations = Array.from(title.matchAll(/\(([^()]*)\)/g), match => match[1].trim());
  const subsidiary = annotations.some(item => !/^(?:حسابرسی (?:شده|نشده)|اصلاحیه|تجدید ارائه شده)$/.test(item));
  const url = new URL(letter.Url || '/ReportList.aspx', 'https://www.codal.ir');
  if (url.origin !== 'https://www.codal.ir') return null;
  return {
    id: String(letter.TracingNo), title, period, published: normalize(letter.PublishDateTime),
    months: duration ? Number(duration) : /سال مالی/.test(title) ? 12 : null,
    scope: title.includes('تلفیقی') ? 'group' : 'issuer',
    kind: letter.LetterCode === 'ن-۳۰' || /فعالیت ماهانه/.test(title) ? 'monthly' :
      /صورت های مالی|صورتهای مالی/.test(title) && period && !subsidiary ? 'financial' : 'disclosure',
    revised: title.includes('اصلاحیه'), url: url.href,
  };
}

export function monthly(html) {
  const sheets = tables(html);
  for (const rows of sheets) {
    const header = rows.findIndex(row => row.some(cell => /دوره (?:یک|1) ماهه منتهی/.test(cell)));
    if (header < 0 || !rows[header + 1]) continue;
    const start = rows[header].findIndex(cell => /دوره (?:یک|1) ماهه منتهی/.test(cell));
    // The top header sometimes spans the product and unit columns via a rowspan.
    const labels = rows[header + 1];
    let first = start;
    if (!/تعداد تولید|مقدار تولید/.test(labels[first] ?? '') &&
        /تعداد تولید|مقدار تولید/.test(labels[first + 1] ?? '')) first += 1;
    if (!/تعداد تولید|مقدار تولید/.test(labels[first] ?? '') ||
        !/تعداد فروش|مقدار فروش/.test(labels[first + 1] ?? '') ||
        !/نرخ فروش/.test(labels[first + 2] ?? '') ||
        !/مبلغ فروش.*میلیون ریال/.test(labels[first + 3] ?? '')) continue;
    const products = [];
    let market = 'سایر';
    let total = null;
    for (const row of rows.slice(header + 2)) {
      const [name, unit] = row;
      if (/^(فروش داخلی|فروش صادراتی|درآمد ارائه خدمات|برگشت از فروش)\s*:?$/.test(name)) {
        market = name.replace(':', '');
        continue;
      }
      const sales = number(row[first + 3]);
      if (sales === null) continue;
      if (/^(جمع(?: کل(?: فروش)?| فروش(?: داخلی و صادراتی)?| مبلغ فروش)?)$/.test(name)) total = sales;
      if (!name || !unit || /^(جمع|تخفیفات)/.test(name)) continue;
      products.push({ name, unit, market, sales, volume: number(row[first + 1]), rate: number(row[first + 2]) });
    }
    if (products.length) {
      const materials = materialRows(sheets);
      return { sales: total, products, energy: energyRows(sheets), ...(materials && { materials }) };
    }
  }
  return null;
}

function materialRows(sheets) {
  for (const [header, labels, ...rows] of sheets) {
    if (header?.[0] !== 'شرح' || header[1] !== 'واحد') continue;
    const index = header.findIndex(cell => cell.startsWith('خرید ') && monthlyPeriod.test(cell));
    const labelIndex = labels?.[0] === 'مقدار' ? index - 2 : index;
    if (index < 0 || labels?.[labelIndex] !== 'مقدار' || !/مبلغ\s*\(\s*میلیون ریال/.test(labels[labelIndex + 2])) continue;
    const items = rows.flatMap(row => {
      const [name, unit] = row;
      const amount = number(row[index + 2]);
      return name && unit && amount !== null ? [{ name, unit, quantity: number(row[index]), rate: number(row[index + 1]), amount }] : [];
    });
    return { items, total: number(rows.find(row => row[0] === 'جمع کل')?.[index + 2]) };
  }
  return null;
}

function energyRows(sheets) {
  for (const rows of sheets) {
    const header = rows[0] ?? [];
    if (!header.includes('نوع انرژی')) continue;
    const index = header.findIndex(cell => /دوره (?:یک|1) ماهه منتهی/.test(cell));
    if (index < 0 || !/مقدار مصرف/.test(rows[1]?.[index - 4] ?? '') ||
        !/مبلغ.*میلیون ریال/.test(rows[1]?.[index - 2] ?? '')) continue;
    return rows.slice(2).flatMap(row => {
      const [industry, category, name, unit] = row;
      const amount = number(row[index + 2]);
      return name && unit && amount !== null ? [{ name, category, unit, quantity: number(row[index]), rate: number(row[index + 1]), amount }] : [];
    });
  }
  return [];
}

const patterns = {
  sales: /^(?:جمع )?درآمد\s*(?:های)?\s*عملیاتی$/,
  gross: /^سود\s*\(زیان\)\s*ناخالص$/,
  operating: /^سود\s*\(زیان\)\s*عملیاتی$/,
  profit: /^سود\s*\(زیان\)\s*خالص$/,
  ownerProfit: /^سود\s*\(زیان\)\s*خالص\s*(?:قابل انتساب|منتسب|متعلق) به (?:مالکان|سهامداران) (?:شرکت )?اصلی$/,
  finance: /^هزینه\s*(?:های)?\s*مالی$/,
  other: /^سایر درآمدها و هزینه\s*های غیرعملیاتی$/,
  cash: /^موجودی نقد$/,
  debtShort: /^تسهیلات مالی(?: کوتاه\s*مدت)?$/,
  debtLong: /^تسهیلات مالی بلند\s*مدت$/,
  equity: /^(?:جمع )?حقوق (?:مالکانه|صاحبان سهام)$/,
  ownerEquity: /^(?:جمع )?حقوق (?:مالکانه|صاحبان سهام) (?:قابل انتساب به )?(?:مالکان |سهامداران )?(?:شرکت )?اصلی$/,
  assets: /^جمع دارایی\s*ها$/,
  currentAssets: /^جمع دارایی\s*های جاری$/,
  currentLiabilities: /^جمع بدهی\s*های جاری$/,
  receivables: /^دریافتنی\s*های تجاری و سایر دریافتنی\s*ها$/,
  cfo: /^جریان خالص .*نقد حاصل از فعالیت\s*های عملیاتی$/,
  capex: /^پرداخت\s*های نقدی برای (?:خرید|تحصیل) دارایی\s*های ثابت مشهود$/,
  intangible: /^پرداخت\s*های نقدی برای (?:خرید|تحصیل) دارایی\s*های نامشهود$/,
  bankIncome: /^(?:درآمد تسهیلات اعطایی|درآمد(?:های)? سود تسهیلات و سپرده\s*گذاری(?: و اوراق بدهی)?)$/,
  bankExpense: /^هزینه سود سپرده\s*ها$/,
  bankFees: /^درآمد کارمزد$/,
  bankFeeExpense: /^هزینه کارمزد$/,
  bankProvision: /^هزینه مطالبات مشکوک الوصول$/,
  bankDeposits: /^سپرده\s*های مشتریان$/,
  liabilities: /^جمع بدهی\s*ها$/,
  dividends: /^درآمد سود سهام$/,
};
const groups = {
  income: ['sales', 'gross', 'operating', 'profit', 'ownerProfit', 'finance', 'other', 'bankIncome', 'bankExpense', 'bankFees', 'bankFeeExpense', 'bankProvision', 'dividends'],
  balance: ['cash', 'debtShort', 'debtLong', 'equity', 'ownerEquity', 'assets', 'currentAssets', 'currentLiabilities', 'receivables', 'bankDeposits', 'liabilities'],
  cash: ['cfo', 'capex', 'intangible'],
};

export function financial(html, meta) {
  if (!meta.period || !meta.months) return null;
  const values = {};
  const labels = {};
  const industry = {};
  for (const rows of tables(html)) {
    const header = rows[0] ?? [];
    if (rows[1]?.includes('مشکوک الوصول') && header.filter(cell => cell.includes(meta.period)).length === 5) {
      const current = header.flatMap((label, index) => label.includes(meta.period) ? [index] : []);
      const loan = rows.find(row => /^مانده تسهیلات پایان دوره$/.test(row[0]));
      if (loan) {
        const buckets = current.map(index => number(loan[index]));
        if (buckets.every(value => value !== null) && buckets[4] > 0) {
          industry.npl = (buckets[1] + buckets[2] + buckets[3]) / buckets[4];
          industry.loans = buckets[4];
        }
      }
    }
    const dateRow = header[1]?.match(datePattern) ? header :
      header[0] === 'شرح' && rows[1]?.[0]?.match(datePattern) ? ['', ...rows[1]] : null;
    if (dateRow?.[1]?.match(datePattern)?.[0] !== meta.period) continue;
    const adequacy = number(rows.find(row => row[0] === 'نسبت کفایت سرمایه')?.[1]);
    if (adequacy !== null) industry.capitalAdequacy = adequacy / 100;
    const matches = rows.map(row => [Object.keys(patterns).find(key => patterns[key].test(row[0])), row]);
    const keys = new Set(matches.filter(([key, row]) => key && number(row[1]) !== null).map(([key]) => key));
    const group = keys.has('cfo') ? 'cash' : keys.has('cash') || keys.has('currentAssets') ? 'balance' :
      keys.has('profit') && (keys.has('operating') || keys.has('gross') || keys.has('bankIncome') || keys.has('dividends')) ? 'income' : null;
    if (!group || labels[group]) continue;
    const periodColumns = dateRow.map(cell => cell.match(datePattern)?.[0] ?? null);
    labels[group] = periodColumns;
    const priorYear = String(Number(meta.period.slice(0, 4)) - 1);
    const previous = periodColumns.findIndex((date, index) => index > 1 && date?.slice(0, 7) === priorYear + meta.period.slice(4, 7));
    // In interim flow tables the third comparative date is the previous fiscal year-end.
    const annual = group !== 'balance' && meta.months < 12 && previous === 2 &&
      periodColumns[3] && periodColumns[3] > periodColumns[2] && periodColumns[3] < meta.period ? 3 : -1;
    for (const [key, row] of matches) {
      if (!groups[group].includes(key) || key in values) continue;
      const current = number(row[1]);
      if (current === null) continue;
      const prior = previous > 0 ? number(row[previous]) : null;
      const year = annual > 0 ? number(row[annual]) : null;
      values[key] = { current, prior, annual: year,
        ttm: group === 'balance' ? null : meta.months === 12 ? current :
          year !== null && prior !== null ? year + current - prior : null };
    }
  }
  return Object.keys(values).length || Object.keys(industry).length ? { values, labels, industry } : null;
}

export function holdings(html) {
  const portfolio = {};
  for (const rows of tables(html)) {
    const header = rows[0] ?? [];
    const end = header.findIndex(cell => cell === 'انتهای دوره');
    const month = header.findIndex(cell => monthlyPeriod.test(cell));
    if (header[0] === 'شرح' && month > 0) {
      const dividends = rows.find(row => patterns.dividends.test(row[0]));
      if (dividends) {
        portfolio.dividends = number(dividends[month]);
        portfolio.investmentIncome = number(rows.find(row => row[0] === 'جمع')?.[month]);
      }
    }
    const total = rows.find(row => row[0] === 'جمع' && row.length > 5);
    if (header[0] !== 'نام شرکت' || end < 0 || !total || !rows[1]) continue;
    const labels = rows[1].filter(Boolean);
    if (labels.includes('ارزش بازار') && labels.includes('درصد مالکیت')) {
      portfolio.listedCost = number(total[end + 1]);
      portfolio.listedMarket = number(total[end + 2]);
      portfolio.positions = rows.slice(2).flatMap(row => {
        const [name] = row;
        const marketValue = number(row[end + 2]);
        return name && !/^جمع/.test(name) && marketValue > 0 ?
          [{ name, ownership: number(row[end]), marketValue }] : [];
      }).sort((a, b) => b.marketValue - a.marketValue);
    } else if (labels.includes('درصد مالکیت') && labels.includes('بهای تمام شده') && portfolio.unlistedCost == null) {
      portfolio.unlistedCost = number(total[end + 1]);
    }
  }
  return Object.values(portfolio).some(Number.isFinite) ? { portfolio, sales: null, products: [] } : null;
}

function pdfLines(text) {
  return text.normalize('NFKC').replace(/[\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/ھ/g, 'ه').replace(/٬/g, ',').replace(/٫/g, '.').split(/\r?\n/).map(normalize).filter(Boolean);
}

export function listedHoldingsPdf(text, period) {
  const lines = pdfLines(text);
  if (!lines.slice(0, 18).some(line => line.includes(period))) return null;
  const start = lines.indexOf('صورت وضعیت پرتفوی سهام قابل معامله در بازار سرمایه');
  const end = lines.indexOf('صورت وضعیت پرتفوی سهام سایر شرکتها', start + 1);
  if (start < 0 || end < 0) return null;
  const rows = lines.slice(start + 1, end);
  if (!rows.slice(0, 5).some(line => /سرمایه\s*\)?میلیون/.test(line))) return null;
  const total = rows.find(line => / جمع$/.test(line) && /^\d/.test(line));
  if (!total) return null;
  const [surplus, listedMarket, listedCost] = total.split(/\s+/, 3).map(number);
  if (!(listedMarket > 0) || listedCost === null || surplus === null ||
      listedCost < 0 || Math.abs(listedMarket - listedCost - surplus) > 1) return null;
  const positions = rows.flatMap(line => {
    const row = line.match(/^([^\p{Script=Arabic}]+)([\p{Script=Arabic}].*)$/u);
    if (!row || row[2].startsWith('جمع')) return [];
    const values = (row[1].match(/(?:\)\(|\()?-?\d[\d,.٬٫]*\)?/g) ?? []).map(token =>
      number(token.replace(/^\)\((.+)$/, '($1)')));
    const marketValue = values[3];
    const ownership = values[5];
    return values.length === 14 && marketValue > 0 && ownership >= 0 && ownership <= 100 ?
      [{ name: row[2], ownership, marketValue }] : [];
  }).sort((a, b) => b.marketValue - a.marketValue);
  const sum = positions.reduce((acc, item) => acc + item.marketValue, 0);
  return { listedMarket, listedCost, positions: Math.abs(sum - listedMarket) <= positions.length ? positions : [] };
}

export function bankMonthly(text, period) {
  const lines = pdfLines(text);
  if (!lines.some(line => line.includes('گزارش فعالیت ماهانه') && line.includes(period))) return null;
  const earnings = lines.indexOf('درآمدهای عملیاتی محقق شده');
  const loans = lines.indexOf('وضعیت تسهیلات اعطایی', earnings + 1);
  const charges = lines.indexOf('هزینه های مرتبط با عملیات');
  const deposits = lines.indexOf('وضعیت سپرده ها', charges + 1);
  if (earnings < 0 || loans < 0 || charges < 0 || deposits < 0) return null;
  function section(start, end) {
    const rows = new Map();
    const range = lines.slice(start + 1, end);
    for (const [index, line] of range.entries()) {
      const row = line.match(/^((?:\(?-?[\d,٬]+\)?\s+){5})([^\d].+)$/);
      if (!row) continue;
      const [total, month, adjusted, correction, old] = row[1].trim().split(/\s+/).map(number);
      if ([total, month, adjusted, correction, old].some(value => value === null) ||
          total !== adjusted + month || adjusted !== old + correction) continue;
      const parts = [row[2]];
      for (const next of range.slice(index + 1, index + 3)) {
        if (!/^[\p{Script=Arabic} ]{1,24}$/u.test(next)) break;
        parts.push(next);
      }
      const label = parts.join(' ');
      rows.set(label.replace(/درامد/g, 'درآمد'), month);
    }
    return rows;
  }
  const income = section(earnings, loans);
  const expenses = section(charges, deposits);
  const find = (rows, pattern) => [...rows].find(([label]) => pattern.test(label))?.[1] ?? null;
  const banking = {
    loanIncome: find(income, /^درآمد تسهیلات اعطایی$/),
    depositExpense: find(expenses, /^هزینه سود سپرده ها$/),
    feeIncome: find(income, /^درآمد کارمزد$/),
    feeExpense: find(expenses, /^هزینه کارمزد$/),
    depositIncome: find(income, /^درآمد سپرده گذاری$/),
    bondIncome: find(income, /^درآمد اوراق بدهی$/),
  };
  return banking.loanIncome !== null && banking.depositExpense !== null ?
    { banking, sales: null, products: [] } : null;
}

export function growth(current, prior) {
  return Number.isFinite(current) && Number.isFinite(prior) && prior > 0 ? (current / prior - 1) * 100 : null;
}
