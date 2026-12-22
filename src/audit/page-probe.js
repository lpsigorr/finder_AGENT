// Runs INSIDE the page. Self-contained on purpose: no imports, no outside variables.
// It only measures what a visitor can see; hidden text and off-screen tricks are ignored.
export async function pageProbe() {
  const D = document; const W = window; const vw = W.innerWidth;
  const txt = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const isShown = (el) => {
    if (!el || !el.getClientRects().length) return false;
    const c = getComputedStyle(el); if (c.visibility === 'hidden' || c.display === 'none' || Number(c.opacity) < 0.05) return false;
    return true;
  };
  const rgb = (s) => { const m = /rgba?\(([^)]+)\)/.exec(s || ''); if (!m) return null; const p = m[1].split(/[\s,/]+/).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const body = D.body; if (!body) return { empty: true };
  const root = D.documentElement; const out = { url: location.href, title: txt(D.title), vw };

  // Something laid on top of or behind this block (a photo, a dark film): its real background is unknown.
  const lay = new Map(); const layered = (e) => { if (!lay.has(e)) lay.set(e, [...e.children].slice(0, 25).some((c) => { const k = getComputedStyle(c); return /absolute|fixed/.test(k.position) && (/^(IMG|VIDEO|PICTURE|CANVAS|IFRAME)$/.test(c.tagName) || k.backgroundImage !== 'none' || (rgb(k.backgroundColor)?.a || 0) > 0.02 || c.querySelector('img,video')) && c.getBoundingClientRect().height > 40; }) || ['::before', '::after'].some((x) => { const k = getComputedStyle(e, x); return k.content !== 'none' && /absolute/.test(k.position) && (k.backgroundImage !== 'none' || (rgb(k.backgroundColor)?.a || 0) > 0.02); })); return lay.get(e); };
  // --- text: amount, size, contrast, fonts
  const walker = D.createTreeWalker(body, NodeFilter.SHOW_TEXT); const parts = []; let chars = 0; let small = 0; let lowC = 0; let judged = 0; let lowSample = ''; let smallSample = ''; const fonts = {}; let nodes = 0;
  const seen = new Map();
  for (let n = walker.nextNode(); n && nodes < 6000; n = walker.nextNode()) {
    const s = txt(n.nodeValue); if (!s) continue; const el = n.parentElement; if (!el || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|IFRAME)$/.test(el.tagName)) continue; nodes++;
    let info = seen.get(el);
    if (!info) {
      const c = getComputedStyle(el); const r = el.getBoundingClientRect(); info = { ok: isShown(el) && r.width > 1 && r.height > 1, size: parseFloat(c.fontSize), font: c.fontFamily.split(',')[0].replace(/["']/g, '').trim().toLowerCase(), weight: Number(c.fontWeight) || 400, ratio: null };
      if (info.ok) {
        const fg = rgb(c.color); let bg = null; let op = 1;
        // Contrast is only judged on a plain background; over a photo or gradient it stays unknown.
        if (fg && fg.a > 0.95 && c.webkitTextFillColor === c.color && c.mixBlendMode === 'normal') for (let e = el; e; e = e.parentElement) {
          const k = getComputedStyle(e); op *= Number(k.opacity); if (k.backgroundImage !== 'none' || op < 0.95 || /absolute|fixed|sticky/.test(k.position) || layered(e)) { bg = null; break; }
          const b = rgb(k.backgroundColor); if (b && b.a > 0.98) { bg = b; break; } if (b && b.a > 0.02) break; if (e === root || !e.parentElement) { bg = { r: 255, g: 255, b: 255, a: 1 }; }
        }
        if (bg) { const a = lum(fg); const b = lum(bg); info.ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); }
      }
      seen.set(el, info);
    }
    if (!info.ok) continue;
    parts.push(s); chars += s.length; fonts[info.font] = (fonts[info.font] || 0) + s.length;
    if (info.size < 11.5 && s.length > 2) { small += s.length; if (!smallSample && s.length > 12) smallSample = s.slice(0, 60); }
    if (info.ratio && s.length > 2) { judged += s.length; const need = info.size >= 24 || (info.size >= 18.6 && info.weight >= 700) ? 2.4 : 3; if (info.ratio < need && info.ratio > 1.15) { lowC += s.length; if (!lowSample && s.length > 10) lowSample = s.slice(0, 60); } }
  }
  const text = parts.join(' '); const low = text.toLowerCase();
  out.words = text.split(/\s+/).filter((w) => w.length > 1).length; out.text = text.slice(0, 20000);
  out.smallShare = chars ? small / chars : 0; out.smallSample = smallSample; out.lowContrast = judged > 200 ? lowC / judged : 0; out.lowSample = lowSample;
  out.font = Object.entries(fonts).sort((a, b) => b[1] - a[1])[0]?.[0] || '';

  // --- phone layout
  const vp = D.querySelector('meta[name="viewport" i]')?.content || '';
  out.viewport = vp; out.layoutWidth = root.clientWidth;
  const clipped = (el) => { for (let e = el.parentElement; e && e !== body; e = e.parentElement) { const o = getComputedStyle(e); if (/hidden|auto|scroll|clip/.test(o.overflowX)) return true; } return false; };
  const page = D.scrollingElement || root; const bx = getComputedStyle(body).overflowX; const hx = getComputedStyle(root).overflowX;
  out.scrollable = page.scrollWidth - root.clientWidth; // how far the page slides sideways
  if (/hidden|clip/.test(bx) || /hidden|clip/.test(hx)) { page.scrollLeft = 50; if (page.scrollLeft < 5) out.scrollable = 0; page.scrollLeft = 0; }
  let cut = 0; let cutSample = '';
  for (const el of body.querySelectorAll('h1,h2,h3,p,a,button,li,input,img')) {
    if (!isShown(el)) continue; const r = el.getBoundingClientRect(); if (r.width < 20 || r.height < 8 || r.top > 4000) continue;
    const c = getComputedStyle(el); if (/fixed/.test(c.position)) continue;
    if (r.right > root.clientWidth + 12 && r.left < root.clientWidth - 5 && r.left > -5 && r.width < root.clientWidth * 3 && !clipped(el)) { cut++; if (!cutSample) cutSample = txt(el.innerText || el.alt || el.tagName).slice(0, 50); }
  }
  out.cut = cut; out.cutSample = cutSample;

  // --- pictures
  const imgs = [...D.images].filter((i) => isShown(i) && i.getBoundingClientRect().width > 40); const broken = []; const fuzzy = []; let bigImgs = 0;
  for (const i of imgs) {
    const r = i.getBoundingClientRect(); const src = i.currentSrc || i.src || ''; if (!src || src.startsWith('data:')) continue;
    if (i.complete && i.naturalWidth === 0) { if (!/\.svg/i.test(src) && i.loading !== 'lazy') broken.push(src.slice(0, 160)); else if (i.loading === 'lazy' && r.top < W.innerHeight * 2) broken.push(src.slice(0, 160)); continue; }
    if (i.naturalWidth > 0 && r.width >= 280 && r.height >= 140) { bigImgs++; const fit = getComputedStyle(i).objectFit; const scale = fit === 'cover' ? Math.max(r.width / i.naturalWidth, r.height / i.naturalHeight) : fit === 'contain' || fit === 'none' ? 0 : r.width / i.naturalWidth; if (scale > 1.5 && !/\.svg/i.test(src)) { let real = i.naturalWidth; if (i.srcset || i.closest('picture')) { const t = new Image(); t.src = src; await Promise.race([t.decode().catch(() => {}), new Promise((ok) => setTimeout(ok, 3000))]); real = t.naturalWidth || 0; } /* srcset makes naturalWidth lie */ if (real && (scale * i.naturalWidth) / real > 1.5) fuzzy.push({ src: src.slice(0, 160), shown: Math.round(r.width), high: Math.round(r.height), real }); } }
  }
  // Text and pictures inside web components (Cargo and others) cannot be counted from outside.
  out.hiddenParts = [...D.querySelectorAll('*')].slice(0, 6000).filter((e) => e.shadowRoot).length;
  out.drawings = [...D.querySelectorAll('svg,canvas,video')].filter((e) => { const r = e.getBoundingClientRect(); return isShown(e) && r.width > 120 && r.height > 120; }).length;
  out.images = imgs.length; out.bigImages = bigImgs; out.broken = broken.slice(0, 8); out.fuzzy = fuzzy.slice(0, 5);
  out.bgPhotos = [...body.querySelectorAll('div,section,header,li,a,figure')].slice(0, 1500).filter((e) => { const b = getComputedStyle(e).backgroundImage; return /url\(/.test(b) && !/\.svg|data:/.test(b) && e.getBoundingClientRect().width > 250 && e.getBoundingClientRect().height > 150; }).length;

  // --- age of the build
  const gen = [...D.querySelectorAll('meta[name="generator" i]')].map((m) => m.content).join(' | ').slice(0, 200);
  const html = root.outerHTML; const tables = [...D.querySelectorAll('table')].filter((t) => isShown(t) && t.getBoundingClientRect().width > Math.min(500, vw * 0.5));
  const layoutTables = tables.filter((t) => t.querySelector('table') || ((t.querySelector('img,form,h1,h2') || /menu|nav|header|layout/i.test(t.id + t.className)) && !t.querySelector('th') && t.rows.length < 12 && t.getBoundingClientRect().height > 250));
  out.old = {
    generator: gen, layoutTables: layoutTables.length, fontTags: D.querySelectorAll('font').length, center: D.querySelectorAll('center').length,
    marquee: D.querySelectorAll('marquee,blink').length, frames: D.querySelectorAll('frameset,frame').length, flash: D.querySelectorAll('embed[src*=".swf" i],object[data*=".swf" i],param[value*=".swf" i],object[type*="flash" i]').length,
    bgcolor: D.querySelectorAll('[bgcolor]').length, jquery: W.jQuery?.fn?.jquery || '', bootstrap: (W.bootstrap?.Tooltip?.VERSION || W.jQuery?.fn?.tooltip?.Constructor?.VERSION || '').slice(0, 12),
    wp: /WordPress\s+([\d.]+)/i.exec(gen)?.[1] || '', builder: /wix\.com|wixstatic/.test(html) ? 'Wix' : /squarespace/i.test(gen + html.slice(0, 5000)) ? 'Squarespace' : /jimdo/i.test(html.slice(0, 20000)) ? 'Jimdo' : /webnode/i.test(html.slice(0, 20000)) ? 'Webnode' : /shopify/i.test(html.slice(0, 20000)) ? 'Shopify' : /wp-content/.test(html) ? 'WordPress' : '',
    quirks: D.compatMode === 'BackCompat', grid: 0, media: 0,
  };
  let rules = 0; let readable = D.styleSheets.length > 0;
  for (const sh of [...D.styleSheets]) { let list; try { list = sh.cssRules; } catch { readable = false; continue; } for (const r of list) { if (rules++ > 8000) break; if (r.type === 4 && /(max|min)-width|width\s*[<>]/.test(r.conditionText || r.media?.mediaText || '')) out.old.media++; } }
  out.old.cssReadable = readable; out.old.grid = [...body.querySelectorAll('div,section,main,ul,header,nav,footer')].slice(0, 800).filter((e) => /flex|grid/.test(getComputedStyle(e).display)).length;
  // Width of the real content block on a wide screen.
  if (vw >= 1200) { let l = vw; let r = 0; for (const e of body.querySelectorAll('p,h1,h2,h3,img,nav,ul,table')) { if (!isShown(e)) continue; const b = e.getBoundingClientRect(); if (b.width < 60 || b.height < 10 || b.width > vw * 1.2) continue; l = Math.min(l, Math.max(0, b.left)); r = Math.max(r, Math.min(vw, b.right)); } out.contentWidth = Math.max(0, Math.round(r - l)); let wide = 0; for (const e of body.children) { const b = e.getBoundingClientRect(); const c = getComputedStyle(e); if (b.width > vw * 0.95 && b.height > 40 && (c.backgroundImage !== 'none' || (rgb(c.backgroundColor)?.a || 0) > 0)) wide++; } out.wideBands = wide; }

  // --- navigation and links
  const A = [...D.querySelectorAll('a[href]')].slice(0, 1200).map((a) => ({ href: a.href, raw: a.getAttribute('href') || '', t: txt(a.innerText || a.getAttribute('aria-label') || a.title || a.querySelector('img')?.alt).slice(0, 80), shown: isShown(a), img: txt([...a.querySelectorAll('img')].map((i) => `${i.alt} ${(i.currentSrc || i.src).split('/').pop()}`).join(' ')).slice(0, 120) }));
  const btn = [...D.querySelectorAll('button,input[type=submit],input[type=button],[role=button]')].slice(0, 300).filter(isShown).map((b) => txt(b.innerText || b.value || b.getAttribute('aria-label')).slice(0, 60)).filter(Boolean);
  out.links = A; out.buttons = btn;
  const nav = D.querySelector('header nav, nav, #menu, .menu, #nav, .nav'); out.navTop = nav ? [...nav.querySelectorAll(':scope > ul > li > a, :scope > div > ul > li > a, :scope > a')].filter(isShown).length : 0;

  // --- what a customer needs
  out.tel = A.filter((a) => /^tel:/i.test(a.raw)).map((a) => a.raw.slice(4)).slice(0, 10); out.mailto = A.filter((a) => /^mailto:/i.test(a.raw)).map((a) => decodeURIComponent(a.raw.slice(7).split('?')[0])).slice(0, 10);
  out.whatsapp = A.some((a) => /wa\.me|whatsapp\.com/i.test(a.href));
  out.phoneText = (text.replace(/(BE|TVA|BTW|VAT|BCE|KBO|RPM|RPR)[\s.:°n-]*(BE)?[\s.-]*[01]\d{3}[\s.]?\d{3}[\s.]?\d{3}/gi, ' ').match(/(?:\+|00)\s?32[\s().\d/-]{7,16}\d|\(?\b0\d{1,3}\)?[\s./–-]{0,3}\d{2,3}(?:[\s./-]?\d{2,3}){1,3}\b|\b04\d{8}\b/g) || []).slice(0, 6).map(txt);
  out.emails = [...new Set((text.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,10}/gi) || []))].slice(0, 6);
  out.forms = [...D.forms].map((f) => { const fields = [...f.elements].filter((e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) && !/^(hidden|submit|button|image|reset|search)$/.test(e.type)); return { n: fields.length, area: fields.some((e) => e.tagName === 'TEXTAREA'), date: fields.some((e) => /date|time/.test(e.type) || /date|heure|datum|uur|time/i.test(e.name + e.id + (e.placeholder || ''))), file: fields.some((e) => e.type === 'file'), sel: fields.filter((e) => e.tagName === 'SELECT' || e.type === 'radio' || e.type === 'checkbox').length, mail: fields.some((e) => e.type === 'email' || /mail/i.test(e.name + e.id)), shown: isShown(f), sig: (f.className + ' ' + f.id + ' ' + f.action).slice(0, 160) }; }).slice(0, 12);
  out.frames = [...D.querySelectorAll('iframe')].map((f) => f.src || f.dataset.src || '').filter(Boolean).slice(0, 20);
  out.scripts = [...D.scripts].map((s) => s.src).filter(Boolean).slice(0, 80);
  out.h1 = [...D.querySelectorAll('h1')].map((h) => txt(h.innerText)).filter(Boolean).slice(0, 3); out.desc = D.querySelector('meta[name="description" i]')?.content?.trim().slice(0, 300) || '';
  out.noindex = /noindex/i.test([...D.querySelectorAll('meta[name="robots" i],meta[name="googlebot" i]')].map((m) => m.content).join(' ')); out.lang = (root.lang || '').slice(0, 5).toLowerCase();
  out.langs = [...new Set([...D.querySelectorAll('link[rel="alternate"][hreflang]')].map((l) => l.hreflang.slice(0, 2).toLowerCase()).concat(A.filter((a) => /^(fr|nl|en|de|français|francais|nederlands|english)$/i.test(a.t)).map((a) => a.t.slice(0, 2).toLowerCase())))].slice(0, 6);
  const ld = [...D.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent).join(' ').slice(0, 60000); out.ldHours = /openingHours/i.test(ld); out.ldLocal = /"@type"\s*:\s*\[?\s*"(?!WebSite|WebPage|Organization|BreadcrumbList|SearchAction|ImageObject|Person|ListItem|Article|SiteNavigationElement)[A-Z]/.test(ld); out.ldCart = /"@type"\s*:\s*"Product"/.test(ld) && /"offers"/.test(ld) && !/"@type"\s*:\s*\[?\s*"(Service|ProfessionalService|Locksmith|Plumber|Electrician|HVACBusiness|RoofingContractor|GeneralContractor|HousePainter|HomeAndConstructionBusiness|MovingCompany)"/.test(ld); // tradespeople mark themselves as a "product" to get stars in Google
  const days = /(lun(di|\.)?|mar(di|\.)|mer(credi|\.)|jeu(di|\.)?|ven(dredi|\.)?|sam(edi|\.)?|dim(anche|\.)?|ma(andag)?|di(nsdag)?|wo(ensdag)?|do(nderdag)?|vr(ijdag)?|za(terdag)?|zo(ndag)?|mon(day)?|tue(sday)?|wed(nesday)?|thu(rsday)?|fri(day)?|sat(urday)?|sun(day)?)\b/i;
  out.hours = /\b([01]?\d|2[0-3])\s?([:hu.]\s?[0-5]\d\s?(?:h|u|uur|am|pm)?|h|u|am|pm)\s?(-|–|—|à|a|tot|to|until|\/|>|→)\s?([01]?\d|2[0-4])\s?([:hu.]\s?[0-5]\d|h|u|am|pm)?/i.test(low) && days.test(low) || /(horaires?|heures d.ouverture|openingsuren|opening hours)/i.test(low) && /\d\s?[:hu]\s?\d\d/.test(low) || /\b(7j\/7|7\/7|24\/7|24h\/24|7 dagen op 7)\b/.test(low);
  out.prices = (text.match(/(€\s?\d+|\d+([.,]\d{1,2})?\s?(€|eur\b|euros?\b))/gi) || []).length;
  out.reviews = /(avis|reviews?|témoignages|testimonials|getuigenissen|beoordelingen)/i.test(low);
  // --- signs nobody looks after it
  const yearNow = new Date().getFullYear(); const foot = text.slice(-1500); const cy = [...foot.matchAll(/(?:©|\(c\)|copyright|tous droits réservés|alle rechten voorbehouden|all rights reserved)[^\d]{0,60}((?:19|20)\d{2})(?:\s?[-–]\s?((?:19|20)\d{2}))?/gi)].map((m) => Number(m[2] || m[1])).filter((y) => y >= 1995 && y <= yearNow + 1); out.copyright = cy.length ? Math.max(...cy) : 0;
  const ph = /(lorem ipsum[^.]{0,40}|just another wordpress site|un site utilisant wordpress|hello world!|your (title|text|content|address) here|votre (titre|texte|slogan) ici|insert (your )?text|texte à insérer|this is a sample page|cliquez ici pour (ajouter|modifier) (ce|votre|du|un|le) (texte|titre|contenu)|click here to (add|edit) (this|your|a) (text|title|content)|double[- ]cliquez (ici )?pour|add your text here|123 main st|example@|info@(mysite|monsite|example)|\+?123[- ]?456[- ]?7890?)/i.exec(text); out.placeholder = ph ? ph[0].slice(0, 60) : '';
  const cv = /[^.!?]{0,60}(((covid|corona)(?:[- ]?19|virus)?[^.!?]{0,60}(masque|mesures|maatregelen|règles|regels|protocole|rouvr|heropen|réouverture|sanitaire|fermé|gesloten))|((masque|mesures|maatregelen|règles|regels|protocole|réouverture|suite au|suite à la|wegens)[^.!?]{0,60}(covid|corona))|masque obligatoire|mondmasker verplicht|mesures sanitaires|coronamaatregelen)[^.!?]{0,60}/i.exec(text); out.covid = cv ? txt(cv[0]).slice(0, 120) : '';
  out.years = [...new Set((text.match(/\b(19[9]\d|20[0-3]\d)\b/g) || []).map(Number))].filter((y) => y <= yearNow + 1).sort().slice(-6);
  out.privacy = A.some((a) => /(privacy|confidentialit|vie privée|rgpd|gdpr|mentions légales|legal|cookie|gegevensbescherming|conditions)/i.test(a.t + ' ' + a.href)) || /(politique de confidentialité|privacybeleid|privacyverklaring)/i.test(low);
  out.vat = /\b(BE\s?)?[01]\d{3}[\s.]?\d{3}[\s.]?\d{3}\b/.test(text.replace(/\b0[1-9]\d{0,2}[\s./]\d{2,3}([\s./]\d{2}){2,3}\b/g, ' '));
  out.cart = btn.some((b) => /^(shopping )?(cart|panier|winkelmand|basket)( icon)?$/i.test(b)) && /(€\s?\d|\d\s?€)/.test(text) || A.some((a) => a.shown && (/\/(cart|panier|winkelwagen|winkelmand|checkout|basket)\b/i.test(a.href) || /^(panier|winkelmand(je)?|winkelwagen|cart|basket)\b/i.test(a.t))) || [...btn, ...A.map((a) => a.t)].some((t) => /(ajouter au panier|in winkelmand|toevoegen aan winkel|add to (cart|basket|bag))/i.test(t)) || out.ldCart;
  return out;
}
