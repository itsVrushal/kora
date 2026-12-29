import type { CatalogItem, FeatureDef, FeatureGroup, SparseItemVector } from './types.ts';

interface TaxonomyRule {
  key: string;
  group: FeatureGroup;
  label: string;
  patterns: RegExp[];
  groupWeight: number;
}

const TAXONOMY_RULES: TaxonomyRule[] = [
  // --- Categories (Indian + Western women's clothing) ---
  { key: 'category:dress', group: 'category', label: 'Dresses', patterns: [/\bdress(es)?\b/, /\bgown\b/, /\bslip dress\b/, /\bsundress\b/], groupWeight: 1.5 },
  { key: 'category:kurta', group: 'category', label: 'Kurtas & Sets', patterns: [/\bkurta\b/, /\bkurti\b/, /\banarkali\b/, /\bsharara\b/, /\bgharara\b/, /\bchuridar\b/, /\bsalwar\b/], groupWeight: 1.5 },
  { key: 'category:coord', group: 'category', label: 'Co-ord Sets', patterns: [/\bco-?ord(s)?\b/, /\bco ord\b/, /\btwo[- ]piece\b/, /\b2[- ]piece\b/, /\bmatching set\b/, /\blounge set\b/, /\bpajama set\b/], groupWeight: 1.5 },
  { key: 'category:saree', group: 'category', label: 'Sarees', patterns: [/\bsaree\b/, /\bsari\b/], groupWeight: 1.5 },
  { key: 'category:top', group: 'category', label: 'Tops & Blouses', patterns: [/\btop(s)?\b/, /\bblouse\b/, /\bshirt\b/, /\bcamisole\b/, /\bcami\b/, /\btank\b/, /\bt-?shirt\b/, /\btee\b/, /\bbodysuit\b/, /\bcorset\b/, /\btunic\b/], groupWeight: 1.35 },
  { key: 'category:trouser', group: 'category', label: 'Trousers & Pants', patterns: [/\btrouser(s)?\b/, /\bpant(s)?\b/, /\bpalazzo\b/, /\bculotte(s)?\b/, /\bcargo\b/, /\bjogger(s)?\b/, /\blegging(s)?\b/], groupWeight: 1.4 },
  { key: 'category:denim', group: 'category', label: 'Denim & Jeans', patterns: [/\bjean(s)?\b/, /\bdenim\b/], groupWeight: 1.4 },
  { key: 'category:skirt', group: 'category', label: 'Skirts', patterns: [/\bskirt(s)?\b/], groupWeight: 1.4 },
  { key: 'category:jumpsuit', group: 'category', label: 'Jumpsuits', patterns: [/\bjumpsuit\b/, /\bplaysuit\b/, /\bromper\b/], groupWeight: 1.4 },
  { key: 'category:outerwear', group: 'category', label: 'Blazers & Layers', patterns: [/\bblazer\b/, /\bjacket\b/, /\bcoat\b/, /\bshrug\b/, /\bovercoat\b/, /\btrench\b/, /\bcape\b/, /\bwaistcoat\b/, /\bvest\b/, /\bkimono\b/], groupWeight: 1.45 },
  { key: 'category:knitwear', group: 'category', label: 'Knitwear', patterns: [/\bsweater\b/, /\bcardigan\b/, /\bpullover\b/, /\bknitwear\b/, /\bhoodie\b/, /\bsweatshirt\b/], groupWeight: 1.4 },
  { key: 'category:kaftan', group: 'category', label: 'Kaftans', patterns: [/\bkaftan\b/], groupWeight: 1.45 },
  { key: 'category:lehenga', group: 'category', label: 'Lehengas', patterns: [/\blehenga\b/], groupWeight: 1.5 },
  { key: 'category:shorts', group: 'category', label: 'Shorts', patterns: [/\bshort(s)?\b/], groupWeight: 1.35 },

  // --- Silhouettes & Lengths ---
  { key: 'silhouette:midi', group: 'silhouette', label: 'Midi length', patterns: [/\bmidi\b/, /\bcalf[- ]length\b/], groupWeight: 1.0 },
  { key: 'silhouette:maxi', group: 'silhouette', label: 'Maxi & long', patterns: [/\bmaxi\b/, /\bankle[- ]length\b/, /\bfloor[- ]length\b/, /\blong\b/], groupWeight: 0.95 },
  { key: 'silhouette:mini', group: 'silhouette', label: 'Mini length', patterns: [/\bmini\b/, /\bshort dress\b/], groupWeight: 1.0 },
  { key: 'silhouette:relaxed', group: 'silhouette', label: 'Relaxed & airy', patterns: [/\brelaxed\b/, /\bloose\b/, /\bflowy\b/, /\bbreezy\b/, /\bflared\b/, /\bfull sweep\b/], groupWeight: 1.0 },
  { key: 'silhouette:oversized', group: 'silhouette', label: 'Oversized', patterns: [/\boversized\b/, /\bboxy\b/, /\bslouchy\b/], groupWeight: 1.05 },
  { key: 'silhouette:tailored', group: 'silhouette', label: 'Tailored', patterns: [/\btailored\b/, /\bstructured\b/, /\bstraight[- ]fit\b/, /\bsharp\b/, /\bpleated\b/, /\bwaistcoat\b/, /\bblazer\b/], groupWeight: 1.05 },
  { key: 'silhouette:fitted', group: 'silhouette', label: 'Fitted & bodycon', patterns: [/\bbodycon\b/, /\bfitted\b/, /\bslim[- ]fit\b/, /\bskinny\b/, /\bribbed\b/, /\bbustier\b/, /\bcorset\b/], groupWeight: 1.05 },
  { key: 'silhouette:aline', group: 'silhouette', label: 'A-line & wrap', patterns: [/\ba[- ]line\b/, /\bwrap\b/, /\bfit and flare\b/, /\bempire\b/, /\btiered\b/], groupWeight: 1.0 },
  { key: 'silhouette:wideleg', group: 'silhouette', label: 'Wide-leg', patterns: [/\bwide[- ]leg\b/, /\bbaggy\b/, /\bpalazzo\b/, /\bflared pant\b/, /\bboyfriend\b/], groupWeight: 1.05 },
  { key: 'silhouette:cropped', group: 'silhouette', label: 'Cropped', patterns: [/\bcrop(ped)?\b/], groupWeight: 1.0 },
  { key: 'silhouette:sleeveless', group: 'silhouette', label: 'Sleeveless', patterns: [/\bsleeveless\b/, /\bstrapless\b/, /\bspaghetti\b/, /\bhalt(er)?\b/, /\bstrappy\b/, /\boff[- ]shoulder\b/, /\btube\b/], groupWeight: 0.9 },

  // --- Aesthetic / Style Archetypes ---
  { key: 'style:minimalist', group: 'style', label: 'Minimalist', patterns: [/\bminimal(ist)?\b/, /\bsolid\b/, /\bclean\b/, /\bessential(s)?\b/, /\bmonochrome\b/, /\bclassic\b/, /\bplain\b/, /\bsleek\b/, /\beffortless\b/], groupWeight: 1.15 },
  { key: 'style:artisan', group: 'style', label: 'Craft & Handloom', patterns: [/\bhandloom\b/, /\bhand[- ]block\b/, /\bblock[- ]print\b/, /\bembroid(ery|ered)\b/, /\bhandwoven\b/, /\bkantha\b/, /\bikat\b/, /\bchanderi\b/, /\bajrakh\b/, /\bkhadi\b/, /\bartisan\b/, /\bupcycled\b/], groupWeight: 1.2 },
  { key: 'style:romantic', group: 'style', label: 'Romantic & Soft', patterns: [/\bfloral\b/, /\bruffle(d|s)?\b/, /\blace\b/, /\bpuff\b/, /\bsmoked\b/, /\bsmocked\b/, /\bgathered\b/, /\bpeplum\b/, /\bdainty\b/, /\bsweetheart\b/, /\bbow\b/], groupWeight: 1.15 },
  { key: 'style:contemporary', group: 'style', label: 'Contemporary', patterns: [/\bcontemporary\b/, /\bindo[- ]western\b/, /\bfusion\b/, /\basymmetric\b/, /\bdraped\b/, /\bmodular\b/, /\bco-?ord\b/], groupWeight: 1.05 },
  { key: 'style:ethnic', group: 'style', label: 'Indian Festive', patterns: [/\bethnic\b/, /\bfestive\b/, /\bkurta\b/, /\bsaree\b/, /\bdupatta\b/, /\bzari\b/, /\banarkali\b/, /\blehenga\b/, /\bgota\b/, /\btraditional\b/, /\bbandhani\b/], groupWeight: 1.2 },
  { key: 'style:streetwear', group: 'style', label: 'Street & Denim', patterns: [/\bstreet(wear)?\b/, /\bcargo\b/, /\bparachut\b/, /\bbaggy\b/, /\bdistressed\b/, /\bgraphic\b/, /\bacid wash\b/, /\bhoodie\b/, /\by2k\b/], groupWeight: 1.15 },
  { key: 'style:workwear', group: 'style', label: 'Workwear', patterns: [/\bblazer\b/, /\boffice\b/, /\bwork(wear)?\b/, /\bformal\b/, /\bbutton[- ]down\b/, /\bcollar(ed)?\b/, /\bpoplin\b/, /\btailored\b/, /\bwaistcoat\b/], groupWeight: 1.15 },
  { key: 'style:athleisure', group: 'style', label: 'Active & Lounge', patterns: [/\bactive\b/, /\bgym\b/, /\byoga\b/, /\blounge\b/, /\bribbed\b/, /\bjogger\b/, /\blegging\b/, /\bsport\b/, /\bstretch\b/, /\bcomfort\b/], groupWeight: 1.15 },
  { key: 'style:boho', group: 'style', label: 'Boho & Resort', patterns: [/\bboho\b/, /\bresort\b/, /\bkaftan\b/, /\bvacation\b/, /\btassel\b/, /\bcrochet\b/, /\btie[- ]dye\b/, /\btropical\b/, /\bpalm\b/, /\bpaisley\b/], groupWeight: 1.15 },

  // --- Color Families ---
  { key: 'color:neutral', group: 'color', label: 'Neutrals', patterns: [/\bblack\b/, /\bwhite\b/, /\bivory\b/, /\bcream\b/, /\boff[- ]white\b/, /\bécru\b/, /\becru\b/, /\bbeige\b/, /\bcharcoal\b/, /\bgrey\b/, /\bgray\b/, /\bsand\b/, /\bstone\b/, /\btaupe\b/, /\boat\b/, /\bkora\b/, /\bpearl\b/], groupWeight: 1.05 },
  { key: 'color:earth', group: 'color', label: 'Earth tones', patterns: [/\bbrown\b/, /\bcamel\b/, /\bolive\b/, /\bterracotta\b/, /\brust\b/, /\btan\b/, /\bkhaki\b/, /\bcocoa\b/, /\bchocolate\b/, /\bmocha\b/, /\bespresso\b/, /\bcinnamon\b/, /\bmustard\b/, /\bochre\b/, /\bcopper\b/, /\bbronze\b/], groupWeight: 1.1 },
  { key: 'color:pastel', group: 'color', label: 'Soft pastels', patterns: [/\bblush\b/, /\bpastel\b/, /\bsage\b/, /\blilac\b/, /\blavender\b/, /\bmint\b/, /\bpeach\b/, /\bpowder blue\b/, /\bsky blue\b/, /\bbaby pink\b/, /\bdusty rose\b/, /\bpista\b/, /\blemon\b/, /\bbutter\b/, /\bsoft pink\b/], groupWeight: 1.1 },
  { key: 'color:jewel', group: 'color', label: 'Rich jewel tones', patterns: [/\bemerald\b/, /\bnavy\b/, /\bburgundy\b/, /\bmaroon\b/, /\bwine\b/, /\bplum\b/, /\bteal\b/, /\bindigo\b/, /\bsapphire\b/, /\bforest\b/, /\bdeep green\b/, /\bdeep blue\b/, /\broyal\b/, /\bruby\b/], groupWeight: 1.1 },
  { key: 'color:vivid', group: 'color', label: 'Bright & bold', patterns: [/\bred\b/, /\bpink\b/, /\byellow\b/, /\borange\b/, /\bcoral\b/, /\bmagenta\b/, /\bfuchsia\b/, /\bcobalt\b/, /\bturquoise\b/, /\blime\b/, /\bneon\b/, /\bhot pink\b/, /\bscarlet\b/, /\bvermilion\b/], groupWeight: 1.05 },
  { key: 'color:blue', group: 'color', label: 'Blues & denim', patterns: [/\bblue\b/, /\bdenim\b/, /\bchambray\b/, /\bazure\b/, /\bcerulean\b/, /\bslate\b/, /\bice blue\b/], groupWeight: 0.9 },
  { key: 'color:green', group: 'color', label: 'Greens', patterns: [/\bgreen\b/, /\bmoss\b/, /\bfern\b/, /\bmeadow\b/, /\bsea green\b/], groupWeight: 0.9 },

  // --- Fabrics & Textures ---
  { key: 'fabric:cotton', group: 'fabric', label: 'Cotton & Mulmul', patterns: [/\bcotton\b/, /\bmulmul\b/, /\bmul\b/, /\bpoplin\b/, /\bcambric\b/, /\bvoile\b/, /\bkhadi\b/], groupWeight: 1.0 },
  { key: 'fabric:linen', group: 'fabric', label: 'Linen', patterns: [/\blinen\b/], groupWeight: 1.15 },
  { key: 'fabric:silk', group: 'fabric', label: 'Silk & Satin', patterns: [/\bsilk\b/, /\bsatin\b/, /\bcharmeuse\b/, /\btussar\b/, /\braw silk\b/, /\bmulberry\b/], groupWeight: 1.15 },
  { key: 'fabric:sheer', group: 'fabric', label: 'Organza & Chiffon', patterns: [/\borganza\b/, /\bchiffon\b/, /\bgeorgette\b/, /\btulle\b/, /\bmesh\b/, /\bcrepe\b/], groupWeight: 1.05 },
  { key: 'fabric:denim', group: 'fabric', label: 'Denim twill', patterns: [/\bdenim\b/, /\btwill\b/], groupWeight: 1.05 },
  { key: 'fabric:knit', group: 'fabric', label: 'Knit & Jersey', patterns: [/\bknit\b/, /\bjersey\b/, /\bribbed\b/, /\bviscose\b/, /\bmodal\b/, /\bfrench terry\b/, /\bwool\b/, /\bcashmere\b/], groupWeight: 1.0 },
  { key: 'fabric:lace', group: 'fabric', label: 'Lace & Schiffli', patterns: [/\blace\b/, /\bschiffli\b/, /\beyelet\b/, /\bcrochet\b/, /\bembroid(ered|ery)\b/], groupWeight: 1.05 },

  // --- Occasions ---
  { key: 'occasion:everyday', group: 'occasion', label: 'Everyday', patterns: [/\beveryday\b/, /\bcasual\b/, /\bdaily\b/, /\bdaywear\b/, /\bcomfort\b/, /\brelaxed\b/, /\bt-?shirt\b/, /\bjean(s)?\b/, /\bcotton\b/], groupWeight: 0.9 },
  { key: 'occasion:office', group: 'occasion', label: 'Office & Work', patterns: [/\boffice\b/, /\bwork\b/, /\bformal\b/, /\bblazer\b/, /\btrouser\b/, /\bshirt\b/, /\btailored\b/, /\bwaistcoat\b/], groupWeight: 1.05 },
  { key: 'occasion:brunch', group: 'occasion', label: 'Brunch & Day out', patterns: [/\bbrunch\b/, /\bsummer\b/, /\bday\b/, /\bfloral\b/, /\bmidi\b/, /\blinen\b/, /\bsundress\b/], groupWeight: 0.95 },
  { key: 'occasion:evening', group: 'occasion', label: 'Date & Evening', patterns: [/\bdate\b/, /\bevening\b/, /\bcocktail\b/, /\bparty\b/, /\bsatin\b/, /\bbodycon\b/, /\bdinner\b/, /\bnight\b/, /\bblack dress\b/, /\bslit\b/], groupWeight: 1.1 },
  { key: 'occasion:festive', group: 'occasion', label: 'Festive & Weddings', patterns: [/\bfestive\b/, /\bwedding\b/, /\bmehendi\b/, /\bsangeet\b/, /\bdiwali\b/, /\bpuja\b/, /\blehenga\b/, /\bsaree\b/, /\banarkali\b/, /\bzari\b/, /\boccasion\b/], groupWeight: 1.2 },
  { key: 'occasion:vacation', group: 'occasion', label: 'Travel & Resort', patterns: [/\bvacation\b/, /\bresort\b/, /\bholiday\b/, /\bbeach\b/, /\btravel\b/, /\bkaftan\b/, /\bgetaway\b/, /\bcruise\b/], groupWeight: 1.05 },

  // --- Seasons ---
  { key: 'season:summer', group: 'season', label: 'Warm weather', patterns: [/\bsummer\b/, /\blinen\b/, /\bcotton\b/, /\bmulmul\b/, /\bsleeveless\b/, /\bbreezy\b/, /\bresort\b/], groupWeight: 0.7 },
  { key: 'season:winter', group: 'season', label: 'Cool weather', patterns: [/\bwinter\b/, /\bsweater\b/, /\bwool\b/, /\bcardigan\b/, /\bjacket\b/, /\bcoat\b/, /\bblazer\b/, /\bhoodie\b/, /\bknit\b/, /\bfull sleeve\b/], groupWeight: 0.75 },
];

export const FEATURE_MAP = new Map<string, FeatureDef>(
  TAXONOMY_RULES.map((r) => [r.key, { key: r.key, group: r.group, label: r.label }]),
);

const PRICE_BUCKETS: FeatureDef[] = [
  { key: 'priceTier:budget', group: 'priceTier', label: 'Under ₹1,500' },
  { key: 'priceTier:mid', group: 'priceTier', label: '₹1,500 to ₹3,000' },
  { key: 'priceTier:bridge', group: 'priceTier', label: '₹3,000 to ₹6,000' },
  { key: 'priceTier:premium', group: 'priceTier', label: 'Above ₹6,000' },
];
for (const b of PRICE_BUCKETS) FEATURE_MAP.set(b.key, b);

export function getPriceTierKey(priceInr: number): string {
  if (priceInr < 1500) return 'priceTier:budget';
  if (priceInr < 3000) return 'priceTier:mid';
  if (priceInr < 6000) return 'priceTier:bridge';
  return 'priceTier:premium';
}

export function getFeatureLabel(key: string): string {
  const found = FEATURE_MAP.get(key);
  if (found) return found.label;
  if (key.startsWith('brand:')) return key.slice(6);
  return key.split(':')[1] || key;
}

export function getFeatureGroup(key: string): FeatureGroup {
  const found = FEATURE_MAP.get(key);
  if (found) return found.group;
  const prefix = key.split(':')[0] as FeatureGroup;
  return prefix || 'style';
}

/**
 * Deterministic zero-LLM attribute extractor mapping a real garment listing
 * into a sparse L2-normalized feature vector.
 */
export function extractItemVector(item: CatalogItem): SparseItemVector {
  const titleText = item.title.toLowerCase();
  const typeText = (item.productType || '').toLowerCase();
  const tagsText = (item.tags || []).join(' ').toLowerCase();
  const descText = (item.description || '').toLowerCase().slice(0, 320);

  // Title & productType get higher confidence than long description body
  const weights = new Map<string, number>();
  const rawKeys = new Set<string>();

  for (const rule of TAXONOMY_RULES) {
    let score = 0;
    for (const re of rule.patterns) {
      if (re.test(titleText)) {
        score = Math.max(score, 1.0);
      } else if (re.test(typeText)) {
        score = Math.max(score, 0.9);
      } else if (re.test(tagsText)) {
        score = Math.max(score, 0.72);
      } else if (re.test(descText)) {
        score = Math.max(score, 0.45);
      }
    }
    if (score > 0) {
      weights.set(rule.key, score * rule.groupWeight);
      rawKeys.add(rule.key);
    }
  }

  // Fallback category if none matched directly
  let primaryCategory = 'category:top';
  let bestCatWeight = -1;
  for (const [k, w] of weights.entries()) {
    if (k.startsWith('category:') && w > bestCatWeight) {
      bestCatWeight = w;
      primaryCategory = k;
    }
  }
  if (bestCatWeight < 0) {
    weights.set('category:top', 0.9);
    rawKeys.add('category:top');
  }

  // Price tier feature
  const priceKey = getPriceTierKey(item.priceInr);
  weights.set(priceKey, 0.85);
  rawKeys.add(priceKey);

  // Mild brand feature (kept lower weight so taste generalizes across brands)
  const brandKey = `brand:${item.brand}`;
  weights.set(brandKey, 0.45);
  rawKeys.add(brandKey);

  // L2 normalize so items with verbose descriptions don't overpower concise ones
  let normSq = 0;
  for (const w of weights.values()) normSq += w * w;
  const norm = Math.sqrt(normSq) || 1;

  const entries: Array<{ key: string; weight: number }> = [];
  for (const [key, w] of weights.entries()) {
    entries.push({ key, weight: w / norm });
  }

  let primaryColor = 'color:neutral';
  let bestColorW = -1;
  let primaryStyle = 'style:minimalist';
  let bestStyleW = -1;
  for (const [k, w] of weights.entries()) {
    if (k.startsWith('color:') && w > bestColorW) {
      bestColorW = w;
      primaryColor = k;
    }
    if (k.startsWith('style:') && w > bestStyleW) {
      bestStyleW = w;
      primaryStyle = k;
    }
  }

  return {
    itemId: item.id,
    entries,
    rawKeys,
    primaryCategory,
    primaryColor,
    primaryStyle,
    brandKey,
  };
}

export function buildVectorIndex(items: CatalogItem[]): Map<string, SparseItemVector> {
  const index = new Map<string, SparseItemVector>();
  for (const item of items) {
    index.set(item.id, extractItemVector(item));
  }
  return index;
}

export function cosineSimilarity(a: SparseItemVector, b: SparseItemVector): number {
  const mapA = new Map<string, number>();
  for (const e of a.entries) mapA.set(e.key, e.weight);
  let dot = 0;
  for (const e of b.entries) {
    const wa = mapA.get(e.key);
    if (wa !== undefined) dot += wa * e.weight;
  }
  return dot;
}

export function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

// Onboarding option definitions (kept concise and grounded in taxonomy keys)
export const ONBOARDING_OPTIONS = {
  occasions: [
    { key: 'occasion:everyday', label: 'Everyday ease' },
    { key: 'occasion:office', label: 'Work & studio' },
    { key: 'occasion:brunch', label: 'Brunch & day out' },
    { key: 'occasion:evening', label: 'Dinner & evening' },
    { key: 'occasion:festive', label: 'Festive & weddings' },
    { key: 'occasion:vacation', label: 'Travel & resort' },
  ],
  styles: [
    { key: 'style:minimalist', label: 'Minimalist' },
    { key: 'style:artisan', label: 'Handloom & craft' },
    { key: 'style:romantic', label: 'Soft & romantic' },
    { key: 'style:workwear', label: 'Tailored workwear' },
    { key: 'style:contemporary', label: 'Indo-western' },
    { key: 'style:streetwear', label: 'Denim & street' },
    { key: 'style:ethnic', label: 'Indian classic' },
    { key: 'style:boho', label: 'Boho & breezy' },
  ],
  colors: [
    { key: 'color:neutral', label: 'Ivory, stone & black' },
    { key: 'color:earth', label: 'Camel, olive & rust' },
    { key: 'color:pastel', label: 'Blush, sage & lilac' },
    { key: 'color:jewel', label: 'Emerald, wine & navy' },
    { key: 'color:vivid', label: 'Bright & saturated' },
  ],
  vetoes: [
    { key: 'silhouette:fitted', label: 'Skip bodycon & tight' },
    { key: 'silhouette:mini', label: 'Skip mini lengths' },
    { key: 'silhouette:sleeveless', label: 'Skip sleeveless' },
    { key: 'color:vivid', label: 'Skip bright/neon' },
    { key: 'style:ethnic', label: 'Skip heavy festive' },
    { key: 'category:denim', label: 'Skip denim' },
    { key: 'silhouette:oversized', label: 'Skip oversized' },
  ],
  budgets: [
    { id: 'under-2000', label: 'Under ₹2,000', min: 0, max: 2000 },
    { id: 'under-4000', label: 'Under ₹4,000', min: 0, max: 4000 },
    { id: 'under-8000', label: 'Under ₹8,000', min: 0, max: 8000 },
    { id: 'any', label: 'No ceiling', min: 0, max: 60000 },
  ],
};

export const FILTER_CATEGORIES = [
  { key: null, label: 'All' },
  { key: 'category:dress', label: 'Dresses' },
  { key: 'category:kurta', label: 'Kurtas' },
  { key: 'category:top', label: 'Tops' },
  { key: 'category:coord', label: 'Co-ords' },
  { key: 'category:trouser', label: 'Trousers' },
  { key: 'category:denim', label: 'Denim' },
  { key: 'category:outerwear', label: 'Layers' },
  { key: 'category:saree', label: 'Sarees' },
  { key: 'category:skirt', label: 'Skirts' },
];
