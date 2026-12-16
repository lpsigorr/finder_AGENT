# Finder

Finds businesses around Brussels that need a website or a better one, checks them, and gives you a call list with the sentence to say.

## Start

Double-click **Start Finder.command**. The first time it installs what it needs (2 to 5 minutes), then your browser opens `http://localhost:4747`. Keep the black window open while you work.

If macOS refuses to open the file: right-click it, choose Open, then Open again. Or in a terminal: `cd` to this folder and run `bash "Start Finder.command"`.

## A day with it

1. Open Finder. It searches by itself the first time each day (you can turn that off in Settings).
2. **Call back**: people you promised a video to yesterday. Start here.
3. **To call**: best leads first. Read the highlighted sentence, look at the picture, call.
4. After the call, one key: **V** wants the video, **L** later, **A** no answer, **N** not interested, **F** site is fine, **S** skip. **J** and **K** move through the list. Every choice can be undone.
5. They want the video? Copy the brief into Claude, film the draft, send the WhatsApp message. Finder brings them back the next working day at the same time.
6. **Quick look**: borderline sites. One glance, then "Worth a call" or "Site is fine".

## How it decides

| Step | What happens |
|---|---|
| 1. Find | Reads every business in your area from Overture Maps and OpenStreetMap, both open data. Leaves out shops that need a web store, chains, public bodies, and businesses you cannot reach |
| 2. Is there a website? | Tries the listed address, the email domain, 10 to 14 likely addresses and, with a key, a web search. A page counts only if their phone number or address is on it |
| 3. Visit | Opens the site on a phone first, then on a computer, then up to 5 pages that matter for that kind of business. A barber is checked for booking, a painter for a gallery and a quote form, a restaurant for its menu |
| 4. Judge | Serious problem, or enough small ones: **To call**. In between: **Quick look**. Otherwise: **Fine sites**, not checked again for 180 days |

One serious problem is enough: no booking where customers book, not made for phones, not secure, does not open, template text left on it. An old copyright year alone is never a reason.

Every claim is measured at the moment of the visit. If a site blocks robots or your connection drops, Finder says so and does not guess.

## Add your own places

**Add a list** takes pasted text (name, website, phone, postcode, in any order), a CSV, or the address of a page that lists businesses. Those go first in the next search.

### Where to look by hand

Your list of directories, checked on 16 December 2026:

| Site | Use |
|---|---|
| goldenpages.be | **The good one.** Pick a trade and a commune. A result with a phone number but no "Website" button is a candidate: check it on Google, then call. Its terms forbid automated copying and building prospect lists from it, so Finder refuses to read it |
| bsearch.be | Extra. Business to business, mostly Flemish, nearly all have a website. One page at a time can go into "Add a list" to look for bad sites |
| belgiumyp.com, infobel.com | Weak. Little more than Golden Pages, and no automated reading allowed |
| economie.fgov.be | Only for the company register (KBO), to check that a company is active. Not for marketing to sole traders |
| infobelpro.com, companydata.com | Paid lists. Only after a free sample shows phone numbers and an empty website field for small Brussels businesses |
| companybelgium.be | Handy to look up one company. No phone numbers |
| kompass, europages, expatica, economy-employment.brussels, eu-startups, european.directory, amcham, probusinesscenter, businesseurope, ebra, eurostat | Skip. Big suppliers, members, startups or statistics, not local businesses |

## Two optional keys

Copy `.env.example`, name it `.env`, add your key, restart.

- **Firecrawl**: confirms "no website" with a web search. Recommended. Without it those leads say "Look at the Google profile first", because directories miss websites quite often. At most 60 searches a run (`maxSearchesPerRun`).
- **Anthropic**: an AI looks at the pictures of borderline sites. At most 60 a run. Its opinion is always marked as an opinion and is never the sentence you say on the phone when there is a measured fact.

## Settings

Areas, kinds of business and the daily number are in the app. The rest is in `finder.config.json`. Roofers are on; Prolux and FARCO are always skipped ("skipNames").

## Rules it follows

- **Google Maps is not a source.** Its terms forbid saving names and addresses into your own list. Finder links to the Google profile so you can look while you call.
- **The KBO file is not a source.** Its licence forbids using personal data in it for direct marketing.
- **Never call** removes a number for good, also from future searches. Check numbers against the "Ne m'appelez plus" list (dncm.be) before you call in volume.
- **Email**: Belgian law asks for permission first, except for general addresses of companies such as info@. Finder warns you when an address looks personal.

This is not legal advice.

## When something is wrong

| Command (in a terminal, in this folder) | What it does |
|---|---|
| `npm run doctor` | Checks Node, the hidden browser, the internet and both map sources |
| `npm run check -- salon.be hair` | Shows what Finder sees on one website |
| `npm test` | Runs all tests against a small fake internet |

Your leads, notes and pictures are in `data/`. That folder stays on this Mac: it is never sent to GitHub. Finder keeps a copy of the last five days in there too.

## Where things are

`src/sources` finds businesses. `src/website.js` looks for their site. `src/audit` visits it. `src/score.js` holds every check, its weight and its sentence in French, Dutch and English: change it there. `src/pitch.js` holds the script, the email and the brief. `public` is the page you see.

Map data: Overture Maps Foundation (overturemaps.org) and OpenStreetMap contributors (openstreetmap.org/copyright).
