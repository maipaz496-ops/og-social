/* Capa para la app instalable (Android y iPhone). No se usa en la web.
   Depende de: db, showTab y el puente nativo window.OGNative */
(function () {
  if (!window.OGNative) return;
  document.documentElement.classList.add('og-native');

  /* Google y Facebook no permiten entrar dentro de una app incrustada: se abre el navegador
     y al terminar vuelve a la app por com.og.social://login */
  const RETURN_URL = 'com.og.social://login';
  function viaBrowser(method) {
    const original = db.auth[method].bind(db.auth);
    db.auth[method] = async function (args) {
      const res = await original({ ...args, options: { ...(args.options || {}), redirectTo: RETURN_URL, skipBrowserRedirect: true } });
      if (!res.error && res.data && res.data.url) OGNative.openExternal(res.data.url);
      return res;
    };
  }
  viaBrowser('signInWithOAuth');
  viaBrowser('linkIdentity');

  window.ogNativeLogin = async function (url) {
    const u = new URL(url);
    const q = new URLSearchParams(u.search), h = new URLSearchParams(u.hash.slice(1));
    const fail = m => status('authOverlayStatus', 'No se pudo iniciar sesión: ' + m);
    const err = q.get('error_description') || h.get('error_description');
    if (err) return fail(err);
    const code = q.get('code');
    if (!code) return fail('el enlace volvió sin código.');
    const { error } = await db.auth.exchangeCodeForSession(code);
    if (error) return fail(error.message);
    if (currentUser) location.reload();
  };

  /* Compartir con el menú del teléfono */
  if (!navigator.share) {
    navigator.share = d => { OGNative.share(d.title || '', [d.text, d.url].filter(Boolean).join('\n')); return Promise.resolve(); };
  }

  /* Color de las barras del sistema según el tema */
  const meta = document.querySelector('meta[name="theme-color"]');
  const paint = () => OGNative.setBarColor(meta.getAttribute('content'));
  new MutationObserver(paint).observe(meta, { attributes: true, attributeFilter: ['content'] });
  paint();

  /* Botón Atrás: cierra lo que esté arriba; si no hay nada, vuelve al inicio; si ya está ahí, sale.
     Devuelve true si la app hizo algo. */
  window.ogNativeBack = function () {
    const call = document.getElementById('callOverlay'), inc = document.getElementById('incomingCallOverlay');
    if ((call && call.classList.contains('active')) || (inc && inc.classList.contains('active'))) return false;
    const list = [...document.querySelectorAll('button')].filter(b => {
      const on = b.getAttribute('onclick') || '', lab = b.getAttribute('aria-label') || '';
      if (!/^(close|back)[A-Z]/.test(on) && !/^(cerrar|volver|atr[aá]s)/i.test(lab) && !/switchAuthSubView\('welcome'\)/.test(on) && !/^(← ?|volver)/i.test(b.textContent.trim()) && !b.classList.contains('loor-close-modal')) return false;
      const r = b.getBoundingClientRect();
      if (!r.width || !r.height) return false;
      const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return t && (t === b || b.contains(t));
    });
    if (list.length) { list[0].click(); return true; }
    if (typeof currentUser === 'undefined' || !currentUser) return false;
    const loors = document.getElementById('loors-section');
    const inLoors = loors && loors.classList.contains('active');
    if (inLoors || document.body.dataset.tab !== 'feed' || !document.getElementById('feed').classList.contains('active')) {
      if (inLoors && typeof closeLoorsSection === 'function') closeLoorsSection();
      showTab('feed');
      return true;
    }
    return false;
  };
})();
