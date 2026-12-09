import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { catalog, overview, symbolDirectory } from './data.mjs';
import { normalize } from './finance.mjs';

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
]);
function json(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (request.method !== 'GET') return json(response, 405, { error: 'روش ریکوئست پشتیبانی نمی‌شود.' });
  const asset = assets.get(url.pathname);
  if (asset) {
    try {
      const body = await readFile(new URL('./public/' + asset[0], import.meta.url));
      response.writeHead(200, { 'Content-Type': asset[1] + '; charset=utf-8' });
      return response.end(body);
    } catch {
      return json(response, 500, { error: 'فایل رابط در دسترس نیست.' });
    }
  }
  if (url.pathname === '/api/catalog') return json(response, 200, catalog);
  if (url.pathname === '/api/symbols') return json(response, 200, await symbolDirectory());
  if (url.pathname !== '/api/overview') return json(response, 404, { error: 'مسیر پیدا نشد.' });
  const symbol = normalize(url.searchParams.get('symbol') ?? '');
  const asof = normalize(url.searchParams.get('asof') ?? '');
  const scope = url.searchParams.get('scope') === 'group' ? 'group' : 'issuer';
  const selected = url.searchParams.get('report') ?? '';
  if (!/^[\p{Script=Arabic}\p{L}\d ]{1,32}$/u.test(symbol) ||
      (asof && !/^1[34]\d{2}\/(?:0[1-9]|1[0-2])\/(?:0[1-9]|[12]\d|3[01])$/.test(asof)) ||
      (selected && !/^(?:\d{1,14}|i[a-f0-9]{20})$/.test(selected))) {
    return json(response, 400, { error: 'نماد، تاریخ شمسی یا شناسهٔ گزارش معتبر نیست.' });
  }
  try {
    return json(response, 200, await overview(symbol, { asof, scope, selected, detail: url.searchParams.get('detail') === '1' }));
  } catch (error) {
    console.warn('Overview:', symbol, error.message);
    return json(response, 502, { error: 'دیتای نماد در دسترس نیست. املای نماد و اتصال به منابع را بررسی کن.' });
  }
});

server.listen(Number(process.env.PORT ?? 4173), '127.0.0.1', () => {
  console.log('Namadnegar • http://127.0.0.1:' + server.address().port);
});
