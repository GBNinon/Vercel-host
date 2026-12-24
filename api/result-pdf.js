// api/result-pdf.js
// Vercel Serverless Function: turns a quiz result (onboarding_intents row) into a branded PDF.
// Made once per result and language, stored in Supabase Storage (bucket "results"), the link
// is written back on the row (pdf_url, pdf_lang). Every next tap just opens that link.
// v6 (23 Dec 2026): her final type texts; page 1 is the full family profile (motto, description, why we picked, where it goes wrong).
// v4 (Oct 2026): family type names read from cbldl app_config 'ams_type_names' (rename = no Vercel change).
//
// Called by the app (assets/js/match.js, AMSMatch.pdf) with the member's Supabase token:
//   POST { id: <row id>, lang: 'en'|'nl' }   Authorization: Bearer <user access token>
// Returns { url }.
//
// Members only: the app shows the Save button to members only; here we require a valid user
// token and only build rows that belong to that user (RLS on onboarding_intents).
//
// NEEDS THESE ENVIRONMENT VARIABLES IN VERCEL (Settings -> Environment Variables):
//   QCZ_SERVICE_KEY   = service_role key of project qczutthumgpgxwepatte (to upload and to write pdf_url)
// NEEDS IN package.json dependencies:  "pdfkit": "^0.15.0"
// Fonts and logo live next to this file: api/fonts/Karla-*.ttf, api/assets/logo.png

const path = require('path');
const PDFDocument = require('pdfkit');

const QCZ = 'https://qczutthumgpgxwepatte.supabase.co';
const QCZ_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFjenV0dGh1bWdwZ3h3ZXBhdHRlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjkwNzg5NzAsImV4cCI6MjA4NDY1NDk3MH0.vleNYVReRJnMruKBTXEb9gwdKVdhbiuLJTZoDiuUM0g';
const CB = 'https://cbldlpuhmuojdvljdtsk.supabase.co';
const CB_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNibGRscHVobXVvamR2bGpkdHNrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjAxNTY5OTUsImV4cCI6MjA3NTczMjk5NX0.HqkbwYs6wpr4Ui78H2AUcGnlIxUWkrvJ2m1JPqACPxM';
const BUCKET = 'results';

const FONT = {
  regular: path.join(__dirname, 'fonts', 'Karla-Regular.ttf'),
  bold: path.join(__dirname, 'fonts', 'Karla-Bold.ttf'),
  extra: path.join(__dirname, 'fonts', 'Karla-ExtraBold.ttf'),
};
const LOGO = path.join(__dirname, 'assets', 'logo-t.png');   // transparent background

// App colours
const C = { ink: '#2F2A38', soft: '#6B6574', muted: '#9A90A8', purple: '#8E6FA0', lilac: '#B597C1', pink: '#E8B0C8',
  cream: '#FBF1F6', paper: '#F8F6FA', line: '#EFE4F2', pillBg: '#F4EEF7', free: '#DDEFE0', freeTx: '#2F6B45' };

// The six family types and the food names, so the PDF speaks the member's language
const NAMES = [
  ['Bakfiets Nomads', 'Bakfietsnomaden'], ['Sandpit Sommeliers', 'Zandbak-Sommeliers'], ['Free-Rangers', 'Vrije Uitlopers'],
  ['Culture Hoppers', 'Cultuurhoppers'], ['Talent Managers', 'Talent Managers'], ['The No-FOMOs', "De No-FOMO's"],
  ['The Anything Table', 'De Alles-Tafel'], ['The Beige Brigade', 'De Beige Brigade'], ['Pasta. Plain. No sauce.', 'Pasta. Naturel. Geen saus.'],
  ['The Untouchables', 'De Onaanraakbaren'],
];
const keyOf = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');   // "Free-Rangers" = "Free Rangers"
// Names can be changed without touching Vercel: cbldl app_config 'ams_type_names' [{en, nl, aliases}] wins (v4, Oct 2026).
let CFG_NAMES = [];
function cfgRow(n) {
  const k = keyOf(n);
  return CFG_NAMES.find((r) => [r.en, r.nl].concat(r.aliases || []).some((x) => keyOf(x) === k)) || null;
}
function nameIn(n, lang) {
  const row = cfgRow(n);
  if (row) return row[lang === 'nl' ? 'nl' : 'en'];
  const k = keyOf(n);
  for (const pair of NAMES) if (keyOf(pair[0]) === k || keyOf(pair[1]) === k) return pair[lang === 'nl' ? 1 : 0];
  const m = String(n || '').trim().toLowerCase().match(/^(\d+)\s+(kids, sorted|kinderen, geregeld)$/);
  if (m) return m[1] + (lang === 'nl' ? ' kinderen, geregeld' : ' kids, sorted');
  return n;
}

// The six family types: illustration (Cloudinary) + tagline + description, both languages (her copy, 1 Oct 2026).
const TYPES = {
  'bakfietsnomads': { img: 'https://res.cloudinary.com/dhgfmuuo9/image/upload/w_1000,q_auto:good,f_jpg/pdf-bakfietsnomaden-2026-12.jpg',
    nl: { name: "Bakfietsnomaden", tag: "Niets is té ver als de accu vol is.", text: "Voor jullie begint een leuk uitje waar andere gezinnen Google Maps openen en geschokt zeggen: “Dat is buiten de ring!” Elf kilometer tegenwind is geen afstand, het is frisse lucht. Regenkap dicht, kinderen erin, snacks mee en gáán.", why: "water, avontuur, dagtripjes, bossen, eilanden en plekken waarvoor je eindelijk kunt zeggen dat die elektrische bakfiets zichzelf terugverdient.", wrong: "Het gaat mis bij 9 procent accu, ergens voorbij Durgerdam, met wind tegen en twee kinderen die vragen of we er al bijna zijn." },
    en: { name: "Bakfiets Nomads", tag: "Nothing’s far when the battery’s full.", text: "For you, a fun day out starts where other families open Google Maps and say in shock: “That’s too far!” Eleven kilometres into a headwind isn’t distance, it’s fresh air. Rain cover down, kids in, snacks packed and go.", why: "water, adventure, day trips, forests, islands and places that finally let you say that electric cargo bike is paying for itself.", wrong: "It goes wrong at 9 percent battery, somewhere past Durgerdam, with a headwind and two kids asking if you’re nearly there yet." } },
  'sandpitsommeliers': { img: 'https://res.cloudinary.com/dhgfmuuo9/image/upload/w_1000,q_auto:good,f_jpg/De_Zandbak-sommeliers_ls0lwi.png',
    nl: { name: "Zandbak-Sommeliers", tag: "De zandbak voor hen. Wijntjes voor jullie.", text: "Een geslaagd familie-uitje heeft bij jullie twee doelgroepen. Kinderen die willen spelen, rennen en verdwijnen. Jullie willen goed eten, een fijn terras, nog een rondje. De kids dichtbij en veilig, maar vooral 100% vermaakt.", why: "family food spots, markten, terrassen naast speeltuinen en die bijzondere plekken waar de kinderen zichzelf vermaken terwijl jullie doen alsof dit uitje vooral voor hen was.", wrong: "Het gaat mis als het terras vol zit en de enige vrije tafel geen zicht heeft op de speeltuin. Dan moeten jullie om de beurt, en om de beurt is nou niet bepaald de gezellige familiedag die het hoort te zijn." },
    en: { name: "Sandbox Sommeliers", tag: "The sandpit for them. Wine for you.", text: "A successful family outing has two target groups. Kids who want to play, run around and disappear. You want good food, a nice terrace, another round. The kids close by and safe, but most importantly 100% entertained.", why: "family food spots, markets, terraces next to playgrounds and those rare places where the kids entertain themselves while you pretend this outing was mainly for them.", wrong: "It goes wrong when the terrace is full and the only free table has no view of the playground. Then you have to take turns, and taking turns does not make it that cosy family afternoon after-all." } },
  'freerangers': { img: 'https://res.cloudinary.com/dhgfmuuo9/image/upload/w_1000,q_auto:good,f_jpg/Vrije_uitlopers_znrxby.png',
    nl: { name: "Vrije Uitlopers", tag: "Hoe viezer het kind, hoe beter de dag.", text: "Een grasveld met klimboom en modder. Een geit en water waar eigenlijk niet in gesprongen mocht worden: doe er nog een zelfgemaakt vlot bij en het is een geslaagde middag.", why: "natuurspeeltuinen, kinderboerderijen, bossen, gratis buitenavonturen en plekken waar schone schoenen geen enkele kans maken.", wrong: "Het gaat mis in de wasmachine. En bij de schoonouders, die de vloer net hadden gedweild." },
    en: { name: "Free-Range Chicks", tag: "The dirtier the child, the better the day.", text: "A field with a climbing tree and mud. A goat and water they definitely weren’t supposed to jump into: add a homemade raft and it’s a successful afternoon.", why: "nature playgrounds, petting zoos, forests, free outdoor adventures and places where clean shoes don’t stand a chance.", wrong: "It goes wrong in the washing machine. And at the grandparents’, who had just mopped the floor." } },
  'culturehoppers': { img: 'https://res.cloudinary.com/dhgfmuuo9/image/upload/w_1000,q_auto:good,f_jpg/Cultuurhoppers_x4ldx9.png',
    nl: { name: "Cultuurhoppers", tag: "Kunst, cultuur en strategisch getimede snack-pauzes. Dát is pas opvoeden.", text: "Jullie vinden dat kinderen best wat cultuur mogen meekrijgen. Want van intellectueel verantwoorde uitjes is nog nooit iemand slechter geworden. Dus gaan ze mee naar musea, jeugdtheater, lichtshows en exposities waar er heel soms óók ergens op een knop gedrukt mag worden. Jullie staan diep onder de indruk van de kunst; de kids hebben na twaalf minuten hun ware passie gevonden: de museumshop.", why: "interactieve musea, theater, science, bijzondere tentoonstellingen, workshops en culturele uitjes waar kinderen niet na twaalf minuten vragen wanneer jullie weer weggaan.", wrong: "Het gaat mis in de museumwinkel, ter hoogte van de gum in de vorm van een zonnebloem." },
    en: { name: "Culture Hoppers", tag: "Art, culture and strategically timed snack breaks. Now that’s parenting.", text: "You think kids should get a bit of culture too. Because intellectually enriching outings have never hurt anyone. So they come along to museums, children’s theatre, light shows and exhibitions where, sometimes, there’s also a button they’re allowed to press. You’re deeply impressed by the art; after twelve minutes, the kids have discovered their true passion: the museum shop.", why: "interactive museums, theatre, science, special exhibitions, workshops and cultural outings where the kids don’t ask after twelve minutes when you’re leaving again.", wrong: "It goes wrong in the museum shop, right around the sunflower-shaped eraser." } },
  'talentmanagers': { img: 'https://res.cloudinary.com/dhgfmuuo9/image/upload/w_1000,q_auto:good,f_jpg/Talentmanager_updkhd.png',
    nl: { name: "Talent Managers", tag: "Je kunt niet vroeg genoeg beginnen met ontdekken waar je talent ligt. Gewoon, door overal goed in te worden.", text: "Jullie kind hoeft echt niet overal de beste in te zijn. Natuurlijk niet. Het is alleen wel fijn als ze zwemmen, klimmen, muziek maken, creatief bezig zijn, een beetje techniek meekrijgen en misschien nog iets met zelfvertrouwen. Jullie noemen dat geen volle agenda. Jullie noemen dat kijken waar hun talent ligt. En terwijl het kind bij circus hangt, drinken jullie een matcha en googelen jullie alvast “AI-cursus voor kids Amsterdam”.", why: "de leukste workshops, sportclubs, klimavonturen, science, koken, theater, techniek en alles waarvan je denkt: oh, dit zou echt iets voor haar kunnen zijn.", wrong: "Het gaat mis op woensdag, tussen cello en zwemles, op de brug bij het Amstelstation, met één zwemtas te weinig." },
    en: { name: "Talent Managers", tag: "It’s never too early to discover where your talents lie. Simply by becoming good at everything.", text: "Your child really doesn’t have to be the best at everything. Of course not. It’s just nice if they swim, climb, make music, do something creative, pick up a bit of tech and maybe work on their confidence too. You don’t call that a full schedule. You call it seeing where their talent lies. And while the child is hanging upside down at circus class, you’re drinking a matcha and already googling “AI classes for kids Amsterdam”.", why: "the best workshops, sports clubs, climbing adventures, science, cooking, theatre, tech and everything that makes you think: oh, this could really be something for her.", wrong: "It goes wrong on Wednesday, between cello and swimming lessons, on the bridge by Amstel Station, with one swimming bag too few." } },
  'thenofomos': { img: 'https://res.cloudinary.com/dhgfmuuo9/image/upload/w_1000,q_auto:good,f_jpg/De_no-fomos_igrclh.png',
    nl: { name: "De No-FOMO's", tag: "Zoveel te doen. Waarom vandaag iets doen wat volgend jaar ook nog kan?", text: "Geen FOMO hier, alles is dichtbij, dus tijd zat. Jullie kennen de beste koffie drie straten verderop, maar zijn nog nooit met de kinderen op een rondvaartboot geweest. Artis komt “binnenkort”, de Poezenboot “een keer met bezoek” en die kinderboerderij sluit altijd zoooo vroeg. Tot je kind ineens vraagt waarom jullie eigenlijk nog nooit iets leuks doen.", why: "Amsterdamse klassiekers, boten, iconische plekken, seizoensuitjes en dingen waarvan jullie straks zeggen: waarom hebben we dit eigenlijk nooit eerder gedaan?", wrong: "Het gaat mis als er visite komt en jullie ineens moeten weten hoe laat de Poezenboot open gaat." },
    en: { name: "The No-FOMOs", tag: "So much to do. Why do it today when you could just as easily do it next year?", text: "No FOMO here, everything is close by, so there’s plenty of time. You know the best coffee three streets away, but you’ve never taken the kids on a canal cruise. Artis is “soon”, the Catboat is “when we have visitors” and that petting zoo always closes soooo early. Until your child suddenly asks why you never actually do anything fun.", why: "Amsterdam classics, boats, iconic places, seasonal outings and things you’ll later say: why have we never done this before?", wrong: "It goes wrong when visitors come and you suddenly need to know what time the Catboat opens." } },
};
function typeOf(name) {
  const row = cfgRow(name);
  const cands = [name].concat(row ? [row.en, row.nl].concat(row.aliases || []) : []);
  for (const c of cands) {
    const k = keyOf(c);
    for (const pair of NAMES.slice(0, 6)) {
      if (keyOf(pair[0]) === k || keyOf(pair[1]) === k) {
        const t = TYPES[keyOf(pair[0])];
        if (!t) return null;
        if (!row) return t;
        return Object.assign({}, t, { en: Object.assign({}, t.en, { name: row.en }), nl: Object.assign({}, t.nl, { name: row.nl }) });
      }
    }
  }
  return null;
}

const TX = {
  en: { tab: 'Picked for you', top100: 'Your family type', food: 'Your Food Picks', bday: 'Your Party Picks',
        gift: { top100: (n) => `${numWord(n, 'en')} fun picks especially for you, of our Favorite Amsterdam Family plans.`, food: (n) => `${n} spots that fit your family`, bday: (n) => `${n} picks for your party` },
        made: 'Made with Amsterdam Families', site: 'amsterdamfamilies.com', free: 'Free', date: 'Picked on', page: 'Page' },
  nl: { tab: 'Voor jou gekozen', top100: 'Jouw gezinstype', food: 'Voor jullie uitgezocht', bday: 'Jouw feesttips',
        gift: { top100: (n) => `${numWord(n, 'nl')} leuke tips speciaal voor jullie, uit onze favoriete Amsterdamse familieplannen.`, food: (n) => `${n} plekken die bij jullie passen`, bday: (n) => `${n} tips voor jullie feestje` },
        made: 'Gemaakt met Amsterdam Families', site: 'amsterdamfamilies.com', free: 'Gratis', date: 'Gekozen op', page: 'Pagina' },
};

const WORDS = { en: { 20: 'Twenty', 15: 'Fifteen', 10: 'Ten', 5: 'Five', 3: 'Three' }, nl: { 20: 'Twintig', 15: 'Vijftien', 10: 'Tien', 5: 'Vijf', 3: 'Drie' } };
function numWord(n, lang) { return (WORDS[lang] && WORDS[lang][n]) || String(n); }

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

async function getJson(url, headers) {
  const r = await fetch(url, { headers });
  if (!r.ok) throw new Error(`fetch ${r.status} ${url.slice(0, 80)}`);
  return r.json();
}

// Photo: Cloudinary links get a fitted transform, everything else is fetched as is. Null on any failure.
async function photo(url, w, h) {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  let u = url;
  if (/res\.cloudinary\.com\/.*\/image\/upload\//.test(u) && !/\/image\/upload\/w_/.test(u)) u = u.replace('/image/upload/', `/image/upload/w_${w},h_${h},c_fill,g_auto,q_auto:good,f_jpg/`);
  else if (/images\.unsplash\.com/.test(u)) u = u.split('?')[0] + `?w=${w}&h=${h}&fit=crop&fm=jpg&q=75`;
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const ct = r.headers.get('content-type') || '';
    if (!/image\/(jpeg|jpg|png)/i.test(ct)) return null;
    return Buffer.from(await r.arrayBuffer());
  } catch (e) { return null; }
}

// ---- per campaign: which table, which fields ----
async function loadItems(source, payload, lang) {
  const nl = lang === 'nl';
  if (source === 'family_quiz') {
    const nums = (payload.plan_numbers || []).map(Number).filter((n) => !isNaN(n));
    if (!nums.length) return [];
    const rows = await getJson(`${CB}/rest/v1/ams_top100_plans?plan_number=in.(${nums.join(',')})&select=plan_number,title_en,title_nl,description_en,description_nl,categories,cost_text_en,cost_text_nl,cost_info,is_free,neighbourhood,address,image_url`, { apikey: CB_ANON });
    const by = {}; rows.forEach((r) => { by[Number(r.plan_number)] = r; });
    return nums.map((n) => by[n]).filter(Boolean).map((p) => ({
      number: p.plan_number,
      title: nl ? (p.title_nl || p.title_en) : (p.title_en || p.title_nl),
      meta: [p.neighbourhood, p.address].filter(Boolean).join(' · '),
      text: nl ? (p.description_nl || p.description_en) : (p.description_en || p.description_nl),
      pills: (Array.isArray(p.categories) ? p.categories : String(p.categories || '').split(',')).map((x) => String(x).trim()).filter(Boolean).slice(0, 3),
      free: !!p.is_free, cost: nl ? (p.cost_text_nl || p.cost_info) : (p.cost_text_en || p.cost_info),
      image: p.image_url,
    }));
  }
  if (source === 'food_map') {
    const ids = (payload.ids || []).map(Number).filter((n) => !isNaN(n));
    if (!ids.length) return [];
    const rows = await getJson(`${CB}/rest/v1/ams_restaurants?id=in.(${ids.join(',')})&select=id,name,area,cuisine,curated_text,curated_text_nl,kids_menu,kids_play_area,image_url,address,website`, { apikey: CB_ANON });
    const by = {}; rows.forEach((r) => { by[Number(r.id)] = r; });
    return ids.map((n) => by[n]).filter(Boolean).map((r, i) => ({
      number: i + 1, title: r.name,
      meta: [r.area, r.cuisine].filter(Boolean).join(' · '),
      text: nl ? (r.curated_text_nl || r.curated_text) : (r.curated_text || r.curated_text_nl),
      pills: [r.kids_menu ? (nl ? 'Kindermenu' : 'Kids menu') : null, r.kids_play_area ? (nl ? 'Speelhoek' : 'Play corner') : null].filter(Boolean),
      free: false, cost: r.address, image: r.image_url,
    }));
  }
  if (source === 'birthday') {
    const ids = (payload.entry_ids || []).map(Number).filter((n) => !isNaN(n));
    if (!ids.length) return [];
    const rows = await getJson(`${CB}/rest/v1/ams_birthday_directory?id=in.(${ids.join(',')})&select=id,business_name,listing_title,listing_title_en,description,description_en,district,ages,price,image,tab,website`, { apikey: CB_ANON });
    const by = {}; rows.forEach((r) => { by[Number(r.id)] = r; });
    return ids.map((n) => by[n]).filter(Boolean).map((r, i) => ({
      number: i + 1,
      title: (nl ? (r.listing_title || r.listing_title_en) : (r.listing_title_en || r.listing_title)) || r.business_name,
      meta: [r.business_name, r.district].filter(Boolean).join(' · '),
      text: nl ? (r.description || r.description_en) : (r.description_en || r.description),
      pills: [r.ages ? (nl ? 'Leeftijd ' : 'Ages ') + r.ages : null, r.tab === 'party_crew' ? (nl ? 'Entertainer' : 'Entertainer') : (nl ? 'Locatie' : 'Venue')].filter(Boolean),
      free: false, cost: r.price, image: r.image,
    }));
  }
  return [];
}

// width/height of a JPEG or PNG buffer (enough for the cover's fit box)
function pngOrJpgSize(buf) {
  try {
    if (buf[0] === 0x89 && buf[1] === 0x50) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    let i = 2;
    while (i < buf.length) {
      if (buf[i] !== 0xFF) { i++; continue; }
      const m = buf[i + 1];
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      i += 2 + buf.readUInt16BE(i + 2);
    }
  } catch (e) {}
  return null;
}

// ---- drawing helpers ----
// photo with rounded top corners only: clip to the card shape, draw only the photo height
function roundedImage(doc, buf, x, y, w, h, r, cardH) {
  doc.save();
  doc.roundedRect(x, y, w, cardH, r).clip();
  try { doc.image(buf, x, y, { cover: [w, h], align: 'center', valign: 'center' }); }
  catch (e) { doc.rect(x, y, w, h).fill(C.pillBg); }
  doc.restore();
}
function placeholder(doc, x, y, w, h, r, cardH) {
  doc.save().roundedRect(x, y, w, cardH, r).clip().rect(x, y, w, h).fill(C.pillBg).restore();
}
function pill(doc, text, x, y, opts) {
  opts = opts || {};
  doc.font(FONT.bold).fontSize(8.5);
  const w = doc.widthOfString(text) + 14, h = 16;
  doc.save().roundedRect(x, y, w, h, 8).fill(opts.bg || C.pillBg).restore();
  doc.fillColor(opts.color || C.purple).text(text, x + 7, y + 4, { lineBreak: false });
  return w;
}
function footer(doc, t, pageNo) {
  const W = doc.page.width, H = doc.page.height;
  doc.font(FONT.regular).fontSize(8.5).fillColor(C.muted)
    .text(`${t.made}  ·  ${t.site}`, 40, H - 56, { width: W - 80, align: 'left', lineBreak: false });
  doc.text(`${t.page} ${pageNo}`, 40, H - 56, { width: W - 80, align: 'right', lineBreak: false });
}

function cover(doc, t, page, name, n, lang, ill, ty, weekly) {
  const W = doc.page.width, H = doc.page.height;
  doc.rect(0, 0, W, H).fill(C.paper);
  const g = doc.linearGradient(0, 0, W, 420);
  g.stop(0, '#F1E6F6').stop(0.6, '#FBE4EE').stop(1, '#FDEFE8');
  doc.rect(0, 0, W, ill ? (ty ? 300 : 410) : 300).fill(g);
  let y = 40;
  if (ill) {
    // Poster: the whole illustration (never cropped), centered on the pastel band, white frame
    const ih = ty ? 220 : 330, iw = Math.round(ih * (ill.w / ill.h)), ix = Math.round((W - iw) / 2), iy = 44;
    doc.save().roundedRect(ix - 8, iy - 8, iw + 16, ih + 16, 24).fill('#FFFFFF').restore();
    doc.save().roundedRect(ix, iy, iw, ih, 18).clip();
    try { doc.image(ill.buf, ix, iy, { fit: [iw, ih], align: 'center', valign: 'center' }); } catch (e) {}
    doc.restore();
    y = iy + ih + 28;
  } else {
    doc.save().opacity(0.55).circle(W - 60, 300, 170).fill('#FFFFFF').restore();
    y = 150;
  }
  // logo top right, no card
  try { doc.image(LOGO, W - 40 - 92, ill ? 44 : 40, { fit: [92, 56], align: 'right', valign: 'top' }); } catch (e) {}
  // ribbon
  doc.font(FONT.extra).fontSize(10);
  const rt = t.tab.toUpperCase();
  const rw = doc.widthOfString(rt, { characterSpacing: 2 }) + 30;
  const rg = doc.linearGradient(40, y, 40 + rw, y); rg.stop(0, C.purple).stop(1, C.pink);
  doc.save().roundedRect(40, y, rw, 24, 12).fill(rg).restore();
  doc.fillColor('#FFFFFF').text(rt, 55, y + 7, { characterSpacing: 2, lineBreak: false });
  y += 40;
  // label + name
  doc.font(FONT.extra).fontSize(10.5).fillColor(C.purple).text(t[page].toUpperCase(), 40, y, { characterSpacing: 2.2 });
  doc.font(FONT.extra).fontSize(name.length > 22 ? 28 : 34).fillColor(C.ink).text(name, 40, doc.y + 4, { width: W - 80 });
  // the type: tagline + description (Top 100 only), then the gift line
  if (ty) {
    doc.font(FONT.bold).fontSize(13.5).fillColor(C.purple).text(ty.tag, 40, doc.y + 6, { width: W - 80, lineGap: 2 });
    doc.font(FONT.regular).fontSize(11).fillColor(C.ink).text(ty.text, 40, doc.y + 8, { width: W - 80, lineGap: 3 });
    // two cards side by side: why these picks, and where it goes wrong
    const cwd = (W - 80 - 14) / 2, cy = doc.y + 14, nl = lang === 'nl';
    const two = [[nl ? 'Daarom koos Amsterdam Families voor jullie:' : 'That’s why Amsterdam Families picked for you:', ty.why, '#FFFFFF', C.purple],
      [nl ? 'Waar het misgaat?' : 'Where does it go wrong?', ty.wrong, '#FBE4EE', '#B0456F']];
    const hs = two.map(([h, b]) => doc.font(FONT.extra).fontSize(11).heightOfString(h, { width: cwd - 28 }) + 5 + doc.font(FONT.regular).fontSize(10.5).heightOfString(b, { width: cwd - 28, lineGap: 2 }) + 26);
    const chh = Math.max(...hs);
    two.forEach(([h, b, bg, col], i) => {
      const x = 40 + i * (cwd + 14);
      doc.save().roundedRect(x, cy, cwd, chh, 14).fill(bg).restore();
      doc.font(FONT.extra).fontSize(11).fillColor(col).text(h, x + 14, cy + 13, { width: cwd - 28 });
      doc.font(FONT.regular).fontSize(10.5).fillColor(C.ink).text(b, x + 14, doc.y + 5, { width: cwd - 28, lineGap: 2 });
    });
    doc.y = cy + chh;
  }
  doc.font(FONT.bold).fontSize(12.5).fillColor(C.soft).text(t.gift[page](n), 40, doc.y + 14, { width: W - 80, lineGap: 2 });
  if (ty) {
    // her closing text (24 Dec 2026); the weekly agenda is only promised to families who ticked that box in the quiz
    const nl = lang === 'nl';
    const p1 = nl
      ? 'Dit zijn favorieten uit onze Top 100 familieplannen' + (weekly ? ', en er komt elke week meer voor jullie bij! Jullie krijgen wekelijks een agenda-update met leuke dingen om te doen voor jullie familietype.' : '.')
      : 'These are picks from our Top 100 family plans' + (weekly ? ', and there’s more coming for you every week! You’ll get a weekly agenda update with fun things to do for your family type.' : '.');
    const q = nl ? 'Niet meer blij met jullie familietype?' : 'Don’t like your family type anymore?';
    const p2 = nl
      ? ' Geen zorgen! In onze City Shaker kunnen jullie nieuwe quizzen doen, met andere matches die net zo goed bij jullie passen. Of misschien nog wel beter. Probeer ze gerust uit en bewaar de plannen die jullie leuk vinden.'
      : ' No worries! You can do new quizzes in our City Shaker, with other matches that can be just as good, or an even better fit for your family. Feel free to give them a try and save the plans you like.';
    doc.font(FONT.regular).fontSize(10.5).fillColor(C.ink).text(p1, 40, doc.y + 6, { width: W - 80, lineGap: 2 });
    doc.font(FONT.bold).fontSize(10.5).fillColor(C.purple).text(q, 40, doc.y + 6, { width: W - 80, lineGap: 2, continued: true })
      .font(FONT.regular).fillColor(C.ink).text(p2, { width: W - 80, lineGap: 2 });
  }
  const d = new Date();
  const ds = d.toLocaleDateString(lang === 'nl' ? 'nl-NL' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  doc.font(FONT.regular).fontSize(9.5).fillColor(C.muted).text(`${t.date} ${ds}`, 40, doc.y + 8);
  footer(doc, t, 1);
}

function itemBlock(doc, it, t, x, y, w, img) {
  // Compact card: photo left (190 wide), text right, 3 per page
  const ch = 228, pw = 190, pad = 14;
  doc.save().roundedRect(x, y, w, ch, 18).fill('#FFFFFF').restore();
  if (img) {
    doc.save().roundedRect(x, y, w, ch, 18).clip();
    try { doc.image(img, x, y, { cover: [pw, ch], align: 'center', valign: 'center' }); } catch (e) { doc.rect(x, y, pw, ch).fill(C.pillBg); }
    doc.restore();
  } else {
    doc.save().roundedRect(x, y, w, ch, 18).clip().rect(x, y, pw, ch).fill(C.pillBg).restore();
  }
  // number badge
  doc.save().circle(x + 24, y + 24, 15).fill(C.lilac).restore();
  doc.save().circle(x + 24, y + 24, 15).lineWidth(2.5).stroke('#FFFFFF').restore();
  doc.font(FONT.extra).fontSize(String(it.number).length > 2 ? 10 : 12).fillColor('#FFFFFF')
    .text(String(it.number), x + 24 - 16, y + 24 - 6, { width: 32, align: 'center', lineBreak: false });
  if (it.free) pill(doc, t.free.toUpperCase(), x + pw - 58, y + 12, { bg: C.free, color: C.freeTx });
  const tx = x + pw + pad, tw = w - pw - pad * 2;
  doc.font(FONT.extra).fontSize(14).fillColor(C.ink).text(it.title || '', tx, y + 16, { width: tw, height: 38, ellipsis: true });
  let ty = doc.y + 3;
  if (it.meta) { doc.font(FONT.bold).fontSize(9.5).fillColor(C.purple).text(it.meta, tx, ty, { width: tw, height: 13, ellipsis: true, lineBreak: false }); ty = doc.y + 6; }
  const textH = (y + ch - 36) - ty;
  if (it.text && textH > 20) {
    doc.font(FONT.regular).fontSize(9.5).fillColor(C.soft).text(String(it.text).replace(/\s+/g, ' ').trim(), tx, ty, { width: tw, height: textH, ellipsis: true, lineGap: 1.5 });
  }
  let px = tx; const py = y + ch - 28;
  (it.pills || []).forEach((p) => { if (px + 60 < x + w) px += pill(doc, p, px, py) + 6; });
  if (it.cost && !it.free && px + 80 < x + w) { doc.font(FONT.regular).fontSize(8.5).fillColor(C.muted).text(String(it.cost).replace(/\s+/g, ' '), px + 2, py + 4, { width: x + w - px - pad, height: 11, ellipsis: true }); }
}

async function buildPdf({ page, name, items, lang, weekly }) {
  const t = TX[lang === 'nl' ? 'nl' : 'en'];
  const typ = page === 'top100' ? typeOf(name) : null;
  let ill = null;
  if (typ) {
    const buf = await photo(typ.img, 1000, 1000);
    if (buf) { const dim = pngOrJpgSize(buf); if (dim) ill = { buf, w: dim.w, h: dim.h }; }
  }
  const ty = typ ? typ[lang === 'nl' ? 'nl' : 'en'] : null;
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `${name} - Amsterdam Families`, Author: 'Amsterdam Families' } });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  doc.registerFont('K', FONT.regular); doc.registerFont('KB', FONT.bold); doc.registerFont('KX', FONT.extra);
  cover(doc, t, page, name, items.length, lang, ill, ty, weekly);

  // photos in parallel (small, fitted), then 2 items per page
  const imgs = await Promise.all(items.map((it) => photo(it.image, 600, 720)));
  const W = doc.page.width, H = doc.page.height, cw = W - 80;
  let pageNo = 1;
  for (let i = 0; i < items.length; i += 3) {
    doc.addPage(); pageNo++;
    doc.rect(0, 0, W, H).fill(C.paper);
    // page header
    doc.font(FONT.extra).fontSize(9).fillColor(C.purple).text(t.tab.toUpperCase(), 40, 28, { characterSpacing: 2, lineBreak: false });
    doc.font(FONT.bold).fontSize(9).fillColor(C.muted).text(name, 40, 28, { width: cw, align: 'right', lineBreak: false });
    for (let k = 0; k < 3 && items[i + k]; k++) itemBlock(doc, items[i + k], t, 40, 50 + k * (228 + 14), cw, imgs[i + k]);
    footer(doc, t, pageNo);
  }
  doc.end();
  return done;
}

module.exports = async function handler(req, res) {
  try {
    const rows = await getJson(`${CB}/rest/v1/app_config?config_key=eq.ams_type_names&select=config_value`, { apikey: CB_ANON });
    const v = rows && rows[0] && rows[0].config_value;
    if (Array.isArray(v)) CFG_NAMES = v.filter((r) => r && r.en && r.nl);
  } catch (e) { /* keep the built-in names */ }
  cors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed. Use POST.' });

  const svc = process.env.QCZ_SERVICE_KEY;
  if (!svc) return res.status(500).json({ error: 'QCZ_SERVICE_KEY env var missing.' });

  const auth = req.headers.authorization || '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'not signed in' });
  const { id, lang: langIn } = req.body || {};
  const lang = langIn === 'nl' ? 'nl' : 'en';
  if (!id) return res.status(400).json({ error: 'id is required' });

  try {
    // 1. who is calling + their own row (RLS: own email only)
    const rows = await getJson(`${QCZ}/rest/v1/onboarding_intents?id=eq.${encodeURIComponent(id)}&select=id,source,result_type,payload,pdf_url,pdf_lang,email`,
      { apikey: QCZ_ANON, Authorization: `Bearer ${token}` });
    const row = rows && rows[0];
    if (!row) return res.status(404).json({ error: 'result not found' });
    if (row.pdf_url && row.pdf_lang === lang) return res.status(200).json({ url: row.pdf_url, cached: true });

    const PAGE = { family_quiz: 'top100', food_map: 'food', birthday: 'bday' }[row.source];
    if (!PAGE) return res.status(400).json({ error: 'no PDF for this result' });
    const payload = row.payload || {};
    const name = nameIn(payload['name_' + lang] || payload.name || row.result_type || '', lang);

    // 2. the picks
    const items = await loadItems(row.source, payload, lang);
    if (!items.length) return res.status(400).json({ error: 'no picks on this result' });

    // 3. the PDF
    const pdf = await buildPdf({ page: PAGE, name, items, lang, weekly: payload.weekly === true });

    // 4. store it (public bucket, unguessable path) and remember the link
    const key = `${row.source}/${row.id}-${lang}.pdf`;
    const up = await fetch(`${QCZ}/storage/v1/object/${BUCKET}/${key}`, {
      method: 'POST', body: pdf,
      headers: { apikey: svc, Authorization: `Bearer ${svc}`, 'Content-Type': 'application/pdf', 'x-upsert': 'true' },
    });
    if (!up.ok) throw new Error('upload failed ' + up.status + ' ' + (await up.text()).slice(0, 200));
    const url = `${QCZ}/storage/v1/object/public/${BUCKET}/${key}`;
    await fetch(`${QCZ}/rest/v1/onboarding_intents?id=eq.${encodeURIComponent(row.id)}`, {
      method: 'PATCH', headers: { apikey: svc, Authorization: `Bearer ${svc}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({ pdf_url: url, pdf_lang: lang }),
    });
    return res.status(200).json({ url, cached: false, items: items.length });
  } catch (error) {
    console.error('result-pdf error:', error.message);
    return res.status(500).json({ error: error.message || 'PDF failed' });
  }
};

module.exports.__test = { loadItems, buildPdf };
