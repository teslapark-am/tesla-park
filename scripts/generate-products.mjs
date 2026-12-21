import fs from 'node:fs/promises';

const BASE = 'https://teslapark-am.github.io/tesla-park/';
const source = await fs.readFile('index.html', 'utf8');

const URL = source.match(/const SUPABASE_URL\s*=\s*["']([^"']+)["']/)?.[1];
const KEY = source.match(/const SUPABASE_KEY\s*=\s*["']([^"']+)["']/)?.[1];

if (!URL || !KEY?.startsWith('sb_publishable_')) {
  throw new Error('Public Supabase configuration not found');
}

const products = [];
for (let offset = 0; ; offset += 500) {
  const response = await fetch(
    `${URL}/rest/v1/products?select=*&order=id.asc&limit=500&offset=${offset}`,
    { headers: { apikey: KEY } }
  );
  if (!response.ok) throw new Error(await response.text());
  const rows = await response.json();
  products.push(...rows);
  if (rows.length < 500) break;
}

if (!products.length) throw new Error('Empty catalog');

const esc = v => String(v ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]
);

const urls = [BASE];

await fs.mkdir('products', { recursive: true });

for (const p of products) {
  const id = String(p.id);
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('Invalid ID');

  const name = p.name_hy || p.name || p.title || 'Tesla պահեստամաս';
  const code = p.part_number || p.code || '';
  const model = p.model || '';
  const desc = p.description || '';
  const stock = p.availability || '';
  const normal = Number(p.price_amd ?? p.price);
  const discount = Number(p.discount_price);
  const price = discount > 0 && discount < normal ? discount : normal;
  const validPrice = Number.isFinite(price) && price > 0;

  let images = p.image_urls || [];
  if (typeof images === 'string') {
    try { images = JSON.parse(images); }
    catch { images = []; }
  }

  images = [...new Set([
    p.image_url,
    ...(Array.isArray(images) ? images : [])
  ].filter(x => typeof x === 'string' && /^https:\/\//i.test(x)))].slice(0,10);

  const url = `${BASE}products/${id}.html`;
  const title = `${name} ${code} | TESLA PARK`;

  const schema = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name,
    url,
    image: images,
    description: desc || `${name} ${model} ${code}`,
  sku: String(id),
...(code ? { mpn: String(code) } : {})
  };

  if (validPrice) {
    schema.offers = {
      '@type': 'Offer',
      url,
      price,
      priceCurrency: 'AMD',
      seller: {
        '@type': 'Organization',
        name: 'TESLA PARK'
      }
    };

    if (/^(առկա է|в наличии|in stock)$/i.test(stock.trim())) {
      schema.offers.availability = 'https://schema.org/InStock';
    } else if (/^(առկա չէ|нет в наличии|out of stock)$/i.test(stock.trim())) {
      schema.offers.availability = 'https://schema.org/OutOfStock';
    }
  }

  const html = `<!DOCTYPE html>
<html lang="hy">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(`${name} ${model} ${code} ${desc}`.slice(0,160))}">
<link rel="canonical" href="${url}">
<script type="application/ld+json">${JSON.stringify(schema).replace(/</g,'\\u003c')}</script>
<style>
*{box-sizing:border-box}
body{margin:0;font-family:Arial,sans-serif;background:#f5f5f5;color:#171717}
header{background:white;padding:20px;text-align:center;font-size:25px;font-weight:bold}
header a{color:#c90019;text-decoration:none}
main{max-width:760px;margin:20px auto;padding:20px;background:white;border-radius:12px}
h1{font-size:24px}
img{width:100%;max-height:450px;object-fit:contain;border-radius:10px}
.gallery{display:flex;overflow-x:auto;scroll-snap-type:x mandatory}
.gallery img{flex:0 0 100%;scroll-snap-align:start}
.price{font-size:26px;color:#c90019;font-weight:bold}
.stock{font-weight:bold}
.buttons{display:flex;gap:10px;flex-wrap:wrap}
.buttons a{padding:14px;background:#171717;color:white;border-radius:8px;text-decoration:none}
.buttons a:last-child{background:#168a4b}
p{line-height:1.6;white-space:pre-line}
footer{text-align:center;padding:25px}
</style>
</head>
<body>
<header><a href="${BASE}">TESLA PARK</a></header>
<main>
<a href="${BASE}">← Վերադառնալ տեսականի</a>
<h1>${esc(name)}</h1>
<div class="gallery">
${images.map(x => `<img src="${esc(x)}" alt="${esc(name)}">`).join('')}
</div>
<p>${esc(model)}</p>
<p>OEM: ${esc(code)}</p>
<p class="price">${validPrice ? price.toLocaleString('en-US') + ' ֏' : 'Գինը՝ հարցմամբ'}</p>
<p class="stock">${esc(stock)}</p>
<p>${esc(desc)}</p>
<div class="buttons">
<a href="tel:+37499030328">Զանգահարել</a>
<a href="https://wa.me/37499030328?text=${encodeURIComponent(name+' '+code+' '+url)}">WhatsApp</a>
</div>
</main>
<footer>TESLA PARK — Հայաստան</footer>
</body>
</html>`;

  await fs.writeFile(`products/${id}.html`, html);
  urls.push(url);
}

const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  urls.map(url => `  <url><loc>${esc(url)}</loc></url>`).join('\n') +
  '\n</urlset>';

await fs.writeFile('sitemap.xml', sitemap);
await fs.writeFile('sitemap.txt', urls.join('\n') + '\n');
console.log(`Generated ${products.length} product pages`);
