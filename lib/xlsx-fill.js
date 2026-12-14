// Vult het tabblad "Daglijst" van het sjabloon (.xlsx) in, met behoud van alle opmaak.
// Werkt rechtstreeks op de XML van het werkblad: alleen de celwaarden veranderen.
(function (root) {
  'use strict';

  // Indeling van het tabblad "Daglijst" (zie 17-10.xls).
  const LAYOUT = {
    sheetName: 'Daglijst',
    date: 'A1',
    timestamp: 'K28',
    blocks: [
      { headerRow: 4, couvertsRow: 5, tafelsRow: 6 },  // 17.00 – 18.45
      { headerRow: 8, couvertsRow: 9, tafelsRow: 10 }, // 19.00 – 21.00
    ],
    slotColumns: ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'],
    dietCol: 'B',
    dietRows: [18, 19, 20, 21, 22, 23],
    parkOpenUntil: 'B25', // "Park open tot": sluitingstijd van de Efteling die dag
    breakfast: 'G1', // "Gasten ontbijt": ontbijtgasten van de volgende ochtend
    // Per dag in te vullen, dus leeg laten: personeel (namen + tijden), specials (vis, soep) en het oude notitieveld.
    clear: ['B12', 'B13', 'B14', 'B15', 'B16', 'B17', 'D12', 'D13', 'D14', 'D15', 'D16', 'D17', 'B26', 'B27', 'B28', 'I20'], // B27 = dessertkar
    // Extra notitieblok rechts (samengevoegde cellen I17:K19), voor wat niet in de 6 regels past.
    overflowCell: 'I17',
  };

  const dec = new TextDecoder();
  const enc = new TextEncoder();

  const esc = (s) => String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    // Tekens die niet in XML 1.0 mogen
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&');

  function excelSerial(d) {
    const utc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
    return (utc - Date.UTC(1899, 11, 30)) / 86400000;
  }

  function colToNum(col) { let n = 0; for (const ch of col) n = n * 26 + (ch.charCodeAt(0) - 64); return n; }
  function splitRef(ref) { const m = /^([A-Z]+)(\d+)$/.exec(ref); return { col: m[1], row: +m[2] }; }

  function cellRegex(ref) {
    return new RegExp('<c r="' + ref + '"([^>]*?)(?:/>|>([\\s\\S]*?)</c>)');
  }

  function stripAttr(attrs, name) {
    return attrs.replace(new RegExp('\\s' + name + '="[^"]*"', 'g'), '');
  }

  /** Zet één cel. value: number | string | null (leegmaken). */
  function setCell(xml, ref, value) {
    let inner = '';
    let typeAttr = '';
    if (value === null || value === undefined || value === '') {
      inner = '';
    } else if (typeof value === 'number') {
      inner = '<v>' + value + '</v>';
    } else {
      typeAttr = ' t="inlineStr"';
      inner = '<is><t xml:space="preserve">' + esc(value) + '</t></is>';
    }
    const re = cellRegex(ref);
    if (re.test(xml)) {
      return xml.replace(re, (_m, attrs) => {
        const a = stripAttr(stripAttr(attrs, 't'), 'cm');
        return inner ? '<c r="' + ref + '"' + a + typeAttr + '>' + inner + '</c>' : '<c r="' + ref + '"' + a + '/>';
      });
    }
    if (!inner) return xml;
    // Cel bestaat nog niet: invoegen in de juiste rij, op kolomvolgorde.
    const { col, row } = splitRef(ref);
    const rowRe = new RegExp('(<row r="' + row + '"[^>]*?)(/>|>([\\s\\S]*?)</row>)');
    const newCell = '<c r="' + ref + '"' + typeAttr + '>' + inner + '</c>';
    if (!rowRe.test(xml)) throw new Error('Rij ' + row + ' ontbreekt in het sjabloon');
    return xml.replace(rowRe, (_m, open, _end, body) => {
      body = body || '';
      const cells = body.match(/<c r="[A-Z]+\d+"[\s\S]*?(?:\/>|<\/c>)/g) || [];
      let placed = false;
      const out = [];
      for (const c of cells) {
        const cc = /<c r="([A-Z]+)/.exec(c)[1];
        if (!placed && colToNum(cc) > colToNum(col)) { out.push(newCell); placed = true; }
        out.push(c);
      }
      if (!placed) out.push(newCell);
      return open.replace(/\/$/, '') + '>' + out.join('') + '</row>';
    });
  }

  function readCellText(xml, ref, shared) {
    const m = cellRegex(ref).exec(xml);
    if (!m || !m[2]) return null;
    const attrs = m[1];
    const body = m[2];
    if (/t="s"/.test(attrs)) {
      const v = /<v>([^<]*)<\/v>/.exec(body);
      return v ? shared[+v[1]] : null;
    }
    if (/t="inlineStr"/.test(attrs)) {
      return unesc((body.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join(''));
    }
    const v = /<v>([^<]*)<\/v>/.exec(body);
    if (!v) return null;
    const num = parseFloat(v[1]);
    if (num > 0 && num < 1) { // tijd als dagfractie
      const mins = Math.round(num * 1440);
      return String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0');
    }
    return v[1];
  }

  function parseShared(xml) {
    if (!xml) return [];
    return (xml.match(/<si>[\s\S]*?<\/si>/g) || []).map((si) =>
      unesc((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join('')));
  }

  /** "17.00", "17:00", "17u00" -> minuten na middernacht */
  function timeToMin(s) {
    const m = /(\d{1,2})\s*[.:u]\s*(\d{2})/.exec(String(s || ''));
    return m ? (+m[1]) * 60 + (+m[2]) : null;
  }

  function findSheetPath(files, name) {
    const wb = dec.decode(files.get('xl/workbook.xml'));
    const rels = dec.decode(files.get('xl/_rels/workbook.xml.rels'));
    const sm = new RegExp('<sheet [^>]*name="' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[^>]*r:id="([^"]+)"').exec(wb);
    if (!sm) throw new Error('Tabblad "' + name + '" niet gevonden in het sjabloon');
    const rm = new RegExp('<Relationship [^>]*Id="' + sm[1] + '"[^>]*Target="([^"]+)"').exec(rels)
      || new RegExp('<Relationship [^>]*Target="([^"]+)"[^>]*Id="' + sm[1] + '"').exec(rels);
    const target = rm[1].replace(/^\/?xl\//, '').replace(/^\//, '');
    return 'xl/' + target;
  }

  function removeCalcChain(files) {
    if (!files.has('xl/calcChain.xml')) return;
    files.delete('xl/calcChain.xml');
    const relsName = 'xl/_rels/workbook.xml.rels';
    files.set(relsName, enc.encode(dec.decode(files.get(relsName)).replace(/<Relationship [^>]*calcChain[^>]*\/>/g, '')));
    const ct = '[Content_Types].xml';
    files.set(ct, enc.encode(dec.decode(files.get(ct)).replace(/<Override [^>]*calcChain[^>]*\/>/g, '')));
  }

  // ---- Formules zelf uitrekenen ----
  // Excel rekent een gedownload bestand in de beveiligde weergave niet opnieuw uit en toont dan de oude
  // uitkomsten uit het sjabloon. Daarom schrijven we de juiste uitkomsten zelf in het bestand.
  // Ondersteund: getallen, celverwijzingen, bereiken in SUM(), + - * / en haakjes (genoeg voor de daglijst).
  function cellIndex(xml) {
    const cells = new Map(); // ref -> { formula, value }
    const re = /<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let m;
    while ((m = re.exec(xml))) {
      const [, ref, attrs, body = ''] = m;
      const f = /<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/.exec(body);
      if (f && !/t="shared"/.test(body)) { cells.set(ref, { formula: unesc(f[1]) }); continue; }
      if (/t="(s|inlineStr|str|b|e)"/.test(attrs)) { cells.set(ref, { value: null }); continue; }
      const v = /<v>([^<]*)<\/v>/.exec(body);
      cells.set(ref, { value: v ? parseFloat(v[1]) : null });
    }
    return cells;
  }

  function evalFormula(src, get) {
    const toks = src.replace(/\$/g, '').match(/[A-Z]+\d+:[A-Z]+\d+|[A-Z]+\d+|[A-Z]+(?=\()|\d+(?:[.,]\d+)?|[-+*/(),]/g) || [];
    let i = 0;
    const peek = () => toks[i];
    const next = () => toks[i++];
    const range = (r) => {
      const [a, b] = r.split(':').map(splitRef);
      const out = [];
      for (let row = a.row; row <= b.row; row++) {
        for (let c = colToNum(a.col); c <= colToNum(b.col); c++) {
          let col = ''; let n = c;
          while (n > 0) { col = String.fromCharCode(65 + ((n - 1) % 26)) + col; n = Math.floor((n - 1) / 26); }
          out.push(get(col + row));
        }
      }
      return out;
    };
    function primary() {
      const t = next();
      if (t === undefined) throw new Error('einde formule');
      if (t === '(') { const v = expr(); next(); return v; }
      if (t === '-') return -primary();
      if (t === '+') return primary();
      if (/^\d/.test(t)) return parseFloat(t.replace(',', '.'));
      if (/^[A-Z]+\d+$/.test(t)) return get(t);
      if (/^[A-Z]+$/.test(t)) {
        if (t !== 'SUM') throw new Error('functie ' + t);
        next(); // (
        let sum = 0;
        while (peek() !== ')') {
          const a = peek();
          if (/:/.test(a)) { next(); sum += range(a).reduce((x, y) => x + y, 0); } else sum += expr();
          if (peek() === ',') next();
        }
        next(); // )
        return sum;
      }
      throw new Error('onbekend: ' + t);
    }
    function term() {
      let v = primary();
      while (peek() === '*' || peek() === '/') { const op = next(); const r = primary(); v = op === '*' ? v * r : v / r; }
      return v;
    }
    function expr() {
      let v = term();
      while (peek() === '+' || peek() === '-') { const op = next(); const r = term(); v = op === '+' ? v + r : v - r; }
      return v;
    }
    const v = expr();
    if (i !== toks.length) throw new Error('rest in formule');
    return v;
  }

  function recalc(xml) {
    const cells = cellIndex(xml);
    const results = new Map();
    const pending = [...cells].filter(([, c]) => c.formula !== undefined);
    // Een paar rondes, zodat formules die op andere formules steunen (K15 = G1 - K14) ook kloppen.
    for (let pass = 0; pass < 10 && pending.length; pass++) {
      for (let k = pending.length - 1; k >= 0; k--) {
        const [ref, c] = pending[k];
        let blocked = false;
        const get = (r) => {
          const x = cells.get(r);
          if (x && x.formula !== undefined) { if (!results.has(r)) { blocked = true; return 0; } return results.get(r); }
          return x && typeof x.value === 'number' && !isNaN(x.value) ? x.value : 0;
        };
        try {
          const v = evalFormula(c.formula, get);
          if (blocked) continue;
          results.set(ref, v);
          pending.splice(k, 1);
        } catch (e) { pending.splice(k, 1); /* niet ondersteund: oude uitkomst laten staan */ }
      }
    }
    for (const [ref, v] of results) {
      if (!isFinite(v)) continue;
      const num = Math.round(v * 1e10) / 1e10;
      xml = xml.replace(cellRegex(ref), (whole, attrs, body) => {
        body = body || '';
        const a = stripAttr(attrs, 't');
        body = /<v>[^<]*<\/v>/.test(body) ? body.replace(/<v>[^<]*<\/v>/, '<v>' + num + '</v>') : body + '<v>' + num + '</v>';
        return '<c r="' + ref + '"' + a + '>' + body + '</c>';
      });
    }
    return xml;
  }

  /**
   * @param {ArrayBuffer} template  .xlsx-sjabloon
   * @param {{date: Date, slots: Object<string,{couverts:number,tafels:number}>, dietLines: string[], exportedAt?: Date}} data
   * @returns {Promise<{bytes: Uint8Array, warnings: string[]}>}
   */
  async function fillDaglijst(template, data) {
    const files = await root.LLZip.readZip(template);
    const warnings = [];
    const shared = parseShared(files.has('xl/sharedStrings.xml') ? dec.decode(files.get('xl/sharedStrings.xml')) : '');
    const sheetPath = findSheetPath(files, LAYOUT.sheetName);
    let xml = dec.decode(files.get(sheetPath));

    // 1. Tijdkolommen uit het sjabloon lezen
    const columns = []; // {min, col, block}
    LAYOUT.blocks.forEach((b) => {
      for (const col of LAYOUT.slotColumns) {
        const min = timeToMin(readCellText(xml, col + b.headerRow, shared));
        if (min !== null) columns.push({ min, col, block: b });
      }
    });
    if (!columns.length) throw new Error('Geen tijdvakken (17.00, 17.15, …) gevonden in het sjabloon');
    columns.sort((a, b) => a.min - b.min);

    // 2. Oude couverts/tafels leegmaken
    LAYOUT.blocks.forEach((b) => {
      for (const col of LAYOUT.slotColumns) {
        xml = setCell(xml, col + b.couvertsRow, null);
        xml = setCell(xml, col + b.tafelsRow, null);
      }
    });

    // 3. Reserveringen per tijdvak tellen
    const totals = new Map(); // col+block -> {couverts, tafels, cell}
    for (const [time, v] of Object.entries(data.slots || {})) {
      const min = timeToMin(time);
      if (min === null) continue;
      let target = columns[0];
      for (const c of columns) if (c.min <= min) target = c;
      if (target.min !== min) {
        warnings.push(time + ' staat niet op de daglijst; geteld bij ' +
          String(Math.floor(target.min / 60)).padStart(2, '0') + ':' + String(target.min % 60).padStart(2, '0'));
      }
      const key = target.col + target.block.couvertsRow;
      const t = totals.get(key) || { couverts: 0, tafels: 0, target };
      t.couverts += v.couverts || 0;
      t.tafels += v.tafels || 0;
      totals.set(key, t);
    }
    for (const t of totals.values()) {
      xml = setCell(xml, t.target.col + t.target.block.couvertsRow, t.couverts);
      xml = setCell(xml, t.target.col + t.target.block.tafelsRow, t.tafels);
    }

    // 4. Dieetwensen / allergieën
    const lines = (data.dietLines || []).slice();
    const n = LAYOUT.dietRows.length;
    LAYOUT.dietRows.forEach((r, i) => { xml = setCell(xml, LAYOUT.dietCol + r, lines[i] || null); });
    xml = setCell(xml, LAYOUT.overflowCell, lines.length > n ? lines.slice(n).join('\n') : null);
    if (lines.length > n) {
      warnings.push((lines.length - n) + ' dieetregel(s) extra in het notitievak rechts (I17) gezet');
      // tekstterugloop aanzetten is via de stijl van het sjabloon; samengevoegde cel I17:K19.
    }

    // 5. Vaste velden leegmaken, ontbijtgasten invullen
    for (const ref of LAYOUT.clear) xml = setCell(xml, ref, null);
    // Park open tot: "20:00" -> dagfractie (cel heeft tijdopmaak uu:mm); tekst (bv. "gesloten") letterlijk
    const park = data.parkOpenUntil;
    const pm = typeof park === 'string' && /^(\d{1,2}):(\d{2})$/.exec(park);
    xml = setCell(xml, LAYOUT.parkOpenUntil, pm ? (+pm[1] * 60 + +pm[2]) / 1440 : (park || null));
    xml = setCell(xml, LAYOUT.breakfast, typeof data.breakfastGuests === 'number' ? data.breakfastGuests : null);

    // 6. Datum en tijdstip
    xml = setCell(xml, LAYOUT.date, Math.floor(excelSerial(data.date)));
    xml = setCell(xml, LAYOUT.timestamp, excelSerial(data.exportedAt || new Date()));

    // 7. Formule-uitkomsten (totalen, niet gereserveerd, tafels) zelf uitrekenen
    xml = recalc(xml);

    files.set(sheetPath, enc.encode(xml));

    // 8. Werkmap: formules opnieuw laten berekenen bij openen; lokaal pad uit het sjabloon halen
    removeCalcChain(files);
    let wb = dec.decode(files.get('xl/workbook.xml'));
    wb = wb.replace(/<mc:AlternateContent[^>]*>\s*<mc:Choice Requires="x15">\s*<x15ac:absPath[\s\S]*?<\/mc:AlternateContent>/, '');
    wb = /<calcPr[^>]*fullCalcOnLoad/.test(wb) ? wb
      : wb.replace(/<calcPr([^>]*?)\/>/, '<calcPr$1 fullCalcOnLoad="1"/>');
    files.set('xl/workbook.xml', enc.encode(wb));

    return { bytes: await root.LLZip.writeZip(files), warnings };
  }

  root.LLXlsx = { fillDaglijst, excelSerial, timeToMin, LAYOUT, evalFormula };
})(typeof window !== 'undefined' ? window : globalThis);
