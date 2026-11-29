// Corre los casos de casos.js dentro de la app real (cargada en un marco invisible) y muestra el resultado.
// Antes guarda lo que hay en el navegador de este servidor local y al final lo deja igual.
(function () {
  const $sum = document.getElementById('sum'), $out = document.getElementById('out');
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  function backupStorage() {
    const b = {};
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); b[k] = localStorage.getItem(k); }
    return b;
  }
  function restoreStorage(b) {
    localStorage.clear();
    for (const [k, v] of Object.entries(b)) localStorage.setItem(k, v);
  }

  async function run() {
    $out.innerHTML = '';
    $sum.className = 'sum';
    $sum.textContent = 'Corriendo…';
    const saved = backupStorage();
    let frame = null;
    try {
      // La app arranca con un estado mínimo: sin bloqueo, sin sincronización y sin buscar precios en internet
      localStorage.clear();
      localStorage.setItem('misFinanzas.v1', JSON.stringify({ version: 1, settings: { lastRefresh: new Date().toISOString(), autoRates: false } }));
      frame = document.createElement('iframe');
      frame.src = `../index.html?pruebas=${Date.now()}`;
      document.body.appendChild(frame);
      await new Promise((res, rej) => { frame.onload = res; frame.onerror = rej; });
      await wait(1500); // que termine de arrancar
      const w = frame.contentWindow;
      // casos.js corre ADENTRO de la app (así ve sus funciones y su estado)
      await new Promise((res, rej) => {
        const s = w.document.createElement('script');
        s.src = `/_pruebas/casos.js?v=${Date.now()}`;
        s.onload = res; s.onerror = () => rej(new Error('No se pudo cargar casos.js'));
        w.document.body.appendChild(s);
      });
      const t0 = performance.now();
      const results = await w.__correrCasos();
      const ms = Math.round(performance.now() - t0);
      let grp = '', html = '';
      for (const r of results) {
        if (r.grupo !== grp) { grp = r.grupo; html += `<div class="grp">${esc(grp)}</div>`; }
        html += `<div class="case ${r.ok ? 'ok' : 'bad'}"><span class="i">${r.ok ? '✓' : '✗'}</span><span>${esc(r.nombre)}</span>${r.ok ? '' : `<span class="err">${esc(r.error)}</span>`}</div>`;
      }
      $out.innerHTML = html;
      const bad = results.filter((r) => !r.ok).length;
      $sum.className = `sum ${bad ? 'bad' : 'ok'}`;
      $sum.innerHTML = `<b>${bad ? `✗ ${bad} de ${results.length} fallaron` : `✓ Pasaron las ${results.length} pruebas`}</b><span style="color:var(--muted)">en ${ms} ms</span><span style="flex:1"></span><button id="again">Volver a correr</button>`;
      document.title = `${bad ? '✗' : '✓'} Pruebas · MyFinance`;
      window.__resultado = { total: results.length, fallaron: bad, detalle: results.filter((r) => !r.ok) };
    } catch (e) {
      $sum.className = 'sum bad';
      $sum.innerHTML = `<b>No se pudieron correr las pruebas</b><span>${esc(e.message || e)}</span><span style="flex:1"></span><button id="again">Volver a correr</button>`;
      window.__resultado = { total: 0, fallaron: -1, detalle: [String(e.message || e)] };
    } finally {
      // Lo que haya escrito la app durante las pruebas se descarta
      try { frame?.contentWindow?.cancelSave?.(); } catch (e) { /* nada */ }
      frame?.remove();
      await wait(50);
      restoreStorage(saved);
    }
    document.getElementById('again')?.addEventListener('click', run);
  }
  run();
})();
