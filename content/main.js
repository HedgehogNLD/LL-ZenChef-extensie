// Hoofdscript van de extensie op app.zenchef.com
(function () {
  'use strict';

  const bookings = new Map(); // id -> genormaliseerde reservering
  const loadedDays = new Set(); // dagen waarvan het volledige dagoverzicht binnen is
  const dayWaiters = []; // { date, resolve }
  let settings = { onePage: true, tags: true, customAllergens: {}, exportShift: 'Diner', breakfastShift: 'Ontbijt' };

  const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const pad = (n) => String(n).padStart(2, '0');
  const isoDay = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

  // ---------- Gegevens uit de pagina ontvangen ----------
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data) return;
    if (ev.data.__llz === 'daily-error') { resolveDay(ev.data.date, false); return; }
    if (ev.data.__llz !== 'json') return;
    const data = ev.data.data;
    const found = LLAdapter.extract(data);
    const dailyDate = data && typeof data.date === 'string' && Array.isArray(data.shifts) ? data.date : null;
    if (dailyDate) {
      // dagoverzicht: reserveringen van de meegestuurde diensten die er niet meer in staan, zijn verwijderd
      const shifts = new Set(data.shifts.map((s) => norm(s.name)));
      for (const [id, b] of bookings) if (b.day === dailyDate && shifts.has(norm(b.shift))) bookings.delete(id);
    }
    for (const b of found) {
      const prev = bookings.get(b.id);
      bookings.set(b.id, prev ? mergeBooking(prev, b) : b);
    }
    if (dailyDate) { loadedDays.add(dailyDate); resolveDay(dailyDate, true); }
    if (!found.length && !dailyDate) return;
    updatePanel();
    scheduleScan();
  });

  function resolveDay(date, ok) {
    for (let i = dayWaiters.length - 1; i >= 0; i--) {
      if (dayWaiters[i].date === date) { dayWaiters[i].resolve(ok); dayWaiters.splice(i, 1); }
    }
  }

  /** Zorgt dat het dagoverzicht van `date` geladen is (vraagt het zo nodig op). Geeft true/false. */
  function ensureDay(date) {
    if (loadedDays.has(date)) return Promise.resolve(true);
    return new Promise((resolve) => {
      dayWaiters.push({ date, resolve });
      window.postMessage({ __llz: 'req-daily', date }, location.origin);
      setTimeout(() => resolveDay(date, loadedDays.has(date)), 10000);
    });
  }

  const nextDay = (iso) => { const [y, m, d] = iso.split('-').map(Number); return isoDay(new Date(y, m - 1, d + 1)); };

  /** Aantal ontbijtgasten op `date` (geannuleerd / no-show telt niet mee). */
  function breakfastGuests(date) {
    const want = norm(settings.breakfastShift || 'Ontbijt');
    let n = 0;
    for (const b of bookings.values()) if (b.day === date && LLAdapter.isActive(b) && norm(b.shift) === want) n += b.pax;
    return n;
  }

  /** Sluitingstijd van de Efteling op `date` ("20:00"), "gesloten", of null met een waarschuwing. */
  function parkHours(date) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: 'efteling-hours', date }, (r) => {
          if (chrome.runtime.lastError || !r) return resolve({ value: null, warning: 'Openingstijden Efteling niet bereikbaar; "Park open tot" is leeg gelaten' });
          if (!r.ok) return resolve({ value: null, warning: 'Openingstijden Efteling: ' + r.error + '; "Park open tot" is leeg gelaten' });
          if (!r.known) return resolve({ value: null, warning: 'Efteling geeft geen openingstijden voor ' + date + ' (verleden dag?); "Park open tot" is leeg gelaten' });
          resolve({ value: r.close || 'gesloten', warning: null });
        });
      } catch (e) {
        resolve({ value: null, warning: 'Openingstijden Efteling niet bereikbaar; "Park open tot" is leeg gelaten' });
      }
    });
  }

  // Een detail-antwoord kan meer velden hebben dan het lijst-antwoord: velden aanvullen, niet wissen.
  function mergeBooking(a, b) {
    const out = Object.assign({}, a);
    for (const [k, v] of Object.entries(b)) if (v !== '' && v != null && v !== 0) out[k] = v;
    delete out._info;
    return out;
  }

  // ---------- Allergenen per reservering ----------
  // Woorden die laten zien dat een tekst in het veld "Allergie/dieetwensen" echt over eten gaat.
  const DIETISH = /allerg|intoler|vrij\b|geen\b|zonder\b|dieet|vega|vegan|halal|kosher|zwanger|zoutarm|suiker|diabet|coeliak/i;
  const clean = (s) => String(s || '').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '').replace(/\s+/g, ' ').trim();

  function noteInfo(b) {
    if (b._info) return b._info;
    const parsed = LLAdapter.parseNote(b.internalNote);
    const diet = clean(parsed.diet);
    const freeText = parsed.free.map(clean).filter(Boolean);
    const detections = LLAllergens.detect([diet, ...freeText].join('\n'));
    const dietIsReal = !!diet && (detections.length > 0 || DIETISH.test(diet));
    const tags = detections.map((d) => ({ label: d.label, source: clean(d.sentence) }));
    if (dietIsReal && !tags.length) tags.push({ label: 'Dieetwens', source: diet });
    const guestDet = LLAllergens.detect(b.guestNote);
    b._info = { diet: dietIsReal ? diet : '', freeText, detections, tags, guestDet };
    return b._info;
  }

  function dietLine(b) {
    const info = noteInfo(b);
    const parts = [];
    const add = (s) => {
      s = clean(s);
      if (!s) return;
      const k = norm(s);
      for (let i = 0; i < parts.length; i++) {
        const pk = norm(parts[i]);
        if (pk.includes(k)) return;                 // staat er al (langer) in
        if (k.includes(pk)) { parts[i] = s; return; } // nieuwe tekst is uitgebreider
      }
      parts.push(s);
    };
    if (b.guestAllergies) add(b.guestAllergies);
    if (info.diet) add(info.diet);
    // vrije tekst van het personeel: alleen de zinnen waarin een allergie/dieet staat
    for (const line of info.freeText) if (LLAllergens.detect(line).length) add(line);
    if (info.guestDet.length) add(clean(b.guestNote).length <= 80 ? b.guestNote : info.guestDet.map((d) => d.label).join(', '));
    if (!parts.length) return null;
    return b.time + ' ' + parts.join(' / ');
  }

  // ---------- Tags in de reserveringslijst ----------
  let scanTimer = null;
  function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, 250);
  }

  const ZC_TAG_CLASSES = 'aroma-aroma-tag__container aroma-aroma-tag__container--size_small ' +
    'aroma-aroma-tag__container--hierarchy_subtle aroma-aroma-tag__container--colorTheme_red ' +
    'aroma-aroma-tag__container--removable_false aroma-aroma-tag__container--iconOnly_false ' +
    'aroma-bg-c_background.decorative.red.base-subtler aroma-c_content.decorative.red aroma-max-w_100% aroma-h_auto';

  function makeTagBox(id, tags) {
    const box = document.createElement('span');
    box.className = 'llz-tags';
    box.dataset.llzId = id;
    box.dataset.llzSig = tags.map((t) => t.label).join('|');
    for (const t of tags) {
      // Zelfde opmaak als de allergie-tags van ZenChef AI (klassen van hun "aroma"-ontwerp), met eigen terugval-CSS.
      const el = document.createElement('span');
      el.className = 'llz-tag ' + ZC_TAG_CLASSES;
      el.title = 'Uit interne notitie: "' + t.source + '"';
      const icon = document.createElement('i');
      icon.className = 'aroma-flex-sh_0 aromaticon-clipboard-alert-02 fs-16';
      const txt = document.createElement('span');
      txt.className = 'aroma-white-space_normal aroma-ov-wrap_anywhere';
      txt.textContent = t.label;
      el.append(icon, txt);
      box.appendChild(el);
    }
    return box;
  }

  // Zet (of vervang) de tag-box als eerste kind van `host`.
  function putTags(host, id, tags, inline) {
    const existing = host.querySelector(':scope > .llz-tags');
    const sig = tags.map((t) => t.label).join('|');
    if (existing && existing.dataset.llzSig === sig) return;
    if (existing) existing.remove();
    if (!tags.length) return;
    const box = makeTagBox(id, tags);
    if (inline) box.classList.add('llz-tags--inline'); // tags worden losse items in de rij van ZenChef
    host.insertAdjacentElement('afterbegin', box);
  }

  function scan() {
    if (!document.body) return;
    if (!settings.tags) { document.querySelectorAll('.llz-tags').forEach((e) => e.remove()); return; }
    const anchors = document.querySelectorAll('[data-testid$="-table-trigger-btn"], [data-testid$="-comments-section"]');
    for (const a of anchors) {
      const m = /^reservation-(?:card-)?(\d+)-(table-trigger-btn|comments-section)$/.exec(a.getAttribute('data-testid'));
      if (!m) continue;
      const b = bookings.get(m[1]);
      if (!b) continue;
      const tags = noteInfo(b).tags;
      if (m[2] === 'comments-section') {
        // kaartweergave (links naast de plattegrond): boven de notitie
        putTags(a, b.id, tags);
      } else {
        // lijstweergave: in de kolom "Meer informatie", naast de tags van ZenChef zelf
        const row = a.closest('tr');
        if (!row) continue;
        // kolom "Meer informatie" = de cel vóór de laatste (potlood-)kolom
        const last = row.querySelector(':scope > td[data-last]') || row.lastElementChild;
        const host = last && last.previousElementSibling;
        if (host) putTags(host.firstElementChild || host, b.id, tags, true);
      }
    }
  }

  new MutationObserver((muts) => {
    if (muts.every((m) => m.target.closest && m.target.closest('.llz-tags, .llz-panel'))) return;
    scheduleScan();
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  // ---------- Paneel en export ----------
  let panel, btn;

  function guessDay() {
    const m = /(\d{4}-\d{2}-\d{2})/.exec(location.href);
    if (m) return m[1];
    const counts = {};
    for (const b of bookings.values()) if (b.day) counts[b.day] = (counts[b.day] || 0) + 1;
    const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    return best ? best[0] : isoDay(new Date());
  }

  // Alleen de dienst die op de daglijst hoort (standaard "Diner"), inclusief varianten die met
  // dezelfde naam beginnen, zoals "Diner kerst". Onbekende dienst: alles vanaf 16:00.
  function inExportShift(b) {
    const want = norm(settings.exportShift || 'Diner');
    if (b.shift) {
      const s = norm(b.shift);
      return s === want || s.startsWith(want + ' ');
    }
    return b.time >= '16:00';
  }

  function bookingsFor(day) {
    return [...bookings.values()]
      .filter((b) => b.day === day && LLAdapter.isActive(b) && b.time && inExportShift(b))
      .sort((a, b) => a.time.localeCompare(b.time));
  }

  function buildPanel() {
    btn = document.createElement('button');
    btn.className = 'llz-fab';
    btn.textContent = 'Daglijst';
    btn.title = 'Daglijst exporteren (Loonsche Land)';
    btn.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) { panel.querySelector('input[type=date]').value = guessDay(); updatePanel(); }
    });

    panel = document.createElement('div');
    panel.className = 'llz-panel';
    panel.hidden = true;
    panel.innerHTML = `
      <div class="llz-head">Daglijst exporteren <button class="llz-x" title="Sluiten">×</button></div>
      <label>Datum <input type="date"></label>
      <div class="llz-summary"></div>
      <div class="llz-breakfast"></div>
      <div class="llz-park"></div>
      <div class="llz-diet"></div>
      <button class="llz-go">Exporteer naar daglijst (.xlsx)</button>
      <div class="llz-msg"></div>
      <div class="llz-foot">Tip: open eerst de reserveringslijst van die dag, zodat alle reserveringen geladen zijn.</div>`;
    panel.querySelector('.llz-x').onclick = () => { panel.hidden = true; };
    panel.querySelector('input[type=date]').onchange = updatePanel;
    panel.querySelector('.llz-go').onclick = doExport;
    document.body.append(btn, panel);
  }

  function updatePanel() {
    if (!panel || panel.hidden) return;
    const day = panel.querySelector('input[type=date]').value;
    const list = bookingsFor(day);
    const pax = list.reduce((s, b) => s + b.pax, 0);
    const lines = list.map(dietLine).filter(Boolean);
    panel.querySelector('.llz-summary').textContent = list.length
      ? `${list.length} reserveringen · ${pax} couverts · ${lines.length} met dieetwens/allergie`
      : 'Nog geen reserveringen voor deze datum geladen. Open de reserveringslijst van deze dag in ZenChef.';
    const bf = panel.querySelector('.llz-breakfast');
    if (day) {
      const nd = nextDay(day);
      if (loadedDays.has(nd)) bf.textContent = 'Ontbijt volgende ochtend (' + nd.split('-').reverse().slice(0, 2).join('-') + '): ' + breakfastGuests(nd) + ' gasten';
      else { bf.textContent = 'Ontbijt volgende ochtend: bezig met ophalen…'; ensureDay(nd).then((ok) => { if (!ok) bf.textContent = 'Ontbijt volgende ochtend: kon niet worden opgehaald'; else updatePanel(); }); }
    }
    if (day) {
      const pk = panel.querySelector('.llz-park');
      parkHours(day).then((r) => { pk.textContent = 'Park open tot: ' + (r.value || '– (' + (r.warning || 'onbekend').replace(/;.*$/, '') + ')'); });
    }
    const d = panel.querySelector('.llz-diet');
    d.innerHTML = '';
    for (const l of lines) { const li = document.createElement('div'); li.textContent = l; d.appendChild(li); }
  }

  async function loadTemplate() {
    const stored = await chrome.storage.local.get('template');
    if (stored.template) {
      const bin = atob(stored.template);
      const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      return u8.buffer;
    }
    const res = await fetch(chrome.runtime.getURL('template/daglijst.xlsx'));
    return res.arrayBuffer();
  }

  // Na het opnieuw laden van de extensie verliest een al geopende pagina de verbinding met de extensie.
  const contextAlive = () => { try { return !!(chrome.runtime && chrome.runtime.id && chrome.storage); } catch (e) { return false; } };
  const RELOAD_MSG = 'De extensie is bijgewerkt. Herlaad deze pagina (F5) en probeer het opnieuw.';

  async function doExport() {
    const msg = panel.querySelector('.llz-msg');
    if (!contextAlive()) { msg.textContent = RELOAD_MSG; return; }
    const day = panel.querySelector('input[type=date]').value;
    const list = bookingsFor(day);
    if (!list.length) { msg.textContent = 'Geen reserveringen gevonden voor ' + day + '.'; return; }
    msg.textContent = 'Bezig… (ontbijt van de volgende ochtend en parktijden ophalen)';
    try {
      const slots = {};
      for (const b of list) {
        const s = slots[b.time] || (slots[b.time] = { couverts: 0, tafels: 0 });
        s.couverts += b.pax;
        s.tafels += 1; // tafels = aantal reserveringen (groep aan 2 tafels telt als 1)
      }
      const [y, m, dd] = day.split('-').map(Number);
      const nd = nextDay(day);
      const [bfOk, park] = await Promise.all([ensureDay(nd), parkHours(day)]);
      const { bytes, warnings } = await LLXlsx.fillDaglijst(await loadTemplate(), {
        date: new Date(y, m - 1, dd),
        breakfastGuests: bfOk ? breakfastGuests(nd) : null,
        parkOpenUntil: park.value,
        slots,
        dietLines: list.map(dietLine).filter(Boolean),
        exportedAt: new Date(),
      });
      const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = pad(dd) + '-' + pad(m) + '.xlsx';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      if (park.warning) warnings.push(park.warning);
      if (!bfOk) warnings.push('Ontbijtgasten van ' + nd + ' konden niet worden opgehaald; "Gasten ontbijt" is leeg gelaten');
      msg.textContent = 'Klaar: ' + a.download + (warnings.length ? '\nLet op:\n• ' + warnings.join('\n• ') : '');
    } catch (e) {
      console.error('[Loonsche Land]', e);
      msg.textContent = contextAlive() ? 'Fout bij exporteren: ' + e.message : RELOAD_MSG;
    }
  }

  // ---------- Instellingen ----------
  chrome.storage.sync.get(settings, (s) => {
    settings = Object.assign(settings, s);
    localStorage.setItem('llz:onepage', settings.onePage ? '1' : '0');
    LLAllergens.setCustomTable(settings.customAllergens);
    for (const b of bookings.values()) delete b._info;
    scheduleScan();
  });
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'sync') return;
    for (const [k, v] of Object.entries(ch)) settings[k] = v.newValue;
    localStorage.setItem('llz:onepage', settings.onePage ? '1' : '0');
    LLAllergens.setCustomTable(settings.customAllergens);
    for (const b of bookings.values()) delete b._info;
    document.querySelectorAll('.llz-tags').forEach((e) => e.remove());
    scheduleScan();
  });

  if (document.body) buildPanel();
  else document.addEventListener('DOMContentLoaded', buildPanel);
})();
