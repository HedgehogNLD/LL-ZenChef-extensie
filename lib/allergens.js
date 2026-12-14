// Herkent allergenen en dieetwensen in vrije tekst (interne notities, opmerkingen van gasten).
(function (root) {
  'use strict';

  // label -> lijst met zoekwoorden (kleine letters, zonder accenten). Woordgrenzen worden automatisch toegevoegd.
  // Een * aan het eind betekent "en alles wat erachter komt" (bv. noten* -> notenallergie).
  const DEFAULT_ALLERGENS = {
    'Gluten': ['gluten*', 'glutenvrij', 'coeliakie', 'celiac', 'tarwe*', 'gluten free', 'glutenintolerant*'],
    'Lactose': ['lactose*', 'lactosevrij', 'lactose free'],
    'Zuivel / melk': ['zuivel*', 'melk*', 'koemelk*', 'dairy', 'milk', 'melkeiwit*'],
    'Ei': ['ei', 'eieren', 'eiallergie', 'ei-allergie', 'eivrij', 'kippenei*', 'egg', 'eggs'],
    'Noten': ['noten*', 'noot', 'hazelno*', 'walno*', 'cashew*', 'amandel*', 'pecan*', 'pistache*', 'nuts', 'nut', 'tree nut*'],
    'Pinda': ['pinda*', 'peanut*', 'aardno*'],
    'Schaaldieren': ['schaaldier*', 'garnaal*', 'garnalen', 'kreeft*', 'krab*', 'langoustine*', 'gamba*', 'shellfish', 'crustacean*', 'shrimp*', 'prawn*'],
    'Weekdieren': ['weekdier*', 'mossel*', 'oester*', 'inktvis*', 'calamar*', 'sint-jakobsschelp*', 'coquille*', 'molluscs', 'mollusc*'],
    'Vis': ['vis', 'visallergie', 'geen vis', 'fish'],
    'Soja': ['soja*', 'soy*'],
    'Selderij': ['selderij*', 'knolselderij*', 'bleekselderij*', 'celery', 'celeriac'],
    'Mosterd': ['mosterd*', 'mustard'],
    'Sesam': ['sesam*', 'sesame'],
    'Sulfiet': ['sulfiet*', 'sulphite*', 'sulfite*', 'zwavel*'],
    'Lupine': ['lupine*', 'lupin'],
    'Vegetarisch': ['vegetarisch*', 'vegetarier*', 'vega', 'vegetarian*'],
    'Veganistisch': ['vegan*', 'veganistisch*', 'plantaardig*', 'veganist*'],
    'Pescotarisch': ['pescotari*', 'pescatari*'],
    'Halal': ['halal'],
    'Geen varkensvlees': ['varkensvlees', 'geen varken*', 'no pork', 'pork'],
    'Zwanger': ['zwanger*', 'pregnant'],
    'Ui / knoflook': ['ui', 'uien', 'knoflook*', 'onion*', 'garlic'],
    'Tomaat': ['tomaat*', 'tomaten*', 'tomato*'],
    'Paprika': ['paprika*'],
    'Fruit': ['kiwi*', 'aardbei*', 'appel*', 'perzik*', 'fruitallergie'],
    'Suiker / diabetes': ['diabet*', 'suikervrij', 'suikerziekte'],
    'Zoutarm': ['zoutarm*', 'zoutloos', 'geen zout', 'low salt', 'low sodium'],
  };

  // Woorden die erop wijzen dat de notitie over een dieet/allergie gaat.
  // Voor zeer algemene woorden (vis, ei, ui, melk, vega...) eisen we zo'n signaalwoord in dezelfde zin.
  const SIGNAL = /(allerg|intoleran|overgevoelig|dieet|geen\b|zonder\b|-?vrij\b|niet\s+tegen|mag\s+geen|eet\s+geen|kan\s+geen|free\b|no\b|without|avoid|\bvega|vegan|vegetari|halal|zwanger|coeliak|lactose|gluten)/i;
  const WEAK = new Set(['Vis', 'Ei', 'Ui / knoflook', 'Zuivel / melk', 'Tomaat', 'Paprika', 'Fruit', 'Geen varkensvlees', 'Vegetarisch', 'Noten']);

  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  function buildMatchers(table) {
    return Object.entries(table).map(([label, words]) => {
      const parts = words.map((w) => {
        const star = w.endsWith('*');
        const base = norm(star ? w.slice(0, -1) : w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
        return base + (star ? '[\\p{L}-]*' : '');
      });
      return { label, re: new RegExp('(?<![\\p{L}])(' + parts.join('|') + ')(?![\\p{L}])', 'giu') };
    });
  }

  let MATCHERS = buildMatchers(DEFAULT_ALLERGENS);

  function setCustomTable(extra) {
    const merged = Object.assign({}, DEFAULT_ALLERGENS);
    for (const [k, v] of Object.entries(extra || {})) merged[k] = (merged[k] || []).concat(v);
    MATCHERS = buildMatchers(merged);
  }

  /**
   * @returns {{label: string, phrase: string, sentence: string}[]}
   */
  function detect(text) {
    if (!text) return [];
    const found = new Map();
    // per zin, zodat "vis" in "visite" of "graag vis" niet zomaar telt
    const sentences = String(text).split(/(?<=[.!?\n;])\s+|\s+[|•]\s+/);
    for (const raw of sentences) {
      const s = norm(raw);
      const signal = SIGNAL.test(s);
      for (const m of MATCHERS) {
        m.re.lastIndex = 0;
        const hit = m.re.exec(s);
        if (!hit) continue;
        if (WEAK.has(m.label) && !signal) continue;
        if (!found.has(m.label)) found.set(m.label, { label: m.label, phrase: hit[1], sentence: raw.trim() });
      }
    }
    return [...found.values()];
  }

  root.LLAllergens = { detect, setCustomTable, DEFAULT_ALLERGENS };
})(typeof window !== 'undefined' ? window : globalThis);
