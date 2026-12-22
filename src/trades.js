// The Trades list: tradespeople who lose jobs because nobody answers. Same businesses and same visit as the Websites list,
// other questions: can a customer send a request when the boss is on a roof, and does anything answer?
import { ascii, clamp, parsePhone } from './util.js';

const K = (id, label, name, cat, fr, nl, en) => ({ id, label, name, cat, who: { fr, nl, en } });
// First match wins: the name is read before the category, because directories mix trades up.
export const KINDS = [
  K('roofer', 'Roofer', /\b(toit\w*|couvreurs?|couverture|dakwerk\w*|dakdekk\w*|roof\w*|zingu\w*)\b/, /roof|gutter/, 'les couvreurs', 'dakwerkers', 'roofers'),
  K('plumber', 'Plumber', /\b(plomb\w*|loodgiet\w*|sanitair\w*|sanitaires?|debouch\w*|ontstop\w*|plumb\w*)\b/, /plumb/, 'les plombiers', 'loodgieters', 'plumbers'),
  K('heating', 'Heating / air conditioning', /\b(chauff\w*|verwarm\w*|clim\w*|airco\w*|hvac|warmtepomp\w*|chaudiere\w*|ventil\w*|ramon\w*|poeles?)\b/, /hvac|heating|air_condition|chimney|boiler|fireplace/, 'les chauffagistes', 'verwarmingsinstallateurs', 'heating engineers'),
  K('electrician', 'Electrician / solar', /\b(\w*elec|electric\w*|electro|elektro|elektri\w*|electro technique|solar|photovolta\w*|domoti\w*)\b/, /electrician|solar_(install|panel)|home_automation/, 'les électriciens', 'elektriciens', 'electricians'),
  K('locksmith', 'Locksmith', /\b(serrur\w*|slotenmak\w*|locksmith|depann\w* porte)\b/, /locksmith|key_and_lock/, 'les serruriers', 'slotenmakers', 'locksmiths'),
  K('carpenter', 'Carpenter / joiner', /\b(menuis\w*|schrijnwerk\w*|charpent\w*|ebenist\w*|timmer\w*)\b/, /carpent|cabinet_mak/, 'les menuisiers', 'schrijnwerkers', 'carpenters'),
  K('painter', 'Painter / plasterer / façade', /\b(peint\w*|schilder\w*|plafonn\w*|plaatser gyproc|stucad\w*|facad\w*|gevel\w*|crepi)\b/, /^paint(er|ing)$|plaster|drywall|stucco/, 'les peintres et plafonneurs', 'schilders en stukadoors', 'painters and plasterers'),
  K('floors', 'Tiler / floors', /\b(carrel\w*|tegel\w*|parquets?|parket\w*|vloer\w*|chapes?)\b/, /^til(e|ing)(_|$)|flooring_contractor|floor(ing)?$|bathroom_remodel/, 'les carreleurs et parqueteurs', 'tegelzetters en parketleggers', 'tilers and floor layers'),
  K('windows', 'Windows / glass / shutters', /\b(chassis|ramen en deuren|vitr(ier|erie|ages?)\w*|glasz\w*|volets?|rolluik\w*|fenetres?|portes de garage)\b/, /windows?_install|glazier|glass_and_mirror|garage_door_service|door_install|sunroom|shutter/, 'les poseurs de châssis', 'plaatsers van ramen en deuren', 'window fitters'),
  K('garden', 'Gardener / paving / pool', /\b(jardin\w*|tuin\w*|elag\w*|paysag\w*|pavag\w*|terrass\w*|boomverz\w*|piscines?)\b/, /garden(er|ing)$|landscaping|tree_service|fence|paving|excavat|swimming_pool/, 'les jardiniers et paysagistes', 'tuinaanleggers', 'gardeners and landscapers'),
  K('renovation', 'Renovation / general builder', /\b(renov\w*|construct\w*|bouw\w*|batiments?|bati|macon\w*|isolat\w*|isolation|parachevement|travaux|build|gros oeuvre)\b/, /contractor|building_or_construction|building_company|construction|masonry|insulation|waterproof|demolition|remodel|renovation|handyman|damage_restoration|kitchen_(remodel|and_bath)/, 'les entreprises de rénovation', 'renovatiebedrijven', 'renovation companies'),
  K('other', 'Other building trade', /\b(soud\w*|ferronn\w*|smederij|deratis\w*|desinsect\w*|punaises?)\b/, /pest_control|welder|ironwork|metal_fabricat|security_system|home_security|septic|well_drill/, 'les gens du bâtiment', 'vakmensen in de bouw', 'tradespeople'),
];
export const KIND = Object.fromEntries(KINDS.map((k) => [k.id, k]));
export const TRADE_SECTORS = ['roofing', 'trade', 'repair', 'cleaning'];
const NOT_TRADE = /\b(creche|nursery|bavoir|accueillant\w*|garderie|huissiers?|\w*deurwaarder\w*|art expertise|expert comptable|museum|musee|formation|academy|school|ecole|syndic|immo\w*|magasin|shop|store|showroom|museum|galerie|architect\w*|landscape design\w*|ingenieur\w*|bureau d etudes?|etude|\w*tuinarchitect\w*|landschaps\w*|communale?|gemeentelijk\w*|zwembad|bains|ecoliers|fonds social|nato|childcare|titres services|intro bouw)\b/;
// Groups with a switchboard: the boss is not the one missing calls.
const BIG = /\b(besix|cfe|eiffage|strabag|jan de nul|willemen|cordeel|democo|louis de waele|matexi|thomas (et|&) piron|jacques delens|valens|cit blaton|blaton|bpc|interbuild|stadsbader|kone|schindler|otis|tk elevator|thyssen\w*|engie|equans|cofely|veolia|spie|imtech|daikin|viessmann|bulex|vaillant|verisure|securitas|velux|knauf|gyproc|sibelga|vivaqua|luminus|rentokil|anticimex|homeserve|homegrade)\b/;

/** Which trade is this? '' means: not somebody who comes to your house to work. */
export function kindOf(b) {
  if (!TRADE_SECTORS.includes(b.sector)) return '';
  const n = ascii(b.name).toLowerCase().replace(/['’&.-]/g, ' ').replace(/\s+/g, ' '); const c = b.category || '';
  if (BIG.test(n) || c === 'swimming_pool') return ''; // that category is the pool you swim in, not somebody who builds them
  if (NOT_TRADE.test(n)) return '';
  if (['repair', 'cleaning'].includes(b.sector)) return KIND.locksmith.name.test(n) || KIND.locksmith.cat.test(c) ? 'locksmith' : /\b(ramon\w*|chimney)\b/.test(n) || /chimney/.test(c) ? 'heating' : '';
  const byName = KINDS.find((k) => k.name.test(n)); if (byName) return byName.id;
  if (b.sector === 'roofing') return 'roofer';
  if (!c || c === b.sector) return 'other'; // your own list says it is a trade
  if (/supplier|_store$|manufactur|textile|museum/.test(c)) return '';
  return KINDS.find((k) => k.cat.test(c))?.id || (/^(electrician|plumber|painter|plasterer|carpenter|joiner|tiler|glaziery|gardener|hvac)$/.test(c) ? 'other' : '');
}

const first = (s) => String(s || '').slice(0, 90).trim();
const PROMISE = /((r[ée]ponse|r[ée]pondons|recontact\w*|rappel\w*|devis|offerte|antwoord\w*|reactie|contacteren|bellen|reply|respond|get back)[^.!?]{0,60}\b(24|48|72)\s?(h\b|heures?|u\b|uur|uren|hours?))|(\b(24|48|72)\s?(h\b|heures?|u\b|uur|uren|hours?)(?!\s?\/)[^.!?]{0,40}(r[ée]ponse|devis|offerte|antwoord|reactie|reply|quote))|((r[ée]ponse|devis|offerte|antwoord|rappel\w*)[^.!?]{0,30}(rapide|dans la journ[ée]e|le jour m[êe]me|dezelfde dag|same day|snel))/i;
const URGENT = /(d[ée]pannages?|urgences?|urgent|24\s?h?\s?\/\s?24|7\s?j?\s?\/\s?7|spoed\w*|dringende?|noodgeval\w*|emergenc\w*)/i;
const STAFF = /\b(\d{2,4})\s?(collaborateurs|employ[ée]s|travailleurs|ouvriers|medewerkers|werknemers|vakmensen|employees)\b/i;
export const CHAT = /(tawk\.to|crisp\.chat|intercom|tidio|livechatinc|zendesk|zdassets|drift\.com|smartsupp|olark|chatlio|userlike|trengo|leadinfo|manychat|botpress|voiceflow|landbot|chatbase)/i;
export const WA_WIDGET = /(joinchat|creame-whatsapp|click-to-chat|whatsapp|wa-?widget|elfsight|getbutton|chaty)/i;
export const staffOf = (text) => { const m = STAFF.exec(text || ''); return m ? Number(m[1]) : 0; };

/** What a customer runs into when the boss cannot pick up. f = facts of the visit, or null when there is no site. */
export function reachFindings(b, f, text = '', siteHasForm = false) {
  const out = []; const add = (id, level, points, title, seen, fr, nl, en) => out.push({ id, group: 'reach', level, points, title, seen, say: { fr, nl, en } });
  const k = KIND[b.t_kind || b.kind] || KIND.other; const pages = f ? [f.phone, ...(f.inner || []), f.desktop] : [];
  const phones = pages.flatMap((p) => [...(p.tel || []), ...(p.phoneText || [])]).map(parsePhone).filter(Boolean);
  if (b.phone_kind === 'mobile' && !phones.some((p) => p.kind === 'landline')) add('one_mobile', 2, 22, 'One mobile number for everything', f ? `The only number on the ${f.pagesRead} pages read` : 'The only number that was found', "le seul numéro que j'ai trouvé, c'est votre GSM, donc quand vous êtes sur chantier personne ne répond", 'het enige nummer dat ik vond is uw gsm, dus als u op de werf bent neemt niemand op', 'the only number I found is your mobile, so when you are on site nobody picks up');
  if (f) {
    const opaque = (f.phone.hiddenParts > 0 || f.desktop.hiddenParts > 0) && Math.max(f.phone.words, f.desktop.words) < 80; const missed = (f.missed || []).some((m) => ['contact', 'form'].includes(m));
    if (!siteHasForm && !f.formMaybe && !opaque) add('no_form', 3, 34, 'No quote request form', `None found on the ${f.pagesRead} pages read`, "on ne peut pas demander un devis sur votre site, il faut vous avoir au téléphone", 'men kan op uw site geen offerte aanvragen, men moet u aan de lijn krijgen', 'people cannot ask for a quote on your site, they have to get you on the phone');
    const forms = pages.flatMap((p) => p.forms || []).filter((x) => x.shown && x.n >= 2 && (x.area || x.mail));
    if (forms.length && forms.every((x) => x.file === false && x.sel === 0) && !f.formMaybe) add('weak_form', 1, 12, 'The form does not ask about the job', 'No choice of work and no way to add photos', 'votre formulaire ne demande ni le type de travaux ni des photos, donc vous devez quand même rappeler', 'uw formulier vraagt niet naar het soort werk of naar foto\'s, dus u moet toch terugbellen', 'your form does not ask what the job is or for photos, so you still have to call back');
    if (!opaque && !missed && !pages.some((p) => p.whatsapp) && !f.waMaybe) add('no_whatsapp', 1, 10, 'No WhatsApp button', `Not on the ${f.pagesRead} pages read`, "il n'y a pas de bouton WhatsApp pour vous envoyer une photo des travaux", 'er is geen WhatsApp-knop om u een foto van het werk te sturen', 'there is no WhatsApp button to send you a photo of the job');
    if (!opaque && !missed && !PROMISE.test(text)) add('no_promise', 1, 8, 'Nothing says when they get an answer', `Not on the ${f.pagesRead} pages read`, "rien ne dit au client quand il aura une réponse", 'nergens staat wanneer de klant antwoord krijgt', 'nothing tells the customer when they will hear back');
    const u = URGENT.exec(text); if (u && ['plumber', 'heating', 'electrician', 'locksmith', 'roofer', 'windows', 'other'].includes(k.id)) add('urgent', 2, 14, 'Does urgent jobs', `"${first(u[0])}" on their site`, 'vous faites des urgences, et là un appel manqué part tout de suite chez un autre', 'u doet dringende herstellingen, en dan gaat een gemiste oproep meteen naar iemand anders', 'you do urgent jobs, and there a missed call goes straight to someone else');
  } else add('no_way', 2, 20, 'No way to send a request', 'Without a site, calling is the only way', "pour vous demander un devis, il faut forcément vous avoir au téléphone", 'om een offerte te vragen moet men u aan de lijn krijgen', 'to ask you for a quote, people have to get you on the phone');
  return out;
}
export const bobexFinding = (url) => ({ id: 'pays', group: 'reach', level: 2, points: 18, title: 'Listed on Bobex', seen: url, say: { fr: "je vous ai vu sur Bobex, et là chaque demande se paie, même celles qu'on n'a pas le temps de rappeler", nl: 'ik zag u op Bobex, en daar betaalt men per aanvraag, ook als er geen tijd is om terug te bellen', en: 'I saw you on Bobex, and there every request costs money, even the ones nobody has time to call back' } });

/** Their site has problems of its own, apart from the form: then the offer is a new site with the system in it. */
const REACH_TWINS = new Set(['no_form', 'no_tap_call', 'no_phone', 'no_booking', 'form_only', 'no_hours']);
export const siteProblems = (list) => list.filter((x) => !REACH_TWINS.has(x.id));
export function decideTrade(reach, offer, f) {
  let need = reach.reduce((n, x) => n + x.points, 0) + (offer === 'both' ? 30 : 0); const already = [];
  if (f?.chat) { need -= 25; already.push(`Has a chat (${f.chat})`); } if (f?.booking?.state === 'yes') { need -= 15; already.push('Customers can plan a visit online'); }
  need = clamp(need, 0, 100); const serious = reach.some((x) => x.level === 3) && !f?.chat;
  return { verdict: serious || need >= 45 ? 'call' : need >= 28 ? 'look' : 'fine', need, already };
}
export function rankTrade(b, need) {
  const reach = b.phone_kind === 'mobile' ? 22 : b.phone_kind === 'landline' ? 14 : 4;
  const alive = clamp((b.confidence ?? 0.6) * 12 + (b.socials?.length ? 4 : 0) + (b.hours ? 2 : 0) + ((b.source || '').includes('+') ? 2 : 0), 0, 18);
  return clamp(Math.round(need * 0.6 + reach + alive), 0, 100);
}

/** The same business, seen from the Trades list. Missed calls and complaints in reviews come first: that is the proof. */
export function asTrade(b) {
  const extra = []; const n = b.attempts || 0;
  if (b.t_reviews) extra.push({ id: 'reviews', group: 'reach', level: 3, points: 60, title: 'Reviews say they are hard to reach', seen: 'You read it on their Google profile', say: { fr: "dans vos avis, des clients écrivent qu'ils n'arrivent pas à vous joindre", nl: 'in uw reviews schrijven klanten dat ze u niet kunnen bereiken', en: 'in your reviews, customers write that they cannot reach you' } });
  if (n > 0) extra.push({ id: 'missed', group: 'reach', level: 3, points: 50, title: `You called ${n === 1 ? 'once' : `${n} times`} and nobody answered`, seen: 'This is your proof', say: n === 1 ? { fr: "j'ai déjà essayé de vous appeler, sans vous avoir", nl: 'ik heb u al eens gebeld en kreeg u niet te pakken', en: 'I already tried to call you and could not get through' } : { fr: `j'ai essayé de vous appeler ${n} fois avant de vous avoir`, nl: `ik heb ${n} keer gebeld voor ik u te pakken kreeg`, en: `I called you ${n} times before I got through` } });
  const known = !!b.t_checked_at; const fs = [...extra, ...(b.t_findings || [])];
  return { ...b, mode: 'trades', stage: b.t_stage || 'new', reason: b.t_reason || '', need: b.t_need, score: b.t_score == null ? null : clamp(b.t_score + extra.length * 6, 0, 100), sure: b.t_sure, findings: fs, good: b.t_good || [], note: b.t_note || '', site: known ? b.t_site : b.site, facts: b.t_facts, shots: known ? b.t_shots || {} : {}, checked_at: b.t_checked_at, offer: b.t_offer, kind: b.t_kind, label: KIND[b.t_kind]?.label || 'Building trade' };
}
export const OFFER = { both: 'Website and system', system: 'System' };
