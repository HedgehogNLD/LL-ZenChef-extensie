// Zet ZenChef-API-antwoorden om naar een eenvoudige lijst reserveringen.
// ZenChef documenteert zijn interne API niet, dus we zoeken flexibel naar bekende veldnamen.
(function (root) {
  'use strict';

  const F = {
    id: ['id', 'booking_id', 'bookingId', 'uuid', 'reservation_id'],
    pax: ['nb_guests', 'nbGuests', 'nb_people', 'nbPeople', 'pax', 'covers', 'guests', 'party_size', 'partySize',
      'persons', 'nb_persons', 'number_of_guests', 'numberOfGuests', 'people'],
    day: ['day', 'date', 'booking_date', 'bookingDate', 'reservation_date', 'service_date'],
    time: ['time', 'hour', 'start_time', 'startTime', 'slot', 'booking_time', 'bookingTime', 'arrival_time'],
    datetime: ['datetime', 'start', 'start_at', 'startAt', 'starts_at', 'date_time', 'booked_for', 'reservation_datetime'],
    status: ['status', 'state', 'booking_status', 'bookingStatus'],
    firstname: ['firstname', 'first_name', 'firstName'],
    lastname: ['lastname', 'last_name', 'lastName', 'name', 'full_name', 'fullName'],
    internal: ['private_comment', 'privateComment', 'internal_note', 'internalNote', 'internal_comment', 'internalComment',
      'restaurant_comment', 'restaurantComment', 'staff_note', 'staffNote', 'admin_comment', 'adminComment', 'note', 'notes',
      'booking_note', 'bookingNote', 'comment_restaurant', 'private_note', 'privateNote'],
    guest: ['comment', 'customer_comment', 'customerComment', 'guest_comment', 'guestComment', 'special_request',
      'specialRequest', 'request', 'message'],
    allergies: ['allergies', 'allergens', 'allergy', 'dietary', 'dietary_restrictions', 'dietaryRestrictions', 'food_restrictions'],
    customer: ['customersheet', 'customer', 'customer_sheet', 'customerSheet', 'guest', 'client', 'contact'],
    tables: ['tables', 'table_ids', 'tableIds', 'tables_ids', 'table', 'table_names'],
  };

  const CANCELLED = /cancel|annul|no.?show|noshow|refus|declin|delet|rejected|expired|wachtlijst|waitlist|waiting_list/i;

  function pick(o, keys) {
    if (!o || typeof o !== 'object') return undefined;
    for (const k of keys) if (o[k] !== undefined && o[k] !== null && o[k] !== '') return o[k];
    return undefined;
  }

  function textOf(v) {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return String(v);
    if (Array.isArray(v)) return v.map(textOf).filter(Boolean).join(', ');
    if (typeof v === 'object') return textOf(pick(v, ['label', 'name', 'title', 'text', 'value', 'content', 'body', 'description']));
    return '';
  }

  function toTime(v) {
    if (v == null) return null;
    if (typeof v === 'number') { // minuten of seconden na middernacht
      const min = v > 1440 ? Math.round(v / 60) : v;
      return String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0');
    }
    const s = String(v);
    const iso = /T(\d{2}):(\d{2})/.exec(s);
    if (iso && /[+-]\d{2}:?\d{2}$|Z$/.test(s)) { // tijd met tijdzone -> lokale tijd
      const d = new Date(s);
      if (!isNaN(d)) return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }
    const m = /(?:^|[ T])(\d{1,2})[:.hu](\d{2})/.exec(s);
    return m ? m[1].padStart(2, '0') + ':' + m[2] : null;
  }

  function toDay(v) {
    if (v == null) return null;
    const s = String(v);
    let m = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m) {
      if (/T\d{2}:\d{2}.*([+-]\d{2}:?\d{2}|Z)$/.test(s)) {
        const d = new Date(s);
        if (!isNaN(d)) return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      }
      return m[1] + '-' + m[2] + '-' + m[3];
    }
    m = /(\d{1,2})[-/](\d{1,2})[-/](\d{4})/.exec(s);
    return m ? m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') : null;
  }

  function looksLikeBooking(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return false;
    const pax = pick(o, F.pax);
    const hasPax = typeof pax === 'number' || (typeof pax === 'string' && /^\d+$/.test(pax));
    const hasWhen = pick(o, F.time) !== undefined || pick(o, F.datetime) !== undefined;
    return hasPax && hasWhen;
  }

  function normalize(o, shiftName) {
    const cust = pick(o, F.customer);
    const c = cust && typeof cust === 'object' ? cust : {};
    const dt = pick(o, F.datetime);
    const day = toDay(pick(o, F.day)) || toDay(dt);
    const time = toTime(pick(o, F.time)) || toTime(dt);
    const first = textOf(pick(o, F.firstname) ?? pick(c, F.firstname));
    const last = textOf(pick(o, ['lastname', 'last_name', 'lastName']) ?? pick(c, F.lastname) ?? pick(o, F.lastname));
    const allergiesRaw = pick(o, F.allergies) ?? pick(c, F.allergies);
    const tables = pick(o, F.tables);
    return {
      id: String(pick(o, F.id) ?? (day + time + last + Math.random())),
      day,
      time,
      pax: parseInt(pick(o, F.pax), 10) || 0,
      status: textOf(pick(o, F.status)),
      name: [first, last].filter(Boolean).join(' ').trim(),
      lastname: last || first,
      internalNote: [textOf(pick(o, F.internal)), textOf(pick(c, ['private_comment', 'privateComment', 'internal_note', 'note', 'notes']))]
        .filter(Boolean).join(' | '),
      guestNote: textOf(pick(o, F.guest)),
      guestAllergies: textOf(allergiesRaw),
      tableCount: Array.isArray(tables) ? Math.max(1, tables.length) : 1,
      shift: shiftName || textOf(o.shift_slot && o.shift_slot.shift && o.shift_slot.shift.name) || null,
      raw: o,
    };
  }

  /** Zoekt recursief alle reserveringen in een willekeurig JSON-antwoord.
   *  ZenChef-dagoverzicht (/api/v1/bookings/daily): { date, shifts: [{ name: 'Diner', bookings: [...] }] } */
  function extract(data, out = [], depth = 0, shift = null) {
    if (depth > 6 || data == null || typeof data !== 'object') return out;
    if (Array.isArray(data)) {
      for (const item of data) {
        if (looksLikeBooking(item)) out.push(normalize(item, shift));
        else extract(item, out, depth + 1, shift);
      }
      return out;
    }
    if (looksLikeBooking(data)) { out.push(normalize(data, shift)); return out; }
    if (Array.isArray(data.bookings) && typeof data.name === 'string') shift = data.name;
    for (const v of Object.values(data)) if (v && typeof v === 'object') extract(v, out, depth + 1, shift);
    return out;
  }

  // ---- Interne notitie uit het hotelsysteem ontleden ----
  // Voorbeeld (verzonnen):
  //   🔵1x notenallergie                       <- vrije tekst van het personeel
  //   Reisgezelschap: 2V, 1K, 0B
  //   Allergie/dieetwensen: 1x notenallergie
  //   Reservation: X-000000
  //   Folio: …  PRODUCTS: 3x Diner  BookingId: …  Origin: …
  const SYSTEM_KEYS = /^(reisgezelschap|allergie\/dieetwensen|reservation|folio|products|bookingid|origin|restaurantid|tablenumber)\s*:/i;
  const stripEmoji = (s) => s.replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}]/gu, '').trim();

  function parseNote(text) {
    const res = { diet: '', party: null, free: [] };
    if (!text) return res;
    let inProducts = false;
    for (const raw of String(text).split(/\r?\n/)) {
      const line = stripEmoji(raw);
      if (!line) { inProducts = false; continue; }
      const m = /^allergie\/dieetwensen\s*:\s*(.*)$/i.exec(line);
      if (m) { res.diet = m[1].trim(); continue; }
      const p = /^reisgezelschap\s*:\s*(\d+)\s*V\s*,\s*(\d+)\s*K\s*,\s*(\d+)\s*B/i.exec(line);
      if (p) { res.party = { v: +p[1], k: +p[2], b: +p[3] }; continue; }
      if (/^products\s*:/i.test(line)) { inProducts = true; continue; }
      if (SYSTEM_KEYS.test(line)) { inProducts = false; continue; }
      if (inProducts && /^\d+\s*x\s/i.test(line)) continue;
      res.free.push(line);
    }
    return res;
  }

  const isActive = (b) => !CANCELLED.test(b.status || '');

  root.LLAdapter = { extract, isActive, toDay, toTime, parseNote };
})(typeof window !== 'undefined' ? window : globalThis);
