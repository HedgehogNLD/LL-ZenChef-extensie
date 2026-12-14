const $ = (id) => document.getElementById(id);
const status = (t) => { $('status').textContent = t; setTimeout(() => { $('status').textContent = ''; }, 2500); };

function parseCustom(text) {
  const out = {};
  for (const line of text.split('\n')) {
    const m = /^\s*([^:]+):\s*(.+)$/.exec(line);
    if (!m) continue;
    out[m[1].trim()] = m[2].split(',').map((w) => w.trim()).filter(Boolean);
  }
  return out;
}
const formatCustom = (obj) => Object.entries(obj || {}).map(([k, v]) => k + ': ' + v.join(', ')).join('\n');

chrome.storage.sync.get({ onePage: true, tags: true, customAllergens: {} }, (s) => {
  $('onePage').checked = s.onePage;
  $('tags').checked = s.tags;
  $('custom').value = formatCustom(s.customAllergens);
});
chrome.storage.local.get('templateName', (s) => { if (s.templateName) $('tplName').textContent = s.templateName; });

$('save').onclick = () => {
  chrome.storage.sync.set({
    onePage: $('onePage').checked,
    tags: $('tags').checked,
    customAllergens: parseCustom($('custom').value),
  }, () => status('Opgeslagen'));
};

$('tplFile').onchange = async () => {
  const f = $('tplFile').files[0];
  if (!f) return;
  const buf = new Uint8Array(await f.arrayBuffer());
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) { status('Dit is geen .xlsx-bestand. Sla het in Excel op als .xlsx.'); return; }
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  await chrome.storage.local.set({ template: btoa(bin), templateName: f.name });
  $('tplName').textContent = f.name;
  status('Sjabloon opgeslagen');
};

$('tplReset').onclick = async () => {
  await chrome.storage.local.remove(['template', 'templateName']);
  $('tplName').textContent = 'standaard (17-10)';
  status('Standaardsjabloon teruggezet');
};
