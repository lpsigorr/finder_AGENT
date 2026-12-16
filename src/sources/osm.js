// OpenStreetMap through the public Overpass service. Adds opening hours and shops that people checked on foot.
import { request } from '../net.js';
import { AREAS } from '../config.js';
import { sleep } from '../util.js';

const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
export function query(area) {
  const [w, s, e, n] = AREAS[area].box; const b = `(${s},${w},${n},${e})`;
  return `[out:json][timeout:170];(nwr["craft"]["name"]${b};nwr["shop"~"^(hairdresser|beauty|massage|tattoo|car_repair|tyres|optician|tailor|frame|copyshop|printing|bakery|butcher|pastry|chocolate|cheese|deli|confectionery|laundry|dry_cleaning|locksmith|shoe_repair|photo|funeral_directors|travel_agency|pet_grooming|motorcycle_repair|mobile_phone_repair|hearing_aids|seafood)$"]["name"]${b};nwr["amenity"~"^(restaurant|fast_food|cafe|bar|pub|ice_cream|nightclub|driving_school|veterinary|dentist|doctors|clinic|music_school|language_school|cooking_school|training|events_venue|car_wash|animal_boarding)$"]["name"]${b};nwr["office"]["name"]${b};nwr["healthcare"]["name"]${b};nwr["leisure"~"^(fitness_centre|dance|sauna)$"]["name"]${b};nwr["tourism"~"^(hotel|guest_house|hostel|apartment)$"]["name"]${b};);out center tags;`;
}
export async function download(area, { log = () => {}, fetcher = request } = {}) {
  const body = 'data=' + encodeURIComponent(query(area)); let last; const until = Date.now() + 300000; // optional source: never hold up a search for long
  for (let i = 0; i < SERVERS.length * 2 && (i === 0 || Date.now() < until); i++) { // public servers are often full for a moment: two rounds
    try {
      if (i === 0) log(`Reading OpenStreetMap for ${AREAS[area].label}`);
      const r = await fetcher(SERVERS[i % SERVERS.length], { method: 'POST', body, timeout: 180000, maxBytes: 1.5e8, headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body), accept: '*/*', 'user-agent': 'finder-agent/1.0 (personal business research, Brussels)' } });
      if (r.status !== 200) throw new Error(`answer ${r.status}`);
      const j = JSON.parse(r.body); if (!Array.isArray(j.elements)) throw new Error('unexpected answer');
      if (j.remark && !j.elements.length) throw new Error(j.remark);
      return j.elements;
    } catch (e) { last = e; await sleep(i === SERVERS.length * 2 - 1 ? 0 : i === SERVERS.length - 1 ? 25000 : 3000); }
  }
  throw new Error(`OpenStreetMap did not answer (${last?.message})`);
}
export function toRaw(el) {
  const t = el.tags || {}; const g = (...k) => k.map((x) => t[x]).find(Boolean);
  const checked = /^(\d{4})/.exec(t.check_date || t['check_date:opening_hours'] || '')?.[1];
  return {
    source: 'osm', ref: `${el.type}/${el.id}`, name: t.name, osmTags: t, cats: [g('craft', 'shop', 'amenity', 'office', 'healthcare', 'leisure', 'tourism')],
    confidence: checked && new Date().getFullYear() - Number(checked) <= 1 ? 0.9 : 0.75,
    status: t.disused || t.abandoned || t.opening_hours === 'closed' ? 'closed' : '', brand: t.brand && t['brand:wikidata'] ? t.brand : null,
    websites: [g('website', 'contact:website', 'url')].filter(Boolean), emails: [g('email', 'contact:email')].filter(Boolean),
    phones: [g('contact:mobile', 'mobile'), g('phone', 'contact:phone')].filter(Boolean),
    socials: [g('contact:facebook', 'facebook'), g('contact:instagram', 'instagram')].filter(Boolean).map((x) => (/[./]/.test(x) ? x : `https://www.${t['contact:facebook'] === x || t.facebook === x ? 'facebook' : 'instagram'}.com/${x.replace(/^@/, '')}`)),
    address: [g('addr:street'), g('addr:housenumber')].filter(Boolean).join(' '), postcode: t['addr:postcode'], locality: t['addr:city'],
    lat: el.lat ?? el.center?.lat ?? el.center_lat, lon: el.lon ?? el.center?.lon ?? el.center_lon, hours: t.opening_hours,
  };
}
