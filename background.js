// Achtergrondscript: haalt de openingstijden van de Efteling op (openbare kalender op efteling.com).
// Een contentscript mag niet zelf naar een ander domein, daarom gebeurt het hier.
const cache = new Map(); // 'YYYY/M' -> { at, data }
const MAX_AGE = 60 * 60 * 1000; // 1 uur

async function getMonth(year, month) {
  const key = year + '/' + month;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < MAX_AGE) return hit.data;
  const res = await fetch('https://www.efteling.com/service/cached/getpoiinfo/nl/' + year + '/' + month, { credentials: 'omit' });
  if (!res.ok) throw new Error('Efteling gaf HTTP ' + res.status);
  const data = await res.json();
  cache.set(key, { at: Date.now(), data });
  return data;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== 'efteling-hours') return false;
  const [y, m] = String(msg.date).split('-').map(Number);
  getMonth(y, m)
    .then((data) => {
      const day = (data.OpeningHours || []).find((d) => d.Date === msg.date);
      if (!day) return sendResponse({ ok: true, known: false });
      const slots = day.OpeningHours || [];
      sendResponse({ ok: true, known: true, open: slots.length ? slots[0].Open : null, close: slots.length ? slots[slots.length - 1].Close : null });
    })
    .catch((e) => sendResponse({ ok: false, error: String(e.message || e) }));
  return true; // antwoord komt asynchroon
});
