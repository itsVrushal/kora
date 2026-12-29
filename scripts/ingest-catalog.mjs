#!/usr/bin/env node
/**
 * Real Indian Women's Clothing Catalog Ingestor (Shopify public /products.json)
 *
 * Fetches real, public product listings from independent/contemporary Indian
 * women's clothing brands, filters strictly to apparel, strips HTML,
 * deduplicates, and writes a normalized INR catalog to src/data/catalog.json.
 *
 * Never bypasses anti-bot walls, CAPTCHAs, or restricted endpoints.
 * Stores that return non-200 or invalid JSON are gracefully skipped.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_FILE = path.resolve(__dirname, '../src/data/catalog.json');

const SOURCES = [
  { brand: 'The Summer House', domain: 'thesummerhouse.in', maxItems: 22 },
  { brand: 'Doodlage', domain: 'doodlage.in', maxItems: 20 },
  { brand: 'Nicobar', domain: 'www.nicobar.com', maxItems: 22 },
  { brand: 'Femella', domain: 'femella.in', maxItems: 22 },
  { brand: 'Off Duty India', domain: 'offduty.in', maxItems: 20 },
  { brand: 'Shaye', domain: 'shaye.co.in', maxItems: 22 },
  { brand: 'Freakins', domain: 'freakins.com', maxItems: 20 },
  { brand: 'Bunaai', domain: 'www.bunaai.com', maxItems: 20 },
  { brand: 'Okhai', domain: 'okhai.org', maxItems: 20 },
  { brand: 'Rustorange', domain: 'www.rustorange.com', maxItems: 20 },
  { brand: 'Libas', domain: 'www.libas.in', maxItems: 20 },
  { brand: 'Suta', domain: 'suta.in', maxItems: 18 },
  { brand: 'Littlebox India', domain: 'littleboxindia.com', maxItems: 20 },
  { brand: 'Saaki', domain: 'saaki.co', maxItems: 20 },
  { brand: 'Sassafras', domain: 'sassafras.in', maxItems: 18 },
];

const EXCLUDE_KEYWORDS = [
  'gift card',
  'voucher',
  'earring',
  'necklace',
  'bangle',
  'bracelet',
  'ring',
  'anklet',
  'choker',
  'jewellery',
  'jewelry',
  'pendant',
  'hair clip',
  'scrunchie',
  'headband',
  'tote bag',
  'sling bag',
  'clutch',
  'handbag',
  'wallet',
  'potli',
  'shoe',
  'heel',
  'sandal',
  'jutti',
  'mojri',
  'slipper',
  'flat',
  'loafers',
  'boot',
  'candle',
  'cushion',
  'bedsheet',
  'towel',
  'mug',
  'plate',
  'napkin',
  'tablecloth',
  'table runner',
  'curtain',
  'lamp',
  'vase',
  'perfume',
  'mist',
  'incense',
  'notebook',
  'journal',
  'mask',
  'scarf only',
  'dupatta only',
  'belt',
  'socks',
  'mens ',
  "men's",
  'for men',
  'boys ',
  'kids ',
  'toddler',
  'baby ',
  'pet ',
  'mystery box',
  'freebie',
];

const INCLUDE_APPAREL_KEYWORDS = [
  'dress',
  'kurta',
  'kurti',
  'top',
  'shirt',
  'blouse',
  'tunic',
  'kaftan',
  'skirt',
  'trouser',
  'pant',
  'jean',
  'denim',
  'palazzo',
  'co-ord',
  'coord',
  'co ord',
  'set',
  'jumpsuit',
  'playsuit',
  'romper',
  'blazer',
  'jacket',
  'coat',
  'shrug',
  'cardigan',
  'sweater',
  'pullover',
  'knit',
  'vest',
  'waistcoat',
  'bodysuit',
  'camisole',
  'cami',
  'tank',
  'tee',
  't-shirt',
  'saree',
  'sari',
  'lehenga',
  'anarkali',
  'sharara',
  'gharara',
  'shorts',
  'legging',
  'jogger',
  'culotte',
  'crop',
  'gown',
  'wrap',
  'slip',
  'cape',
  'overcoat',
  'trench',
  'hoodie',
  'sweatshirt',
  'breezy',
  'kimono',
];

function stripHtml(html) {
  if (!html) return '';
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
}

function isWomensApparel(product) {
  const title = (product.title || '').toLowerCase();
  const type = (product.product_type || '').toLowerCase();
  const tags = Array.isArray(product.tags)
    ? product.tags.join(' ').toLowerCase()
    : String(product.tags || '').toLowerCase();
  const desc = stripHtml(product.body_html).toLowerCase();

  const haystack = `${title} ${type}`;
  if (EXCLUDE_KEYWORDS.some((kw) => haystack.includes(kw))) return false;
  if (/\b(men|menswear|boy|boys|kid|kids|infant)\b/.test(type)) return false;

  // Reject listings whose title, tags, or description explicitly target men/boys
  const mensRe = /\b(for men|men's|menswear|designed for men|crafted for men|for boys|boys')\b/i;
  const womensOrUnisexRe = /\b(unisex|women|woman|womenswear|female)\b/i;
  if (
    mensRe.test(`${title} ${tags} ${desc}`) &&
    !womensOrUnisexRe.test(`${title} ${desc}`)
  ) {
    return false;
  }

  const fullHaystack = `${title} ${type} ${tags}`;
  if (!INCLUDE_APPAREL_KEYWORDS.some((kw) => fullHaystack.includes(kw))) {
    return false;
  }

  return true;
}

function normalizeImageUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  let url = rawUrl.trim();
  if (url.startsWith('//')) url = `https:${url}`;
  if (!url.startsWith('http://') && !url.startsWith('https://')) return '';
  // Upgrade Shopify CDN image width cleanly for sharp editorial display
  if (url.includes('cdn.shopify.com') && !url.includes('width=')) {
    url = url.includes('?') ? `${url}&width=900` : `${url}?width=900`;
  }
  return url;
}

function extractSizes(variants) {
  if (!Array.isArray(variants)) return [];
  const validSizes = new Set();
  const sizeRe = /^(XXS|XS|S|M|L|XL|XXL|2XL|3XL|4XL|FREE|Free Size|One Size|\d{2})$/i;
  for (const v of variants) {
    if (v.available === false) continue;
    const candidates = [v.option1, v.option2, v.option3, v.title];
    for (const c of candidates) {
      if (!c) continue;
      const trimmed = String(c).trim();
      if (sizeRe.test(trimmed)) {
        validSizes.add(trimmed.toUpperCase() === 'FREE' ? 'Free Size' : trimmed.toUpperCase());
      }
    }
  }
  return Array.from(validSizes).slice(0, 8);
}

function parsePrice(val) {
  if (val === null || val === undefined) return 0;
  const num = Number(String(val).replace(/[^0-9.]/g, ''));
  return Number.isFinite(num) ? Math.round(num) : 0;
}

async function fetchStore(source) {
  const endpoint = `https://${source.domain}/products.json?limit=20`;

  try {
    const { stdout } = await execFileAsync(
      'curl',
      ['-sS', '-L', '--fail', '--max-time', '15', '-H', 'Accept: application/json', endpoint],
      { maxBuffer: 10 * 1024 * 1024 },
    );
    const data = JSON.parse(stdout);
    const products = Array.isArray(data?.products) ? data.products : [];
    const fetchedAt = new Date().toISOString();
    const normalized = [];

    for (const p of products) {
      if (!p.handle || !p.title || !Array.isArray(p.images) || p.images.length === 0) continue;
      if (!isWomensApparel(p)) continue;

      const variants = Array.isArray(p.variants) ? p.variants : [];
      const firstVariant = variants.find((v) => v.available !== false) || variants[0];
      if (!firstVariant) continue;

      const priceInr = parsePrice(firstVariant.price);
      if (priceInr < 399 || priceInr > 45000) continue;

      const compareAt = parsePrice(firstVariant.compare_at_price);
      const imageUrl = normalizeImageUrl(p.images[0]?.src);
      const altImageUrl = normalizeImageUrl(p.images[1]?.src) || undefined;
      if (!imageUrl) continue;

      const tags = Array.isArray(p.tags)
        ? p.tags.map((t) => String(t).trim()).filter(Boolean)
        : String(p.tags || '')
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean);

      normalized.push({
        id: `${source.domain.replace(/^www\./, '').split('.')[0]}:${p.handle}`,
        title: String(p.title).trim(),
        brand: source.brand,
        handle: String(p.handle),
        priceInr,
        ...(compareAt > priceInr ? { compareAtPriceInr: compareAt } : {}),
        currency: 'INR',
        imageUrl,
        ...(altImageUrl ? { altImageUrl } : {}),
        listingUrl: `https://${source.domain}/products/${p.handle}`,
        sourceDomain: source.domain.replace(/^www\./, ''),
        productType: String(p.product_type || '').trim(),
        tags: tags.slice(0, 24),
        description: stripHtml(p.body_html),
        sizes: extractSizes(variants),
        fetchedAt,
      });

      if (normalized.length >= source.maxItems) break;
    }

    console.log(`  [ok]   ${source.brand} -> ${normalized.length} listings`);
    return normalized;
  } catch (err) {
    console.warn(`  [skip] ${source.brand} (${source.domain}) -> ${err.message}`);
    return [];
  }
}

function deduplicate(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const key = `${item.brand.toLowerCase()}::${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '')}`;
    if (seen.has(key) || seen.has(item.imageUrl)) continue;
    seen.add(key);
    seen.add(item.imageUrl);
    out.push(item);
  }
  return out;
}

function interleaveByBrand(items) {
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.brand)) groups.set(item.brand, []);
    groups.get(item.brand).push(item);
  }
  const queues = Array.from(groups.values());
  const out = [];
  let added = true;
  while (added) {
    added = false;
    for (const q of queues) {
      if (q.length > 0) {
        out.push(q.shift());
        added = true;
      }
    }
  }
  return out;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  console.log('Fetching real Indian women\'s clothing listings sequentially (polite rate limit)...\n');
  const results = [];
  for (const source of SOURCES) {
    const items = await fetchStore(source);
    results.push(items);
    await sleep(1100);
  }
  const flat = results.flat();
  const deduped = deduplicate(flat);
  const interleaved = interleaveByBrand(deduped);

  if (interleaved.length === 0) {
    console.error('\nNo listings fetched (check network access or store availability).');
    process.exit(1);
  }

  await fs.mkdir(path.dirname(OUT_FILE), { recursive: true });
  await fs.writeFile(OUT_FILE, JSON.stringify({
    fetchedAt: new Date().toISOString(),
    currency: 'INR',
    count: interleaved.length,
    brands: Array.from(new Set(interleaved.map((i) => i.brand))).sort(),
    items: interleaved,
  }, null, 2));

  console.log(`\nSaved ${interleaved.length} real listings across ${new Set(interleaved.map((i) => i.brand)).size} brands -> ${OUT_FILE}`);
}

main();
