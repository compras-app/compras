'use strict';
/* ============================================================
   PEDIR COTIZACIÓN (Fase 3, Paso 2)
   ------------------------------------------------------------
   - En Por cotizar, cada pedido tiene "📤 Pedir cotización" (uno por
     tarjeta; Feli sacó el de la columna entera): la ventana muestra un
     bloque por rubro con sus productos y "ver cuáles" (solo para mirar).
     "🎯 Elegir proveedores particulares" cambia a quién va un producto, solo
     para esta vez.
   - Enviar va por la bandeja: si justo no hay señal, sale cuando vuelve.
     El número del envío ("Q…") lo arma la app: un reintento no manda dos
     veces. Si el pedido cambió desde que se abrió la ventana, el
     servidor no lo manda y queda en "Cambios que no se aplicaron".
   - En la tarjeta, el bloque Cotizaciones: a quién se le pidió, qué,
     cuándo, con qué código y en qué estado (lo ven todos).
   ============================================================ */

const OPS_COTIZAR = { pedirCotizacion: 1, reintentarCotizacion: 1 };
const OPS_APROBACION = { mandarAprobar: 1, decidirAprobacion: 1 };     // Paso 6
const ESTADO_COT = {
  'Enviando': '⏳ Mandando…', 'En camino': '⏳ En camino', 'Enviado': '✅ Enviado', 'No salió': '⚠️ No se pudo mandar',
  'Presupuesto cargado': '📎 Presupuesto cargado desde la compu (no se le mandó nada)'     // Feli (19/10)
};

function colPorCotizar() {
  const c = columnasTb().filter(function (x) { return x.seccion === 'Cotización'; });
  return (c[1] || c[0] || {}).columna || 'Por cotizar';
}
function fechaCorta(iso) {
  const d = new Date(iso);
  return isNaN(d) ? '' : d.getDate() + '/' + (d.getMonth() + 1);
}
/**
 * ¿Se le puede pedir cotización desde la app? Un pedido, o una tarjeta de seguimiento
 * de la Tanda verde (Paso 4), en Por cotizar. (La ✋ gestión manual se sacó el 22/10.)
 */
function sePuedeCotizar(t) { return !!t && (!t.trabajo || !!t.tanda) && t.columna === colPorCotizar(); }

/** Decisión (Paso 6): en la tarjeta abierta de un pedido también está "📤 Pedir cotización" (en el tablero, no). */
function colDecision() {
  const c = columnasTb().filter(function (x) { return x.seccion === 'Cotización'; });
  return (c[2] || {}).columna || 'Decisión';
}
function sePuedeCotizarAbierta(t) { return sePuedeCotizar(t) || (!!t && !t.trabajo && t.columna === colDecision()); }

/** En el tablero, nada de pedir cotización (Feli, 2026-10-07): ni el botón ni "Pedido a N proveedores". Solo "Pidiendo…" mientras sale. */
function htmlMarcaCotizar(t) {
  if (!sePuedeCotizar(t)) return '';
  const espera = bandeja.lista().some(function (m) { return m.fn === 'pedirCotizacion' && m.args[0] === t.ref; });
  return espera ? '<div class="marca-cot">⏳ Pidiendo cotización…</div>' : '';
}

/* ---------- La ventana "Pedir cotización" ----------
   Un bloque por rubro (Feli): "Proveedores de Ferretería (4)", con sus productos
   para tildar o destildar y "ver cuáles" (solo para mirar: de ahí no se cambian).
   Los productos con proveedores particulares van en su propio bloque ("🎯 …").
   "🎯 Elegir proveedores particulares": a los productos que se elijan se los manda a los
   proveedores que se elijan, solo esta vez (no cambia el rubro ni el padrón).
   Paso 4: refs puede ser una lista (las tarjetas de la tanda, después de
   "Mandar a Por cotizar"): una sola ventana, un bloque por tarjeta, y al
   enviar, un pedido de cotización por tarjeta (cada una con su código). */
let pidiendoCotizar = false;
async function abrirPedirCotizacion(refs) {
  if (!APP.yo.admin || pidiendoCotizar) return;
  const varias = Array.isArray(refs);
  pidiendoCotizar = true;
  aviso('📤 Buscando los proveedores…');
  const r0 = await api('datosCotizar', refs);
  pidiendoCotizar = false;
  if (!r0.ok) return aviso(r0.sinConexion ? '📶 Para abrir "Pedir cotización" hace falta señal (tiene que ver a quién ya se le pidió). Probá en un rato.' : r0.error, 'bad');
  const partes = (r0.varios || [r0]).filter(function (x) { return x.productos.length; });
  if (!partes.length) {
    return aviso(varias ? 'Esas tarjetas no tienen productos para pedir.' : 'Este pedido no tiene productos para pedir.');
  }
  // Todo junto, y cada producto sabe de qué tarjeta es (x.cref)
  const r = { prueba: partes[0].prueba, proveedores: partes[0].proveedores, titulo: partes[0].titulo, sitio: partes[0].sitio, codigo: partes[0].codigo, productos: [] };
  partes.forEach(function (pt) { pt.productos.forEach(function (x) { x.cref = pt.ref; r.productos.push(x); }); });
  const provs = {};
  r.proveedores.forEach(function (p) { provs[p.id] = p; });
  const nombreProv = function (id) { return (provs[id] || {}).nombre || id; };
  const prod = {};
  r.productos.forEach(function (x) { prod[x.id] = x; });
  // Paso 7 (Feli, 2026-10-07): a quiénes ya se les pidió (quién y cuándo); se puede pedir de nuevo, avisado
  const yaPedidas = [].concat.apply([], partes.map(function (pt) { return (pt.solicitudes || []).filter(function (s) { return s.estado !== 'No salió'; }); }));
  let deNuevo = false;
  const puntual = {};             // ID Línea → [proveedores], solo esta vez ("🎯 Elegir proveedores particulares")
  const fuera = {};               // ID Línea → true: destildado (no va en este envío)
  const abiertos = {};            // bloques con "ver cuáles" abierto
  let varios = null;              // el panel de "Elegir proveedores particulares": {lineas: {}, provs: {}, q}
  const provsDe = function (x) { return puntual[x.id] || x.sugeridos; };
  // Feli (13/10): a quién proponer lo decide el servidor (rubro + activo); un particular no activo también recibe
  const pendientes = function (x) { return provsDe(x).filter(function (p) { return (deNuevo || !x.ya[p]) && provs[p]; }); };
  let telAbierto = null;          // "cargar teléfono": el ID del proveedor al que se le está cargando
  const bloqueDe = function (x) {
    const c = varias ? x.cref + '|' : '';          // con varias tarjetas, cada una con sus bloques
    if (puntual[x.id]) return { clave: c + 'u:' + puntual[x.id].slice().sort().join(','), titulo: '🎯 ' + puntual[x.id].map(nombreProv).join(', '), sub: 'Solo esta vez', provs: puntual[x.id], puntual: true };
    if (x.particulares) return { clave: c + 'p:' + x.sugeridos.slice().sort().join(','), titulo: '🎯 ' + x.sugeridos.map(nombreProv).join(', '), sub: 'Proveedores particulares', provs: x.sugeridos };
    return { clave: c + 'r:' + x.rubro, titulo: 'Proveedores de ' + x.rubro.split('|').join(' + '), provs: x.sugeridos, rubro: x.rubro };
  };
  const llega = function (p) { return !!provs[p] && (provs[p].telefono || r.prueba.si); };
  /** [{ref, mensajes: [{proveedor, lineas}]}]: un pedido de cotización por tarjeta, un mensaje por proveedor. */
  const envios = function () {
    const porRef = {}, refs = [];
    r.productos.forEach(function (x) {
      if (fuera[x.id]) return;
      pendientes(x).forEach(function (p) {
        if (!llega(p)) return;
        if (!porRef[x.cref]) { porRef[x.cref] = {}; refs.push(x.cref); }
        (porRef[x.cref][p] = porRef[x.cref][p] || []).push(x.id);
      });
    });
    return refs.map(function (ref) {
      return { ref: ref, mensajes: Object.keys(porRef[ref]).map(function (p) { return { proveedor: p, lineas: porRef[ref][p] }; }) };
    });
  };
  const cuantos = function () { return envios().reduce(function (n, e) { return n + e.mensajes.length; }, 0); };
  const cuerpo = document.createElement('div');
  cuerpo.className = 'cuerpo cotizar';
  const pintar = function () {
    const bloques = [], porClave = {};
    r.productos.forEach(function (x) {
      const b = bloqueDe(x);
      if (!porClave[b.clave]) { porClave[b.clave] = Object.assign(b, { productos: [] }); bloques.push(porClave[b.clave]); }
      porClave[b.clave].productos.push(x);
    });
    const desde = r0.desde || null;
    let html = '' +
      // Paso 7: desde qué WhatsApp sale
      (desde && !desde.propio && desde.usuario ? '<p class="estado warn">📱 Este pedido se va a mandar desde el número de ' + esc(desde.usuario) + '.</p>'
        : desde && desde.varias ? '<p class="nota">📱 Sale desde tu WhatsApp.</p>' : '') +
      (yaPedidas.length ? '<div class="estado warn"><b>Ya se pidió cotización a:</b> ' + yaPedidas.map(function (s) {
          return esc(s.nombre) + ' <small>(' + esc([s.pidio, fechaCorta(s.fechaEnvio || s.fecha)].filter(String).join(', ')) + ')</small>';
        }).join(' · ') + '<br><button type="button" class="linkbtn" id="cz-denuevo">' + (deNuevo ? 'No pedirles de nuevo' : 'Pedirles de nuevo a ellos también') + '</button></div>' : '') +
      (varias ? '<p class="nota">' + (partes.length === 1 ? '1 tarjeta' : partes.length + ' tarjetas') + ' de la tanda. A cada proveedor le llega un mensaje por tarjeta, con su código y los productos iguales sumados.</p>'
              : '<p class="nota">' + esc(r.titulo) + ' · ' + esc(r.sitio) + (r.codigo ? ' · Código ' + esc(r.codigo) : '') + '</p>');
    let ultimaTarjeta = '';
    html += bloques.map(function (b) {
      // Varias tarjetas: el nombre de cada una arriba de sus bloques
      const cref = b.productos[0].cref, pt = partes.filter(function (x) { return x.ref === cref; })[0];
      const cab = varias && cref !== ultimaTarjeta ? '<h4 class="cot-tarjeta">' + esc(pt.titulo) + (pt.codigo ? ' <small>· ' + esc(pt.codigo) + '</small>' : '') + '</h4>' : '';
      ultimaTarjeta = cref;
      return cab + htmlBloque(b);
    }).join('');
    function htmlBloque(b) {
      const activos = b.provs.filter(function (p) { return provs[p]; });
      const sinNadie = !activos.length;
      // Sin teléfono (Feli, 13/10): se proponen igual, con el aviso y la opción de cargarlo ahí mismo
      const sinTel = r.prueba.si ? [] : activos.filter(function (p) { return !provs[p].telefono; });
      const k = esc(b.clave);
      return '<div class="cot-bloque">' +
        '<div class="cot-bloque-h"><div><b>' + esc(b.titulo) + '</b>' + (activos.length ? ' <span class="n">(' + activos.length + ')</span>' : '') +
          (b.sub ? '<small class="sub">' + esc(b.sub) + '</small>' : '') + '</div>' +
          (activos.length ? '<button type="button" class="linkbtn" data-ver="' + k + '">' + (abiertos[b.clave] ? 'ocultar' : 'ver cuáles') + '</button>' : '') +
          (b.puntual ? '<button type="button" class="linkbtn" data-deshacer="' + k + '">deshacer</button>' : '') + '</div>' +
        (abiertos[b.clave] ? '<div class="cot-ver">' + activos.map(function (p) {
          return '<div>' + esc(nombreProv(p)) + (provs[p].activo === false ? ' <small>(no activo: va porque es particular)</small>' : '') +
            (provs[p].telefono ? '' : r.prueba.si ? ' <small>(sin teléfono: en modo prueba sale igual)</small>' : ' <small>(sin teléfono: no le llega)</small>') + '</div>';
        }).join('') + '</div>' : '') +
        (sinTel.length ? '<div class="cot-sintel">' + sinTel.map(function (p) {
          return telAbierto === p
            ? '<div class="cot-nuevo"><b>📱 Teléfono de ' + esc(nombreProv(p)) + '</b><input type="tel" id="cz-t-tel" placeholder="WhatsApp: 549 + característica + número">' +
              '<div class="cot-varios-b"><button type="button" class="btn" id="cz-t-ok">Guardar</button><button type="button" class="btn2" id="cz-t-no">Cancelar</button></div></div>'
            : '<p class="estado warn">⚠️ ' + esc(nombreProv(p)) + ' no tiene teléfono: no le llega. <button type="button" class="linkbtn" data-tel="' + esc(p) + '">Cargar teléfono</button></p>';
        }).join('') + '</div>' : '') +
        // Feli (22/10): OTROS y Sin rubro ya no son "gestión manual": sin sugeridos, se eligen con "🎯 Elegir proveedores particulares"
        (sinNadie ? '<p class="nota">Sin proveedores sugeridos' + (b.rubro === 'Sin rubro' || b.rubro === 'OTROS' ? '' : ' para ' + esc(b.rubro)) +
          ': elegilos con "🎯 Elegir proveedores particulares".</p>' : '') +
        b.productos.map(function (x) {
          const pend = pendientes(x), ya = Object.keys(x.ya);
          const todo = !pend.length && ya.length;
          const marcado = !fuera[x.id] && pend.length > 0;
          return '<button type="button" class="choice sub-choice" data-linea="' + esc(x.id) + '"' + (pend.length ? '' : ' disabled') +
            ' aria-checked="' + marcado + '"><span class="marca">' + (marcado ? '☑' : '☐') + '</span><span>' + esc(x.cantidad + ' × ' + x.nombre) +
            (x.nota ? ' — ' + esc(x.nota) : '') + (x.fotos.length ? ' 📷' : '') +
            (x.de ? '<small class="sub">' + esc(x.de) + '</small>' : '') +          // Paso 4: de qué pedido de la tanda
            (todo ? '<small class="sub">Ya se le pidió a todos (' + esc(fechaCorta(x.ya[ya[0]])) + ')</small>'
                  : ya.length ? '<small class="sub">Ya se le pidió a ' + ya.length + ': va a los otros ' + pend.length + '</small>' : '') + '</span></button>';
        }).join('') + '</div>';
    }
    // "🎯 Elegir proveedores particulares": elegir productos y proveedores, solo esta vez
    if (!varios) html += '<button type="button" class="btn2" id="cz-varios">🎯 Elegir proveedores particulares</button>';
    else {
      const q = sinTildes(varios.q || '');
      const lista = r.proveedores.filter(function (p) { return !q || sinTildes(p.nombre).indexOf(q) !== -1; }).slice(0, 40);
      html += '<div class="cot-varios"><b>🎯 Elegir proveedores particulares</b><p class="nota" style="margin:4px 0 8px">Solo esta vez: no cambia el rubro ni el padrón.</p>' +
        '<small class="sub">Productos</small>' + r.productos.map(function (x) {
          return '<button type="button" class="choice sub-choice" data-vl="' + esc(x.id) + '" aria-checked="' + !!varios.lineas[x.id] + '"><span class="marca">' +
            (varios.lineas[x.id] ? '☑' : '☐') + '</span><span>' + esc(x.cantidad + ' × ' + x.nombre) + '</span></button>';
        }).join('') +
        '<small class="sub">Proveedores</small><input type="search" id="cz-q" placeholder="Buscar proveedor…" value="' + esc(varios.q || '') + '">' +
        Object.keys(varios.provs).filter(function (p) { return !lista.some(function (x) { return x.id === p; }); }).map(function (p) {
          return '<button type="button" class="choice sub-choice" data-vp="' + esc(p) + '" aria-checked="true"><span class="marca">☑</span><span>' + esc(nombreProv(p)) + '</span></button>';
        }).join('') +
        lista.map(function (p) {
          return '<button type="button" class="choice sub-choice" data-vp="' + esc(p.id) + '" aria-checked="' + !!varios.provs[p.id] + '"><span class="marca">' +
            (varios.provs[p.id] ? '☑' : '☐') + '</span><span>' + esc(p.nombre) + (p.activo === false ? ' <small>(no activo)</small>' : '') + (p.telefono ? '' : ' <small>(sin teléfono)</small>') + '</span></button>';
        }).join('') +
        '<div class="cot-varios-b"><button type="button" class="btn" id="cz-varios-ok">Aplicar</button><button type="button" class="btn2" id="cz-varios-no">Cancelar</button></div></div>';
    }
    cuerpo.innerHTML = html;
    cuerpo.querySelectorAll('[data-linea]').forEach(function (el) {
      el.addEventListener('click', function () { const id = el.dataset.linea; if (fuera[id]) delete fuera[id]; else fuera[id] = true; pintar(); });
    });
    cuerpo.querySelectorAll('[data-ver]').forEach(function (el) {
      el.addEventListener('click', function () { abiertos[el.dataset.ver] = !abiertos[el.dataset.ver]; pintar(); });
    });
    cuerpo.querySelectorAll('[data-deshacer]').forEach(function (el) {
      el.addEventListener('click', function () {
        r.productos.forEach(function (x) { if (bloqueDe(x).clave === el.dataset.deshacer) delete puntual[x.id]; });
        pintar();
      });
    });
    cuerpo.querySelectorAll('[data-tel]').forEach(function (el) {
      el.addEventListener('click', function () { telAbierto = el.dataset.tel; pintar(); const t = $('cz-t-tel'); if (t) t.focus(); });
    });
    if (telAbierto && $('cz-t-ok')) {
      $('cz-t-no').addEventListener('click', function () { telAbierto = null; pintar(); });
      $('cz-t-ok').addEventListener('click', async function () {
        const b = this, tel = $('cz-t-tel').value.replace(/\D/g, ''), id = telAbierto;
        if (!tel) return aviso('Escribí el WhatsApp, con 549 adelante.', 'bad');
        b.disabled = true; b.textContent = 'Comprobando…';
        const g = await api('telefonoProveedor', id, tel);
        if (!g.ok) { b.disabled = false; b.textContent = 'Guardar'; return aviso(g.sinConexion ? '📶 Para cargar el teléfono hace falta señal.' : g.error, 'bad'); }
        provs[id].telefono = true;
        telAbierto = null;
        pintar();
        aviso('✅ Teléfono guardado: ' + nombreProv(id) + ' va en este envío.');
      });
    }
    if ($('cz-varios')) $('cz-varios').addEventListener('click', function () { varios = { lineas: {}, provs: {}, q: '' }; pintar(); });
    if ($('cz-denuevo')) $('cz-denuevo').addEventListener('click', function () { deNuevo = !deNuevo; pintar(); });
    if (varios) {
      cuerpo.querySelectorAll('[data-vl]').forEach(function (el) {
        el.addEventListener('click', function () { const id = el.dataset.vl; if (varios.lineas[id]) delete varios.lineas[id]; else varios.lineas[id] = true; pintar(); });
      });
      cuerpo.querySelectorAll('[data-vp]').forEach(function (el) {
        el.addEventListener('click', function () { const id = el.dataset.vp; if (varios.provs[id]) delete varios.provs[id]; else varios.provs[id] = true; pintar(); });
      });
      const q = $('cz-q');
      q.addEventListener('input', function () {
        varios.q = q.value;
        const pos = q.selectionStart;
        pintar();
        const q2 = $('cz-q'); q2.focus(); try { q2.setSelectionRange(pos, pos); } catch (e) {}
      });
      $('cz-varios-ok').addEventListener('click', function () {
        const ls = Object.keys(varios.lineas), ps = Object.keys(varios.provs);
        if (!ls.length || !ps.length) return aviso('Elegí al menos un producto y un proveedor.', 'bad');
        ls.forEach(function (id) { puntual[id] = ps.slice(); delete fuera[id]; });
        varios = null;
        pintar();
      });
      $('cz-varios-no').addEventListener('click', function () { varios = null; pintar(); });
    }
    const n = cuantos(), ok = $('dg-ok');
    if (ok) {
      ok.disabled = !n || !!varios || !!telAbierto;
      ok.textContent = !n ? 'Enviar' : varias ? 'Enviar ' + n + (n === 1 ? ' mensaje' : ' mensajes') : 'Enviar a ' + n + (n === 1 ? ' proveedor' : ' proveedores');
    }
  };
  const listo = await dialogo({
    titulo: '📤 Pedir cotización', cuerpo: cuerpo,
    botones: [{ texto: 'Enviar', clase: 'btn', id: 'dg-ok', valor: function () { return envios(); } }, { texto: 'Volver', valor: null }],
    alAbrir: pintar
  });
  if (!listo || !listo.length) return;
  // Feli (31/10): antes de mandar, se ve el mensaje de cada proveedor y se puede cambiar
  if (!(await revisarMensajesCotizacion(listo, deNuevo))) return;
  listo.forEach(function (e) {
    const huellas = {};
    r.productos.forEach(function (x) { if (x.cref === e.ref) huellas[x.id] = x.huella; });
    const pt = partes.filter(function (x) { return x.ref === e.ref; })[0] || {};
    const t = buscarEnVista(e.ref) || { titulo: pt.titulo };
    bandeja.agregar('pedirCotizacion', [e.ref, { id: 'Q' + nuevoId(), mensajes: e.mensajes, huellas: huellas, deNuevo: deNuevo, codigoPrevio: e.codigoPrevio || '' }],
      'pedir cotización de "' + (t.titulo || e.ref) + '" a ' + e.mensajes.length + (e.mensajes.length === 1 ? ' proveedor' : ' proveedores'));
  });
  pintarTablero();
  if (listo.some(function (e) { return TB.abierta === e.ref; })) pintarTarjeta();
  aviso(APP.enLinea ? '📤 Mandando el pedido de cotización…' : '📶 Poca señal: el pedido de cotización se manda solo cuando vuelva.');
}

/**
 * Feli (31/10): el mensaje de cada proveedor antes de mandarlo, para revisarlo y cambiarlo. Le pone a cada mensaje de
 * `listo` su texto (y a cada envío el código que se mostró). false = volvió sin mandar. Sin señal, avisa y pregunta.
 */
async function revisarMensajesCotizacion(listo, deNuevo) {
  aviso('Armando los mensajes…');
  const previas = [];
  for (const e of listo) {
    const p = await api('previaCotizacion', e.ref, { mensajes: e.mensajes, deNuevo: deNuevo });
    if (!p.ok) {
      if (!p.sinConexion) { aviso(p.error, 'bad'); return false; }
      return !!(await dialogo({ titulo: '📶 Poca señal', texto: 'Sin señal no puedo mostrarte cómo queda el mensaje. ¿Lo mando igual, con el texto de siempre? Sale solo cuando vuelva la señal.',
        botones: [{ texto: 'Mandar igual', clase: 'btn', valor: true }, { texto: 'Volver', valor: null }] }));
    }
    e.codigoPrevio = p.codigo;
    previas.push({ e: e, p: p });
  }
  aviso('');
  const cuerpo = document.createElement('div');
  cuerpo.className = 'cuerpo cot-previa';
  let k = 0;
  cuerpo.innerHTML = '<p class="nota">Así le va a llegar a cada proveedor. Podés cambiar el texto antes de mandarlo.</p>' +
    previas.map(function (x) {
      return x.p.mensajes.map(function (m) {
        const id = 'cz-msj-' + (k++);
        return '<div class="campo"><label for="' + id + '">Para ' + esc(m.nombre) + '</label>' +
          '<textarea id="' + id + '" rows="' + Math.min(14, Math.max(5, m.texto.split('\n').length + 1)) + '" data-ref="' + esc(x.e.ref) + '" data-prov="' + esc(m.proveedor) + '">' +
          esc(m.texto) + '</textarea>' + (m.fotos ? '<small class="nota">Después del texto van ' + m.fotos + (m.fotos === 1 ? ' foto' : ' fotos') + ' de los productos.</small>' : '') + '</div>';
      }).join('');
    }).join('');
  const n = previas.reduce(function (s, x) { return s + x.p.mensajes.length; }, 0);
  const ok = await dialogo({ titulo: '📤 Revisá ' + (n === 1 ? 'el mensaje' : 'los ' + n + ' mensajes'), cuerpo: cuerpo,
    botones: [{ texto: n === 1 ? 'Mandar' : 'Mandar los ' + n, clase: 'btn', valor: function () {
      const textos = {};
      cuerpo.querySelectorAll('textarea').forEach(function (t) { textos[t.dataset.ref + '|' + t.dataset.prov] = t.value.trim(); });
      if (Object.keys(textos).some(function (k) { return !textos[k]; })) { aviso('Hay un mensaje vacío.', 'bad'); return undefined; }
      return textos;
    } }, { texto: 'Volver', valor: null }] });
  if (!ok) return false;
  listo.forEach(function (e) { e.mensajes.forEach(function (m) { const t = ok[e.ref + '|' + m.proveedor]; if (t) m.texto = t; }); });
  return true;
}

/* Fase 4, Paso 6: los recordatorios al proveedor que no contestó, y "Sin respuesta" (solo acá, en la tarjeta: Feli). */
function htmlRecordatorio(r) {
  if (!r) return '';
  const cuando = function (iso) {
    const d = new Date(iso);
    return isNaN(d) ? '' : d.getDate() + '/' + (d.getMonth() + 1) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  };
  const l = [];
  if (r.enviados && r.enviados.length) l.push(esc('⏰ ' + (r.enviados.length === 1 ? 'Recordatorio: ' : 'Recordatorios: ') + r.enviados.map(cuando).join(' y ')));
  if (r.sinRespuesta) l.push('<b>😶 Sin respuesta</b>');
  else if (r.proximo) l.push(esc((r.ultimo ? 'Si no contesta, queda "Sin respuesta" el ' : 'Próximo recordatorio: ') + cuando(r.proximo)));
  return l.length ? '<div class="sub recordatorio' + (r.sinRespuesta ? ' sin-resp' : '') + '">' + l.join(' · ') + '</div>' : '';
}

/* ---------- El bloque Cotizaciones de la tarjeta abierta ---------- */
function pintarCotizaciones() {
  const ref = TB.abierta, d = TB.detalle, b = $('tj-cot-b');
  if (!b) return;
  const t = buscarEnVista(ref);
  const lista = (d && d.solicitudes) || [];
  const esperan = bandeja.lista().filter(function (m) { return OPS_COTIZAR[m.fn] && m.args[0] === ref; });
  const puede = APP.yo.admin && sePuedeCotizarAbierta(t);
  const deTanda = (t && t.tanda) || (d && d.trabajo && d.trabajo.tanda);
  const cargar = APP.yo.admin && !!(d && d.cargarPresupuesto);       // "📎 Cargar presupuesto" desde la compu (Feli, 19/10)
  const presups = APP.yo.admin && d && d.pedido ? (d.presupuestos || []) : [];
  // Feli (31/10): Cotizaciones y Presupuestos son un solo bloque, sin los recuadros largos de cada pedido de cotización
  b.hidden = TB.tipo === 'tarea' || (!presups.length && ((esTrabajo(ref) && !deTanda && !cargar) || (!lista.length && !esperan.length && !puede && !cargar)));
  if (b.hidden) return;
  $('tj-cotizar').hidden = !puede;
  $('tj-cargar-presup').hidden = !cargar;
  const reintento = {};
  esperan.forEach(function (m) { if (m.fn === 'reintentarCotizacion') reintento[m.args[1]] = true; });
  // Solo queda a la vista lo que hay que hacer: lo que se está mandando y lo que no salió (con "Reintentar")
  const malas = lista.filter(function (s) { return s.estado === 'No salió' || reintento[s.id]; });
  const pedidos = lista.map(function (s) { return s.nombre; }).filter(function (n, i, a) { return a.indexOf(n) === i; });
  $('tj-cot').innerHTML =
    esperan.filter(function (m) { return m.fn === 'pedirCotizacion'; }).map(function () {
      return '<div class="cot-fila espera">' + (APP.enLinea ? '⏳ Mandando el pedido de cotización…' : '⏳ El pedido de cotización se manda solo cuando vuelva la señal.') + '</div>';
    }).join('') +
    malas.map(function (s) {
      return '<div class="cot-linea mal">⚠️ <b>' + esc(s.nombre) + '</b>: ' + esc(reintento[s.id] ? 'reintentando…' : 'el pedido de cotización no salió' + (s.notas ? ' (' + s.notas + ')' : '')) +
        (APP.yo.admin && !reintento[s.id] ? ' <button type="button" class="btn-chico" data-reintentar="' + esc(s.id) + '">Reintentar</button>' : '') + '</div>';
    }).join('') +
    (presups.length || esperan.length ? '' : lista.length
      ? '<p class="nota" style="margin:0">Se pidió cotización a ' + esc(pedidos.join(', ')) + '. Todavía no se cargó ningún presupuesto.</p>'
      : '<p class="nota" style="margin:0">Todavía no se pidió cotización.</p>');
  $('tj-cot').querySelectorAll('[data-ir-chat]').forEach(function (btn) { btn.addEventListener('click', function () { irAlChat(btn.dataset.irChat); }); });
  $('tj-cot').querySelectorAll('[data-reintentar]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const s = lista.filter(function (x) { return x.id === btn.dataset.reintentar; })[0];
      bandeja.agregar('reintentarCotizacion', [ref, s.id], 'volver a mandar el pedido de cotización a ' + s.nombre);
      pintarCotizaciones();
    });
  });
}
$('tj-cotizar').addEventListener('click', function () { if (TB.abierta) abrirPedirCotizacion(TB.abierta); });
// Feli (31/10): un solo botón; la ventanita pregunta si se adjunta el archivo o se escribe a mano
$('tj-cargar-presup').addEventListener('click', async function () {
  const como = await dialogo({ titulo: '📎 Cargar presupuesto', texto: '¿Cómo lo cargás?',
    botones: [{ texto: '📎 Adjuntar el archivo (PDF o foto)', clase: 'btn', valor: 'archivo' }, { texto: '✍️ Escribirlo a mano', clase: 'btn2', valor: 'mano' }, { texto: 'Volver', valor: null }] });
  if (como === 'archivo') cargarPresupuestoDesdeCompu();
  else if (como === 'mano') presupuestoAManoUI();
});

// Cuando sale de la bandeja: el bloque Cotizaciones y la marca del tablero se actualizan (las dos llevan la ref adelante)
(function () {
  const antes = bandeja.alTerminar;
  bandeja.alTerminar = function (m, r) {
    if (antes) antes(m, r);
    if (!OPS_COTIZAR[m.fn]) return;
    const ref = m.args[0];
    if (r.ok && r.solicitudes) {
      const todos = detallesGuardados();
      if (todos[ref]) { todos[ref].d.solicitudes = r.solicitudes; guardado.guardarJSON(K_TARJETAS, todos); }
      if (TB.abierta === ref && TB.detalle) TB.detalle.solicitudes = r.solicitudes;
    }
    if (r.ok && m.fn === 'pedirCotizacion' && !document.hidden) {
      const n = (r.solicitudes || []).filter(function (s) { return s.estado === 'No salió'; }).length;
      aviso(r.repetido ? 'Ese pedido de cotización ya se había mandado.' : n ? '📤 Pedido de cotización ' + r.codigo + ' mandado. ' + n + ' no se ' + (n === 1 ? 'pudo' : 'pudieron') + ' mandar: mirá la tarjeta.' : '📤 Pedido de cotización ' + r.codigo + ' mandado.');
    }
    cargarTablero();
    if (SV.datos && SV.datos.tarjetas.some(function (x) { return x.ref === ref; })) cargarServicios();
    if (TB.abierta === ref) { pintarTarjeta(); traerTarjeta(ref); }
  };
})();

/* ---------- Aprobación de la compra (Paso 6) ----------
   "📨 Mandar a aprobar" (admins, en Decisión): un WhatsApp al que aprueba (Admin → Ajustes), con el
   mensaje que se elija y siempre el link a la tarjeta. Mientras espera, al que aprueba le aparecen
   "✅ Aprobar compra" y "❌ No aprobar" (con un motivo). Todo por la bandeja. */
const APROB_DECIDIDA = {};          // ref → {estado, motivo} mientras la decisión espera en la bandeja

function aprobacionVista(ref, p) {
  const a = (p && p.aprobacion) ? Object.assign({}, p.aprobacion) : null;
  if (APROB_DECIDIDA[ref] && a) Object.assign(a, APROB_DECIDIDA[ref], { decidio: APP.yo.nombre });
  return a;
}

function pintarAprobacion() {
  const ref = TB.abierta, d = TB.detalle, b = $('tj-aprob-b');
  if (!b) return;
  const p = d && d.pedido, t = buscarEnVista(ref);
  const esperan = bandeja.lista().filter(function (m) { return m.fn === 'mandarAprobar' && m.args[0] === ref; });
  // Un servicio también se manda a aprobar desde su Decisión (Feli, 2026-10-04)
  const sv = p && p.servicio ? buscarServicio(ref) : null;
  const columna = p && p.servicio ? (sv ? sv.columna : p.columna) : (t ? t.columna : (p && p.columna));
  // Feli (21/12): los pedidos se mandan a aprobar desde el cuadro comparativo, producto por producto; acá, solo los servicios
  const puedeMandar = APP.yo.admin && p && p.servicio && columna === colDecisionServicio();
  const a = aprobacionVista(ref, p);
  b.hidden = TB.tipo === 'tarea' || !p || (!a && !esperan.length && !puedeMandar);
  const items = a && a.items ? Object.keys(a.items).map(function (k) { return a.items[k]; }) : null;
  const mias = items ? items.filter(function (x) { return x.e === 'Esperando' && x.aprueba === APP.yo.nombre; }).length : 0;
  bloqueArriba('tj-aprob-b', !b.hidden && !esperan.length && !!a && a.estado === 'Esperando' && (items ? mias > 0 : a.aprueba === APP.yo.nombre));
  if (b.hidden) return;
  const fecha = function (iso) { return iso ? ' (' + fechaCorta(iso) + ')' : ''; };
  let html = '';
  if (items) html = htmlAprobItems(items, mias);
  else if (esperan.length) html = '<div class="cot-fila espera">' + (APP.enLinea ? '⏳ Mandando el pedido de aprobación…' : '⏳ El pedido de aprobación se manda solo cuando vuelva la señal.') + '</div>';
  else if (a && a.estado === 'Esperando') {
    html = '<div class="cot-fila"><b>⏳ Esperando aprobación de ' + esc(a.aprueba) + '</b><div class="sub">Lo mandó ' + esc(a.pidio) + esc(fecha(a.fecha)) + '</div>' +
      (a.aprueba === APP.yo.nombre ? '<div class="cambio-b"><button type="button" class="btn-chico si" id="tj-aprob-si">✅ Aprobar ' + (p.servicio ? 'servicio' : 'compra') + '</button>' +
                                     '<button type="button" class="btn-chico" id="tj-aprob-no">❌ No aprobar</button></div>' : '') + '</div>';
  } else if (a && a.estado === 'Aprobada') html = '<div class="cot-fila"><b>✅ Aprobada por ' + esc(a.decidio) + '</b>' + esc(fecha(a.decidida)) + '</div>';
  else if (a && a.estado === 'No aprobada') html = '<div class="cot-fila mal"><b>❌ No aprobada por ' + esc(a.decidio) + '</b>' + esc(fecha(a.decidida)) + (a.motivo ? '<div class="sub">' + esc(a.motivo) + '</div>' : '') + '</div>';
  else html = '<p class="nota" style="margin:0">Todavía no se mandó a aprobar.</p>';
  $('tj-aprob').innerHTML = html;
  const m = $('tj-aprobar-mandar');
  m.hidden = !puedeMandar || !!esperan.length || !!(a && a.estado === 'Esperando');
  m.textContent = a ? '📨 Volver a mandar a aprobar' : '📨 Mandar a aprobar';
  if ($('tj-aprob-si')) $('tj-aprob-si').addEventListener('click', function () { decidirAprobacionUI(ref, true); });
  if ($('tj-aprob-cuadro')) $('tj-aprob-cuadro').addEventListener('click', function () { abrirCuadro(ref); });
  if ($('tj-aprob-no')) $('tj-aprob-no').addEventListener('click', function () { decidirAprobacionUI(ref, false); });
}

/** Feli (21/12): la aprobación por producto (pedida desde el cuadro), en la tarjeta: qué espera, qué se aprobó y qué no. */
function htmlAprobItems(items, mias) {
  const grupo = function (e) { return items.filter(function (x) { return x.e === e; }); };
  const lista = function (l) { return '<div class="sub">' + l.map(function (x) { return esc(x.nombre || 'Producto') + (x.prov ? ' · ' + esc(x.prov) : '') + (x.motivo ? ' (' + esc(x.motivo) + ')' : ''); }).join('<br>') + '</div>'; };
  const esp = grupo('Esperando'), si = grupo('Aprobada'), no = grupo('No aprobada');
  const quien = function (l, k) { return esc(String(l[0][k] || '').split(' ')[0]); };
  let h = '';
  if (esp.length) h += '<div class="cot-fila"><b>⏳ ' + esp.length + ' esperando aprobación de ' + quien(esp, 'aprueba') + '</b>' + lista(esp) + '</div>';
  if (si.length) h += '<div class="cot-fila"><b>✅ ' + si.length + ' aprobado' + (si.length === 1 ? '' : 's') + ' por ' + quien(si, 'decidio') + '</b>' + lista(si) + '</div>';
  if (no.length) h += '<div class="cot-fila mal"><b>❌ ' + no.length + ' no aprobado' + (no.length === 1 ? '' : 's') + '</b>' + lista(no) + '</div>';
  return h + '<div class="cambio-b"><button type="button" class="btn-chico' + (mias ? ' si' : '') + '" id="tj-aprob-cuadro">📊 ' +
    (mias ? 'Abrir el cuadro para aprobar' : 'Ver en el cuadro comparativo') + '</button></div>';
}

$('tj-aprobar-mandar').addEventListener('click', async function () {
  const ref = TB.abierta, d = TB.detalle;
  if (!ref || !d || !d.pedido || !APP.yo.admin) return;
  const prods = lineasConCambios(ref, d.lineas || []).filter(function (l) { return vigente(l) && l.estado !== 'Para agregar' && (!l.tarjeta || l.tarjeta === ref); })
    .map(function (l) { return '- ' + (l.unidad ? cantidadConUnidad(l.cantidad, l.unidad) + ' ' : l.cantidad + 'x ') + nombreProducto(l); });
  const cuerpo = document.createElement('div');
  cuerpo.className = 'cuerpo';
  cuerpo.innerHTML = '<label for="ap-msj">Mensaje</label><textarea id="ap-msj" rows="9"></textarea>' +
    '<p class="nota">Abajo va siempre el link a esta tarjeta. Le llega por WhatsApp a quien aprueba las compras (se elige en Admin → Ajustes).</p>';
  const texto = await dialogo({
    titulo: '📨 Mandar a aprobar', cuerpo: cuerpo,
    botones: [{ texto: 'Mandar', clase: 'btn', id: 'dg-ok', valor: function () { return $('ap-msj').value.trim(); } }, { texto: 'Volver', valor: null }],
    alAbrir: function () {
      const m = $('ap-msj');
      m.value = d.pedido.servicio
        ? 'Necesitamos aprobación del siguiente servicio:\n- ' + (d.pedido.titulo || '') + '\n\n' + (d.pedido.sitio || '')
        : 'Necesitamos aprobación de la compra de los siguientes productos:\n' + prods.join('\n') + '\n\n' + (d.pedido.titulo || '') + ' · ' + (d.pedido.sitio || '');
      const ok = $('dg-ok');
      const revisar = function () { ok.disabled = m.value.trim().length < 5; };
      m.addEventListener('input', revisar);
      revisar();
    }
  });
  if (!texto) return;
  delete APROB_DECIDIDA[ref];
  bandeja.agregar('mandarAprobar', [ref, { id: 'A' + nuevoId(), texto: texto }], 'mandar a aprobar "' + (d.pedido.titulo || ref) + '"');
  pintarAprobacion();
  aviso(APP.enLinea ? '📨 Mandando el pedido de aprobación…' : '📶 Poca señal: el pedido de aprobación se manda solo cuando vuelva.');
});

async function decidirAprobacionUI(ref, aprobar) {
  let motivo = '';
  if (!aprobar) {
    const cuerpo = document.createElement('div');
    cuerpo.className = 'cuerpo';
    cuerpo.innerHTML = '<label for="ap-motivo">¿Por qué no se aprueba?</label><textarea id="ap-motivo" rows="3"></textarea>';
    motivo = await dialogo({
      titulo: '❌ No aprobar', cuerpo: cuerpo,
      botones: [{ texto: 'No aprobar', clase: 'btn', id: 'dg-ok', valor: function () { return $('ap-motivo').value.trim(); } }, { texto: 'Volver', valor: null }],
      alAbrir: function () {
        const m = $('ap-motivo'), ok = $('dg-ok');
        const revisar = function () { ok.disabled = m.value.trim().length < 3; };
        m.addEventListener('input', revisar);
        revisar();
        m.focus();
      }
    });
    if (!motivo) return;
  }
  APROB_DECIDIDA[ref] = { estado: aprobar ? 'Aprobada' : 'No aprobada', motivo: motivo, decidida: new Date().toISOString() };
  bandeja.agregar('decidirAprobacion', [ref, aprobar, motivo], (aprobar ? 'aprobar' : 'no aprobar') + ' la compra');
  pintarAprobacion();
}

// Cuando sale de la bandeja: la tarjeta queda con lo que dice el servidor
(function () {
  const antes = bandeja.alTerminar;
  bandeja.alTerminar = function (m, r) {
    if (antes) antes(m, r);
    if (!OPS_APROBACION[m.fn]) return;
    const ref = m.args[0];
    delete APROB_DECIDIDA[ref];
    if (r.ok && r.aprobacion) {
      const todos = detallesGuardados();
      if (todos[ref] && todos[ref].d.pedido) { todos[ref].d.pedido.aprobacion = r.aprobacion; guardado.guardarJSON(K_TARJETAS, todos); }
      if (TB.abierta === ref && TB.detalle && TB.detalle.pedido) TB.detalle.pedido.aprobacion = r.aprobacion;
    }
    if (r.ok && m.fn === 'mandarAprobar' && !document.hidden) aviso(r.repetido ? 'Ese pedido de aprobación ya se había mandado.' : '📨 Listo: le llegó el pedido de aprobación a ' + ((r.aprobacion && r.aprobacion.aprueba) || 'quien aprueba') + '.');
    cargarTablero();
    if (TB.abierta === ref) { pintarTarjeta(); traerTarjeta(ref); }
  };
})();
