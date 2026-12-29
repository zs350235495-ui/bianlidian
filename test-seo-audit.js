const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

console.log('======================================================');
console.log('🔍 RUNNING COMPREHENSIVE REPO SEO + SSOT + JS GATECHECK');
console.log('======================================================\n');

let failed = false;
const warnings = [];

// Frozen historical articles policy (TASK 01 baseline)
const FROZEN_ARTICLES_PENDING_CANONICAL_APPROVAL = new Set([
  'article.html',
  'top3-airports-2026.html',
  'network-sla-cost-whitepaper-2026.html',
  'post-bufferbloat-aqm-cake.html',
  'articles/2026-airport-ladder-crossborder-ecommerce-guide.html',
  'articles/2026-airport-ladder-dev-research-guide.html',
  'articles/2026-guoji-xianlu-chengben-zhuanxian-yuefu-jichang-zhinan.html',
  'articles/2026-yuefu-zhuanxian-gaoxingjiabi-jichang-zhinan.html',
  'articles/2027-crossborder-network-architecture-selection-guide.html',
  'articles/mobile-battery-keepalive-airport-ladder-recommendations-2026.html',
  'articles/online-gaming-low-latency-vpn-ladder-rankings-2026.html',
  'articles/subconverter-self-hosted-subscription-security-guide-2026.html',
  'articles/webrtc-stun-turn-p2p-optimization-2026.html'
]);

const SPECIAL_NOINDEX_PAGES = new Set(['go.html', '404.html']);

let allHtmlFiles = fs.readdirSync('.').filter(f => f.endsWith('.html'));
if (fs.existsSync('articles')) {
  allHtmlFiles = allHtmlFiles.concat(
    fs.readdirSync('articles').filter(f => f.endsWith('.html')).map(f => `articles/${f}`)
  );
}
const htmlFiles = allHtmlFiles.filter(f => !SPECIAL_NOINDEX_PAGES.has(f));
console.log(`Found ${htmlFiles.length} content HTML files + ${SPECIAL_NOINDEX_PAGES.size} special pages (go.html, 404.html)\n`);

// 1. Check go.html & 404.html
if (!fs.existsSync('404.html')) {
  console.error('❌ Missing 404.html (required to prevent Cloudflare Pages Soft 404 HTTP 200)!');
  failed = true;
} else {
  const c404 = fs.readFileSync('404.html', 'utf8');
  if (!/name="robots"\s+content="noindex/i.test(c404)) {
    console.error('❌ [404.html] Missing noindex robots meta!');
    failed = true;
  }
}

if (!fs.existsSync('go.html')) {
  console.error('❌ Missing go.html!');
  failed = true;
} else {
  const goContent = fs.readFileSync('go.html', 'utf8');
  if (!goContent.includes('content="noindex, nofollow"')) {
    console.error('❌ [go.html] Missing strict noindex, nofollow!');
    failed = true;
  }
  if (/cdn\.tailwindcss\.com/i.test(goContent)) {
    console.error('❌ [go.html] Still loads external cdn.tailwindcss.com!');
    failed = true;
  }
}

// 2. Check _redirects & nginx-redirects.conf & robots.txt
const redirectsContent = fs.readFileSync('_redirects', 'utf8');
if (!/\/index\.html\s+\/\s+301/i.test(redirectsContent)) {
  console.error('❌ [_redirects] Missing /index.html -> / 301 rule!');
  failed = true;
}
if (!fs.existsSync('nginx-redirects.conf')) {
  console.error('❌ Missing nginx-redirects.conf!');
  failed = true;
}
if (!/Disallow:\s*\/go\//i.test(fs.readFileSync('robots.txt', 'utf8'))) {
  console.error('❌ [robots.txt] Missing Disallow: /go/!');
  failed = true;
}

// 3. Check external JS files syntax
if (fs.existsSync('js')) {
  for (const jf of fs.readdirSync('js').filter(f => f.endsWith('.js'))) {
    const code = fs.readFileSync(path.join('js', jf), 'utf8');
    try {
      new vm.Script(code, { filename: `js/${jf}` });
    } catch (e) {
      console.error(`❌ [js/${jf}] JS SyntaxError: ${e.message}`);
      failed = true;
    }
  }
}

// 4. Check Brand SSOT (data/brands.json)
let ssot = null;
if (!fs.existsSync('data/brands.json')) {
  console.error('❌ Missing data/brands.json SSOT!');
  failed = true;
} else {
  ssot = JSON.parse(fs.readFileSync('data/brands.json', 'utf8'));
  if (!Array.isArray(ssot.brands) || ssot.brands.length !== 15) {
    console.error(`❌ [data/brands.json] Expected 15 brands, got ${ssot.brands?.length}`);
    failed = true;
  }
}

// Helper to resolve internal Clean URL or .html path on disk
function internalPathExists(rawPath) {
  const clean = rawPath.replace(/^\/+/, '').split('#')[0].split('?')[0];
  if (!clean) return true;
  if (clean.startsWith('go/')) return true;
  if (fs.existsSync(clean)) return true;
  if (!path.extname(clean) && fs.existsSync(`${clean}.html`)) return true;
  return false;
}

const validGoIds = [
  'huanqiuti', 'dalaoyun', 'liulianyun', 'yunjiexian', 'shandianshu',
  'shenxing', 'kexinyun', 'kosing', 'sujie', 'kuaili', 'edgenode',
  'edgenova', 'yuntu', 'kunpeng', 'shunyun', 'jilianyun', 'guangnianti',
  'tg-huanqiuti'
];

// 5. Per-file HTML audit (including inline JS SyntaxError, JSON-LD, links, H1, canonical)
for (const f of allHtmlFiles) {
  const content = fs.readFileSync(f, 'utf8');

  // A. Check ALL non-JSON-LD inline <script> blocks for JS SyntaxError
  const scriptRegex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let sm;
  let sIdx = 0;
  while ((sm = scriptRegex.exec(content)) !== null) {
    const attrs = sm[1] || '';
    const body = sm[2] || '';
    if (/\bsrc=/i.test(attrs)) continue;
    if (/application\/ld\+json/i.test(attrs)) continue;
    sIdx++;
    if (!body.trim()) continue;
    try {
      new vm.Script(body, { filename: `${f}#script-${sIdx}` });
    } catch (e) {
      console.error(`❌ [${f}] Inline JS SyntaxError (script #${sIdx}): ${e.message}`);
      failed = true;
    }
  }

  if (SPECIAL_NOINDEX_PAGES.has(f)) continue;

  // B. Canonical & og:url check (strict 20/20 Clean URL match)
  const canonicalMatch = content.match(/<link\s+rel="canonical"\s+href="https:\/\/jichangbianli\.org\/([^"]*)"\s*\/>/);
  if (!canonicalMatch) {
    console.error(`❌ [${f}] Missing canonical tag`);
    failed = true;
  } else {
    const expectedClean = f === 'index.html' ? '' : f.replace(/\.html$/, '');
    if (canonicalMatch[1] !== expectedClean) {
      console.error(`❌ [${f}] Canonical mismatch: expected '${expectedClean}', got '${canonicalMatch[1]}'`);
      failed = true;
    }
  }
  const ogMatch = content.match(/<meta\s+property="og:url"\s+content="https:\/\/jichangbianli\.org\/([^"]*)"\s*\/>/);
  if (!ogMatch) {
    console.error(`❌ [${f}] Missing og:url tag`);
    failed = true;
  } else {
    const expectedClean = f === 'index.html' ? '' : f.replace(/\.html$/, '');
    if (ogMatch[1] !== expectedClean) {
      console.error(`❌ [${f}] og:url mismatch: expected '${expectedClean}', got '${ogMatch[1]}'`);
      failed = true;
    }
  }

  // C. H1 count
  const h1Matches = content.match(/<h1[\s>]/gi) || [];
  if (h1Matches.length !== 1) {
    console.error(`❌ [${f}] Expected exactly 1 <h1>, found ${h1Matches.length}`);
    failed = true;
  }

  // D. JSON-LD syntax
  const ldMatches = content.match(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/gi) || [];
  if (ldMatches.length === 0) {
    console.error(`❌ [${f}] Missing JSON-LD structured data`);
    failed = true;
  } else {
    ldMatches.forEach((s, idx) => {
      const raw = s.replace(/<script\s+type="application\/ld\+json">/i, '').replace(/<\/script>/i, '').trim();
      try {
        const parsed = JSON.parse(raw);
        if (!parsed['@context']) {
          console.error(`❌ [${f}] JSON-LD #${idx} missing @context`);
          failed = true;
        }
        // Check hidden FAQPage on index.html
        if (f === 'index.html' && JSON.stringify(parsed).includes('"FAQPage"')) {
          console.error('❌ [index.html] Still contains hidden FAQPage JSON-LD!');
          failed = true;
        }
        // Check reviews.html ItemList matches SSOT 15 brands
        if (f === 'reviews.html' && ssot) {
          const itemList = (parsed['@graph'] || []).find(n => n['@type'] === 'ItemList');
          if (!itemList || !Array.isArray(itemList.itemListElement) || itemList.itemListElement.length !== ssot.brands.length) {
            console.error(`❌ [reviews.html] ItemList count mismatch vs SSOT (${ssot.brands.length})`);
            failed = true;
          } else {
            ssot.brands.forEach((b, bi) => {
              const li = itemList.itemListElement[bi];
              if (!li || li.position !== b.rank || !li.name.includes(b.name)) {
                console.error(`❌ [reviews.html] ItemList rank ${b.rank} mismatch: expected ${b.name}, got ${li?.name}`);
                failed = true;
              }
            });
          }
        }
      } catch (e) {
        console.error(`❌ [${f}] JSON-LD #${idx} syntax error: ${e.message}`);
        failed = true;
      }
    });
  }

  // E. Affiliate direct links & /go/* compliance
  const affDirectRegex = /href=["'](https?:\/\/[^"']*(?:aff\.com|\?code=|\?aff=|\?ref=|kunpengjiasu\.com|jichang\.best|ytjcok\.org)[^"']*)["']/gi;
  let am;
  while ((am = affDirectRegex.exec(content)) !== null) {
    console.error(`❌ [${f}] Direct affiliate link without /go/ isolation: ${am[1]}`);
    failed = true;
  }

  const goTags = content.match(/<a\s+[^>]*href=["']\/go\/([^"'?#]+)["'][^>]*>/gi) || [];
  for (const aTag of goTags) {
    const idM = aTag.match(/href=["']\/go\/([^"'?#]+)["']/i);
    if (idM && !validGoIds.includes(idM[1].toLowerCase())) {
      console.error(`❌ [${f}] Invalid /go/ id: ${idM[1]}`);
      failed = true;
    }
    const relM = aTag.match(/rel=["']([^"']+)["']/i);
    if (!relM || !relM[1].includes('nofollow') || !relM[1].includes('noopener') || !relM[1].includes('noreferrer')) {
      console.error(`❌ [${f}] /go/ link missing rel=nofollow noopener noreferrer: ${aTag}`);
      failed = true;
    }
  }

  // F. Internal dead links
  const internalHrefs = content.match(/href="(\/[^"#?]*)/g) || [];
  internalHrefs.forEach(h => {
    const rawPath = h.replace('href="', '').trim();
    if (rawPath && !internalPathExists(rawPath)) {
      console.error(`❌ [${f}] Dead internal link: ${rawPath}`);
      failed = true;
    }
  });

  // G. Non-frozen editable page extra checks
  if (!FROZEN_ARTICLES_PENDING_CANONICAL_APPROVAL.has(f)) {
    const deadHashes = content.match(/href="#"/g) || [];
    if (deadHashes.length > 0) {
      console.error(`❌ [${f}] Found ${deadHashes.length} dead href="#" links!`);
      failed = true;
    }
    if (f === 'reviews.html' && content.includes('光速便利店')) {
      console.error('❌ [reviews.html] Still contains typo 光速便利店!');
      failed = true;
    }
    if (f === 'devices.html' && content.includes('github.com/xiaorouji/openwrt-passwall"')) {
      console.error('❌ [devices.html] Still contains dead PassWall 2 404 link!');
      failed = true;
    }
  }
}

// 6. Check index.html #packageModal existence
{
  const idxHtml = fs.readFileSync('index.html', 'utf8');
  if (!idxHtml.includes('id="packageModal"')) {
    console.error('❌ [index.html] Missing #packageModal DOM!');
    failed = true;
  }
}

// 7. Check sitemap.xml (220 Clean URLs, zero .html)
const sitemap = fs.readFileSync('sitemap.xml', 'utf8');
const locs = [...sitemap.matchAll(/<loc>https:\/\/jichangbianli\.org\/([^<]*)<\/loc>/g)].map(m => m[1]);
if (locs.length !== 220) {
  console.error(`❌ [sitemap.xml] Expected 220 URLs, got ${locs.length}`);
  failed = true;
}
locs.forEach(loc => {
  if (/\.html$/i.test(loc)) {
    console.error(`❌ [sitemap.xml] Non-clean .html URL found: /${loc}`);
    failed = true;
  }
  if (!internalPathExists(`/${loc}`)) {
    console.error(`❌ [sitemap.xml] Missing target file for: /${loc}`);
    failed = true;
  }
});

// 8. Check llms.txt sync (all 20 public URLs present & valid)
const llms = fs.readFileSync('llms.txt', 'utf8');
locs.forEach(loc => {
  const full = `https://jichangbianli.org/${loc}`;
  if (!llms.includes(full)) {
    console.error(`❌ [llms.txt] Missing URL from sitemap: ${full}`);
    failed = true;
  }
});

// 9. Check 13 historical articles SHA-256 against TASK 04 approved post-change manifest
const t04PostManifest = 'c:\\Users\\Administrator\\Desktop\\博客\\_backups\\jichangbianli.org-task04-pre-metadata-20261228\\post-change-manifest.json';
if (fs.existsSync(t04PostManifest)) {
  const post = JSON.parse(fs.readFileSync(t04PostManifest, 'utf8'));
  let matched = 0;
  post.articles.forEach(a => {
    const curHash = crypto.createHash('sha256').update(fs.readFileSync(a.path)).digest('hex');
    if (curHash === a.postSha256) {
      matched++;
    } else {
      console.error(`❌ [${a.path}] SHA-256 mismatch vs TASK 04 post-change manifest!`);
      failed = true;
    }
  });
  console.log(`\nHistorical article SHA-256 check (TASK 04 post-change manifest): ${matched}/13 exact match`);
} else if (fs.existsSync('TASK01-历史文章冻结清单.json')) {
  const frozen = JSON.parse(fs.readFileSync('TASK01-历史文章冻结清单.json', 'utf8'));
  let unchanged = 0;
  frozen.articles.forEach(a => {
    const curHash = crypto.createHash('sha256').update(fs.readFileSync(a.path)).digest('hex');
    if (curHash === a.sha256) unchanged++;
    else warnings.push(`[${a.path}] SHA-256 differs from TASK 01 baseline`);
  });
  console.log(`\nFrozen article SHA-256 check: ${unchanged}/13 byte-identical`);
}

if (warnings.length) {
  console.log(`\n⚠️  ${warnings.length} tracked notices (frozen articles awaiting separate approval):`);
  warnings.forEach(w => console.log(`   - ${w}`));
}

if (!failed) {
  console.log('\n🎉 ALL REPO SEO + SSOT + JS GATECHECKS PASSED!');
  process.exit(0);
} else {
  process.exit(1);
}
