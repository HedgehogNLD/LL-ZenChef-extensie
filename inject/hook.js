// Draait in de pagina zelf (MAIN world), vóór ZenChef laadt.
// 1. Zet de reserveringslijst van ZenChef op één pagina (in plaats van 12 rijen per pagina).
// 2. Geeft de JSON-antwoorden met reserveringen door aan de extensie (alleen lezen, niets wordt verstuurd).
// 3. Haalt op verzoek van de extensie het dagoverzicht van een andere dag op (voor de ontbijtgasten van
//    de volgende ochtend), met dezelfde aanmelding die ZenChef zelf gebruikt. Alleen lezen (GET).
(function () {
  'use strict';
  if (window.__llzHooked) return;
  window.__llzHooked = true;

  const ONE_PAGE = localStorage.getItem('llz:onepage') !== '0';
  const PAGE_SIZE = parseInt(localStorage.getItem('llz:pagesize') || '1000', 10);
  const SIZE_PARAMS = ['per_page', 'perPage', 'limit', 'page_size', 'pageSize', 'size', 'itemsPerPage', 'items_per_page', 'count', 'take'];
  const LIST_URL = /\/bookings/i;
  const SKIP_URL = /\.(js|css|png|jpe?g|svg|woff2?|ico)(\?|$)|sentry|segment|intercom|hotjar|google|datadog|amplitude|mixpanel/i;

  const log = (window.__llzLog = []);

  function rewriteUrl(url) {
    if (!ONE_PAGE) return url;
    try {
      const u = new URL(url, location.href);
      if (!LIST_URL.test(u.pathname)) return url;
      let changed = false;
      for (const p of SIZE_PARAMS) {
        const v = u.searchParams.get(p);
        if (v !== null && /^\d+$/.test(v) && +v > 1 && +v < PAGE_SIZE) {
          u.searchParams.set(p, String(PAGE_SIZE));
          changed = true;
        }
      }
      if (changed) {
        // altijd vanaf de eerste pagina, want alles komt nu in één keer
        for (const p of ['page', 'offset', 'skip']) {
          if (u.searchParams.has(p)) u.searchParams.set(p, p === 'page' ? '1' : '0');
        }
      }
      return changed ? u.toString() : url;
    } catch (e) {
      return url;
    }
  }

  function publish(url, text) {
    if (!text || text.length > 20e6) return;
    const c = text[0];
    if (c !== '{' && c !== '[') return;
    let data;
    try { data = JSON.parse(text); } catch (e) { return; }
    log.push({ url, at: Date.now(), size: text.length });
    if (log.length > 200) log.shift();
    window.postMessage({ __llz: 'json', url, data }, location.origin);
  }

  // Aanmeldingskoppen van ZenChefs eigen API-verzoeken onthouden (blijven binnen deze pagina).
  let apiHeaders = null;
  const isApi = (url) => { try { const u = new URL(url, location.href); return u.origin === location.origin && u.pathname.startsWith('/api/'); } catch (e) { return false; } };
  function rememberHeaders(url, headers) {
    if (!isApi(url) || !headers) return;
    const h = {};
    if (headers instanceof Headers) headers.forEach((v, k) => { h[k] = v; });
    else if (Array.isArray(headers)) headers.forEach(([k, v]) => { h[k] = v; });
    else Object.assign(h, headers);
    if (Object.keys(h).some((k) => /auth|token/i.test(k))) apiHeaders = h;
  }

  // fetch
  const origFetch = window.fetch;
  window.fetch = function (input, init) {
    try {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      rememberHeaders(url, (init && init.headers) || (input instanceof Request ? input.headers : null));
      if (!SKIP_URL.test(url)) {
        const newUrl = rewriteUrl(url);
        if (newUrl !== url) input = typeof input === 'string' || input instanceof URL ? newUrl : new Request(newUrl, input);
        return origFetch.call(this, input, init).then((res) => {
          try {
            const ct = res.headers.get('content-type') || '';
            if (/json/.test(ct)) res.clone().text().then((t) => publish(res.url || newUrl, t)).catch(() => {});
          } catch (e) { /* negeren */ }
          return res;
        });
      }
    } catch (e) { /* val terug op origineel */ }
    return origFetch.call(this, input, init);
  };

  // XMLHttpRequest (axios e.d.)
  const XO = XMLHttpRequest.prototype.open;
  const XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    let u = String(url);
    if (!SKIP_URL.test(u)) u = rewriteUrl(u);
    this.__llzUrl = u;
    this.__llzHeaders = {};
    return XO.call(this, method, u, ...rest);
  };
  const XH = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
    if (this.__llzHeaders) this.__llzHeaders[k] = v;
    return XH.call(this, k, v);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    if (this.__llzUrl) rememberHeaders(this.__llzUrl, this.__llzHeaders);
    if (this.__llzUrl && !SKIP_URL.test(this.__llzUrl)) {
      this.addEventListener('load', () => {
        try {
          const ct = this.getResponseHeader('content-type') || '';
          if (!/json/.test(ct)) return;
          const t = this.responseType === '' || this.responseType === 'text' ? this.responseText
            : this.responseType === 'json' ? JSON.stringify(this.response) : null;
          publish(this.responseURL || this.__llzUrl, t);
        } catch (e) { /* negeren */ }
      });
    }
    return XS.apply(this, args);
  };

  // ---- Dagoverzicht van een andere dag ophalen (op verzoek van de extensie) ----
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || !ev.data || ev.data.__llz !== 'req-daily') return;
    const date = String(ev.data.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const tpl = [...log].reverse().find((l) => /\/api\/v1\/bookings\/daily/.test(l.url));
    const u = new URL(tpl ? tpl.url : '/api/v1/bookings/daily?all=1', location.href);
    u.searchParams.set('date', date);
    try {
      const res = await origFetch.call(window, u.toString(), { credentials: 'include', headers: apiHeaders || {} });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      publish(u.toString(), await res.text());
    } catch (e) {
      window.postMessage({ __llz: 'daily-error', date, error: String(e.message || e) }, location.origin);
    }
  });

  // ---- Reserveringslijst op één pagina ----
  // ZenChef verdeelt de lijstweergave in de pagina zelf over pagina's van 12 rijen (keuzemenu 20/50/100 is verborgen).
  // We zoeken de pagineringscomponent via React en zetten de paginagrootte hoog.
  function findPager() {
    const els = document.querySelectorAll('span, div, p');
    for (const el of els) {
      if (el.childElementCount !== 0 || !/\d+\s*(pagina|page|seite)/i.test(el.textContent || '')) continue;
      const fk = Object.keys(el).find((k) => k.startsWith('__reactFiber'));
      let f = fk && el[fk];
      for (let i = 0; f && i < 40; i++, f = f.return) {
        const p = f.memoizedProps;
        if (p && typeof p.setPageSize === 'function' && typeof p.pageSize === 'number') return p;
      }
    }
    return null;
  }

  let pagerTimer = null;
  function fixPaging() {
    pagerTimer = null;
    if (localStorage.getItem('llz:onepage') === '0') return;
    const p = findPager();
    if (p && p.pageSize < PAGE_SIZE) {
      try {
        if (typeof p.setPageIndex === 'function') p.setPageIndex(0);
        p.setPageSize(PAGE_SIZE);
      } catch (e) { /* negeren */ }
    }
  }
  function startPagingObserver() {
    new MutationObserver(() => {
      if (!pagerTimer) pagerTimer = setTimeout(fixPaging, 300);
    }).observe(document.body, { childList: true, subtree: true });
    fixPaging();
  }
  if (document.body) startPagingObserver();
  else document.addEventListener('DOMContentLoaded', startPagingObserver);

  // Hulpmiddel voor het afstellen: in de console `__llzDump()` geeft de laatste API-adressen.
  window.__llzDump = () => log.map((l) => l.url);
})();
