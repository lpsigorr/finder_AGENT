// The words for the Trades list. Question first, then the one thing that was seen, then the system.
// Every sentence is about something measured. Nothing here says the system already runs somewhere, unless you switch that on in Settings.
import { KIND } from './trades.js';
import { dayWord, nextWorkday } from './util.js';

/** The name as you say it on the phone: without the legal form and without the list of services behind a dash. */
export function said(name) {
  const n = String(name || ''); const s = n.split(/\s+[-–—|]\s+/)[0].replace(/\s*\([^)]*\)/g, ' ').replace(/(^|\s)(s\.?r\.?l\.?|s\.?p\.?r\.?l\.?|bvba|bv|scrl|asbl|vzw)(?=\s|$)/gi, ' ').replace(/\s+/g, ' ').trim();
  return s.length >= 3 ? s : n;
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const backOn = (b) => dayWord(b.status === 'video' && b.callback_at ? b.callback_at : nextWorkday());
/** Missed calls and reviews first, then no working site, then what happens to a customer, and only then how the site looks. Never an AI opinion when there is a fact. */
export const leadTrade = (b) => { const f = b.findings.filter((x) => !x.opinion); return f.find((x) => ['reviews', 'missed'].includes(x.id)) || f.find((x) => x.group === 'site') || f.find((x) => x.level === 3) || f.find((x) => x.group === 'reach') || f[0] || b.findings[0] || null; };
const FALL = { fr: "je n'ai pas vu ce qui se passe pour le client quand vous ne pouvez pas répondre", nl: 'ik zag niet wat er gebeurt als u niet kunt opnemen', en: 'I could not see what happens for the customer when you cannot pick up' };
const DOES = {
  system: { fr: "quand vous ne pouvez pas répondre, le client reçoit tout de suite un message, il décrit ses travaux avec des photos, et vous avez tout sur votre GSM", nl: 'als u niet kunt opnemen, krijgt de klant meteen een bericht, hij beschrijft het werk met foto\'s, en u hebt alles op uw gsm', en: 'when you cannot pick up, the customer gets a message right away, describes the job with photos, and you have it all on your phone' },
};
const PROOF = { fr: " Il tourne déjà dans une entreprise de toiture, celle de mon père.", nl: ' Het draait al bij een dakwerkbedrijf, dat van mijn vader.', en: " It already runs at a roofing company, my dad's." };

export function scriptTrades(b, me, { proof = false } = {}) {
  const p = leadTrade(b)?.say || FALL; const k = (KIND[b.kind] || KIND.other).who; const i = me.name.split(' ')[0]; const day = backOn(b); const who = b.contact_name || b.owner; const mob = b.phone_kind === 'mobile'; const both = b.offer !== 'system'; const x = (l) => (proof ? PROOF[l] : '');
  const missed = leadTrade(b)?.id === 'missed';
  if (b.status === 'video') return {
    fr: [`Bonjour${who ? ` ${who}` : ''}, c'est ${i}, on s'est parlé au téléphone.`, 'Vous avez pu regarder la vidéo ?', "Qu'est-ce qui vous aiderait le plus : ne plus rater d'appels, ou des devis qui se relancent tout seuls ?", 'Je peux passer dix minutes vous le montrer sur votre GSM et vous donner le prix. Cette semaine ou la semaine prochaine ?', "Si c'est non : pas de souci. Qu'est-ce qui vous retient, le prix ou le moment ?"],
    nl: [`Dag${who ? ` ${who}` : ''}, met ${i}, we hebben gebeld.`, 'Hebt u de video kunnen bekijken?', 'Wat zou u het meest helpen: geen oproepen meer missen, of offertes die vanzelf opgevolgd worden?', 'Ik kan tien minuten langskomen, het op uw gsm tonen en de prijs geven. Deze week of volgende week?', 'Als het nee is: geen probleem. Wat houdt u tegen, de prijs of het moment?'],
    en: [`Hi${who ? ` ${who}` : ''}, it's ${i}, we spoke on the phone.`, 'Did you get a chance to watch the video?', 'What would help you most: no more missed calls, or quotes that follow themselves up?', 'I can come by for ten minutes, show it on your phone and give you the price. This week or next week?', "If it's a no: no problem. What is holding you back, the price or the timing?"],
  };
  return {
    fr: [`Bonjour, c'est bien ${said(b.name)} ? ${who ? `Je voudrais parler à ${who}, c'est vous ?` : 'Je voudrais parler au patron, c\'est vous ?'}`, `Enchanté, moi c'est ${i}. Une petite question : quand vous êtes sur chantier et que le téléphone sonne, qui répond ?`,
      `${missed ? `Je demande parce que ${p.fr}, et vos clients vivent sûrement la même chose.` : `Je demande parce que j'ai regardé comment on vous trouve en ligne, et ${p.fr}.`}`,
      `${both ? `J'installe un site avec un système derrière, pour ${k.fr}` : `J'installe un petit système pour ${k.fr}`} : ${DOES.system.fr}.${x('fr')} Je vous fais une petite vidéo pour vous le montrer.`,
      mob ? "Je vous l'envoie par WhatsApp sur ce numéro-ci, ça vous va ?" : "C'est un fixe, je crois. Vous avez un GSM où je peux l'envoyer ? Sinon, par mail ?", `Super, je vous l'envoie aujourd'hui. Je vous rappelle ${day.fr} pour voir ce que vous en pensez, ou je passe dix minutes vous le montrer ?`],
    nl: [`Dag, spreek ik met ${said(b.name)}? ${who ? `Ik zou graag ${who} spreken, bent u dat?` : 'Ik zou graag de zaakvoerder spreken, bent u dat?'}`, `Aangenaam, ik ben ${i}. Een korte vraag: als u op de werf bent en de telefoon gaat, wie neemt er dan op?`,
      `${missed ? `Ik vraag het omdat het bij mij ook zo ging: ${p.nl}, en uw klanten maken dat vast ook mee.` : `Ik vraag het omdat ik online heb gekeken hoe men u vindt: ${p.nl}.`}`,
      `${both ? `Ik maak een website met een systeem erachter, voor ${k.nl}` : `Ik installeer een klein systeem voor ${k.nl}`}: ${DOES.system.nl}.${x('nl')} Ik film een korte video om het te tonen.`,
      mob ? 'Mag ik hem via WhatsApp naar dit nummer sturen?' : 'Dit is een vaste lijn, denk ik. Hebt u een gsm waar ik hem naartoe kan sturen? Of anders per mail?', `Super, ik stuur hem vandaag nog. Mag ik u ${day.nl} terugbellen om te horen wat u ervan vindt, of kom ik tien minuten langs om het te tonen?`],
    en: [`Hi, is this ${said(b.name)}? ${who ? `I'd like to speak to ${who}, is that you?` : "I'd like to speak to the owner, is that you?"}`, `Nice to meet you, I'm ${i}. Quick question: when you're on site and the phone rings, who picks up?`,
      `${missed ? `I'm asking because ${p.en}, and your customers probably go through the same.` : `I'm asking because I looked at how people find you online, and ${p.en}.`}`,
      `${both ? `I set up a website with a system behind it, for ${k.en}` : `I set up a small system for ${k.en}`}: ${DOES.system.en}.${x('en')} I'll make you a short video to show it.`,
      mob ? 'Can I send it on WhatsApp to this number?' : 'I think this is a landline. Do you have a mobile I can send it to? Or by email?', `Great, I'll send it today. Can I call you back ${day.en} to hear what you think, or shall I come by for ten minutes to show you?`],
  };
}
export const whatsappTrades = (b, me) => {
  const n = b.contact_name ? ` ${b.contact_name}` : ''; const i = me.name.split(' ')[0]; const day = backOn(b); const both = b.offer !== 'system';
  return {
    fr: `Bonjour${n}, c'est ${i}, on vient de se parler au téléphone.\nVoici la vidéo : ce qui se passe quand un client appelle ${said(b.name)} et que vous ne pouvez pas répondre${both ? ', avec une première version du site' : ''}.\n[lien vidéo]\nJe vous rappelle ${day.fr} comme convenu. Bon travail !`,
    nl: `Dag${n}, met ${i}, we hebben net gebeld.\nHier is de video: wat er gebeurt als een klant ${said(b.name)} belt en u niet kunt opnemen${both ? ', met een eerste versie van de website' : ''}.\n[link video]\nIk bel u ${day.nl} terug zoals afgesproken. Goed werk nog!`,
    en: `Hi${n}, it's ${i}, we just spoke on the phone.\nHere is the video: what happens when a customer calls ${said(b.name)} and you cannot pick up${both ? ', with a first version of the website' : ''}.\n[video link]\nI'll call you back ${day.en} as agreed. Have a good day!`,
  };
};
export function emailTrades(b, me, { proof = false } = {}) {
  const p = leadTrade(b); const say = (l) => (p && !['missed'].includes(p.id) ? p.say[l] : FALL[l]); const both = b.offer !== 'system'; const x = (l) => (proof ? PROOF[l] : ''); const k = (KIND[b.kind] || KIND.other).who;
  const end = { fr: '\n\nSi vous ne souhaitez pas recevoir d\'autres messages de ma part, répondez simplement « non merci ».\n\nBien à vous,', nl: '\n\nWilt u geen berichten meer van mij, antwoord dan gewoon "nee bedankt".\n\nMet vriendelijke groeten,', en: '\n\nIf you would rather not hear from me again, just reply "no thanks".\n\nKind regards,' };
  return {
    fr: { subject: `${said(b.name)} : quand vous ne pouvez pas répondre`, body: `Bonjour,\n\nJe m'appelle ${me.name}. J'installe ${both ? 'des sites avec un système derrière' : 'un petit système'} pour ${k.fr} à Bruxelles.\n\nJ'ai regardé comment on vous trouve en ligne, et ${say('fr')}.\n\nCe que je propose : ${DOES.system.fr}.${x('fr')}\n\nJe peux vous le montrer dans une vidéo de deux minutes, sans engagement. Je vous l'envoie ?${end.fr}` },
    nl: { subject: `${said(b.name)}: als u niet kunt opnemen`, body: `Dag,\n\nIk ben ${me.name}. Ik installeer ${both ? 'websites met een systeem erachter' : 'een klein systeem'} voor ${k.nl} in Brussel.\n\nIk heb online gekeken hoe men u vindt: ${say('nl')}.\n\nWat ik voorstel: ${DOES.system.nl}.${x('nl')}\n\nIk kan het tonen in een video van twee minuten, zonder verplichting. Mag ik die doorsturen?${end.nl}` },
    en: { subject: `${said(b.name)}: when you cannot pick up`, body: `Hello,\n\nMy name is ${me.name}. I set up ${both ? 'websites with a system behind them' : 'a small system'} for ${k.en} in Brussels.\n\nI looked at how people find you online, and ${say('en')}.\n\nWhat I propose: ${DOES.system.en}.${x('en')}\n\nI can show it in a two-minute video, with no commitment. Shall I send it?${end.en}` },
  };
}
/** The brief for the demo he films. It says "demo" on the page: nobody should take it for a working system. */
export function briefTrades(b) {
  const k = KIND[b.kind] || KIND.other; const both = b.offer !== 'system'; const seen = b.findings.filter((x) => !x.opinion).slice(0, 6);
  return [`Build a one-page demo for a real business. I will film it and send the video to the owner today.`, ``, `Business: ${b.name}`, `Trade: ${k.label}`, `Address: ${[b.address, [b.postcode, b.locality].filter(Boolean).join(' ')].filter(Boolean).join(', ') || 'ask me'}`, `Phone: ${b.phone_show || 'ask me'}`, b.contact_name || b.owner ? `Owner: ${b.contact_name || `${b.owner} (from ${b.owner_from}, not confirmed)`}` : null, b.site ? `Current site: ${b.site}` : 'Current site: none',
    ``, `What to show, as one story of about two minutes, in ${b.lang === 'nl' ? 'Dutch' : 'French'}:`, `1. A phone screen: a customer calls ${said(b.name)}, nobody picks up.`, `2. Within seconds the customer gets a message: the owner is on site, describe the job here, you will hear back today.`, `3. The customer opens the request form: kind of job (choices that fit a ${k.label.toLowerCase()}), size or rough dimensions, photos, address, how urgent.`, `4. The owner's phone: a clear request with photos, and one tap to call back, ask a question or plan a visit.`, `5. Three days after the quote, a follow-up goes out by itself. The owner marks it as sent, signed or lost with one tap.`,
    both ? `\nAlso make the first screen of a new website for them, with that request form on it. Phone first.` : `\nThey keep their current website. Use its colours and logo style on the form so it feels like theirs.`, ``, `What I found, so you know what to fix:`, ...seen.map((x) => `- ${x.title}: ${x.seen}`), ``, `Rules: write "Démo" small at the bottom. Do not invent reviews, prices, certificates or years of experience: leave a clear placeholder instead. Everything must fit a 390px phone screen.`].filter((x) => x !== null).join('\n');
}
