// Generates 1,000 bilingual (TR/EN) quiz questions from the tables in question-data.mjs.
// Run:  node scripts/generate-questions.mjs   → writes scripts/questions-1000.json
// The random generator has a fixed seed, so every run gives exactly the same questions
// (running the import twice just overwrites them instead of adding duplicates).

import { writeFileSync } from 'node:fs';
import * as D from './question-data.mjs';

const TOTAL = 1000;
// How many questions each category gets (history and arts use everything they have)
const TARGET = { geography: 240, turkiye: 200, science: 196 }; // tech gets the rest

// ---------- Seeded random numbers (mulberry32) ----------
let seed = 20261203;
function rand() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (min, max) => min + Math.floor(rand() * (max - min + 1));
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- Turkish grammar helpers ----------
const VOWELS = 'aeıioöuüAEIİOÖUÜ';
function lastVowel(word) {
  for (let i = word.length - 1; i >= 0; i--) if (VOWELS.includes(word[i])) return word[i].toLocaleLowerCase('tr');
  return 'e';
}
// Genitive with apostrophe: Fransa'nın, İran'ın, Peru'nun, Mısır'ın, Şili'nin, Küba'nın
// Loanwords whose final "l" is soft take front vowels: Senegal'in, Nepal'in
const SOFT_ENDING = new Set(['Senegal', 'Nepal']);
function genitive(name) {
  if (SOFT_ENDING.has(name)) return `${name}'in`;
  const v = lastVowel(name);
  const vowel = { a: 'ı', ı: 'ı', e: 'i', i: 'i', o: 'u', u: 'u', ö: 'ü', ü: 'ü' }[v];
  const endsWithVowel = VOWELS.includes(name[name.length - 1]);
  return `${name}'${endsWithVowel ? 'n' : ''}${vowel}n`;
}
const trNum = (n) => n.toLocaleString('tr-TR');
const enNum = (n) => n.toLocaleString('en-US');
function enOrdinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// ---------- Question builder ----------
// answers: [{ en, tr }] with the correct one first; they are shuffled here
function make(category, difficulty, question, correct, wrong, fact) {
  const options = [correct, ...wrong];
  const keys = options.map((o) => `${o.en}|${o.tr}`);
  if (new Set(keys).size !== 4 || options.some((o) => !o.en || !o.tr)) throw new Error(`Bad options: ${question.en} ${keys}`);
  const order = shuffle([0, 1, 2, 3]);
  return {
    category,
    difficulty,
    question,
    answers: { tr: order.map((i) => options[i].tr), en: order.map((i) => options[i].en) },
    correct: order.indexOf(0),
    fact,
    source: 'generated',
  };
}

// Three different wrong options from a pool (never the correct text)
function distractors(pool, correct, n = 3) {
  const out = [];
  for (const o of shuffle(pool)) {
    if (o.en === correct.en || o.tr === correct.tr) continue;
    if (out.some((x) => x.en === o.en || x.tr === o.tr)) continue;
    out.push(o);
    if (out.length === n) break;
  }
  if (out.length < n) throw new Error(`Not enough options for ${correct.en}`);
  return out;
}

// Wrong numeric answers close to the right one
function nearNumbers(value, spread, { min = 0, format = (n) => ({ en: enNum(n), tr: trNum(n) }) } = {}) {
  const set = new Set([value]);
  let guard = 0;
  while (set.size < 4 && guard++ < 500) {
    const n = value + int(-spread, spread);
    if (n >= min && n !== value) set.add(n);
  }
  return [...set].slice(1).map(format);
}

const pools = { geography: [], turkiye: [], science: [], tech: [], history: [], arts: [] };

// Built-in questions already ask these, so the generator skips them
const SKIP_CAPITAL = new Set(['Australia', 'Canada', 'Japan', 'Brazil']);
const SKIP_SYMBOL = new Set(['Au']);
const SKIP_NUMBER = new Set([1]);
const SKIP_BOOK = new Set(['Pride and Prejudice']);

// ---------- Geography: capitals and continents ----------
const countries = D.COUNTRIES.map(([en, tr, capEn, capTr, cont, diff]) => ({ en, tr, capEn, capTr, cont, diff }));
const capitalOpts = countries.map((c) => ({ en: c.capEn, tr: c.capTr }));
const countryOpts = countries.map((c) => ({ en: c.en, tr: c.tr }));
const continentOpts = Object.values(D.CONTINENTS).map(([en, tr]) => ({ en, tr }));

for (const c of countries) {
  const cap = { en: c.capEn, tr: c.capTr };
  const fact = { tr: `${c.capTr}, ${genitive(c.tr)} başkentidir.`, en: `${c.capEn} is the capital of ${c.en}.` };
  if (!SKIP_CAPITAL.has(c.en)) {
    pools.geography.push(make('geography', c.diff, { tr: `${genitive(c.tr)} başkenti neresidir?`, en: `What is the capital of ${c.en}?` }, cap, distractors(capitalOpts, cap), fact));
  }
  pools.geography.push(make('geography', Math.min(3, c.diff + 1), { tr: `Başkenti ${c.capTr} olan ülke hangisidir?`, en: `Which country's capital is ${c.capEn}?` }, { en: c.en, tr: c.tr }, distractors(countryOpts, { en: c.en, tr: c.tr }), fact));
  if (c.cont) {
    const [en, tr] = D.CONTINENTS[c.cont];
    pools.geography.push(make('geography', c.diff, { tr: `${c.tr} hangi kıtada yer alır?`, en: `On which continent is ${c.en}?` }, { en, tr }, distractors(continentOpts, { en, tr }), { tr: `${c.tr}, ${tr} kıtasında yer alır.`, en: `${c.en} is in ${en}.` }));
  }
}

// ---------- Türkiye: plate codes, regions, presidents ----------
const FAMOUS_PLATES = new Set([1, 6, 7, 16, 34, 35, 41, 42, 55, 61]);
const provinces = D.PROVINCES.map(([name, region], i) => ({ name, region, plate: i + 1 }));
const provinceOpts = provinces.map((p) => ({ en: p.name, tr: p.name }));
const regionOpts = Object.values(D.REGIONS).map(([en, tr]) => ({ en, tr }));
const pad = (n) => String(n).padStart(2, '0');

for (const p of provinces) {
  const [regEn, regTr] = D.REGIONS[p.region];
  const diff = FAMOUS_PLATES.has(p.plate) ? 1 : p.plate <= 40 ? 2 : 3;
  const plateFact = { tr: `${p.name} ilinin plaka kodu ${pad(p.plate)}.`, en: `The licence plate code of ${p.name} is ${pad(p.plate)}.` };
  pools.turkiye.push(make('turkiye', diff, { tr: `${pad(p.plate)} plaka kodu hangi ile aittir?`, en: `Which province has the licence plate code ${pad(p.plate)}?` }, { en: p.name, tr: p.name }, distractors(provinceOpts, { en: p.name, tr: p.name }), plateFact));
  const plateOpts = nearNumbers(p.plate, 12, { min: 1, format: (n) => ({ en: pad(Math.min(n, 81)), tr: pad(Math.min(n, 81)) }) });
  if (new Set(plateOpts.map((o) => o.en)).size === 3 && !plateOpts.some((o) => o.en === pad(p.plate))) {
    pools.turkiye.push(make('turkiye', diff, { tr: `${p.name} ilinin plaka kodu kaçtır?`, en: `What is the licence plate code of ${p.name}?` }, { en: pad(p.plate), tr: pad(p.plate) }, plateOpts, plateFact));
  }
  pools.turkiye.push(make('turkiye', diff === 1 ? 1 : 2, { tr: `${p.name} hangi coğrafi bölgededir?`, en: `In which geographical region of Türkiye is ${p.name}?` }, { en: regEn, tr: regTr }, distractors(regionOpts, { en: regEn, tr: regTr }), { tr: `${p.name}, ${regTr} Bölgesi'nde yer alır.`, en: `${p.name} is in the ${regEn} Region.` }));
}

const presidentOpts = D.PRESIDENTS.map((n) => ({ en: n, tr: n }));
D.PRESIDENTS.forEach((name, i) => {
  const n = i + 1;
  if (n === 1) return; // built-in question already asks who founded the Republic
  pools.turkiye.push(make('turkiye', n <= 3 || n >= 11 ? 2 : 3, { tr: `Türkiye Cumhuriyeti'nin ${n}. Cumhurbaşkanı kimdir?`, en: `Who ${n === D.PRESIDENTS.length ? 'is' : 'was'} the ${enOrdinal(n)} President of the Republic of Türkiye?` }, { en: name, tr: name }, distractors(presidentOpts, { en: name, tr: name }), { tr: `${name}, Türkiye'nin ${n}. Cumhurbaşkanıdır.`, en: `${name} is the ${enOrdinal(n)} President of Türkiye.` }));
});

// ---------- Science: elements, hand-written questions, maths ----------
const elementOpts = D.ELEMENTS.map(([en, tr]) => ({ en, tr }));
const symbolOpts = D.ELEMENTS.map(([, , sym]) => ({ en: sym, tr: sym }));
for (const [en, tr, sym, z, diff] of D.ELEMENTS) {
  const fact = { tr: `${tr} elementinin sembolü ${sym}, atom numarası ${z}.`, en: `${en} has the symbol ${sym} and atomic number ${z}.` };
  if (!SKIP_SYMBOL.has(sym)) pools.science.push(make('science', diff, { tr: `${tr} elementinin sembolü nedir?`, en: `What is the chemical symbol of ${en.toLowerCase()}?` }, { en: sym, tr: sym }, distractors(symbolOpts, { en: sym, tr: sym }), fact));
  pools.science.push(make('science', Math.min(3, diff + 1), { tr: `"${sym}" sembolü hangi elemente aittir?`, en: `Which element has the symbol "${sym}"?` }, { en, tr }, distractors(elementOpts, { en, tr }), fact));
  if (!SKIP_NUMBER.has(z)) pools.science.push(make('science', 3, { tr: `${tr} elementinin atom numarası kaçtır?`, en: `What is the atomic number of ${en.toLowerCase()}?` }, { en: String(z), tr: String(z) }, nearNumbers(z, 6, { min: 1 }), fact));
}
for (const [qEn, qTr, cEn, cTr, wrong, diff] of D.SCIENCE) {
  pools.science.push(make('science', diff, { tr: qTr, en: qEn }, { en: cEn, tr: cTr }, wrong.map(([en, tr]) => ({ en, tr })), { tr: `Doğru cevap: ${cTr}.`, en: `The answer is ${cEn}.` }));
}

// Percent suffixes in Turkish depend on how the number is read ("yüzde yirmi" → yirmisi)
const PERCENT_SUFFIX = { 5: "'i", 10: "'u", 15: "'i", 20: "'si", 25: "'i", 30: "'u", 40: "'ı", 50: "'si", 60: "'ı", 75: "'i", 80: "'i", 90: "'ı" };
function mathQuestion() {
  const kind = pick(['mul', 'mul', 'add', 'sub', 'pct', 'sq', 'root']);
  let qTr, qEn, value, diff, factTr, factEn;
  if (kind === 'mul') {
    const a = int(6, 19);
    const b = int(6, 19);
    value = a * b;
    diff = a > 12 || b > 12 ? 2 : 1;
    qTr = `${a} × ${b} kaçtır?`;
    qEn = `What is ${a} × ${b}?`;
  } else if (kind === 'add') {
    const a = int(120, 980);
    const b = int(120, 980);
    value = a + b;
    diff = 1;
    qTr = `${a} + ${b} kaçtır?`;
    qEn = `What is ${a} + ${b}?`;
  } else if (kind === 'sub') {
    const a = int(500, 1500);
    const b = int(100, a - 50);
    value = a - b;
    diff = 1;
    qTr = `${a} − ${b} kaçtır?`;
    qEn = `What is ${a} − ${b}?`;
  } else if (kind === 'pct') {
    const p = pick(Object.keys(PERCENT_SUFFIX).map(Number));
    const n = pick([40, 60, 80, 120, 160, 200, 240, 300, 400, 500, 600, 800]);
    value = (n * p) / 100;
    if (!Number.isInteger(value)) return null;
    diff = 2;
    qTr = `${n} sayısının %${p}${PERCENT_SUFFIX[p]} kaçtır?`;
    qEn = `What is ${p}% of ${n}?`;
  } else if (kind === 'sq') {
    const a = int(11, 25);
    value = a * a;
    diff = 2;
    qTr = `${a}² kaçtır?`;
    qEn = `What is ${a}²?`;
  } else {
    const a = int(11, 30);
    value = a;
    diff = 2;
    qTr = `√${trNum(a * a)} kaçtır?`;
    qEn = `What is √${enNum(a * a)}?`;
  }
  factTr = `Doğru cevap: ${trNum(value)}.`;
  factEn = `The answer is ${enNum(value)}.`;
  const spread = Math.max(3, Math.round(value * 0.15));
  return make('science', diff, { tr: qTr, en: qEn }, { en: enNum(value), tr: trNum(value) }, nearNumbers(value, spread, { min: 0 }), { tr: factTr, en: factEn });
}

// ---------- Technology ----------
const fullForms = D.ABBREVIATIONS.map(([, full]) => ({ en: full, tr: full }));
for (const [abbr, full] of D.ABBREVIATIONS) {
  pools.tech.push(make('tech', abbr.length <= 3 ? 1 : 2, { tr: `"${abbr}" kısaltmasının açılımı nedir?`, en: `What does "${abbr}" stand for?` }, { en: full, tr: full }, distractors(fullForms, { en: full, tr: full }), { tr: `${abbr} = ${full}.`, en: `${abbr} stands for ${full}.` }));
}
const creatorOpts = D.CREATORS.map(([, , person]) => ({ en: person, tr: person }));
for (const [whatEn, whatTr, person, diff] of D.CREATORS) {
  pools.tech.push(make('tech', diff, { tr: `${whatTr} kim geliştirdi?`, en: `Who created ${whatEn}?` }, { en: person, tr: person }, distractors(creatorOpts, { en: person, tr: person }), { tr: `${person}.`, en: `${person}.` }));
}
const founderOpts = D.FOUNDERS.map(([, person]) => ({ en: person, tr: person }));
for (const [company, person] of D.FOUNDERS) {
  pools.tech.push(make('tech', 1, { tr: `${company} şirketinin kurucularından biri kimdir?`, en: `Who is one of the founders of ${company}?` }, { en: person, tr: person }, distractors(founderOpts, { en: person, tr: person }), { tr: `${person}, ${company} şirketinin kurucularındandır.`, en: `${person} is one of the founders of ${company}.` }));
}
const techCountryOpts = [...new Map(D.COMPANY_COUNTRY.map(([, en, tr]) => [en, { en, tr }])).values()];
for (const [company, en, tr] of D.COMPANY_COUNTRY) {
  pools.tech.push(make('tech', 2, { tr: `${company} hangi ülkenin şirketidir?`, en: `Which country does the company ${company} come from?` }, { en, tr }, distractors(techCountryOpts, { en, tr }), { tr: `${company} bir ${tr} şirketidir.`, en: `${company} is a company from ${en}.` }));
}

function binaryQuestion(kind) {
  if (kind === 'bin') {
    const n = int(5, 63);
    if (n === 10) return null; // built-in question
    const b = n.toString(2);
    return make('tech', n > 31 ? 3 : 2, { tr: `İkilik (binary) ${b} sayısının onluk karşılığı nedir?`, en: `What is the binary number ${b} in decimal?` }, { en: String(n), tr: String(n) }, nearNumbers(n, 5, { min: 1 }), { tr: `${b} (ikilik) = ${n} (onluk).`, en: `${b} in binary = ${n} in decimal.` });
  }
  if (kind === 'toBin') {
    const n = int(5, 40);
    const fmt = (x) => ({ en: x.toString(2), tr: x.toString(2) });
    return make('tech', 2, { tr: `Onluk ${n} sayısının ikilik (binary) karşılığı nedir?`, en: `What is the decimal number ${n} in binary?` }, fmt(n), nearNumbers(n, 4, { min: 1, format: fmt }), { tr: `${n} = ${n.toString(2)} (ikilik).`, en: `${n} = ${n.toString(2)} in binary.` });
  }
  const n = int(17, 255);
  const h = n.toString(16).toUpperCase();
  return make('tech', 3, { tr: `Onaltılık (hex) 0x${h} sayısının onluk karşılığı nedir?`, en: `What is the hexadecimal number 0x${h} in decimal?` }, { en: String(n), tr: String(n) }, nearNumbers(n, 16, { min: 1 }), { tr: `0x${h} = ${n}.`, en: `0x${h} = ${n}.` });
}

// ---------- History ----------
// (The events already asked by built-in questions, like 1453 or 1923, are not in the table)
const askedYears = new Set();
for (const [en, tr, year, diff] of D.EVENTS) {
  const fact = { tr: `${tr}: ${year}.`, en: `${en[0].toUpperCase() + en.slice(1)}: ${year}.` };
  pools.history.push(make('history', diff, { tr: `${tr} hangi yılda gerçekleşti?`, en: `In which year did ${en} take place?` }, { en: String(year), tr: String(year) }, nearNumbers(year, year < 1000 ? 40 : 15, { min: 1, format: (n) => ({ en: String(n), tr: String(n) }) }), fact));
  if (askedYears.has(year)) continue; // one "what happened in …?" per year
  askedYears.add(year);
  const others = D.EVENTS.filter((e) => Math.abs(e[2] - year) > 2).map(([oEn, oTr]) => ({ en: oEn[0].toUpperCase() + oEn.slice(1), tr: oTr }));
  const right = { en: en[0].toUpperCase() + en.slice(1), tr };
  pools.history.push(make('history', Math.min(3, diff + 1), { tr: `${year} yılında aşağıdakilerden hangisi gerçekleşti?`, en: `Which of these happened in ${year}?` }, right, distractors(others, right), fact));
}
const builderOpts = D.MONUMENTS.map(([, , en, tr]) => ({ en, tr }));
for (const [en, tr, bEn, bTr] of D.MONUMENTS) {
  pools.history.push(make('history', 2, { tr: `${tr} hangi uygarlık tarafından inşa edildi?`, en: `Who built ${en}?` }, { en: bEn, tr: bTr }, distractors(builderOpts, { en: bEn, tr: bTr }), { tr: `${tr}: ${bTr}.`, en: `${en[0].toUpperCase() + en.slice(1)}: ${bEn}.` }));
}

// ---------- Arts ----------
const authorOpts = [...new Set(D.BOOKS.map((b) => b[2]))].map((a) => ({ en: a, tr: a }));
const titleOpts = D.BOOKS.map(([en, tr, author]) => ({ en: `"${en}"`, tr: `"${tr}"`, author }));
const askedAuthors = new Set();
for (const [en, tr, author, diff] of D.BOOKS) {
  const fact = { tr: `"${tr}" ${author} tarafından yazıldı.`, en: `"${en}" was written by ${author}.` };
  if (!SKIP_BOOK.has(en)) pools.arts.push(make('arts', diff, { tr: `"${tr}" adlı eserin yazarı kimdir?`, en: `Who wrote "${en}"?` }, { en: author, tr: author }, distractors(authorOpts, { en: author, tr: author }), fact));
  if (askedAuthors.has(author)) continue; // one "which book is by …?" per author
  askedAuthors.add(author);
  const right = { en: `"${en}"`, tr: `"${tr}"` };
  pools.arts.push(make('arts', Math.min(3, diff + 1), { tr: `Aşağıdaki eserlerden hangisi ${author} tarafından yazılmıştır?`, en: `Which of these books was written by ${author}?` }, right, distractors(titleOpts.filter((t) => t.author !== author), right), fact));
}
const artistOpts = [...new Set(D.PAINTINGS.map((p) => p[2]))].map((a) => ({ en: a, tr: a }));
const paintingOpts = D.PAINTINGS.map(([en, tr, artist]) => ({ en: `"${en}"`, tr: `"${tr}"`, artist }));
for (const [en, tr, artist, diff] of D.PAINTINGS) {
  const fact = { tr: `"${tr}" ${artist} tarafından yapıldı.`, en: `"${en}" was painted by ${artist}.` };
  pools.arts.push(make('arts', diff, { tr: `"${tr}" adlı eseri kim yaptı?`, en: `Who painted "${en}"?` }, { en: artist, tr: artist }, distractors(artistOpts, { en: artist, tr: artist }), fact));
  const right = { en: `"${en}"`, tr: `"${tr}"` };
  pools.arts.push(make('arts', Math.min(3, diff + 1), { tr: `Aşağıdaki tablolardan hangisi ${artist} tarafından yapılmıştır?`, en: `Which of these paintings is by ${artist}?` }, right, distractors(paintingOpts.filter((p) => p.artist !== artist), right), fact));
}
const composerOpts = [...new Set(D.MUSIC.map((m) => m[2]))].map((a) => ({ en: a, tr: a }));
for (const [en, tr, composer, diff] of D.MUSIC) {
  pools.arts.push(make('arts', diff, { tr: `${tr} adlı eserin bestecisi kimdir?`, en: `Who composed ${en}?` }, { en: composer, tr: composer }, distractors(composerOpts, { en: composer, tr: composer }), { tr: `${tr}: ${composer}.`, en: `${en}: ${composer}.` }));
}

// ---------- Pick the final 1,000 ----------
const final = [];
const take = (cat, n) => final.push(...shuffle(pools[cat]).slice(0, n));
take('history', pools.history.length);
take('arts', pools.arts.length);
take('geography', TARGET.geography);
take('turkiye', TARGET.turkiye);

// Science and tech: fixed questions first, then random maths / number-system questions
const seen = new Set(final.map((q) => q.question.en));
function fill(cat, target, makeOne) {
  const list = shuffle(pools[cat]).slice(0, target);
  list.forEach((q) => seen.add(q.question.en));
  let guard = 0;
  while (list.length < target && guard++ < 10000) {
    const q = makeOne();
    if (q && !seen.has(q.question.en)) {
      seen.add(q.question.en);
      list.push(q);
    }
  }
  final.push(...list);
}
fill('science', TARGET.science, mathQuestion);
fill('tech', TOTAL - final.length, () => binaryQuestion(pick(['bin', 'bin', 'toBin', 'hex'])));

if (final.length !== TOTAL) throw new Error(`Expected ${TOTAL}, got ${final.length}`);

// Stable ids: GEN-<CATEGORY>-0001 …
const counters = {};
const out = final.map((q) => {
  const prefix = q.category.slice(0, 3).toUpperCase();
  counters[prefix] = (counters[prefix] || 0) + 1;
  return { id: `GEN-${prefix}-${String(counters[prefix]).padStart(4, '0')}`, ...q };
});

const file = new URL('./questions-1000.json', import.meta.url);
writeFileSync(file, JSON.stringify(out, null, 1));
const byCat = out.reduce((m, q) => ({ ...m, [q.category]: (m[q.category] || 0) + 1 }), {});
console.log(`Wrote ${out.length} questions →`, file.pathname);
console.log(byCat);
