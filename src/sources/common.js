// Turns a raw record from any source into one clean business, or says why it is left out.
import { classify, CHAINS, CHAIN_EXACT, SECTORS } from '../sectors.js';
import { ascii, cleanUrl, hostOf, nameWords, normName, parseEmail, parsePhone, rootDomain, titleCase } from '../util.js';
import { AREAS, inArea } from '../config.js';

export const SOCIAL = /(^|\.)(facebook\.com|fb\.com|fb\.me|instagram\.com|tiktok\.com|twitter\.com|x\.com|linkedin\.com|youtube\.com|youtu\.be|pinterest\.[a-z.]+|threads\.net|snapchat\.com|wa\.me|whatsapp\.com|t\.me)$/;
// A page on someone else's platform: useful to customers, but not a website of their own.
export const PLATFORM = /(^|\.)(linktr\.ee|linkin\.bio|beacons\.ai|taplink\.cc|bio\.site|planity\.com|salonkee\.(be|lu|com)|treatwell\.(be|nl|com|fr|co\.uk)|fresha\.com|booksy\.com|reservio\.com|setmore\.com|simplybook\.(me|it)|calendly\.com|optios\.net|barberbooking\.com|ubereats\.com|deliveroo\.(be|com|fr)|takeaway\.com|just-eat\.[a-z.]+|tripadvisor\.[a-z.]+|thefork\.(be|com|nl)|lafourchette\.com|restaurantguru\.com|sluurpy\.[a-z]+|goldenpages\.be|pagesdor\.be|goudengids\.be|infobel\.com|yelp\.[a-z.]+|foursquare\.com|doctoranytime\.be|doctena\.(be|lu)|rosa\.be|progenda\.be|booking\.com|airbnb\.[a-z.]+|immoweb\.be|google\.[a-z.]+|goo\.gl|g\.page|maps\.app\.goo\.gl|bit\.ly|houzz\.[a-z.]+|trustup\.be|trustlocal\.be|solvari\.be|companyweb\.be|openingsuren\.[a-z.]+|cylex[a-z.-]*|europages\.[a-z.]+|kompass\.com|groupon\.be|autoscout24\.be|2ememain\.be|2dehands\.be|etsy\.com|mindbodyonline\.com|classpass\.com|page\.link|heures\.be|hours\.be|homeproved\.com|fixico\.be|meilleurcoiffeur\.com|cybo\.com|pappers\.be|mappy\.com|centralepneus\.be|tafsquare\.com|top10massage\.be|sortlist\.[a-z.]+|bobex\.be|ringtwice\.be|listminut\.be|menulist\.menu|menuweb\.menu)$/;
// Free addresses from a website builder: a real page, but without an own domain.
export const BUILDER = /(^|\.)(wixsite\.com|jimdo(site|free)?\.com|webnode\.[a-z.]+|weebly\.com|wordpress\.com|blogspot\.[a-z.]+|business\.site|sites\.google\.com|godaddysites\.com|square\.site|squarespace\.com|strikingly\.com|site123\.me|e-monsite\.com|over-blog\.com|carrd\.co|yolasite\.com|webador\.[a-z.]+|canva\.site|my\.canva\.site|ueniweb\.com|negocio\.site|eatbu\.com|metro\.(bar|biz|rest)|webflow\.io|myshopify\.com|free\.fr|skynetblogs\.be)$/;
export const kindOfUrl = (url) => { const h = hostOf(url); return !h ? 'none' : SOCIAL.test(h) ? 'social' : PLATFORM.test(h) ? 'platform' : BUILDER.test(h) ? 'builder' : 'own'; };

const PUBLIC_NAME = /\b(permanent mission|delegation|speelplein|accueillante d|garderie|opvang|children s home|children's home|kinderdag|asbl|vzw|aisbl|ivzw|commune|gemeente|ministere|ministerie|spf|fod|cpas|ocmw|mutualite|mutualiteit|ecole communale|gemeenteschool|paroisse|parochie|universite|universiteit|ambassade|embassy|consulat|federation|syndicat|vakbond)\b/;

// A directory's category is often wrong or vague; the name usually is not.
const BY_NAME = [['roofing', /\b(toitures?|toiturier|couvreurs?|couverture|dakwerken?|dakdekker|roofing)\b/], ['hair', /(coiff|\bhair|barber|barbier|kapsalon|kapper|\btif)/], ['tattoo', /tattoo|tatouage/], ['driving', /(auto[- ]?ecole|rijschool|permis de conduire)/],
  ['garage', /\b(garage|carrosserie|carwash|pneus?|banden)\b/], ['restaurant', /\b(restaurant|resto|brasserie|pizzeria|trattoria|bistrot?|friterie|frituur|snack|pasta|pizza|sushi|tacos?|burgers?|traiteur asiatique)\b/], ['beauty', /\b(beauty|beaute|esthetique|institut|nails?|ongles)\b/], ['wellness', /\b(massages?|spa|wellness)\b/],
  ['trade', /\b(electric\w*|elektr\w*|plomb\w*|loodgiet\w*|chauffage\w*|renov\w*|peint\w*|schilder\w*|menuis\w*|schrijnwerk\w*|carrelage|parquets?|jardin\w*|tuin\w*|construct\w*|bouw\w*)\b/], ['cleaning', /\b(nettoyage|cleaning|schoonmaak|titres[- ]services)\b/], ['moving', /\b(demenage\w*|verhui\w*|taxis?)\b/], ['food', /\b(boulangerie|patisserie|boucherie|bakkerij|slagerij|chocolat\w*)\b/], ['catering', /\b(traiteur|catering)\b/],
  ['vet', /\b(veterinaire|dierenarts)\b/], ['dental', /\b(dentiste?|tandarts|dental)\b/], ['therapy', /\b(kine\w*|osteo\w*|psycholog\w*|podolog\w*)\b/], ['legal', /\b(avocats?|advoca\w*|notaire|notaris)\b/], ['realestate', /\b(immo\w*|vastgoed)\b/], ['fitness', /\b(yoga|pilates|fitness|boxing|boxe|gym)\b/], ['photo', /\b(photo\w*|fotograf\w*)\b/], ['design', /\b(architect\w*)\b/], ['optician', /\b(optic\w*|optiek)\b/]];
const VAGUE = /^(professional_service|legal_service|b2b_service|home_service|food_delivery_service|service|business|rental_service|design_service|travel_service|party_and_event_planning)$/;
const STRONG = new Set(['roofing', 'hair', 'tattoo', 'driving']); // clear enough to overrule a directory
export function sectorByName(name, sector, category) {
  const plain = ascii(name).toLowerCase(); const named = BY_NAME.find(([, re]) => re.test(plain)); if (!named) return sector;
  return sector === 'other' || VAGUE.test(category || '') || (STRONG.has(named[0]) && ['beauty', 'trade', 'wellness', 'agency', 'hair'].includes(sector)) ? named[0] : sector;
}
const GENERIC = new Set('restaurant snack bar cafe coiffeur coiffure barber barbershop garage salon institut beauty pizzeria pizza friterie kebab electricien plombier peintre nails spa massage hotel bureau atelier store shop services service'.split(' '));
export function clean(raw, { area, cfg, strict = true }) {
  const name = titleCase(raw.name || '').replace(/\s+/g, ' ').slice(0, 120);
  if (normName(name).length < 2 || nameWords(name).every((w) => /^\d+$/.test(w) || (strict && GENERIC.has(w) && nameWords(name).length === 1))) return { skip: 'no usable name' };
  if (strict && / \/ /.test(name)) return { skip: 'register entry, not a shop name' };
  const plain = ascii(name).toLowerCase();
  if (PUBLIC_NAME.test(plain)) return { skip: 'public body or association' };
  if (raw.brand || CHAINS.test(plain) || CHAIN_EXACT.test(nameWords(name).join(' '))) return { skip: 'chain' };
  if (cfg.skipNames.some((n) => plain.includes(ascii(n).toLowerCase()))) return { skip: 'on your skip list' };
  if (/closed/.test(raw.status || '')) return { skip: 'closed' };
  let sector = raw.sector;
  if (!sector) { const c = classify(raw.cats, raw.osmTags); if (c.skip) return { skip: c.skip }; sector = c.sector; }
  sector = sectorByName(name, sector, raw.cats?.[0]) || sector;
  if (!SECTORS.some((s) => s.id === sector)) sector = 'other';
  if (cfg.skipSectors.includes(sector)) return { skip: 'sector switched off' };
  if (cfg.onlySectors.length && !cfg.onlySectors.includes(sector)) return { skip: 'sector switched off' };
  const postcode = /\b[1-9]\d{3}\b/.exec(raw.postcode || '')?.[0] || '';
  if (strict && area && postcode && !inArea(area, postcode)) return { skip: 'outside the area' };
  if (strict && area && !postcode) { const [w, s, e, n] = AREAS[area].box; if (raw.lon != null && (raw.lon < w || raw.lon > e || raw.lat < s || raw.lat > n)) return { skip: 'outside the area' }; }

  let phone = null; for (const p of raw.phones || []) { const x = parsePhone(p); if (x && (!phone || (x.kind === 'mobile' && phone.kind !== 'mobile'))) phone = x; }
  let mail = null; for (const e of raw.emails || []) { const x = parseEmail(e); if (x && (!mail || (mail.free && !x.free))) mail = x; }
  const socials = new Set(); let site = '';
  for (const u of [...(raw.socials || []), ...(raw.websites || [])]) {
    const c = cleanUrl(u); if (!c) continue; const k = kindOfUrl(c);
    if (k === 'social' || k === 'platform') socials.add(c); else if (!site || (kindOfUrl(site) === 'builder' && k === 'own')) site = c;
  }
  if (strict && !phone && !mail && !site) return { skip: 'no phone, email or site' };
  if (strict && phone?.kind === 'foreign' && !site) return { skip: 'foreign number' };
  // Weak evidence that the business exists: one register line, no website, no social page.
  if (strict && (raw.confidence ?? 1) < 0.55 && !site && !socials.size) return { skip: 'weak evidence it is open' };
  return { biz: {
    name, sector, category: raw.cats?.[0] || raw.category || '', area: area || '', address: titleCase(raw.address || ''), postcode, locality: titleCase(raw.locality || ''),
    lat: raw.lat ?? null, lon: raw.lon ?? null, phone: phone?.e164 || null, phone_kind: phone?.kind || null, phone_show: phone?.display || null, email: mail?.email || null,
    socials: [...socials].slice(0, 6), listed_site: site || null, site_root: site && kindOfUrl(site) === 'own' ? rootDomain(site) : null,
    confidence: raw.confidence ?? 0.7, source: raw.source, source_ref: raw.ref || null, hours: raw.hours || null, note: raw.note || '',
  } };
}

/** Names or websites used by many branches are chains, whatever they are called. */
export function dropChains(list, max = 3) {
  const names = new Map(); const roots = new Map(); const bump = (m, k) => k && m.set(k, (m.get(k) || 0) + 1);
  for (const b of list) { bump(names, `${normName(b.name)}`); bump(roots, b.site_root); }
  const generic = (b) => normName(b.name).length < 6;
  return list.filter((b) => (generic(b) || names.get(normName(b.name)) <= max) && (!b.site_root || roots.get(b.site_root) <= max));
}
