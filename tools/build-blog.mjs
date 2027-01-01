// Builds the blog from the HeyCatch API into plain HTML: blog/index.html and blog/<slug>/index.html, plus the /blog/ lines in sitemap.xml.
// Needs HEYCATCH_API_KEY (an hck_lv_ key) in the environment. It is read here only, never written into any file.
// If the API cannot be reached, or answers with an error, nothing is changed and the script exits cleanly (it never fails a build).
// Run: HEYCATCH_API_KEY=... node tools/build-blog.mjs   (needs: npm i --no-save sanitize-html)
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://lecturelift.co.uk';
const API = process.env.HEYCATCH_API_BASE || 'https://api.heycatch.ai/v1';
const GEN = '<meta name="generator" content="heycatch-blog-build">';

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const jsonSafe = o => JSON.stringify(o).replace(/</g, '\\u003c');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function fmtDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : '';
}
const RTL = new Set(['ar', 'he', 'fa', 'ur']);

export async function cleanHtml(html) {
  const { default: sanitizeHtml } = await import('sanitize-html');
  return sanitizeHtml(html || '', {
    allowedTags: ['h2', 'h3', 'h4', 'p', 'ul', 'ol', 'li', 'a', 'strong', 'b', 'em', 'i', 'code', 'pre', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'br', 'hr'],
    allowedAttributes: { a: ['href', 'title', 'rel'], h2: ['id'], h3: ['id'], h4: ['id'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowProtocolRelative: false,
    transformTags: { a: (t, attribs) => ({ tagName: 'a', attribs: { ...attribs, rel: 'noopener' } }) },
  });
}

// Table of contents: one link per <h2 id> except #faq, placed after the Key takeaways list (or at the top).
export function withToc(html) {
  const items = [...html.matchAll(/<h2 id="([^"]+)"[^>]*>([\s\S]*?)<\/h2>/g)]
    .filter(m => m[1] !== 'faq')
    .map(m => `<li><a href="#${m[1]}">${m[2].replace(/<[^>]+>/g, '')}</a></li>`);
  if (!items.length) return html;
  const toc = `<nav class="toc" aria-labelledby="toc-h"><h2 id="toc-h" class="toc-h">Table of contents</h2><ol>${items.join('')}</ol></nav>`;
  const k = /<h2[^>]*>\s*Key takeaways\s*<\/h2>/i.exec(html);
  if (k) {
    const rest = html.slice(k.index + k[0].length);
    const end = /<\/(ul|ol)>/i.exec(rest);
    if (end) {
      const at = k.index + k[0].length + end.index + end[0].length;
      return html.slice(0, at) + toc + html.slice(at);
    }
  }
  return toc + html;
}

const CSS = `@font-face{font-family:"Plus Jakarta Sans";font-style:normal;font-weight:200 800;font-display:swap;src:url(/fonts/jakarta-latin.woff2) format("woff2");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
@font-face{font-family:"Plus Jakarta Sans";font-style:normal;font-weight:200 800;font-display:swap;src:url(/fonts/jakarta-latin-ext.woff2) format("woff2");unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}
:root{--bg:#f6f8fe;--surface:#fff;--ink:#1f2a50;--muted:#56627f;--line:#e3e8f5;--accent:#3d5ce0}
body{font:1.05rem/1.7 "Plus Jakarta Sans",system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:0;padding:1.2rem;color:var(--ink);background:var(--bg)}
main{max-width:44rem;margin:1.5rem auto}
h1{margin:.4rem 0 .3rem;line-height:1.2;letter-spacing:-.01em}
a{color:var(--accent)}
.back{font-weight:700;text-decoration:none}
nav.crumbs{font-size:.9rem}
.meta{font-size:.9rem;color:var(--muted);margin:0 0 1.2rem}
.posts{list-style:none;padding:0;margin:1.2rem 0}
.posts li{background:var(--surface);border:1px solid var(--line);border-radius:1rem;padding:.9rem 1.1rem;margin:.7rem 0}
.posts a{font-weight:700;font-size:1.1rem;text-decoration:none}
.posts a:hover{text-decoration:underline}
.posts .meta{margin:.25rem 0 0}
article{background:var(--surface);border:1px solid var(--line);border-radius:1rem;padding:1.2rem 1.3rem;overflow-wrap:anywhere}
article h2{font-size:1.3rem;margin:1.8rem 0 .5rem;line-height:1.3;scroll-margin-top:1rem}
article h3{font-size:1.1rem;margin:1.3rem 0 .4rem}
article table{border-collapse:collapse;width:100%;display:block;overflow-x:auto}
article th,article td{border:1px solid var(--line);padding:.4rem .6rem;text-align:left}
article blockquote{margin:1rem 0;padding:.2rem 1rem;border-left:4px solid var(--accent);color:var(--muted)}
article code{background:var(--bg);padding:.1rem .3rem;border-radius:.3rem}
.toc{background:var(--bg);border:1px solid var(--line);border-radius:.8rem;padding:.2rem 1rem .6rem;margin:1.2rem 0}
.toc-h{font-size:1.05rem!important;margin:.8rem 0 .3rem!important}
.toc ol{margin:0;padding-left:1.2rem}
.cta{margin:1.6rem 0;padding:1rem 1.2rem;border-radius:1rem;background:var(--ink);color:#fff}
.cta a{color:#fff;font-weight:700}
h2.more{font-size:1.15rem;margin:1.8rem 0 .4rem}
.note{font-size:.9rem;color:var(--muted)}`;

const SCRIPTS = `<script>
/* Count blog visits the same anonymous way as the planner (only an event name and a source tag; no cookies, no ids).
   Live site only, and never with Do Not Track or Global Privacy Control, or for a browser that a program is driving (v144). A visit here counts as src "blog-page".
   Someone whose visit starts on the blog carries src "blog" into the planner, so plans built after reading the blog count too. */
(function(){try{
  if(navigator.doNotTrack==='1'||navigator.globalPrivacyControl||localStorage.getItem('ll-nocount-v1')) return;
  if(!(window.LL_TRACK_TEST||(!navigator.webdriver&&/(^|\\.)lecturelift\\.co\\.uk$/.test(location.hostname)))) return;
  if(!sessionStorage.getItem('ll-src-v1')) sessionStorage.setItem('ll-src-v1','blog');
  if(sessionStorage.getItem('ll-blog-visit-sent')) return;
  sessionStorage.setItem('ll-blog-visit-sent','1');
  var K='sb_publishable_pJUM7YkcC2IKWuxA0CxEBA_AGtXN2fN';
  fetch('https://iyztarsybpxyaqwicyni.supabase.co/rest/v1/rpc/track_event',{method:'POST',keepalive:true,headers:{apikey:K,Authorization:'Bearer '+K,'Content-Type':'application/json'},body:JSON.stringify({p_event:'visit',p_src:'blog-page'})}).catch(function(){});
}catch(e){}})();
</script>
<script type="module">
/* HeyCatch analytics (v112). Live site only, and never with Do Not Track or Global Privacy Control.
   Loaded from esm.sh with the SDK version pinned. Text on tapped elements is masked. */
(function(){
  if(!/(^|\\.)lecturelift\\.co\\.uk$/.test(location.hostname)) return;
  /* v140: HeyCatch stores nothing on the device. Until v139 it left a cookie and storage entries, so those are cleared here. */
  try{
    document.cookie.split(';').forEach(function(c){ var n=c.split('=')[0].trim(); if(/^ph_phc_[A-Za-z0-9]+_posthog$/.test(n)) ['','; domain='+location.hostname,'; domain=.lecturelift.co.uk'].forEach(function(d){ document.cookie=n+'=; path=/; max-age=0'+d; }); });
    [localStorage,sessionStorage].forEach(function(s){ Object.keys(s).forEach(function(k){ if(/^(ph_phc_|heycatch_)/.test(k)) s.removeItem(k); }); });
  }catch(e){}
  var dnt=false; try{ dnt=navigator.doNotTrack==='1'||!!navigator.globalPrivacyControl||!!localStorage.getItem('ll-nocount-v1'); }catch(e){}
  if(dnt) return;
  import('https://esm.sh/@heycatch/sdk@0.8.6').then(function(m){
    m.analytics.init({ projectKey:'hck_pk_JTs7RG_3DwIdFZ4IgTpXZjFcLg5xxzkA', site:'landing', requestBatching:false, maskAllText:true, disablePersistence:true, install:{ framework:'web', agent:'claude-code' } });
  }).catch(function(){});
})();
</script>`;

function shell({ title, description, canonical, ogType, jsonLd, lang, dir, body, extraHead = '' }) {
  return `<!doctype html>
<html lang="${esc(lang || 'en-GB')}"${dir ? ` dir="${dir}"` : ''}>
<head>
<meta charset="utf-8">
${GEN}
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="color-scheme" content="light">
<meta name="theme-color" content="#4868ee">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="${ogType}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:site_name" content="LectureLift">
<meta property="og:locale" content="en_GB">
<meta property="og:image" content="${SITE}/og-image.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<link rel="icon" href="/favicon.ico">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>
${CSS}
</style>
${extraHead}${jsonLd.map(j => `<script type="application/ld+json">${jsonSafe(j)}</script>`).join('\n')}
</head>
<body>
<main>
${body}
</main>
${SCRIPTS}
</body>
</html>
`;
}

const MORE = `<h2 class="more">More from LectureLift</h2>
<ul>
<li><a href="/">The planner: gym plans that fit around your lectures</a></li>
<li><a href="/club/">Club mode: find a training time for your squad</a></li>
<li><a href="/captain/">For captains and coaches</a></li>
</ul>`;

const ORG = { '@type': 'Organization', '@id': SITE + '/#organization', name: 'LectureLift', url: SITE + '/', logo: SITE + '/icon-512.png', sameAs: ['https://www.instagram.com/lecturelift/'] };

export function renderIndex(articles) {
  const desc = 'Training and study tips for students: how to fit gym sessions and runs around your lectures. Written for LectureLift, a free student planner.';
  const list = articles.length
    ? `<ul class="posts">\n${articles.map(a => `<li><a href="/blog/${encodeURIComponent(a.slug)}/">${esc(a.title)}</a><p class="meta"><time datetime="${esc(a.published)}">${esc(fmtDate(a.published))}</time> · ${+a.read_time || 1} min read</p></li>`).join('\n')}\n</ul>`
    : '<p>No articles yet. Check back soon.</p>';
  const body = `<nav class="crumbs" aria-label="Breadcrumb"><a class="back" href="/">&larr; LectureLift</a> &rsaquo; Blog</nav>
<h1>LectureLift blog</h1>
<p>Training and study tips for students: how to fit gym sessions and runs around your lectures.</p>
${list}
${MORE}`;
  return shell({
    title: 'Student gym and study tips | LectureLift', description: desc, canonical: SITE + '/blog/', ogType: 'website', body,
    jsonLd: [{ '@context': 'https://schema.org', '@graph': [ORG,
      { '@type': 'Blog', '@id': SITE + '/blog/#page', url: SITE + '/blog/', name: 'LectureLift blog', description: desc, inLanguage: 'en-GB', publisher: { '@id': SITE + '/#organization' } },
      { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' }, { '@type': 'ListItem', position: 2, name: 'Blog', item: SITE + '/blog/' }] }] }],
  });
}

export function renderPost(a, cleaned) {
  const canonical = `${SITE}/blog/${encodeURIComponent(a.slug)}/`;
  const lang = a.language && a.language !== 'en' ? a.language : '';
  const dir = lang && RTL.has(lang) ? 'rtl' : '';
  let ld = a.jsonLd && typeof a.jsonLd === 'object' && Object.keys(a.jsonLd).length ? { ...a.jsonLd } : null;
  if (ld && !ld.url) { ld.url = canonical; ld.mainEntityOfPage = canonical; }
  const wrap = lang ? ` lang="${esc(lang)}"${dir ? ` dir="${dir}"` : ''}` : '';
  const body = `<nav class="crumbs" aria-label="Breadcrumb"><a class="back" href="/">&larr; LectureLift</a> &rsaquo; <a href="/blog/">Blog</a></nav>
<article${wrap}>
<h1>${esc(a.title)}</h1>
<p class="meta"><time datetime="${esc(a.published)}">${esc(fmtDate(a.published))}</time> · ${+a.read_time || 1} min read</p>
${withToc(cleaned)}
</article>
<p class="cta">Want a gym plan that fits around your timetable? <a href="/?src=blog">Try the free LectureLift planner</a>.</p>
${MORE}`;
  return shell({
    title: a.title, description: a.meta_description || '', canonical, ogType: 'article', body, jsonLd: ld ? [ld] : [],
    extraHead: `<meta property="article:published_time" content="${esc(a.published_at || a.published)}">\n<meta property="article:modified_time" content="${esc(a.updated_at || a.updated)}">\n`,
  });
}

async function get(path) {
  const r = await fetch(`${API}${path}${path.includes('?') ? '&' : '?'}key=${encodeURIComponent(process.env.HEYCATCH_API_KEY)}`);
  if (r.status === 429) {
    await new Promise(s => setTimeout(s, Math.min(60, +r.headers.get('retry-after') || 5) * 1000));
    return get2(path);
  }
  if (!r.ok) throw new Error(`HeyCatch ${path.split('?')[0]} answered ${r.status}`);
  return r.json();
}
const get2 = async path => { // one retry only, never a loop
  const r = await fetch(`${API}${path}${path.includes('?') ? '&' : '?'}key=${encodeURIComponent(process.env.HEYCATCH_API_KEY)}`);
  if (!r.ok) throw new Error(`HeyCatch ${path.split('?')[0]} answered ${r.status}`);
  return r.json();
};

export function updateSitemap(xml, articles) {
  const lines = xml.split('\n').filter(l => !/\/blog\//.test(l));
  const last = articles.map(a => a.updated || a.published).filter(Boolean).sort().pop() || new Date().toISOString().slice(0, 10);
  const add = [`  <url><loc>${SITE}/blog/</loc><lastmod>${last}</lastmod><changefreq>weekly</changefreq><priority>0.6</priority></url>`,
    ...articles.map(a => `  <url><loc>${SITE}/blog/${encodeURIComponent(a.slug)}/</loc>${(a.updated || a.published) ? `<lastmod>${esc(a.updated || a.published)}</lastmod>` : ''}<priority>0.5</priority></url>`)];
  const i = lines.findIndex(l => /<\/urlset>/.test(l));
  lines.splice(i, 0, ...add);
  return lines.join('\n');
}

async function main() {
  if (!process.env.HEYCATCH_API_KEY) { console.log('No HEYCATCH_API_KEY set; leaving the blog as it is.'); return; }
  try {
    const all = [];
    let total = Infinity;
    while (all.length < total) {
      const j = await get(`/articles?limit=50&offset=${all.length}`);
      total = j.total ?? 0;
      if (!j.articles?.length) break;
      all.push(...j.articles);
    }
    const bySlug = new Map();
    for (const a of all) {
      if (!a.slug) continue;
      const j = await get(`/articles/${encodeURIComponent(a.slug)}`);
      const full = j.article;
      if (full?.content_html) bySlug.set(a.slug, { ...a, ...full });
    }
    const posts = all.filter(a => bySlug.has(a.slug));
    // Write posts
    for (const a of posts) {
      const full = bySlug.get(a.slug);
      const dir = join(ROOT, 'blog', a.slug);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'index.html'), renderPost(full, await cleanHtml(full.content_html)));
    }
    // Remove generated posts that no longer exist (only folders this script made)
    for (const d of readdirSync(join(ROOT, 'blog'), { withFileTypes: true })) {
      const f = join(ROOT, 'blog', d.name, 'index.html');
      if (d.isDirectory() && !posts.some(p => p.slug === d.name) && existsSync(f) && readFileSync(f, 'utf8').includes(GEN)) rmSync(join(ROOT, 'blog', d.name), { recursive: true });
    }
    writeFileSync(join(ROOT, 'blog', 'index.html'), renderIndex(posts));
    const sm = join(ROOT, 'sitemap.xml');
    writeFileSync(sm, updateSitemap(readFileSync(sm, 'utf8'), posts));
    console.log(`Blog built: ${posts.length} article(s).`);
  } catch (e) {
    console.log('Blog build skipped, nothing changed:', e.message);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
