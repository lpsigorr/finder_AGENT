// Step 4: turn measurements into problems a shop owner understands, and decide: call, take a look, or leave alone.
// Every problem carries what was measured, and one neutral sentence to say on the phone (never "your site is ugly").
import { SECTOR } from './sectors.js';
import { clamp } from './util.js';

const CAP = { phone: 38, look: 34, trust: 22, speed: 10, customers: 32, upkeep: 22 };
export const GROUP = { phone: 'On a phone', look: 'Look', trust: 'Trust', speed: 'Speed', customers: 'Getting customers', upkeep: 'Upkeep', site: 'Website' };
const ver = (v) => String(v || '').split('.').map((x) => parseInt(x, 10) || 0);
const below = (v, M, m = 0) => { const [a, b = 0] = ver(v); return !!v && (a < M || (a === M && b < m)); };
const pct = (n) => `${Math.round(n * 100)}%`;

export function findings(f, sectorId, extra = {}) {
  const S = SECTOR[sectorId] || SECTOR.other; const P = f.phone; const D = f.desktop; const pages = [P, ...f.inner]; const any = (fn) => pages.some(fn) || fn(D);
  const opaque = (P.hiddenParts > 0 || D.hiddenParts > 0) && Math.max(P.words, D.words) < 80; // built from parts that cannot be read from outside: nothing may be called missing
  const out = []; const year = new Date().getFullYear(); const add = (id, group, level, points, title, seen, fr, nl, en) => out.push({ id, group, level, points, title, seen, say: { fr, nl, en } });

  // --- phone
  const wide = P.layoutWidth > 600;
  if (wide) add('not_mobile', 'phone', 3, 38, 'Not made for phones', `The page opens ${P.layoutWidth}px wide on a 390px screen${P.viewport ? '' : ' (no mobile setting at all)'}`, 'sur GSM, il faut zoomer pour lire', 'op gsm moet men inzoomen om iets te lezen', 'on a phone you have to zoom in to read it');
  else {
    if (P.scrollable > 24) add('sideways', 'phone', P.scrollable > 80 && P.cut ? 3 : 2, P.scrollable > 80 && P.cut ? 24 : P.cut ? 14 : 8, 'Slides sideways on a phone', `Content is ${Math.round(P.scrollable)}px wider than the screen${P.cutSample ? `, for example "${P.cutSample}"` : ''}`, 'sur GSM, la page dépasse de l\'écran', 'op gsm loopt de pagina buiten het scherm', 'on a phone the page runs off the screen');
    else if (P.cut >= 3) add('cut', 'phone', 2, 12, 'Content cut off on a phone', `${P.cut} elements run past the edge of the screen${P.cutSample ? `, for example "${P.cutSample}"` : ''}`, 'sur GSM, une partie du contenu est coupée', 'op gsm valt een deel van de inhoud weg', 'on a phone part of the content is cut off');
    if (P.smallShare > 0.3) add('small_text', 'phone', 2, P.smallShare > 0.55 ? 20 : 12, 'Tiny text on a phone', `${pct(P.smallShare)} of the text is smaller than 12px`, 'sur GSM, le texte est très petit', 'op gsm is de tekst heel klein', 'on a phone the text is very small');
  }
  if (!any((p) => p.tel.length || p.whatsapp) && any((p) => p.phoneText.length)) add('no_tap_call', 'phone', 1, 6, 'Phone number cannot be tapped', `The number is written as plain text (${[...pages, D].find((p) => p.phoneText.length).phoneText[0]})`, 'sur GSM, on ne peut pas appuyer sur le numéro pour appeler', 'op gsm kan men niet op het nummer tikken om te bellen', 'on a phone you cannot tap the number to call');

  // --- look and age
  const o = D.old; const old = []; let age = 0; const sign = (n, t) => { age += n; old.push(t); };
  if (o.frames) sign(6, 'built with frames'); if (o.flash) sign(6, 'uses Flash, which no browser opens any more'); if (o.marquee) sign(3, 'scrolling or blinking text');
  if (o.layoutTables) sign(4, 'laid out with tables'); if (o.fontTags + o.center >= 5) sign(3, 'code from before 2010 (font and center tags)'); if (o.bgcolor >= 3) sign(1, 'colours set the old way');
  if (/frontpage|iweb|dreamweaver|word\b|publisher|namo|webplus|golive|mobirise\s*v?[1-3]\b|webacappella|joomla! 1\.|xara/i.test(o.generator)) sign(4, `made with ${o.generator.split('|')[0].trim().slice(0, 40)}`);
  if (below(o.wp, 5)) sign(3, `WordPress ${o.wp} (2018 or older)`); else if (below(o.wp, 6)) sign(1, `WordPress ${o.wp}`);
  if (below(o.jquery, 1, 9)) sign(2, `jQuery ${o.jquery} (2012 or older)`); if (below(o.bootstrap, 3)) sign(2, `Bootstrap ${o.bootstrap} (2013 or older)`);
  if (D.contentWidth && D.contentWidth <= 1010 && !D.wideBands && o.cssReadable && D.words > 30 && (wide || !o.media)) sign(wide ? 3 : 2, `narrow fixed layout (${D.contentWidth}px on a 1440px screen)`);
  if (/^(times|times new roman|serif)$/.test(D.font) && D.words > 40 && o.media < 2) sign(2, 'default browser font'); if (/comic sans|papyrus|curlz/.test(D.font)) sign(3, `${D.font} font`);
  if (wide && o.grid < 3 && D.words > 30) sign(1, 'no modern layout');
  if (age >= 6) add('dated', 'look', 3, 30, 'Built in an old way', old.join(', '), 'la mise en page date d\'avant les smartphones', 'de opmaak dateert van voor de smartphones', 'the layout dates from before smartphones');
  else if (age >= 3) add('dated', 'look', 2, 18, 'Dated layout', old.join(', '), 'la mise en page n\'est plus adaptée aux écrans d\'aujourd\'hui', 'de opmaak past niet meer bij de schermen van vandaag', 'the layout no longer fits today\'s screens');
  const lc = Math.max(P.lowContrast, D.lowContrast); if (lc > 0.18) add('contrast', 'look', 2, 10, 'Text hard to read', `${pct(lc)} of the text has too little contrast${P.lowSample || D.lowSample ? `, for example "${P.lowSample || D.lowSample}"` : ''}`, 'certains textes se lisent mal sur leur fond', 'sommige teksten zijn moeilijk leesbaar op hun achtergrond', 'some of the text is hard to read on its background');
  if (D.fuzzy.length) add('fuzzy', 'look', D.fuzzy.length > 1 ? 2 : 1, D.fuzzy.length > 1 ? 10 : 5, 'Blurry pictures', `${D.fuzzy.length} picture${D.fuzzy.length > 1 ? 's' : ''} stretched, for example a picture of ${D.fuzzy[0].real}px wide enlarged to fill ${D.fuzzy[0].shown}px by ${D.fuzzy[0].high || '?'}px`, 'certaines photos sont floues sur grand écran', 'sommige foto\'s zijn wazig op een groot scherm', 'some photos are blurry on a large screen');
  if (D.navTop > 9) add('nav', 'look', 1, 5, 'Crowded menu', `${D.navTop} items in the main menu`, 'le menu a beaucoup d\'entrées, on s\'y perd un peu', 'het menu heeft veel items, men raakt wat de weg kwijt', 'the menu has many items and it is easy to get lost');
  if (!opaque && D.images + D.bgPhotos + (D.drawings || 0) === 0 && P.images + P.bgPhotos + (P.drawings || 0) === 0 && ['showing', 'booking', 'menu'].includes(S.job)) add('no_photos', 'look', 2, 12, 'No photos at all', 'Not one picture on the home page', 'on ne voit aucune photo de votre travail', 'er staat geen enkele foto van uw werk op', 'there is not a single photo of your work');

  // --- trust
  if (extra.certWhy) add('bad_cert', 'trust', 3, 22, 'Browser shows a security warning', `The ${extra.certWhy}`, 'Chrome affiche un avertissement de sécurité quand on l\'ouvre', 'Chrome toont een beveiligingswaarschuwing als je hem opent', 'Chrome shows a security warning when you open it');
  else if (f.httpOnly) add('no_https', 'trust', 3, 20, 'Marked "Not secure"', 'The site has no https', 'Chrome affiche « non sécurisé » quand on l\'ouvre', 'Chrome toont "niet beveiligd" als je hem opent', 'Chrome says "not secure" when you open it');
  else if (f.noRedirect) add('http_open', 'trust', 1, 4, 'Also opens without https', 'The http:// address does not switch to the secure one', 'l\'ancienne adresse s\'ouvre encore en « non sécurisé »', 'het oude adres opent nog als "niet beveiligd"', 'the old address still opens as "not secure"');
  const bl = f.brokenLinks.length; const keyLink = f.brokenLinks.find((l) => l.key); if (bl) add('broken_links', 'trust', keyLink ? 3 : bl > 1 ? 2 : 1, keyLink ? 20 : Math.min(14, 6 + bl * 3), keyLink ? `The "${keyLink.label}" link leads to an error page` : bl > 1 ? `${bl} links lead to an error page` : 'A link leads to an error page', f.brokenLinks.slice(0, 3).map((l) => `"${l.label}"`).join(', '), `le lien « ${(keyLink || f.brokenLinks[0]).label} » mène à une page d'erreur`, `de link "${(keyLink || f.brokenLinks[0]).label}" leidt naar een foutpagina`, `the link "${(keyLink || f.brokenLinks[0]).label}" leads to an error page`);
  const bi = new Set([...P.broken, ...D.broken]).size; if (bi) add('broken_images', 'trust', bi > 1 ? 2 : 1, Math.min(14, 6 + bi * 3), `${bi} picture${bi > 1 ? 's do' : ' does'} not load`, [...P.broken, ...D.broken][0].split('/').pop().slice(0, 60), 'certaines photos ne s\'affichent pas', 'sommige foto\'s worden niet getoond', 'some pictures do not load');
  if (!any((p) => p.privacy) && any((p) => p.forms.some((x) => x.n >= 2))) add('no_privacy', 'trust', 1, 4, 'No privacy page', 'There is a form but no privacy or legal page was found', 'il manque la page sur la vie privée, obligatoire avec un formulaire', 'de privacypagina ontbreekt, die is verplicht bij een formulier', 'the privacy page that goes with the form is missing');

  // --- speed (simulated 4G phone)
  const mb = P.bytes / 1048576; if (P.lcp > 4500) add('slow', 'speed', P.lcp > 7000 ? 2 : 1, P.lcp > 7000 ? 10 : 7, 'Slow on a phone', `The main content takes ${(P.lcp / 1000).toFixed(1)} seconds on a 4G connection${mb > 5 ? ` (${mb.toFixed(0)} MB)` : ''}`, 'il met longtemps à charger sur GSM', 'hij laadt traag op gsm', 'it takes a long time to load on a phone'); else if (mb > 10) add('heavy', 'speed', 1, 5, 'Very heavy page', `${mb.toFixed(0)} MB to open the home page`, 'la page est lourde à charger sur GSM', 'de pagina is zwaar om te laden op gsm', 'the page is heavy to load on a phone');

  // --- what a customer of this kind of business needs
  const w = S.wants; const bk = f.booking; const snack = /fast_food|friterie|sandwich|food_stand|snack|food_truck/.test(extra.category || '');
  if (w.includes('booking') && !snack) {
    if (bk.state === 'none' && !opaque) add('no_booking', 'customers', S.job === 'booking' ? 3 : 2, S.job === 'booking' ? 26 : 14, S.job === 'menu' ? 'No online reservation' : 'No online booking', bk.via ? `Booking goes by ${bk.via}` : `No booking button, calendar or form on the ${f.pagesRead} pages read`, 'vos clients ne peuvent pas réserver en ligne, ils doivent appeler', 'klanten kunnen niet online reserveren, ze moeten bellen', 'customers cannot book online, they have to call');
    else if (bk.state === 'form' && S.job === 'booking' && !['garage', 'lessons', 'driving', 'therapy'].includes(S.id)) add('form_only', 'customers', 1, 8, 'Contact form but no booking calendar', 'Customers write and wait for an answer', 'vos clients peuvent écrire, mais pas choisir une heure en ligne', 'klanten kunnen een bericht sturen, maar geen uur kiezen', 'customers can write, but cannot pick a time online');
  }
  const hasForm = any((p) => p.forms.some((x) => x.n >= 2 && (x.area || x.mail))) || any((p) => /typeform|jotform|forms\.gle|docs\.google\.com\/forms|hsforms|tally\.so|cognito/i.test((p.frames || []).join(' '))) || ['yes', 'unclear'].includes(bk.state);
  if ((w.includes('form') || !w.includes('booking')) && !opaque && !hasForm && !f.formMaybe && !['restaurant', 'cafe', 'food'].includes(S.id) && !out.some((x) => x.id === 'no_booking')) { const q = ['trade', 'roofing', 'moving', 'cleaning', 'catering', 'maker', 'design', 'photo'].includes(S.id); add('no_form', 'customers', 2, q ? 18 : 12, q ? 'No quote request form' : 'No contact form', `None found on the ${f.pagesRead} pages read`, q ? 'vos clients ne peuvent pas demander un devis en ligne' : 'il n\'y a pas de formulaire pour vous écrire', q ? 'klanten kunnen geen offerte aanvragen via de site' : 'er is geen formulier om u te schrijven', q ? 'customers cannot ask for a quote online' : 'there is no form to write to you'); }
  const skipped = (...k) => (f.missed || []).some((m) => k.includes(m));
  if (w.includes('hours') && !opaque && !skipped('hours', 'contact') && !any((p) => p.hours || p.ldHours)) add('no_hours', 'customers', 1, 7, 'Opening hours not found', `Not on the ${f.pagesRead} pages read`, 'je n\'ai pas trouvé vos horaires sur le site', 'ik vond uw openingsuren niet op de site', 'I could not find your opening hours on the site');
  if (w.includes('menu') && S.id === 'restaurant') { if (f.menuPdf && !any((p) => p.want === 'menu' && p.words > 80 && p.prices > 4)) add('menu_pdf', 'customers', 1, 8, 'Menu is a PDF', f.menuPdf.split('/').pop().slice(0, 60), 'la carte est un PDF, difficile à lire sur GSM', 'de kaart is een pdf, lastig te lezen op gsm', 'the menu is a PDF, which is hard to read on a phone'); else if (!extra.has?.menu && !any((p) => p.prices > 6)) add('no_menu', 'customers', 2, 12, 'No menu online', 'No menu page and no list of prices', 'on ne trouve pas la carte sur le site', 'de kaart staat niet op de site', 'the menu is not on the site'); }
  if (w.includes('gallery') && !extra.has?.gallery && D.bigImages + D.bgPhotos + f.inner.reduce((n, p) => n + p.bigImages, 0) < 3 && !out.some((x) => x.id === 'no_photos')) add('no_gallery', 'customers', 2, 12, 'Work is not shown', 'No gallery and fewer than three large photos', 'on ne voit presque pas vos réalisations', 'men ziet bijna niets van uw werk', 'customers can hardly see your work');
  if (!opaque && !skipped('contact') && !any((p) => p.tel.length || p.phoneText.length)) add('no_phone', 'customers', 2, 10, 'No phone number', `Not on the ${f.pagesRead} pages read`, 'je n\'ai pas trouvé votre numéro sur le site', 'ik vond uw nummer niet op de site', 'I could not find your number on the site');

  // --- upkeep and Google
  if (P.placeholder || D.placeholder) add('placeholder', 'upkeep', 3, 18, 'Template text left on the site', `"${P.placeholder || D.placeholder}"`, 'il reste du texte d\'exemple sur le site', 'er staat nog voorbeeldtekst op de site', 'there is still sample text on the site');
  if (any((p) => p.covid)) add('covid', 'upkeep', 2, 14, 'Covid notice still online', `"${[P, ...f.inner, D].find((p) => p.covid).covid}"`, 'il y a encore un message sur le covid', 'er staat nog een covidbericht op', 'there is still a covid notice on it');
  if (P.noindex || D.noindex) add('noindex', 'upkeep', 3, 20, 'Hidden from Google', 'The site tells Google not to show it (noindex)', 'un réglage empêche Google d\'afficher le site', 'een instelling verhindert dat Google de site toont', 'a setting stops Google from showing the site');
  if (!opaque && D.words < 60 && P.words < 60) add('thin', 'upkeep', 2, 14, 'Almost empty home page', `${Math.max(D.words, P.words)} words`, 'il y a très peu d\'informations sur la page d\'accueil', 'er staat heel weinig informatie op de startpagina', 'there is very little information on the home page');
  const t = D.title || P.title; if (!t || /^(home|accueil|index|untitled.*|welcome|bienvenue|welkom|startpagina|my site|mon site|page d.accueil|new page)$/i.test(t)) add('title', 'upkeep', 1, 6, 'No real title in Google', t ? `The title is "${t}"` : 'The page has no title', 'sur Google, la page n\'a pas de vrai titre', 'in Google heeft de pagina geen echte titel', 'in Google the page has no real title');
  else if (!P.desc && !D.desc) add('desc', 'upkeep', 1, 4, 'No description for Google', 'The short text under the link is missing', 'sur Google, il manque le petit texte sous le lien', 'in Google ontbreekt het tekstje onder de link', 'in Google the short text under the link is missing');
  // An old copyright year alone proves nothing, so it only adds weight to other signs.
  const c = Math.max(P.copyright, D.copyright); const stale = f.updated ? (Date.now() - Date.parse(f.updated)) / 31557600000 : 0;
  if (c && year - c >= 4) add('copyright', 'upkeep', 1, year - c >= 7 ? 8 : 5, `Footer says ${c}`, stale >= 3 ? `Last change in the site map: ${f.updated}` : 'Small sign that nobody updates it', `en bas de page, il est encore écrit ${c}`, `onderaan staat nog ${c}`, `the bottom of the page still says ${c}`);
  else if (stale >= 4) add('stale', 'upkeep', 1, 6, 'Not updated for years', `Last change in the site map: ${f.updated}`, 'le site n\'a plus bougé depuis quelques années', 'de site is al enkele jaren niet meer aangepast', 'the site has not changed for a few years');
  if (extra.builder) add('free_address', 'trust', 2, 16, 'Free web address', extra.builder, 'l\'adresse du site n\'est pas à votre nom', 'het webadres staat niet op uw eigen naam', 'the web address is not your own name');
  return out.sort((a, b) => b.level - a.level || b.points - a.points);
}

export function goods(f) {
  const g = []; const P = f.phone; const any = (fn) => [P, ...f.inner, f.desktop].some(fn);
  if (P.layoutWidth <= 600 && P.scrollable <= 24) g.push('Fits a phone screen'); if (!f.httpOnly) g.push('Secure address'); if (f.booking.state === 'yes') g.push(`Online booking (${f.booking.via})`);
  if (any((p) => p.tel.length)) g.push('Number can be tapped'); if (P.lcp && P.lcp < 2500) g.push('Loads fast'); if (any((p) => p.forms.some((x) => x.n >= 2))) g.push('Has a form'); if ((f.desktop.langs || []).length > 1) g.push(`Languages: ${f.desktop.langs.join(', ').toUpperCase()}`);
  return g;
}

export function needOf(list) { const by = {}; for (const x of list) by[x.group] = (by[x.group] || 0) + x.points; return clamp(Math.round(Object.entries(by).reduce((n, [g, v]) => n + Math.min(v, CAP[g] ?? 20), 0)), 0, 100); }

/** call = put it in the call list. look = borderline, Igor decides with one glance. fine = leave alone. */
export function decide(list, minNeed = 30) {
  const need = needOf(list); const big = list.filter((x) => x.level === 3).length;
  if (big || need >= minNeed) return { verdict: 'call', need: big ? Math.max(need, 40) : need }; if (need >= minNeed * 0.6) return { verdict: 'look', need }; return { verdict: 'fine', need };
}

export const SITE_CASES = {
  none: { need: 88, title: 'No website found', fr: 'je n\'ai pas trouvé votre site internet', nl: 'ik heb uw website niet gevonden', en: 'I could not find your website' },
  social: { need: 86, title: 'Only social media or a booking page', fr: 'je n\'ai pas trouvé de vrai site, seulement votre page', nl: 'ik vond geen echte website, enkel uw pagina', en: 'I could not find a real website, only your page' },
  dead: { need: 94, title: 'Website does not open', fr: 'votre site ne s\'ouvre plus', nl: 'uw website opent niet meer', en: 'your website no longer opens' },
  parked: { need: 94, title: 'Website address shows an empty or expired page', fr: 'votre adresse internet affiche une page vide', nl: 'uw webadres toont een lege pagina', en: 'your web address shows an empty page' },
  building: { need: 80, title: 'Website still "under construction"', fr: 'votre site affiche encore « en construction »', nl: 'uw website zegt nog "in aanbouw"', en: 'your website still says "under construction"' },
};
/** Order of the call list: how much they need it, how easily they can be reached, how sure we are they are in business. */
export function rank(b, need) {
  const reach = b.phone_kind === 'mobile' ? 20 : b.phone_kind === 'landline' ? 17 : b.phone ? 6 : b.email ? 7 : 2;
  const alive = clamp((b.confidence ?? 0.6) * 13 + (b.socials?.length ? 4 : 0) + (b.hours ? 2 : 0) + ((b.source || '').includes('+') ? 2 : 0), 0, 20);
  return clamp(Math.round(need * 0.6 + reach + alive), 0, 100);
}
