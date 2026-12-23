/* ---------- Presupuestos (Fase 4, Paso 3, Parte B1) ----------
   En el chat: "📥 Cargar en una tarjeta" desde el menú del mensaje (en la compu y en el celular), y
   "Seleccionar varios" para un presupuesto escrito en varios mensajes. Una ventanita pide la tarjeta
   (las abiertas de ese chat) y el proveedor; cargarlo asigna esos mensajes a la tarjeta y la IA lo lee
   (leerPresupuesto: tarda hasta un minuto; mientras tanto se sigue usando la app).
   En la tarjeta abierta (solo admins): el bloque "Presupuestos", uno por proveedor, con lo pedido y lo
   cotizado producto por producto, los avisos, "No pedido", totales y condiciones; corregir a mano,
   confirmar, volver a revisar, volver a leer y quitar. Todo necesita señal (va directo, no por la bandeja). */

const PR = { sel: null,        // "Seleccionar varios": los IDs de los mensajes marcados (null: no se está eligiendo)
             abiertos: {} };   // los presupuestos que se desplegaron (vienen cerrados; Feli, 2026-10-05)

/* ---------- En el chat ---------- */

/** ¿Se puede cargar este mensaje como presupuesto? (un PDF, una foto o un texto) */
function sePuedeCargar(m) {
  if (!m || m.borrado || m.esperando) return false;
  if (m.tipo === 'imageMessage' || (m.tipo === 'documentMessage' && /pdf/i.test((m.mime || '') + ' ' + (m.nombreArchivo || '')))) return true;
  return !!(m.editado || m.texto) && !/audio|sticker|video|reaction/i.test(m.tipo);
}

function empezarSeleccion(id) {
  PR.sel = [];
  if (id && sePuedeCargar(mensajeDelChat(id))) PR.sel.push(id);
  pintarChat();
}

function terminarSeleccion() {
  PR.sel = null;
  pintarChat();
}

/** Marcar o desmarcar un mensaje en "Seleccionar varios". */
function tocarSeleccion(id) {
  const m = mensajeDelChat(id);
  if (!sePuedeCargar(m)) return aviso('Ese mensaje no se puede cargar como presupuesto (solo textos, PDF o fotos).');
  const i = PR.sel.indexOf(id);
  if (i === -1) PR.sel.push(id); else PR.sel.splice(i, 1);
  pintarChat();
}

/** La barra de abajo del chat mientras se eligen mensajes (en lugar del lugar para escribir). */
function pintarSeleccion() {
  const activo = !!PR.sel;
  $('ch-selbar').hidden = !activo;
  $('ch-escribir').hidden = activo;
  if (!activo) return;
  $('ch-sel-n').textContent = PR.sel.length ? PR.sel.length + ' mensaje' + (PR.sel.length === 1 ? '' : 's') + ' elegido' + (PR.sel.length === 1 ? '' : 's') : 'Tocá los mensajes del presupuesto';
  $('ch-sel-cargar').disabled = !PR.sel.length;
  document.querySelectorAll('#ch-msjs .ch-fila').forEach(function (f) { f.classList.toggle('elegido', PR.sel.indexOf(f.dataset.id) !== -1); });
}

$('ch-sel-x').addEventListener('click', terminarSeleccion);
$('ch-sel-cargar').addEventListener('click', function () { if (PR.sel && PR.sel.length) cargarEnTarjeta(PR.sel.slice()); });

/** Los proveedores posibles para las tarjetas elegidas: los que tienen en común. */
function opcionesDeProveedor(elegidas) {
  if (!elegidas.length) return [];
  return elegidas.slice(1).reduce(function (acc, t) {
    return acc.filter(function (p) { return (t.proveedores || []).some(function (x) { return x.id === p.id; }); });
  }, (elegidas[0].proveedores || []).slice());
}

/**
 * Las tarjetas (de las del chat; varias si el presupuesto es de dos pedidos) y el proveedor. Devuelve {refs, proveedor} o null.
 * Paso 7 (Feli, 2026-10-07): las que el otro comprador asignó a ese proveedor dicen "Asignada por …", y "Otras" trae
 * cualquier tarjeta en Cotización (desde el 22/10 también Entrantes) o Procesando (un presupuesto que llegó sin pedir cotización, o de un contacto
 * que no es proveedor): ahí el proveedor se elige de la lista (si el chat es de un proveedor, viene elegido).
 */
function elegirTarjetaYProveedor(tarjetas, todos, otras, provChat) {
  const cuerpo = document.createElement('div');
  cuerpo.className = 'cuerpo';
  otras = otras || [];
  let refs = tarjetas.length === 1 && !otras.length ? [tarjetas[0].ref] : [], prov = '', verOtras = !tarjetas.length, q = '';
  const todas = tarjetas.concat(otras.map(function (t) { return Object.assign({ otra: true, proveedores: [] }, t); }));
  const opcion = function (t) {
    return '<button type="button" class="choice" data-ref="' + esc(t.ref) + '"' + (refs.indexOf(t.ref) !== -1 ? ' aria-current="true"' : '') + '>' +
      '<b>' + (refs.indexOf(t.ref) !== -1 && todas.length > 1 ? '✓ ' : '') + esc(t.titulo || t.ref) + '</b><small>' +
      esc([t.codigo, t.sitio, t.columna].filter(Boolean).join(' · ')) + '</small>' +
      (t.asignadaPor ? '<small class="pr-asignada">Asignada por ' + esc(t.asignadaPor) + '</small>' : '') + '</button>';
  };
  const pintar = function () {
    const elegidas = todas.filter(function (t) { return refs.indexOf(t.ref) !== -1; });
    const libre = elegidas.some(function (t) { return t.otra; });
    let provs = elegidas.length && !libre ? opcionesDeProveedor(elegidas) : [];
    const deLista = elegidas.length && (libre || !provs.length);          // se elige de todo el padrón
    if (deLista) provs = todos || [];
    if (!deLista && provs.length === 1) prov = provs[0].id;
    if (deLista && !prov && provChat && provs.some(function (p) { return p.id === provChat; })) prov = provChat;
    if (!provs.some(function (p) { return p.id === prov; })) prov = '';
    const nq = sinTildes(q);
    const lista = otras.filter(function (t) { return refs.indexOf(t.ref) !== -1 || !nq || sinTildes([t.titulo, t.codigo, t.sitio, t.columna].join(' ')).indexOf(nq) !== -1; });
    cuerpo.innerHTML = (tarjetas.length ? '<label>¿En qué tarjeta?' + (todas.length > 1 ? ' <small>(si el presupuesto es de varios pedidos, tocá todas)</small>' : '') + '</label>' +
        '<div class="opciones">' + tarjetas.map(opcion).join('') + '</div>' : '<p class="nota">Este chat no tiene tarjetas: elegila en "Otras".</p>') +
      (otras.length ? '<button type="button" class="linkbtn" id="pr-otras">' + (verOtras ? 'Ocultar otras tarjetas' : 'Otras (' + otras.length + ')') + '</button>' +
        (verOtras ? '<input type="search" id="pr-otras-q" placeholder="Buscar tarjeta…" value="' + esc(q) + '"><div class="opciones">' + lista.map(function (t) { return opcion(Object.assign({ otra: true }, t)); }).join('') + '</div>' : '') : '') +
      (elegidas.length ? '<label>¿De qué proveedor es?</label>' + (!provs.length
        ? '<p class="nota">No hay proveedores cargados.</p>'
        : deLista && provs.length > 6
          ? '<select id="pr-prov-sel"><option value="">Elegí el proveedor</option>' + provs.map(function (p) {
              return '<option value="' + esc(p.id) + '"' + (p.id === prov ? ' selected' : '') + '>' + esc(p.nombre) + '</option>'; }).join('') + '</select>'
          : '<div class="opciones">' + provs.map(function (p) {
              return '<button type="button" class="choice" data-prov="' + esc(p.id) + '"' + (p.id === prov ? ' aria-current="true"' : '') + '>' + esc(p.nombre) + '</button>';
            }).join('') + '</div>') : '');
    cuerpo.querySelectorAll('[data-ref]').forEach(function (b) {
      b.addEventListener('click', function () {
        const i = refs.indexOf(b.dataset.ref);
        if (i === -1) refs.push(b.dataset.ref); else refs.splice(i, 1);
        pintar();
      });
    });
    // Feli (4/11): "Otras" no andaba: la primera vez la ventanita todavía no está en la página y $() no lo encontraba
    const otrasB = cuerpo.querySelector('#pr-otras');
    if (otrasB) otrasB.addEventListener('click', function () { verOtras = !verOtras; pintar(); });
    const qi = cuerpo.querySelector('#pr-otras-q');
    if (qi) qi.addEventListener('input', function () { q = qi.value; const pos = qi.selectionStart; pintar(); const q2 = cuerpo.querySelector('#pr-otras-q'); q2.focus(); try { q2.setSelectionRange(pos, pos); } catch (e) {} });
    cuerpo.querySelectorAll('[data-prov]').forEach(function (b) { b.addEventListener('click', function () { prov = b.dataset.prov; pintar(); }); });
    const sel = cuerpo.querySelector('#pr-prov-sel');
    if (sel) sel.addEventListener('change', function () { prov = sel.value; const ok = $('pr-ok'); if (ok) ok.disabled = !(refs.length && prov); });
    const ok = $('pr-ok');
    if (ok) ok.disabled = !(refs.length && prov);
  };
  pintar();
  return dialogo({ titulo: '📥 Cargar en una tarjeta', texto: 'La IA lo lee y lo une con los productos de la tarjeta. Después lo revisás ahí.', cuerpo: cuerpo,
                   botones: [{ texto: 'Volver', valor: null }, { texto: '📥 Cargar', clase: 'btn', id: 'pr-ok', valor: function () { return refs.length && prov ? { refs: refs.slice(), proveedor: prov } : null; } }],
                   alAbrir: function () { $('pr-ok').disabled = !(refs.length && prov); } });
}

/** Cargar uno o varios mensajes del chat abierto como presupuesto de una o varias tarjetas, y leerlo. */
async function cargarEnTarjeta(ids) {
  const chat = CH.abierto, d = CH.datos;
  if (!chat || !d) return;
  const tarjetas = d.tarjetas || [];
  if (!tarjetas.length && !(d.otras || []).length) return aviso('No hay tarjetas abiertas en Cotización o Procesando para cargarle un presupuesto.', 'bad');
  const eleccion = await elegirTarjetaYProveedor(tarjetas, d.proveedores, d.otras || [], d.chat && d.chat.proveedorId);
  if (!eleccion) return;
  const datos = { id: 'B' + nuevoId(), chat: chat, mensajes: ids, refs: eleccion.refs, proveedor: eleccion.proveedor };
  aviso('Cargando el presupuesto…');
  let r = await api('cargarPresupuesto', datos);
  // Ese proveedor ya tiene un presupuesto en la tarjeta: ¿una parte más o lo reemplaza? (Feli, 2026-10-05)
  if (r.ok && r.pregunta) {
    const modo = await preguntarParteOReemplazo(r);
    if (!modo) return;
    datos.modo = modo;
    r = await api('cargarPresupuesto', datos);
  }
  if (!r.ok) return aviso(r.sinConexion ? '📶 Poca señal: no se cargó. Probá de nuevo cuando vuelva.' : r.error, 'bad');
  PR.sel = null;
  (d.mensajes || []).forEach(function (m) {
    if (ids.indexOf(m.id) !== -1) m.ref = refsDe(m.ref).concat(eleccion.refs.filter(function (x) { return refsDe(m.ref).indexOf(x) === -1; })).join(', ');
  });
  pintarChat();
  const nombre = opcionesDeProveedor(tarjetas.filter(function (t) { return eleccion.refs.indexOf(t.ref) !== -1; }), d.proveedores)
    .filter(function (p) { return p.id === eleccion.proveedor; }).map(function (p) { return p.nombre; })[0] || 'el proveedor';
  aviso('📥 Cargado. La IA lo está leyendo (hasta un minuto): podés seguir usando la app.');
  const l = await apiLenta('leerPresupuesto', datos.id);
  if (eleccion.refs.indexOf(TB.abierta) !== -1) traerTarjeta(TB.abierta);
  if (l.ok && l.presupuesto && l.presupuesto.estado) {
    aviso(l.presupuesto.estado === 'Revisar' ? 'El presupuesto de ' + nombre + ' quedó en la tarjeta para revisar: hay cosas que no dan.'
                                              : 'El presupuesto de ' + nombre + ' está en la tarjeta: las cuentas dan.');
  } else if (l.ok && l.leyendo) aviso('Se está leyendo: en un rato aparece en la tarjeta.');
  else if (l.lento) aviso('El servidor está tardando: se termina de leer solo y aparece en la tarjeta.', '');
  else aviso(l.sinConexion ? '📶 Poca señal: se termina de leer solo y aparece en la tarjeta.' : l.error, l.sinConexion ? '' : 'bad');
}

/** Ese proveedor ya tiene un presupuesto en la tarjeta: 'parte', 'reemplazo' o null (Volver). */
function preguntarParteOReemplazo(r) {
  const donde = r.existentes.map(function (x) { return x.codigo + ' (del ' + fechaCorta(x.fecha) + ')'; }).join(' y ');
  return dialogo({ titulo: 'Ya hay un presupuesto de ' + r.proveedor,
    texto: r.proveedor + ' ya tiene un presupuesto en ' + donde + '. ¿Este es una parte más o reemplaza al anterior?\n\n' +
           'Una parte más: se suma (si repite un producto, vale el precio nuevo).\nReemplaza al anterior: el anterior se quita (no se borra) y vale solo este.',
    botones: [{ texto: 'Volver', valor: null }, { texto: 'Reemplaza al anterior', clase: 'btn2', valor: 'reemplazo' }, { texto: 'Una parte más', clase: 'btn', valor: 'parte' }] });
}

/* ---------- "📎 Cargar presupuesto" desde la compu (Feli, 19/10) ----------
   En el bloque Cotizaciones de la tarjeta abierta (Por cotizar, Decisión o Procesando; admins): se elige el proveedor
   (cualquiera del padrón; primero los que tienen pedido de cotización en esta tarjeta) y el archivo (PDF o foto). Queda
   como adjunto de la tarjeta y se carga como desde el chat: la IA lo lee y aparece en Presupuestos. El proveedor queda
   entre los que se les pidió cotización. Necesita señal. */
async function elegirProveedorPresupuesto(ref, aMano) {
  const datos = await datosProductos();
  const todos = ((datos && datos.proveedores) || []).filter(function (p) { return p.nombre; })
    .slice().sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); });
  if (!todos.length) { aviso(APP.enLinea ? 'No hay proveedores cargados.' : '📶 Poca señal: no pude traer los proveedores.', 'bad'); return null; }
  const pedidos = [];
  ((TB.detalle && TB.detalle.solicitudes) || []).forEach(function (x) { if (pedidos.indexOf(x.proveedor) === -1) pedidos.push(x.proveedor); });
  let prov = pedidos.length === 1 ? pedidos[0] : '', q = '';
  const cuerpo = document.createElement('div');
  const pintar = function () {
    const nq = sinTildes(q);
    const lista = todos.filter(function (p) { return !nq || sinTildes(p.nombre).indexOf(nq) !== -1; });
    const arriba = lista.filter(function (p) { return pedidos.indexOf(p.id) !== -1; }), resto = lista.filter(function (p) { return pedidos.indexOf(p.id) === -1; });
    const boton = function (p) {
      return '<button type="button" class="choice" data-prov="' + esc(p.id) + '"' + (p.id === prov ? ' aria-current="true"' : '') + '>' + esc(p.nombre) +
        (p.activo === false ? ' <small>(no activo)</small>' : '') + '</button>';
    };
    cuerpo.querySelector('#pa-lista').innerHTML =
      (arriba.length ? '<p class="nota" style="margin:4px 0">Con pedido de cotización en esta tarjeta</p><div class="opciones">' + arriba.map(boton).join('') + '</div>' : '') +
      (resto.length ? (arriba.length ? '<p class="nota" style="margin:8px 0 4px">Los demás</p>' : '') + '<div class="opciones">' + resto.slice(0, 60).map(boton).join('') + '</div>' +
        (resto.length > 60 ? '<p class="nota">Y ' + (resto.length - 60) + ' más: escribí para buscar.</p>' : '') : '') +
      (!lista.length ? '<p class="nota">Ningún proveedor con «' + esc(q) + '».</p>' : '');
    cuerpo.querySelectorAll('[data-prov]').forEach(function (b) { b.addEventListener('click', function () { prov = b.dataset.prov; pintar(); }); });
    const ok = $('pa-ok');
    if (ok) ok.disabled = !prov;
  };
  cuerpo.innerHTML = '<label for="pa-buscar">¿De qué proveedor es?</label><input type="search" id="pa-buscar" placeholder="Buscar proveedor…" autocomplete="off">' +
    '<div id="pa-lista" style="max-height:45vh;overflow:auto;margin-top:6px"></div>';
  cuerpo.querySelector('#pa-buscar').addEventListener('input', function () { q = this.value; pintar(); });
  pintar();
  return dialogo({ titulo: aMano ? '✍️ Presupuesto a mano' : '📎 Cargar presupuesto',
                   texto: aMano ? 'Elegí el proveedor; después escribís los renglones.' : 'Elegí el proveedor y después el archivo (PDF o foto) de tu compu. La IA lo lee y lo une con los productos de la tarjeta.',
                   cuerpo: cuerpo,
                   botones: [{ texto: 'Volver', valor: null }, { texto: aMano ? 'Seguir' : 'Elegir el archivo', clase: 'btn', id: 'pa-ok', valor: function () { return prov || null; } }],
                   alAbrir: function () { $('pa-ok').disabled = !prov; } });
}

/** Elegir un archivo de la compu (PDF o foto). Devuelve el File o null. */
function elegirArchivoPresupuesto() {
  return new Promise(function (ok) {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'application/pdf,image/*';
    inp.addEventListener('change', function () { ok(inp.files && inp.files[0] || null); });
    inp.click();
  });
}

async function cargarPresupuestoDesdeCompu() {
  const ref = TB.abierta;
  if (!ref) return;
  if (!APP.enLinea) return aviso('📶 Poca señal: para cargar un presupuesto hace falta señal.', 'bad');
  const prov = await elegirProveedorPresupuesto(ref);
  if (!prov) return;
  const f = await elegirArchivoPresupuesto();
  if (!f) return;
  const esPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
  if (!esPdf && !/^image\//.test(f.type)) return aviso('"' + f.name + '": el presupuesto tiene que ser un PDF o una foto.', 'bad');
  let blob = f, nombre = f.name;
  if (esPdf) { if (f.size > ADJUNTO_MAX_MB * 1024 * 1024) return aviso('"' + f.name + '" pesa más de ' + ADJUNTO_MAX_MB + ' MB.', 'bad'); }
  else {
    try { const c = await comprimirFoto(f); blob = c.blob; nombre = c.nombre; }
    catch (e) { return aviso('No se pudo leer la foto "' + f.name + '".', 'bad'); }
  }
  const datos = { id: 'B' + nuevoId(), ref: ref, proveedor: prov,
                  adjunto: { id: 'J' + nuevoId(), nombre: nombre, tipo: esPdf ? 'pdf' : 'foto', base64: await blobABase64(blob) } };
  aviso('Subiendo el presupuesto…');
  let r = await apiLenta('cargarPresupuestoArchivo', datos);
  if (r.ok && r.pregunta) {
    const modo = await preguntarParteOReemplazo(r);
    if (!modo) { if (TB.abierta === ref) traerTarjeta(ref); return; }     // el archivo ya quedó como adjunto
    datos.modo = modo;
    r = await apiLenta('cargarPresupuestoArchivo', datos);
  }
  if (!r.ok) return aviso(r.sinConexion ? '📶 Poca señal: no se cargó. Probá de nuevo cuando vuelva.' : r.error, 'bad');
  if (TB.abierta === ref) traerTarjeta(ref);
  const nombreProv = (((await datosProductos()) || {}).proveedores || []).filter(function (p) { return p.id === prov; }).map(function (p) { return p.nombre; })[0] || 'el proveedor';
  aviso('📥 Cargado. La IA lo está leyendo (hasta un minuto): podés seguir usando la app.');
  const l = await apiLenta('leerPresupuesto', datos.id);
  if (TB.abierta === ref) traerTarjeta(ref);
  cargarTablero();
  if (l.ok && l.presupuesto && l.presupuesto.estado) {
    aviso(l.presupuesto.estado === 'Revisar' ? 'El presupuesto de ' + nombreProv + ' quedó en la tarjeta para revisar: hay cosas que no dan.'
                                              : 'El presupuesto de ' + nombreProv + ' está en la tarjeta: las cuentas dan.');
  } else if (l.ok && l.leyendo) aviso('Se está leyendo: en un rato aparece en la tarjeta.');
  else if (l.lento) aviso('El servidor está tardando: se termina de leer solo y aparece en la tarjeta.', '');
  else aviso(l.sinConexion ? '📶 Poca señal: se termina de leer solo y aparece en la tarjeta.' : l.error, l.sinConexion ? '' : 'bad');
}

/** ✍️ Presupuesto a mano (Fase 6, 30/10): sin archivo ni IA. Se elige el proveedor y la moneda, y los renglones se escriben en el
 *  editor de siempre (✏️ Corregir: "＋ Agregar un renglón"). Sirve, por ejemplo, para un pedido masivo sin presupuesto en PDF. */
async function presupuestoAManoUI() {
  const ref = TB.abierta;
  if (!ref) return;
  if (!APP.enLinea) return aviso('📶 Poca señal: hace falta señal.', 'bad');
  const prov = await elegirProveedorPresupuesto(ref, true);
  if (!prov) return;
  const moneda = await dialogo({ titulo: '✍️ Presupuesto a mano', texto: '¿En qué moneda son los precios? (sin IVA)',
    botones: [{ texto: 'Volver', valor: null }, { texto: 'Dólares', clase: 'btn2', valor: 'USD' }, { texto: 'Pesos', clase: 'btn', valor: 'ARS' }] });
  if (!moneda) return;
  const datos = { id: 'B' + nuevoId(), ref: ref, proveedor: prov, moneda: moneda };
  aviso('Un momento…');
  let r = await api('presupuestoAMano', datos);
  if (r.ok && r.pregunta) {
    const modo = await preguntarParteOReemplazo(r);
    if (!modo) return;
    datos.modo = modo;
    r = await api('presupuestoAMano', datos);
  }
  if (!r.ok) return aviso(r.sinConexion ? '📶 Poca señal: no se creó. Probá de nuevo cuando vuelva.' : r.error, 'bad');
  await traerTarjeta(ref);
  const b = presupuestoAbierto(datos.id);
  if (!b) return aviso('Listo: el presupuesto está en la tarjeta. Tocá ✏️ Corregir para escribir sus renglones.');
  aviso('Escribí los renglones del presupuesto (＋ Agregar un renglón).');
  setTimeout(function () { if ($('pr-ed-mas')) $('pr-ed-mas').click(); }, 200);      // arranca con un renglón vacío
  corregirPresupuestoUI(b);
}

/** Las tarjetas en las que está cargado un mensaje ("W0001, W0002"). */
function refsDe(v) { return String(v || '').split(',').map(function (x) { return x.trim(); }).filter(String); }

/** En la burbuja: "📥 Cargado en C-0007" (abre la tarjeta). */
function htmlCargado(m) {
  return refsDe(m.ref).map(function (ref) {
    const t = ((CH.datos && CH.datos.tarjetas) || []).filter(function (x) { return x.ref === ref; })[0];
    return '<button type="button" class="ch-cargado" data-abrir-tarjeta="' + esc(ref) + '">📥 Cargado en ' + esc((t && (t.codigo || t.titulo)) || ref) + '</button>';
  }).join(' ');
}

/* ---------- En la tarjeta abierta ---------- */

function plata(n, moneda) {
  if (n === null || n === undefined || n === '') return '';
  const s = Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
  return (/USD|U\$S|DOL/i.test(moneda || '') ? 'US$ ' : '$ ') + s;
}
function cantTexto(n) { return n === null || n === undefined ? '' : Number(n).toLocaleString('es-AR', { maximumFractionDigits: 3 }); }
function capital(t) { t = String(t || '').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); }

const PR_ICONO = { 'Leyendo': '⏳', 'No se pudo leer': '⚠️', 'Revisar': '⚠️', 'Para confirmar': '🔎', 'Confirmado': '✅' };
/** Paso 5 (Feli, 2026-10-06): "Confirmar" pasó a ser "Revisado". Por dentro los estados siguen igual. */
const PR_NOMBRE = { 'Revisar': 'Para revisar', 'Para confirmar': 'Sin revisar', 'Confirmado': 'Revisado' };
function nombreEstado(e) { return PR_NOMBRE[e] || e; }
function htmlEstado(e) {
  return '<span class="pr-estado e-' + esc(e.replace(/\s+/g, '-').toLowerCase()) + '">' + (PR_ICONO[e] || '') + ' ' + esc(nombreEstado(e)) + '</span>';
}

/** "5/10 14:32" */
function fechaHoraCorta(iso) {
  const d = new Date(iso);
  return isNaN(d) ? '' : d.getDate() + '/' + (d.getMonth() + 1) + ' ' + d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0');
}

/** Un renglón en pocas palabras: unidades · producto · precio · importe. */
function textoRenglon(r, moneda) {
  if (!r) return '';
  return [[cantTexto(r.cant), r.unidad].filter(String).join(' '), capital(r.texto),
          r.precio !== null && r.precio !== undefined ? plata(r.precio, r.moneda || moneda) : '',
          r.importe !== null && r.importe !== undefined ? plata(r.importe, r.moneda || moneda) : ''].filter(String).join(' · ');
}

/** Lo que se le cambió a mano a un renglón, con cómo estaba antes (Feli, 2026-10-05). */
function htmlAntes(r, moneda) {
  return (r.antes || []).map(function (a) {
    const cuando = ' por ' + esc(a.quien) + ' el ' + esc(fechaHoraCorta(a.cuando));
    let t;
    if (a.que === 'agregado') t = 'Agregado a mano' + cuando;
    else if (a.que === 'quitado') t = 'Quitado a mano' + cuando;
    else if (a.que === 'repartido') t = 'Repartido' + cuando + (a.antes ? '. Antes: ' + esc(a.antes) + ' para este pedido' : '');
    else if (a.que === 'ajustado') t = (a.cant ? 'Cambiaste la cantidad a ' + esc(a.cant) : 'Volviste a la cantidad del presupuesto') + cuando + (a.antes ? ' (antes: ' + esc(a.antes) + ')' : '');
    else t = 'Corregido' + cuando + '. Antes: ' + esc(textoRenglon(a.antes, moneda) || '(vacío)') + (a.antes && a.antes.producto ? ' · iba a «' + esc(a.antes.producto) + '»' : '');
    return '<div class="pr-antes">' + t + '</div>';
  }).join('');
}

/** Un renglón cotizado, como lo pidió Feli: unidades, el producto tal cual, precio unitario y total; abajo, en gris, los avisos. */
function htmlRenglonPresup(r, moneda, idPresup, editable) {
  const corregido = (r.antes || []).some(function (a) { return a.que !== 'repartido'; });
  return '<div class="pr-ren' + (r.problema ? ' pr-mal' : '') + (r.noCuenta ? ' pr-no-cuenta' : '') + '">' + (r.problema ? '⚠️ ' : '') +
    (r.opcion ? '<span class="pr-op">' + (r.noCuenta ? 'Otra opción, no cuenta' : '✓ Cuenta esta') + '</span> ' : '') +            // Feli (23/12)
    '<span>' + esc([cantTexto(r.cant), r.unidad].filter(String).join(' ')) + '</span> · ' + esc(capital(r.texto)) +
    (r.precio !== null ? ' · ' + esc(plata(r.precio, r.moneda || moneda)) : '') + (r.importe !== null ? ' · <b>' + esc(plata(r.importe, r.moneda || moneda)) + '</b>' : '') +
    (r.contenido && r.contenido !== 1 ? ' <small>(1 ' + esc(r.unidad || 'unidad') + ' = ' + esc(cantTexto(r.contenido)) + ')</small>' : '') +
    (r.cantAca !== r.cant && (r.linea || r.ajustada !== null) ? '<div class="pr-nota pr-este-r">Para este pedido: ' + esc(cantTexto(r.cantAca)) + ' ' + esc(r.unidad || '') +
      (r.importeAca !== null ? ' · ' + esc(plata(r.importeAca, r.moneda || moneda)) : '') +
      (r.ajustada !== null && r.ajustada !== undefined ? ' (cambiaste la cantidad)' : ' (repartido)') +
      (editable && r.repartido !== null && r.ajustada === null ? ' <button type="button" class="btn-chico" data-pr-repartir="' + r.n + '" data-id="' + esc(idPresup) + '">Cambiar el reparto</button>' : '') + '</div>' : '') +
    (r.problema ? '<div class="pr-problema">' + esc(r.problema) +
      (editable && r.revisable ? ' <button type="button" class="btn-chico" data-pr-bien="' + esc(r.id) + '" data-id="' + esc(idPresup) + '">✓ Está bien</button>' : '') +
      (editable && r.repartir ? ' <button type="button" class="btn-chico" data-pr-repartir="' + r.n + '" data-id="' + esc(idPresup) + '">Repartir</button>' : '') + '</div>' : '') +
    // Paso 8 (Feli, 2026-10-09): lo dudoso no se une solo; la IA pregunta. Y lo unido se puede deshacer con un toque
    (r.sugerencia ? '<div class="pr-ia"><span>🤖 ¿Es «' + esc(r.sugerencia.nombre) + '»? <small>(' + esc(r.sugerencia.motivo) + ')</small></span>' +
      (editable ? ' <button type="button" class="btn-chico" data-pr-unir="si" data-ren="' + esc(r.id) + '" data-id="' + esc(idPresup) + '">Sí</button>' +
                  ' <button type="button" class="btn-chico" data-pr-unir="no" data-ren="' + esc(r.id) + '" data-id="' + esc(idPresup) + '">No</button>' : '') + '</div>' : '') +
    (editable && r.linea ? '<div class="pr-nota"><button type="button" class="linkbtn pr-desunir" data-pr-unir="fuera" data-ren="' + esc(r.id) + '" data-id="' + esc(idPresup) + '">No es este producto</button></div>' : '') +
    (r.nota ? '<div class="pr-nota pr-nota-mano">📝 ' + esc(r.nota) + (r.notaDe ? ' <small>(' + esc(r.notaDe) + ')</small>' : '') + '</div>' : '') +   // del cuadro (Feli, 21/10)
    htmlAntes(r, moneda) +
    (r.corrigio && !corregido ? '<div class="pr-nota">Revisado por ' + esc(r.corrigio) + '</div>' : '') + '</div>';
}

/** Paso 8: contestar "¿Es …?" (si / no) o sacar un renglón de su producto (fuera). */
async function unirRenglonUI(idPresup, idRenglon, que) {
  const res = await api('unirRenglon', idRenglon, que === 'si' ? { si: true } : { linea: '' });
  if (!res.ok) return aviso(res.sinConexion ? '📶 Hace falta señal para esto. Probá cuando vuelva.' : res.error, 'bad');
  ponerPresupuesto(res.presupuesto);
  aviso(que === 'si' ? 'Listo: quedó unido a ese producto.' : 'Listo: quedó como No pedido.');
}

const PR_CAMPOS = { 'Subtotal': 'Subtotal', 'Descuento': 'Descuento', 'IVA': 'IVA', 'Cargos': 'Flete y otros cargos', 'Total': 'Total', 'Con IVA': '¿Con IVA?',
                    'Flete': 'Flete', 'Validez': 'Validez', 'Forma de pago': 'Forma de pago', 'Plazo de entrega': 'Plazo de entrega', 'Entrega': 'Entrega',
                    'Observaciones': 'Observaciones' };
const PR_NUMEROS = ['Subtotal', 'Descuento', 'IVA', 'Cargos', 'Total'];

/** Los totales y condiciones cambiados a mano, con cómo estaban. */
function htmlAntesEncabezado(b) {
  const l = [];
  Object.keys(b.antes || {}).forEach(function (k) {
    (b.antes[k] || []).forEach(function (a) {
      const v = a.antes === '' || a.antes === null || a.antes === undefined ? '(vacío)' : PR_NUMEROS.indexOf(k) !== -1 ? plata(a.antes, b.moneda) : String(a.antes);
      l.push('<div class="pr-antes">' + esc(PR_CAMPOS[k] || k) + ': corregido por ' + esc(a.quien) + ' el ' + esc(fechaHoraCorta(a.cuando)) + '. Antes: ' + esc(v) + '</div>');
    });
  });
  return l.length ? '<div class="pr-antes-enc">' + l.join('') + '</div>' : '';
}

const PR_ORDINAL = ['', 'Primera', 'Segunda', 'Tercera', 'Cuarta', 'Quinta'];
function nombreParte(n) { return (PR_ORDINAL[n] || 'Parte ' + n) + (PR_ORDINAL[n] ? ' parte' : ''); }

/** "$ 1.234,56 (sin IVA)": el total del título (Feli, 2026-10-06). */
function htmlResumenTotal(t, moneda) {
  if (!t) return '';
  return esc(plata(t.monto, moneda)) + ' <small>(' + esc(t.que) + (t.calculado ? ', calculado' : '') + ')</small>';
}

/** "3 un · Martillo galponero": el encabezado de un renglón no pedido (Feli, 2026-10-07). */
function textoRenglonCorto(r) {
  const t = String(r.texto || '').toLowerCase();
  return [r.cant === null || r.cant === undefined ? '' : String(r.cant).replace('.', ','), t.charAt(0).toUpperCase() + t.slice(1)].filter(String).join(' · ');
}

/** Lo de un presupuesto (o de una de sus partes) adentro del desplegable. */
function htmlCuerpoPresupuesto(b) {
  const porN = {};
  b.renglones.forEach(function (r) { porN[r.n] = r; });
  const est = b.estado;
  let h = '';
  if (est === 'Leyendo') h += '<p class="nota">La IA lo está leyendo. Tarda hasta un minuto; si se cortó, lo termina el reloj solo.</p>';
  if ((b.tambienEn || []).length) h += '<p class="pr-nota">Este presupuesto está cargado también en ' + b.tambienEn.map(function (x) { return esc(x.codigo); }).join(' y ') +
    ' (es el mismo: lo que corrijas acá se corrige allá).</p>';
  if (b.reemplazo) h += '<p class="pr-nota">Reemplazó al presupuesto del ' + esc(fechaCorta(b.reemplazo.fecha)) + '.</p>';
  if (b.sinProductos && est !== 'Leyendo') h += '<p class="pr-nota">Esta tarjeta no tiene productos: el presupuesto queda como vino.</p>';
  const editable = est === 'Revisar' || est === 'Para confirmar';
  if (b.problemas.length && est !== 'Confirmado') {
    h += '<div class="pr-problemas"><b>Para revisar:</b><ul>' + b.problemas.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul>' +
      (b.renglones.some(function (r) { return r.problema; }) ? '<div class="pr-nota">Los renglones a revisar están marcados con ⚠️ más abajo.</div>' : '') + '</div>';
  }
  if (b.renglones.length || b.productos.length) {
    h += '<div class="pr-prods">' + b.productos.map(function (p) {
      return '<div class="pr-prod"><div class="pr-pedido">' + esc(p.cantidad) + ' · ' + esc(p.nombre) +
        (p.noPedido ? ' <span class="pr-np">No pedido</span>' : '') +
        (p.comprado ? ' <span class="pr-comprado' + (p.comprado.aEste ? ' aca' : '') + '">🛒 Comprado en ' + esc(p.comprado.proveedor) + '</span>' : '') + '</div>' +
        p.renglones.map(function (n) { return porN[n] ? htmlRenglonPresup(porN[n], b.moneda, b.id, editable) : ''; }).join('') +
        (p.avisos.length ? '<div class="pr-aviso">' + p.avisos.map(esc).join(' · ') + '</div>' : '') + '</div>';
    }).join('') + '</div>';
    // Lo no pedido, como un producto más (Feli, 2026-10-07): se compra desde el cuadro
    if (b.noPedido.length && b.sinProductos) h += '<div class="pr-prod"><div class="pr-pedido">Renglones del presupuesto</div>' +
      b.noPedido.map(function (n) { return porN[n] ? htmlRenglonPresup(porN[n], b.moneda, b.id, editable) : ''; }).join('') + '</div>';
    else h += b.noPedido.map(function (n) {
      const r = porN[n];
      return r ? '<div class="pr-prod"><div class="pr-pedido">' + esc(textoRenglonCorto(r)) + ' <span class="pr-np">No pedido</span></div>' +
        htmlRenglonPresup(r, b.moneda, b.id, editable) + '</div>' : '';
    }).join('');
    if (b.delOtro) h += '<div class="pr-nota">Además trae ' + b.delOtro + ' renglón' + (b.delOtro === 1 ? '' : 'es') + ' de ' +
      (b.tambienEn || []).map(function (x) { return esc(x.codigo); }).join(' y ') + ' (se ven en esa tarjeta)' +
      (b.noPedidoEn ? '. Lo que cotizó sin que se lo pidiéramos está en ' + esc(b.noPedidoEn) : '') + '.</div>';
  }
  if ((b.quitados || []).length) {
    h += '<div class="pr-prod"><div class="pr-pedido">Quitados a mano</div>' + b.quitados.map(function (r) {
      return '<div class="pr-ren pr-tachado"><s>' + esc(textoRenglon(r, b.moneda)) + '</s>' + htmlAntes(r, b.moneda) + '</div>';
    }).join('') + '</div>';
  }
  const iva = b.conIva === 'si' ? '(precios con IVA)' : b.conIva === 'no' ? '(precios sin IVA)' : '(sin dato de IVA)';
  const tot = [['Subtotal', b.subtotal], ['Descuento', b.descuento], ['IVA', b.iva], ['Otros impuestos', b.otros || null], ['Flete y otros cargos', b.cargos || null], ['Total', b.total]]
    .filter(function (x) { return x[1] !== null && x[1] !== undefined; });
  if (b.totalUnico && est !== 'Leyendo') {
    // Feli (4/11): el total es uno solo: la suma de los renglones como quedaron (corregidos, la opción elegida, para este pedido)
    // Feli (23/12): si el presupuesto dice el IVA, el subtotal, el IVA y el total de lo que cuenta (con dos opciones, la elegida)
    const c = b.cuenta, f = function (t, v) { return v === null || v === undefined ? '' : '<div><span>' + t + '</span><span>' + esc(plata(v, b.moneda)) + '</span></div>'; };
    h += c ? '<div class="pr-totales">' + f('Subtotal', c.subtotal) + f('Descuento', c.descuento) + f('IVA ' + String(c.pct).replace('.', ',') + ' %', c.iva) + f('Otros impuestos', c.otros) +
        '<div><span>Total</span><b>' + esc(plata(c.total, b.moneda)) + '</b></div>' + (c.adentro ? '<div class="pr-nota">Los precios de los productos ya traen el IVA adentro.</div>' : '') +
        (b.sinContar && b.total !== null ? '<div class="pr-nota">Es lo de la opción elegida. El presupuesto entero, con todas las opciones, dice: Total ' + esc(plata(b.total, b.moneda)) + '.</div>' : '') + '</div>'
      : '<div class="pr-totales"><div><span>Total</span><b>' + esc(plata(b.resumen.monto, b.moneda)) + '</b></div><div class="pr-nota">(' + esc(b.resumen.que) + ')</div></div>';
  } else if (tot.length) {
    h += '<div class="pr-totales">' + tot.map(function (x) { return '<div><span>' + x[0] + '</span><b>' + esc(plata(x[1], b.moneda)) + '</b></div>'; }).join('') +
      '<div class="pr-nota">' + iva + '</div></div>';
  } else if (b.suma !== null && b.suma !== undefined && est !== 'Leyendo') {
    // Sin totales en el presupuesto: los suma la app (Feli, 2026-10-06)
    h += '<div class="pr-totales"><div><span>Suma de los renglones</span><b>' + esc(plata(b.suma, b.moneda)) + '</b></div>' +
      '<div class="pr-nota">El presupuesto no trae totales: la suma la hizo la app (los precios de los productos son sin IVA).</div></div>';
  }
  // Lo que vale para este pedido, si cambiaste cantidades o se repartió con otro pedido (Feli, 2026-10-06)
  const a = b.totalUnico ? null : b.paraEste;
  if (a) {
    const fila = function (t, v) { return v === null || v === undefined ? '' : '<div><span>' + t + '</span><span>' + esc(plata(v, b.moneda)) + '</span></div>'; };
    const motivos = [];
    if (b.renglones.some(function (r) { return r.ajustada !== null && r.ajustada !== undefined; })) motivos.push('con las cantidades que cambiaste');
    if ((b.tambienEn || []).length) motivos.push('sin lo de ' + b.tambienEn.map(function (x) { return x.codigo; }).join(' y '));
    h += '<div class="pr-totales pr-este"><div class="pr-este-t">Para este pedido' + (motivos.length ? ' (' + esc(motivos.join(', ')) + ')' : '') + '</div>' +
      fila('Subtotal', a.subtotal) + fila('Descuento', a.descuento) + fila('IVA', a.iva) + fila('Otros impuestos', a.otros) + fila('Flete y otros cargos', a.cargos) +
      '<div><span>Total</span><b>' + esc(plata(a.total, b.moneda)) + '</b></div>' +
      (a.ivaProporcional ? '<div class="pr-nota">El IVA, en la misma proporción que en el presupuesto. Lo calculó la app.</div>' : '') + '</div>';
  }
  const cond = [['Validez', b.validez], ['Forma de pago', b.formaPago], ['Plazo de entrega', b.plazo], ['Entrega', b.entrega], ['Flete', b.flete], ['Observaciones', b.observaciones]]
    .filter(function (x) { return x[1]; });
  if (cond.length) h += '<div class="pr-cond">' + cond.map(function (x) { return '<div><span>' + x[0] + ':</span> ' + esc(x[1]) + '</div>'; }).join('') + '</div>';
  h += htmlAntesEncabezado(b);
  // Los mensajes del pedido ("vista por pedido"): lo que se cargó, con el original
  h += '<div class="pr-msjs"><div class="pr-nota">Cargado por ' + esc(b.cargo) + ' el ' + esc(fechaCorta(b.fecha)) + ', desde estos mensajes:</div>' +
    b.mensajes.map(function (m) {
      return '<div class="pr-msj"><span>' + esc(m.texto || 'Mensaje') + '</span>' +
        (m.archivo ? '<button type="button" class="btn-chico" data-ver-archivo="' + esc(m.archivo) + '">Ver el original</button>' : '') + '</div>';
    }).join('') + (chatEsMio(b.chat) ? '<button type="button" class="btn-chico" data-pr-chat="' + esc(b.chat) + '">💬 Ir al chat</button>' : '') + '</div>';
  if (b.confirmo) h += '<div class="pr-nota">Revisado por ' + esc(b.confirmo) + ' el ' + esc(fechaCorta(b.fechaConfirmacion)) + '.</div>';
  // Lo que se puede hacer, según el estado
  const bs = [];
  if (est === 'Revisar' || est === 'Para confirmar') bs.push(['corregir', '✏️ Corregir'], ['confirmar', '✅ Revisado']);
  if (est === 'No se pudo leer') bs.push(['corregir', '✏️ Cargarlo a mano']);
  if (est === 'Confirmado') bs.push(['reabrir', '↩️ Volver a revisar']);
  if (est !== 'Confirmado') bs.push(['leer', est === 'Leyendo' ? 'Leer ahora' : '🔄 Volver a leer'], ['quitar', 'Quitar']);
  // Feli (18/11): muchos dicen pesos y son dólares
  if (est !== 'Leyendo' && est !== 'Quitado') bs.push(['moneda', /USD|U\$S|DOL/i.test(b.moneda || '') ? '💱 Es en pesos' : '💱 Es en dólares']);
  h += '<div class="pr-acciones">' + bs.map(function (x) {
    return '<button type="button" class="btn-chico' + (x[0] === 'confirmar' ? ' si' : '') + '" data-pr="' + x[0] + '" data-id="' + esc(b.id) + '">' + x[1] + '</button>';
  }).join('') + '</div>';
  return h;
}

/** El estado de un presupuesto en partes: el de la parte más atrasada. */
function estadoDePartes(partes) {
  const orden = ['Leyendo', 'No se pudo leer', 'Revisar', 'Para confirmar', 'Confirmado'];
  return partes.map(function (b) { return b.estado; }).sort(function (a, c) { return orden.indexOf(a) - orden.indexOf(c); })[0];
}

/**
 * Un presupuesto en la tarjeta: un solo desplegable por proveedor, con sus partes adentro, una después de la otra
 * (Feli, 2026-10-06). En el título, el total sin IVA si se sabe (y la marca), y lo que vale para este pedido si cambia.
 */
/** Feli (4/11): "Opción ganadora" del cuadro comparativo (o en cuántos productos). */
function htmlGanador(partes) {
  const n = partes.reduce(function (x, b) { return x + (b.ganador ? b.ganador.n : 0); }, 0);
  const de = partes.reduce(function (x, b) { return x + (b.ganador ? b.ganador.de : 0); }, 0);
  if (!n) return '';
  return ' <span class="pr-ganador">🏆 ' + (n === de ? 'Opción ganadora' : 'Ganadora en ' + n + ' de ' + de) + '</span>';
}

function htmlPresupuesto(partes) {
  const b = partes[0], est = partes.length > 1 ? estadoDePartes(partes) : b.estado;
  // El total del título: el de cada parte (o lo que vale para este pedido), sumado si tienen la misma marca
  const montos = partes.map(function (x) { return x.paraEste && !x.totalUnico ? { monto: x.paraEste.sinIva, que: x.paraEste.que || 'sin IVA', calculado: true } : x.resumen; });
  let total = '', paraEste = '';
  if (partes.length === 1) {
    total = htmlResumenTotal(b.resumen, b.moneda);
    if (b.paraEste && !b.totalUnico) paraEste = 'para este pedido: ' + esc(plata(b.paraEste.sinIva, b.moneda)) + ' (' + esc(b.paraEste.que || 'sin IVA') + ')';
  } else if (montos.every(function (m) { return m; }) && montos.every(function (m) { return m.que === montos[0].que; })) {
    total = htmlResumenTotal({ monto: Math.round(montos.reduce(function (s, m) { return s + m.monto; }, 0) * 100) / 100, que: montos[0].que,
                               calculado: montos.some(function (m) { return m.calculado; }) }, b.moneda);
    paraEste = 'las ' + partes.length + ' partes juntas';
  }
  const cabeza = '<summary><b>' + esc(b.nombre) + '</b>' + (partes.length > 1 ? ' <span class="pr-parte">' + partes.length + ' partes</span>' : '') +
    ' ' + htmlEstado(est) + htmlGanador(partes) +
    (total ? ' <span class="pr-total">' + total + (paraEste ? '<small class="pr-total-este">' + paraEste + '</small>' : '') + '</span>' : '') + '</summary>';
  const h = partes.map(function (x, i) {
    if (partes.length === 1) return htmlCuerpoPresupuesto(x);
    return '<div class="pr-parte-b"><div class="pr-parte-t">' + esc(nombreParte(i + 1)) + ' · ' + esc(fechaCorta(x.fecha)) +
      ' ' + htmlEstado(x.estado) +
      (x.resumen ? ' <span class="pr-total">' + htmlResumenTotal(x.resumen, x.moneda) + '</span>' : '') + '</div>' + htmlCuerpoPresupuesto(x) + '</div>';
  }).join('');
  return '<details class="pr-uno" data-pr-uno="' + esc(b.id) + '"' + (PR.abiertos[b.id] ? ' open' : '') + '>' + cabeza + '<div class="pr-cuerpo">' + h + '</div></details>';
}

/** Los presupuestos de la tarjeta, juntando las partes de cada uno (vienen ordenados: el primero y después sus partes). */
function presupuestosEnPartes(l) {
  const grupos = [], de = {};
  l.forEach(function (b) {
    const k = (b.parte && b.parte.principal) || b.id;
    if (!de[k]) { de[k] = []; grupos.push(de[k]); }
    de[k].push(b);
  });
  return grupos;
}

function pintarPresupuestos() {
  const b = $('tj-presup-b');
  if (!b) return;
  const d = TB.detalle, l = (d && d.presupuestos) || [];
  // Feli (31/10): van dentro del bloque Cotizaciones, y el cuadro comparativo abajo de todos
  b.hidden = !APP.yo.admin || TB.tipo === 'tarea' || !d || !d.pedido || !l.length;
  if (b.hidden) return;
  const leidos = l.filter(function (x) { return ['Revisar', 'Para confirmar', 'Confirmado'].indexOf(x.estado) !== -1; });
  // Paso 5 (Feli, 2026-10-06): un solo botón para comparar y comprar
  $('tj-presup').innerHTML = presupuestosEnPartes(l).map(htmlPresupuesto).join('') +
    (leidos.length ? '<div class="pr-abajo"><button type="button" class="btn-chico si pr-cuadro-b" id="pr-cuadro">📊 Cuadro comparativo</button></div>' : '');
  if ($('pr-cuadro')) $('pr-cuadro').addEventListener('click', function () { abrirCuadro(TB.abierta); });
  $('tj-presup').querySelectorAll('[data-pr-repartir]').forEach(function (x) { x.addEventListener('click', function () { repartirUI(x.dataset.id, Number(x.dataset.prRepartir)); }); });
  $('tj-presup').querySelectorAll('[data-pr-uno]').forEach(function (x) {
    x.addEventListener('toggle', function () { if (x.open) PR.abiertos[x.dataset.prUno] = true; else delete PR.abiertos[x.dataset.prUno]; });
  });
  $('tj-presup').querySelectorAll('[data-pr-chat]').forEach(function (x) { x.addEventListener('click', function () { irAlChat(x.dataset.prChat); }); });
  $('tj-presup').querySelectorAll('[data-ver-archivo]').forEach(function (x) { x.addEventListener('click', function () { verArchivo(x.dataset.verArchivo); }); });
  $('tj-presup').querySelectorAll('[data-pr]').forEach(function (x) { x.addEventListener('click', function () { accionPresupuesto(x.dataset.pr, x.dataset.id); }); });
  $('tj-presup').querySelectorAll('[data-pr-bien]').forEach(function (x) { x.addEventListener('click', function () { renglonEstaBien(x.dataset.id, x.dataset.prBien); }); });
  $('tj-presup').querySelectorAll('[data-pr-unir]').forEach(function (x) { x.addEventListener('click', function () { unirRenglonUI(x.dataset.id, x.dataset.ren, x.dataset.prUnir); }); });
}

function presupuestoAbierto(id) { return ((TB.detalle && TB.detalle.presupuestos) || []).filter(function (b) { return b.id === id; })[0]; }

/** Cambia el presupuesto en la tarjeta abierta (lo que devolvió el servidor) y la vuelve a dibujar. */
function ponerPresupuesto(nuevo) {
  const d = TB.detalle;
  if (!d || !nuevo) return;
  d.presupuestos = (d.presupuestos || []).map(function (b) { return b.id === nuevo.id ? nuevo : b; });
  guardarDetalle(TB.abierta, d);
  pintarPresupuestos();
}

async function accionPresupuesto(que, id) {
  const b = presupuestoAbierto(id);
  if (!b) return;
  let r;
  if (que === 'corregir') return corregirPresupuestoUI(b);
  if (que === 'confirmar') {
    let aunAsi = false;
    if (b.estado === 'Revisar') {
      const si = await dialogo({ titulo: 'Las cuentas no dan', texto: 'Este presupuesto tiene cosas para revisar. ¿Lo marcás como revisado igual?',
                                 botones: [{ texto: 'Volver', valor: false }, { texto: 'Revisado igual', clase: 'btn', valor: true }] });
      if (!si) return;
      aunAsi = true;
    }
    r = await api('confirmarPresupuesto', id, aunAsi);
  } else if (que === 'moneda') {
    const usd = !/USD|U\$S|DOL/i.test(b.moneda || '');
    const si = await dialogo({ titulo: usd ? '¿Es en dólares?' : '¿Es en pesos?', texto: 'Cambia solo la moneda: los números quedan como están (' +
                               (usd ? '200 pasa a ser US$ 200' : 'US$ 200 pasa a ser $ 200') + ').',
                               botones: [{ texto: 'Volver', valor: false }, { texto: usd ? 'Sí, es en dólares' : 'Sí, es en pesos', clase: 'btn', valor: true }] });
    if (!si) return;
    r = await api('cambiarMonedaPresupuesto', id, usd ? 'USD' : 'ARS');
  } else if (que === 'reabrir') {
    r = await api('reabrirPresupuesto', id);
  } else if (que === 'leer') {
    if (b.renglones.length) {
      const si = await dialogo({ titulo: 'Volver a leer', texto: 'La IA lo lee de nuevo y se pierde lo que se corrigió a mano. ¿Seguimos?',
                                 botones: [{ texto: 'Volver', valor: false }, { texto: '🔄 Volver a leer', clase: 'btn', valor: true }] });
      if (!si) return;
    }
    aviso('La IA lo está leyendo (hasta un minuto)…');
    b.estado = 'Leyendo';
    pintarPresupuestos();
    r = await apiLenta('leerPresupuesto', id);
    if (r.ok && r.leyendo) { aviso('Ya se está leyendo: en un rato aparece.'); return; }
    if (!r.ok) { traerTarjeta(TB.abierta); }
  } else if (que === 'quitar') {
    const si = await dialogo({ titulo: 'Quitar el presupuesto', texto: 'Sale de la tarjeta y sus mensajes dejan de estar cargados. No se borra nada: se puede volver a cargar desde el chat.',
                               botones: [{ texto: 'Volver', valor: false }, { texto: 'Quitar', clase: 'btn', valor: true }] });
    if (!si) return;
    r = await api('quitarPresupuesto', id);
    if (r.ok) {
      TB.detalle.presupuestos = (TB.detalle.presupuestos || []).filter(function (x) { return x.id !== id; });
      guardarDetalle(TB.abierta, TB.detalle);
      pintarPresupuestos();
      return aviso('Listo: se quitó.');
    }
  }
  if (!r) return;
  if (!r.ok) return aviso(r.sinConexion ? '📶 Hace falta señal para esto. Probá cuando vuelva.' : r.error, 'bad');
  ponerPresupuesto(r.presupuesto);
}

/** "✓ Está bien": el código acomodó las columnas y la persona miró el original. Queda quién lo revisó. */
async function renglonEstaBien(idPresup, idRenglon) {
  const b = presupuestoAbierto(idPresup);
  const r = b && b.renglones.filter(function (x) { return x.id === idRenglon; })[0];
  if (!r) return;
  const res = await api('corregirPresupuesto', idPresup, { renglones: [{ id: r.id, linea: r.linea, texto: r.texto, cant: r.ajustada !== null ? r.ajustada : r.cant, unidad: r.unidad,
                                                                        precio: r.precio, importe: r.importe, contenido: r.contenido }] });
  if (!res.ok) return aviso(res.sinConexion ? '📶 Hace falta señal para esto. Probá cuando vuelva.' : res.error, 'bad');
  ponerPresupuesto(res.presupuesto);
  aviso(res.presupuesto.estado === 'Revisar' ? 'Listo. Todavía queda algo para revisar.' : 'Listo: ya no tiene nada para revisar.');
}

/** Repartir un renglón que vino sumando lo de dos pedidos: cuánto va a cada uno (en la unidad del proveedor). */
async function repartirUI(idPresup, n) {
  const b = presupuestoAbierto(idPresup);
  const r = b && b.renglones.filter(function (x) { return x.n === n; })[0];
  if (!r) return;
  const otras = (b.tambienEn || []).filter(function (x) { return r.otras.indexOf(x.codigo) !== -1; });
  const prod = (b.deLaTarjeta || []).filter(function (p) { return p.linea === r.linea; })[0];
  const pedido = prod ? parseFloat(String(prod.cantidad).replace(/\./g, '').replace(',', '.')) : NaN;
  const sugerido = r.repartido !== null ? r.repartido : !isNaN(pedido) ? Math.round(pedido / (r.contenido || 1) * 1000) / 1000 : '';
  const resto = sugerido !== '' && r.cant !== null && otras.length === 1 ? Math.round((r.cant - sugerido) * 1000) / 1000 : '';
  const cuerpo = document.createElement('div');
  cuerpo.className = 'cuerpo pr-editar';
  cuerpo.innerHTML = '<p class="nota">El renglón «' + esc(capital(r.texto)) + '» trae ' + esc(cantTexto(r.cant)) + ' ' + esc(r.unidad || '') +
    '. ¿Cuántas van a cada pedido? (en la unidad del proveedor)</p>' +
    '<label>' + esc(b.codigo) + (prod ? ' <small>(pediste ' + esc(prod.cantidad) + ')</small>' : '') +
    '<input data-rep="' + esc(b.ref) + '" inputmode="decimal" value="' + esc(numEnInput(sugerido === '' ? null : sugerido)) + '"></label>' +
    otras.map(function (x) {
      return '<label>' + esc(x.codigo) + '<input data-rep="' + esc(x.ref) + '" inputmode="decimal" value="' + esc(otras.length === 1 ? numEnInput(resto === '' ? null : resto) : '') + '"></label>';
    }).join('');
  const partes = await dialogo({ titulo: 'Repartir entre los pedidos', cuerpo: cuerpo,
    botones: [{ texto: 'Volver', valor: null }, { texto: 'Repartir', clase: 'btn', valor: function () {
      const o = {};
      cuerpo.querySelectorAll('[data-rep]').forEach(function (x) { o[x.dataset.rep] = x.value.trim(); });
      return o;
    } }] });
  if (!partes) return;
  const res = await api('repartirRenglon', idPresup, n, partes);
  if (!res.ok) return aviso(res.sinConexion ? '📶 Hace falta señal para esto. Probá cuando vuelva.' : res.error, 'bad');
  ponerPresupuesto(res.presupuesto);
  aviso('Listo: repartido. En la otra tarjeta también quedó.');
}

/* ---------- Corregir a mano ---------- */

function numEnInput(n) { return n === null || n === undefined ? '' : String(n).replace('.', ','); }

/** La cantidad que se ve al corregir: la que cambió una persona, o la del presupuesto. */
function cantVista(r) { return r && r.ajustada !== null && r.ajustada !== undefined ? r.ajustada : r && r.cant; }

/** Un número escrito a mano ("1.234,56", "371587,6", "1234.5"), o null. */
function numDeInput(t) {
  let s = String(t === null || t === undefined ? '' : t).replace(/[^\d,.-]/g, '');
  if (!s) return null;
  if (s.indexOf(',') !== -1) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return isNaN(n) ? null : n;
}

/** Un número calculado, para un campo (con coma, sin puntos de miles). */
function numParaInput(n, dec) {
  if (n === null || n === undefined || isNaN(n)) return '';
  const f = Math.pow(10, dec || 2);
  return String(Math.round(n * f) / f).replace('.', ',');
}

/**
 * La ventana para corregir (Feli, 4/11): cada renglón (a qué producto va, cómo lo escribió, cantidad, precio unitario y precio
 * total, enlazados: al cambiar uno se calcula el otro con la cantidad), agregar renglones, totales y condiciones. El subtotal sigue
 * a la suma de los renglones (si ya la seguía o está vacío) y el total = subtotal − descuento + IVA (siempre en %) + otros impuestos;
 * cambiar el total recalcula el subtotal. El flete va aparte. Sin "cómo lo escribió", va como lo pedimos.
 */
async function corregirPresupuestoUI(b) {
  const cuerpo = document.createElement('div');
  cuerpo.className = 'cuerpo pr-editar';
  const prods = b.deLaTarjeta || b.productos;
  const opciones = '<option value="">No pedido</option>' + prods.map(function (p) {
    return '<option value="' + esc(p.linea) + '">' + esc(p.cantidad + ' · ' + p.nombre) + '</option>';
  }).join('');
  // El precio total que se ve: con la cantidad cambiada a mano, el de esa cantidad
  const importeVista = function (r) { return r.ajustada !== null && r.ajustada !== undefined && r.precio !== null ? Math.round(r.ajustada * r.precio * 100) / 100 : r.importe; };
  const campo = function (c, titulo, v) { const x = numEnInput(v); return '<label>' + titulo + '<input data-c="' + c + '" inputmode="decimal" value="' + esc(x) + '" data-ini="' + esc(x) + '"></label>'; };
  const fila = function (r) {
    r = r || {};
    return '<div class="pr-ed" data-id="' + esc(r.id || '') + '">' +
      '<div class="pr-ed-n">' + (r.n ? 'Renglón ' + r.n : 'Renglón nuevo') + (r.otras && r.otras.length && !r.linea ? ' <small>(de ' + esc(r.otras.join(' y ')) + ')</small>' : '') + '<label class="pr-ed-q"><input type="checkbox" data-c="quitar"> Quitar</label></div>' +
      '<label>Producto que pedimos<select data-c="linea" data-ini="' + esc(r.linea || '') + '">' + opciones + '</select></label>' +
      '<div class="pr-ed-op" hidden></div>' +
      '<label>Cómo lo escribió<input data-c="texto" value="' + esc(r.texto || '') + '" data-ini="' + esc(r.texto || '') + '" placeholder="Vacío: va como lo pedimos"></label>' +
      '<div class="pr-ed-g pr-ed-3">' + campo('cant', 'Cantidad', cantVista(r)) + campo('precio', 'Precio unitario', r.precio) + campo('importe', 'Precio total', importeVista(r)) + '</div></div>';
  };
  const desc0 = b.descuento === null || b.descuento === undefined ? null : Math.abs(b.descuento);
  const otros = b.otros || 0;
  const base0 = (b.subtotal !== null && b.subtotal !== undefined ? b.subtotal : b.suma) - (desc0 || 0);
  const pct0 = b.iva !== null && b.iva !== undefined && base0 > 0 ? Math.round(b.iva / base0 * 10000) / 100 : null;
  const cond = [['validez', 'Validez', b.validez], ['formaPago', 'Forma de pago', b.formaPago], ['plazo', 'Plazo de entrega', b.plazo], ['entrega', 'Entrega (retira o envío)', b.entrega],
                ['flete', 'Flete', b.flete], ['observaciones', 'Observaciones', b.observaciones]];
  const tot = function (k, titulo, v, extra) { return '<label>' + titulo + '<input data-t="' + k + '" inputmode="decimal" value="' + esc(numEnInput(v)) + '">' + (extra || '') + '</label>'; };
  cuerpo.innerHTML = '<p class="nota">Los números como en el presupuesto (1.234,56). Al cambiar la cantidad o el precio unitario se calcula el precio total, y al revés.</p>' +
    '<div id="pr-ed-filas">' + b.renglones.map(fila).join('') + '</div>' +
    '<button type="button" class="btn-chico" id="pr-ed-mas">＋ Agregar un renglón</button>' +
    '<h4>Totales</h4><div class="pr-ed-g pr-ed-tot">' + tot('subtotal', 'Subtotal', b.subtotal) + tot('descuento', 'Descuento ($)', desc0) +
    tot('ivaPct', 'IVA (%)', pct0, '<small class="pr-ed-iva" id="pr-ed-iva"></small>') + tot('total', 'Total', b.total) + '</div>' +
    (otros ? '<p class="nota">Otros impuestos: ' + esc(plata(otros, b.moneda)) + ' (entran en el total).</p>' : '') +
    '<p class="nota pr-ed-sub" id="pr-ed-sub"></p>' +
    '<label>Flete y otros cargos (aparte: no entra en el total)<input data-t="cargos" inputmode="decimal" value="' + esc(numEnInput(b.cargos || null)) + '"></label>' +
    '<label>¿Los precios tienen IVA?<select data-k="conIva"><option value="">Sin dato</option><option value="si">Con IVA</option><option value="no">Sin IVA</option></select></label>' +
    '<h4>Condiciones</h4>' + cond.map(function (x) { return '<label>' + x[1] + '<input data-k="' + x[0] + '" value="' + esc(x[2] || '') + '"></label>'; }).join('');
  // Lo que ya estaba: producto elegido y "con IVA"
  b.renglones.forEach(function (r, i) { cuerpo.querySelectorAll('.pr-ed')[i].querySelector('[data-c="linea"]').value = r.linea || ''; });
  cuerpo.querySelector('[data-k="conIva"]').value = b.conIva === 'si' || b.conIva === 'no' ? b.conIva : '';
  const T = function (k) { return cuerpo.querySelector('[data-t="' + k + '"]'); };
  const r2 = function (n) { return Math.round(n * 100) / 100; };
  // Feli (23/12): `doc` son los totales de todo el presupuesto (lo que se guarda); en la pantalla se ven los de lo que cuenta: con dos
  // opciones de un producto, solo la elegida (OP = {producto: {si, el}}; la misma elección que en el cuadro comparativo)
  const filasEd = function () { return Array.prototype.slice.call(cuerpo.querySelectorAll('.pr-ed')); };
  const F = function (el, c) { return el.querySelector('[data-c="' + c + '"]'); };
  const doc = { sub: b.subtotal === undefined ? null : b.subtotal, desc: desc0, pct: pct0, tot: b.total === undefined ? null : b.total };
  const selIva = cuerpo.querySelector('[data-k="conIva"]'), OP = {};
  let ivaTocado = false;
  b.renglones.forEach(function (x, k) { if (x.opcion && x.linea && !x.noCuenta) OP[x.linea] = { si: true, el: filasEd()[k] }; });
  const opInicial = {};
  Object.keys(OP).forEach(function (l) { opInicial[l] = OP[l].el; });
  const vivas = function () { return filasEd().filter(function (el) { return !F(el, 'quitar').checked; }); };
  const delGrupo = function (l) { return l ? vivas().filter(function (el) { return F(el, 'linea').value === l; }) : []; };
  const elegida = function (l) {                                    // el renglón que cuenta, si ese producto tiene opciones
    const g = delGrupo(l), o = OP[l];
    return o && o.si && g.length > 1 ? (g.indexOf(o.el) !== -1 ? o.el : g[0]) : null;
  };
  const hayOpciones = function () { return vivas().some(function (el) { return elegida(F(el, 'linea').value); }); };
  const suma = function (els) { return r2(els.reduce(function (x, el) { return x + (numDeInput(F(el, 'importe').value) || 0); }, 0)); };
  // Lo que cuenta (como en la tarjeta): sin las otras opciones y, si la tarjeta tiene productos, sin lo no pedido
  const cuentan = function () {
    return vivas().filter(function (el) { const l = F(el, 'linea').value, e = elegida(l); return e ? e === el : !!l || !prods.length; });
  };
  // El IVA en plata: el % sobre (subtotal − descuento); si no se pudo sacar el % (sin subtotal) y no se tocó, el que leyó la app
  const ivaDoc = function () {
    if (doc.pct === null) return ivaTocado || pct0 !== null ? null : (b.iva === undefined ? null : b.iva);
    return doc.sub === null ? null : r2((doc.sub - (doc.desc || 0)) * doc.pct / 100);
  };
  const desdeSubtotal = function () { if (doc.sub !== null) doc.tot = r2(doc.sub - (doc.desc || 0) + (ivaDoc() || 0) + otros); };
  const desdeTotal = function () { if (doc.tot !== null) doc.sub = r2((doc.tot - otros) / (1 + (doc.pct || 0) / 100) + (doc.desc || 0)); };
  // ¿Qué suman los renglones: el subtotal (precios sin IVA) o el total (el IVA está adentro)? Ese número los sigue al corregirlos
  const cerca = function (x, y) { return x !== null && Math.abs(x - y) <= 1; };
  const sumaDe = function (s) { return doc.sub === null && doc.tot === null || cerca(doc.sub, s) ? 'sub' : cerca(doc.tot, s) ? 'tot' : ''; };
  let sumaAntes = suma(vivas());
  const seguirSuma = function () {
    const s = suma(vivas()), m = sumaDe(sumaAntes);
    if (s !== sumaAntes) {
      if (m === 'sub') { doc.sub = s; desdeSubtotal(); } else if (m === 'tot') { doc.tot = s; desdeTotal(); }
    }
    sumaAntes = s;
  };
  const conIvaAdentro = function () { return selIva.value ? selIva.value === 'si' : sumaDe(sumaAntes) === 'tot'; };
  const vista = function () {
    if (!hayOpciones()) return { sub: doc.sub, desc: doc.desc, tot: doc.tot, iva: ivaDoc() };
    const s = suma(cuentan()), parte = sumaAntes ? s / sumaAntes : 1, p = (doc.pct || 0) / 100;
    const v = { desc: doc.desc === null ? null : r2(doc.desc * parte), parte: parte }, ot = r2(otros * parte);
    if (conIvaAdentro()) { v.tot = s; const g = (s - ot) / (1 + p); v.iva = r2(g * p); v.sub = r2(s - ot - v.iva + (v.desc || 0)); }
    else { v.sub = s; v.iva = r2((s - (v.desc || 0)) * p); v.tot = r2(s - (v.desc || 0) + v.iva + ot); }
    if (doc.pct === null) v.iva = null;
    return v;
  };
  const pintarTotales = function (menos) {
    const v = vista(), op = hayOpciones(), poner = function (k, x) { if (T(k) !== menos) T(k).value = numParaInput(x); };
    poner('subtotal', v.sub); poner('descuento', v.desc); poner('ivaPct', doc.pct); poner('total', v.tot);
    ['subtotal', 'total'].forEach(function (k) { T(k).readOnly = op; });
    cuerpo.querySelector('#pr-ed-iva').textContent = v.iva === null ? '' : '= ' + plata(v.iva, b.moneda);
    cuerpo.querySelector('#pr-ed-sub').textContent = op
      ? 'Son los de la opción elegida' + (conIvaAdentro() ? ': los precios ya traen el IVA, así que la suma es el total.' : ': el subtotal es la suma y se le agrega el IVA.') +
        (doc.tot !== null ? ' El presupuesto entero, con todas las opciones, dice: Total ' + plata(doc.tot, b.moneda) + '.' : '')
      : 'El total es el subtotal menos el descuento, más el IVA. Si cambiás el total, se recalcula el subtotal.';
  };
  // Debajo del producto, cuando dos renglones son del mismo: ¿son opciones?, y cuál cuenta
  const pintarOpciones = function () {
    filasEd().forEach(function (el) {
      const caja = el.querySelector('.pr-ed-op'), l = F(el, 'linea').value, g = delGrupo(l), e = elegida(l);
      caja.hidden = g.length < 2 || g.indexOf(el) === -1;
      el.classList.toggle('pr-ed-fuera', !!e && e !== el && !caja.hidden);
      if (caja.hidden) { caja.innerHTML = ''; return; }
      caja.innerHTML = e
        ? (e === el ? '<b>✓ Cuenta esta opción</b>' : '<span>No cuenta</span><button type="button" class="btn-chico" data-op="elegir">Elegir esta opción</button>') +
          (g[0] === el ? '<button type="button" class="btn-chico" data-op="no">No son opciones</button>' : '')
        : '<span>Hay ' + g.length + ' renglones de este producto: se suman.</span>' + (g[0] === el ? '<button type="button" class="btn-chico" data-op="si">Son opciones: cuenta una sola</button>' : '');
    });
  };
  cuerpo.addEventListener('click', function (e) {
    const x = e.target.closest('[data-op]');
    if (!x) return;
    const el = x.closest('.pr-ed'), l = F(el, 'linea').value;
    OP[l] = x.dataset.op === 'no' ? { si: false } : { si: true, el: el };
    pintarOpciones();
    pintarTotales();
  });
  cuerpo.addEventListener('input', function (e) {
    const x = e.target, ren = x.closest('.pr-ed');
    if (ren && /^(cant|precio|importe)$/.test(x.dataset.c)) {
      const q = F(ren, 'cant'), p = F(ren, 'precio'), i = F(ren, 'importe');
      const nq = numDeInput(q.value), np = numDeInput(p.value), ni = numDeInput(i.value);
      if (x === i) { if (nq && ni !== null) p.value = numParaInput(ni / nq, 4); }
      else if (nq !== null && np !== null) i.value = numParaInput(nq * np);
      else if (x === q && nq && ni !== null) p.value = numParaInput(ni / nq, 4);
      seguirSuma();
      pintarTotales();
      return;
    }
    const k = x.dataset.t, n = numDeInput(x.value);
    if (!k || k === 'cargos') return;
    if (k === 'subtotal') { doc.sub = n; desdeSubtotal(); }
    else if (k === 'total') { doc.tot = n; desdeTotal(); }
    else {
      const m = sumaDe(sumaAntes);                                  // con el IVA adentro, el total queda y se rehace el subtotal
      if (k === 'ivaPct') { doc.pct = n; ivaTocado = true; }
      else { const v = vista(); doc.desc = n === null ? null : r2(Math.abs(n) / (v.parte || 1)); }
      if (m === 'tot' && doc.tot !== null) desdeTotal(); else desdeSubtotal();
    }
    pintarTotales(x);
  });
  cuerpo.addEventListener('change', function (e) {
    const x = e.target;
    if (x.dataset.c === 'quitar' || x.dataset.c === 'linea') { seguirSuma(); pintarOpciones(); pintarTotales(); }
    if (x === selIva && x.value) {                                  // la suma de los renglones pasa a ser el total, o el subtotal
      const m = sumaDe(sumaAntes);
      if (x.value === 'si' && m === 'sub' && doc.pct) { doc.tot = sumaAntes; desdeTotal(); }
      else if (x.value === 'no' && m === 'tot') { doc.sub = sumaAntes; desdeSubtotal(); }
      pintarTotales();
    }
  });
  pintarOpciones();
  if (hayOpciones()) pintarTotales();
  else {
    cuerpo.querySelector('#pr-ed-sub').textContent = 'El total es el subtotal menos el descuento, más el IVA. Si cambiás el total, se recalcula el subtotal.';
    if (ivaDoc() !== null) cuerpo.querySelector('#pr-ed-iva').textContent = '= ' + plata(ivaDoc(), b.moneda);
  }
  cuerpo.querySelector('#pr-ed-mas').addEventListener('click', function () {
    $('pr-ed-filas').insertAdjacentHTML('beforeend', fila(null));
  });
  const nombreDe = function (l) { const p = prods.filter(function (x) { return x.linea === l; })[0]; return p ? p.nombre : ''; };
  const leer = function () {
    const cambios = { renglones: [], totales: {}, condiciones: {} };
    cuerpo.querySelectorAll('#pr-ed-filas .pr-ed').forEach(function (el) {
      const inp = function (c) { return el.querySelector('[data-c="' + c + '"]'); };
      const v = function (c) { const x = inp(c); return x.type === 'checkbox' ? x.checked : x.value.trim(); };
      const id = el.dataset.id, ant = b.renglones.filter(function (r) { return r.id === id; })[0];
      const nuevo = { id: id, linea: v('linea'), texto: v('texto'), cant: v('cant'), unidad: ant ? ant.unidad || '' : '', contenido: ant ? numEnInput(ant.contenido) : '',
                      precio: v('precio'), importe: v('importe'), quitar: v('quitar') };
      if (!id && !nuevo.quitar && !nuevo.texto && !nuevo.importe && !nuevo.precio) return;   // renglón nuevo vacío
      if (!nuevo.texto && nuevo.linea) nuevo.texto = nombreDe(nuevo.linea);                 // Feli (4/11): como lo pedimos
      if (!id && !nuevo.quitar && elegida(nuevo.linea) === el) nuevo.elegida = true;
      if (ant && !nuevo.quitar && nuevo.texto === (ant.texto || '') &&
          ['linea', 'cant', 'precio', 'importe'].every(function (c) { return v(c) === inp(c).dataset.ini; })) return;   // sin cambios
      cambios.renglones.push(nuevo);
    });
    // Los totales: lo que cambió (a mano o por las cuentas). El IVA se guarda en plata
    const igual = function (a, c) { return a === null || a === undefined ? c === null || c === undefined : c !== null && c !== undefined && Math.abs(a - c) < 0.005; };
    const fin = { subtotal: doc.sub, descuento: doc.desc, iva: ivaDoc(), cargos: numDeInput(T('cargos').value), total: doc.tot };
    const ini = { subtotal: b.subtotal, descuento: desc0, iva: b.iva, cargos: b.cargos || null, total: b.total };
    Object.keys(fin).forEach(function (k) { if (!igual(ini[k], fin[k])) cambios.totales[k] = numParaInput(fin[k]); });
    cond.concat([['conIva', '', b.conIva]]).forEach(function (x) { const v = cuerpo.querySelector('[data-k="' + x[0] + '"]').value.trim(); if (v !== (x[2] || '')) cambios.condiciones[x[0]] = v; });
    // Feli (23/12): qué opción cuenta
    const ops = Object.keys(OP).filter(function (l) { return l && delGrupo(l).length > 1; }).map(function (l) {
      const e = elegida(l);
      if (!e) return opInicial[l] ? { linea: l, si: false } : null;
      return e === opInicial[l] ? null : { linea: l, si: true, elegida: e.dataset.id || 'nueva' };
    }).filter(Boolean);
    if (ops.length) cambios.opciones = ops;
    if (!Object.keys(cambios.totales).length) delete cambios.totales;
    if (!Object.keys(cambios.condiciones).length) delete cambios.condiciones;
    return cambios;
  };
  const cambios = await dialogo({ titulo: '✏️ Corregir · ' + b.nombre, cuerpo: cuerpo,
                                  botones: [{ texto: 'Volver', valor: null }, { texto: 'Guardar', clase: 'btn', valor: leer }] });
  if (!cambios) return;
  if (!cambios.renglones.length && !cambios.totales && !cambios.condiciones && !cambios.opciones) return aviso('No cambiaste nada.');
  aviso('Guardando…');
  const r = await api('corregirPresupuesto', b.id, cambios);
  if (!r.ok) return aviso(r.sinConexion ? '📶 Hace falta señal para guardar. Probá cuando vuelva.' : r.error, 'bad');
  ponerPresupuesto(r.presupuesto);
  aviso(r.presupuesto.estado === 'Revisar' ? 'Guardado. Todavía hay cosas que no dan: mirá "Para revisar".' : 'Guardado: las cuentas dan.');
}

/* ---------- Paso 5: la compra, en su tarjeta de seguimiento ---------- */

/** El bloque "🛒 Compra" de una tarjeta de seguimiento que salió de una compra (del cuadro o confirmada a mano en el chat). */
function pintarCompra() {
  const b = $('tj-compra-b');
  if (!b) return;
  const d = TB.detalle, c = d && d.compra;
  b.hidden = !c || TB.tipo === 'tarea';
  if (b.hidden) return;
  if (!APP.yo.admin) { $('tj-compra').innerHTML = '<p class="nota" style="margin:0">Comprado en ' + esc(c.proveedor) + '.</p>'; return; }
  const cond = [['Entrega', c.condiciones.entrega], ['Flete', c.condiciones.flete], ['Forma de pago', c.condiciones.formaPago], ['Plazo de entrega', c.condiciones.plazo], ['Validez', c.condiciones.validez]]
    .filter(function (x) { return x[1]; });
  const m = c.mensaje;
  $('tj-compra').innerHTML = '<p class="pr-nota" style="margin-top:0">Comprado a <b>' + esc(c.proveedor) + '</b> por ' + esc(c.quien) + ' el ' + esc(fechaCorta(c.fecha)) +
      ', desde <button type="button" class="enlace" data-abrir-ref="' + esc(c.desde) + '">' + esc(c.codigo) + '</button>.</p>' +
    c.productos.map(function (p) {
      return '<div class="pr-prod"><div class="pr-pedido">' + esc(p.cantidad) + ' · ' + esc(p.nombre) + '</div>' +
        p.renglones.map(function (r) { return '<div class="pr-ren">' + esc(textoRenglon(r, r.moneda)) + '</div>'; }).join('') + '</div>';
    }).join('') +
    (c.total !== null ? '<div class="pr-totales"><div><span>Total (sin IVA)</span><b>' + esc(plata(c.total, c.moneda)) + '</b></div></div>' : '') +
    (cond.length ? '<div class="pr-cond">' + cond.map(function (x) { return '<div><span>' + x[0] + ':</span> ' + esc(x[1]) + '</div>'; }).join('') + '</div>' : '') +
    htmlOrdenCompra(c.orden) +
    '<div class="pr-msjs">' + (c.manual ? '<div class="pr-nota">✅ Confirmada a mano por el chat (la app no le mandó mensaje).</div>' : '') +
    (m ? (m.prueba ? (c.orden ? '' : '<div class="pr-nota">🧪 Es una compra de prueba: no se le mandó nada al proveedor.</div>')
          : m.enviado ? '<div class="pr-nota">✅ ' + (m.orden ? 'La orden de compra' : 'La confirmación') + ' le llegó por WhatsApp.</div>'
          : m.espera ? '' : '<div class="pr-problema">El mensaje de confirmación no salió: mandalo desde el chat.</div>') : '') +
    (c.archivo ? '<button type="button" class="btn-chico" data-ver-archivo="' + esc(c.archivo) + '">Ver el presupuesto</button> ' : '') +
    (chatEsMio(c.chat) ? '<button type="button" class="btn-chico" data-pr-chat="' + esc(c.chat) + '">💬 Ir al chat</button>' : '') +
    // Feli (2026-10-06): a la vista, para anularla (es lo mismo que cancelar la tarjeta)
    (columnasFinales().indexOf(d.pedido.columna) === -1 ? ' <button type="button" class="btn-chico" id="tj-anular">Anular la compra</button>' : '') + '</div>';
  $('tj-compra').querySelectorAll('[data-abrir-ref]').forEach(function (x) { x.addEventListener('click', function () { irPorAccesoDirecto(x.dataset.abrirRef); }); });
  $('tj-compra').querySelectorAll('[data-pr-chat]').forEach(function (x) { x.addEventListener('click', function () { irAlChat(x.dataset.prChat); }); });
  $('tj-compra').querySelectorAll('[data-ver-archivo]').forEach(function (x) { x.addEventListener('click', function () { verArchivo(x.dataset.verArchivo); }); });
  if ($('tj-oc-mano')) $('tj-oc-mano').addEventListener('click', function () { cargarOrdenAManoUI(TB.abierta); });
  if ($('tj-oc-albor')) $('tj-oc-albor').addEventListener('click', function () { cargarOrdenEnAlbor(TB.abierta); });
  if ($('tj-oc-sin')) $('tj-oc-sin').addEventListener('click', mandarSinOrdenUI);
  if ($('tj-oc-mandar')) $('tj-oc-mandar').addEventListener('click', mandarOrdenUI);
  if ($('tj-anular')) $('tj-anular').addEventListener('click', function () {
    const t = buscarEnVista(TB.abierta);
    if (t) anularCompraUI(TB.abierta, t);
  });
}

/* ---------- Fase 6, Paso 5: la orden de compra de la compra (Feli, 28/10 y 29/10) ---------- */

/** El estado de la orden en el bloque "🛒 Compra" (solo las compras de la Fase 6 la tienen). */
function htmlOrdenCompra(o) {
  if (!o) return '';
  if (o.estado === 'Pendiente' || o.estado === 'Armando') {
    return '<div class="pr-orden pendiente"><b>⚠️ Orden de compra pendiente' + (o.estado === 'Armando' ? ' (se está cargando en Albor)' : '') + '</b>' +
      '<div class="pr-nota">' + (o.prueba ? '🧪 Es una prueba: nunca le llega nada al proveedor. ' : 'El proveedor todavía no recibió nada: le llega con la orden. ') +
      (o.motivo ? 'La última vez: ' + esc(o.motivo) : '') + '</div>' +
      '<div class="cambio-b"><button type="button" class="btn-chico si" id="tj-oc-albor">🧾 Cargar en Albor</button> ' +
      '<button type="button" class="btn-chico" id="tj-oc-mano">📄 Cargar la orden a mano</button> ' +
      '<button type="button" class="btn-chico" id="tj-oc-sin">Mandar sin orden</button></div></div>';
  }
  if (o.estado === 'Sin orden') return '<div class="pr-orden pendiente"><b>Sin orden de compra</b><div class="pr-nota">' + esc(o.motivo || '') + '</div></div>';
  // Feli (31/10): la compra se anuló y la orden ya estaba en Albor
  if (o.estado === 'Para anular') return '<div class="pr-orden pendiente"><b>📄 Orden de compra N° ' + esc(o.numero) + '</b><div class="pr-problema">⚠️ ' +
    esc(o.motivo || 'Se anuló la compra: anulá la orden en Albor.') + '</div>' +
    (o.pdf ? ' <button type="button" class="link-gris" data-ver-archivo="' + esc(o.pdf) + '">Orden de compra de Albor</button>' : '') + '</div>';
  // Feli (30/10): "Orden de compra" (la que se le mandó al proveedor) y a su derecha, sin globito, en gris y más chica, la de Albor
  const ver = (o.pdfProveedor ? ' <button type="button" class="btn-chico" data-ver-archivo="' + esc(o.pdfProveedor) + '">Orden de compra</button>' : '') +
              (o.pdf ? ' <button type="button" class="link-gris" data-ver-archivo="' + esc(o.pdf) + '">Orden de compra de Albor</button>' : '');
  if (o.estado === 'Mandada') return '<div class="pr-orden"><b>📄 Orden de compra N° ' + esc(o.numero) + '</b>' +
    (o.prueba ? '<div class="pr-nota">🧪 Es una prueba: no se le mandó nada al proveedor.</div>' : '') + ver + '</div>';
  return '<div class="pr-orden pendiente"><b>📄 Orden de compra N° ' + esc(o.numero) + '</b>' +
    '<div class="pr-problema">' + (o.estado === 'Mandando' ? 'Se estaba mandando: fijate en el chat si le llegó.'
      : !o.pdfProveedor && !o.prueba ? '⚠️ Falta mandar la orden al proveedor: todavía no le llegó nada.' : 'Está guardada, pero el mensaje no salió.') + '</div>' +
    ver + ' <button type="button" class="btn-chico si" id="tj-oc-mandar">Mandar la orden</button></div>';
}

/** Lee un PDF elegido (hasta 10 MB) como base64. */
function leerPdfBase64(f) {
  return new Promise(function (ok, mal) {
    const fr = new FileReader();
    fr.onload = function () { ok(String(fr.result).replace(/^data:[^,]*,/, '')); };
    fr.onerror = mal;
    fr.readAsDataURL(f);
  });
}

/** "📄 Cargar la orden a mano": el número que dio Albor y el PDF; después se le manda al proveedor (en una prueba, a nadie). */
async function cargarOrdenAManoUI(wid, prueba) {
  const o = TB.abierta === wid && TB.detalle && TB.detalle.compra && TB.detalle.compra.orden;
  if (prueba === undefined) prueba = !!(o && o.prueba);
  const cuerpo = document.createElement('div');
  cuerpo.className = 'cuerpo';
  // Feli (29/10): el archivo se elige con un botón que parezca un botón ("Choose File" no lo parecía)
  cuerpo.innerHTML = '<div class="campo"><label for="oc-num">Número de la orden en Albor</label><input type="text" id="oc-num" maxlength="40" placeholder="Ej: 2026-OCNS-124" autocomplete="off"></div>' +
    '<div class="campo"><label for="oc-pdf">El PDF de la orden</label><label class="btn-archivo" for="oc-pdf">📎 Elegir el PDF</label>' +
    '<input type="file" id="oc-pdf" accept="application/pdf,.pdf" hidden><span class="archivo-elegido" id="oc-pdf-n">Todavía no elegiste ninguno.</span></div>' +
    '<p class="nota">' + (prueba ? '🧪 Es una prueba: el PDF queda en la compra y en Contabilidad, y no se le manda nada al proveedor.'
                                 : 'Al guardar, al proveedor le llega el PDF con el mensaje de la orden.') + '</p>';
  const d = await dialogo({ titulo: 'Cargar la orden de compra', cuerpo: cuerpo,
    botones: [{ texto: 'Volver', valor: null }, { texto: 'Guardar', clase: 'btn', id: 'dg-ok', valor: function () { return { numero: $('oc-num').value.trim(), f: $('oc-pdf').files[0] }; } }],
    alAbrir: function () {
      const revisar = function () {
        $('dg-ok').disabled = !$('oc-num').value.trim() || !$('oc-pdf').files.length;
        $('oc-pdf-n').textContent = $('oc-pdf').files.length ? '📄 ' + $('oc-pdf').files[0].name : 'Todavía no elegiste ninguno.';
      };
      $('oc-num').addEventListener('input', revisar);
      $('oc-pdf').addEventListener('change', revisar);
      revisar();
      $('oc-num').focus();
    } });
  if (!d) return;
  if (!(d.f.type === 'application/pdf' || /\.pdf$/i.test(d.f.name))) return aviso('La orden tiene que ser un PDF.', 'bad');
  if (d.f.size > 10 * 1024 * 1024) return aviso('El PDF pesa más de 10 MB.', 'bad');
  aviso('Guardando la orden…');
  const base64 = await leerPdfBase64(d.f);
  const prov = await ordenParaProveedor(wid, d.numero);
  const r = await apiLenta('cargarOrdenAMano', wid, d.numero, { id: 'J' + nuevoId(), nombre: 'Orden de compra ' + d.numero + ' (Albor)', base64: base64 }, null, prov);
  if (!r.ok) return aviso(r.sinConexion ? '📶 Poca señal: la orden se carga con señal. Probá de nuevo en un rato.' : r.error, 'bad');
  if (r.faltaProveedor) { aviso('La orden ' + d.numero + ' quedó cargada, pero ' + MSJ_FALTA_PROV, 'bad'); if (TB.abierta === wid) traerTarjeta(wid); return; }
  aviso(r.prueba ? 'Listo: la orden ' + d.numero + ' quedó cargada (es una prueba: no se le mandó nada al proveedor).' : 'Listo: la orden ' + d.numero + ' quedó cargada y le llegó al proveedor.');
  if (TB.abierta === wid) traerTarjeta(wid);
}

/* ---------- Parte B: la orden se carga en Albor con la extensión, en el mismo momento de la compra (Feli, 29/10) ---------- */

/** ¿Está la extensión de Albor en esta compu? (en el celular, nunca) */
async function hayExtensionAlbor() {
  try { return !!(window.AlborExt && await window.AlborExt.buscar()); } catch (e) { return false; }
}

/** El recuadro de avance y las pausas (las mismas de Transferencias: también salen en la pestaña de Albor). */
const OC_ALBOR = {
  ultimo: 0, reloj: null, abandonar: null,
  abrir: function (titulo) {
    $('oc-albor-t').textContent = titulo;
    $('oc-albor-log').textContent = '';
    $('oc-albor-pausa').hidden = true;
    $('oc-albor-quieto').hidden = true;
    $('oc-albor-pie').hidden = false;
    OC_ALBOR.ultimo = Date.now();
    clearInterval(OC_ALBOR.reloj);
    // Si no avanza en un minuto y medio (sin una pausa a la vista), se avisa (Feli, 29/10: la pestaña quedó trabada en Safari)
    OC_ALBOR.reloj = setInterval(function () {
      $('oc-albor-quieto').hidden = !$('oc-albor-pausa').hidden || Date.now() - OC_ALBOR.ultimo < 90000;
    }, 5000);
    if (!$('oc-albor').open) $('oc-albor').showModal();
  },
  cerrar: function () { clearInterval(OC_ALBOR.reloj); OC_ALBOR.abandonar = null; if ($('oc-albor').open) $('oc-albor').close(); },
  // Fase 7, Paso 6F: un paso más de la misma carga (arreglar la orden y después la factura): cambia el título y deja lo anotado
  titulo: function (t) { if ($('oc-albor').open) { $('oc-albor-t').textContent = t; OC_ALBOR.ultimo = Date.now(); } else OC_ALBOR.abrir(t); }
};
window.__alborLog = function (t) {
  const l = $('oc-albor-log');
  l.textContent += (l.textContent ? '\n' : '') + t; l.scrollTop = l.scrollHeight;
  OC_ALBOR.ultimo = Date.now();
  $('oc-albor-quieto').hidden = true;
};
$('oc-albor-abandonar').addEventListener('click', function () { if (OC_ALBOR.abandonar) OC_ALBOR.abandonar(); });

/** Lo último que anotó la carga en Albor (para mandárselo a Claude si algo no anduvo). */
function registroAlbor() {
  try { return (window.AlborExt.registro() || []).slice(-12).join('\n'); } catch (e) { return ''; }
}
window.__alborPausa = function (texto, boton) {
  OC_ALBOR.ultimo = Date.now();
  $('oc-albor-quieto').hidden = true;
  $('oc-albor-txt').textContent = texto;
  $('oc-albor-seguir').textContent = boton;
  $('oc-albor-pausa').hidden = false;
};
window.__alborPausaFin = function () { $('oc-albor-pausa').hidden = true; };
$('oc-albor-seguir').addEventListener('click', function () { $('oc-albor-pausa').hidden = true; window.AlborExt.api.responder_carga('seguir'); });
$('oc-albor-cancelar').addEventListener('click', function () { $('oc-albor-pausa').hidden = true; window.AlborExt.api.responder_carga('cancelar'); });
$('oc-albor').addEventListener('cancel', function (e) { e.preventDefault(); });      // no se cierra con Escape mientras trabaja

/** Carga la orden de una compra en Albor y, con el número y el PDF, se la manda al proveedor (en una prueba, a nadie). */
async function cargarOrdenEnAlbor(wid) {
  if (!(await hayExtensionAlbor())) {
    const mano = await dialogo({ titulo: 'La orden se carga desde la compu',
      texto: 'Para cargar la orden en Albor hace falta la compu con la extensión de Albor (la de Transferencias). Si ya la cargaste en Albor, podés poner el número y el PDF a mano.',
      botones: [{ texto: 'Volver', valor: null }, { texto: '📄 Cargarla a mano', clase: 'btn', valor: true }] });
    if (mano) cargarOrdenAManoUI(wid);
    return false;
  }
  // Feli (16/11): si el servidor no contesta (se cortó a los 21 s), se prueba de nuevo antes de rendirse; quien la dejó
  // "Armando" la puede volver a pedir enseguida
  let d;
  for (let i = 1; i <= 3; i++) {
    d = await api('datosOrdenAlbor', wid);
    if (d.ok || !(d.reintentar || d.lento || d.sinConexion) || i === 3) break;
    aviso('El servidor tardó: pruebo de nuevo (' + (i + 1) + ' de 3)…');
    await new Promise(function (ok) { setTimeout(ok, 2000 * i); });
  }
  if (!d.ok) { aviso(d.sinConexion ? '📶 Hace falta señal para cargar la orden.' : d.error, 'bad'); return false; }
  OC_ALBOR.abrir('Cargando la orden de compra en Albor');
  // "Cancelar la carga" siempre a mano: si la pestaña de Albor se traba o se cierra, la app no se queda esperando
  const abandono = new Promise(function (ok) {
    OC_ALBOR.abandonar = function () {
      try { window.AlborExt.api.responder_carga('cancelar'); } catch (e) {}
      ok({ ok: false, cancelado: true, abandonada: true, motivo: 'Cancelaste la carga de la orden.' });
    };
  });
  let r;
  // Feli (16/11: comprando varias seguidas, la siguiente chocaba con la anterior, que la extensión todavía estaba
  // terminando): si la extensión está ocupada, se espera hasta 2 minutos y medio en vez de fallar
  const hastaOcupada = Date.now() + 150000;
  for (;;) {
    try { r = await Promise.race([window.AlborExt.api.cargar_orden_compra(d.orden), abandono]); }
    catch (e) { r = { ok: false, motivo: String(e && e.message || e) }; }
    if (r.ok || r.cancelado || !/Ya se está trabajando en Albor/.test(r.motivo || '') || Date.now() > hastaOcupada) break;
    window.__alborLog('La carga anterior en Albor todavía no terminó: espero un momento…');
    const corto = await Promise.race([new Promise(function (ok) { setTimeout(function () { ok(null); }, 4000); }), abandono]);
    if (corto) { r = corto; break; }
  }
  if (!r.ok || !r.numero) {
    const reg = registroAlbor();
    OC_ALBOR.cerrar();
    await api('ordenNoCargada', wid, r.motivo || 'No se leyó el número de la orden');
    const cuerpo = document.createElement('div');
    cuerpo.className = 'cuerpo';
    cuerpo.innerHTML = '<p>' + esc(r.motivo || 'No se pudo leer el número de la orden.') + '</p>' +
      '<p class="nota">La compra quedó hecha con la orden pendiente: desde su tarjeta podés tocar "🧾 Cargar en Albor" de nuevo, cargarla a mano o mandar sin orden.' +
      (r.abandonada ? ' Si la pestaña de Albor sigue abierta, cerrala; la extensión puede tardar un minuto en soltarla.' : '') + '</p>' +
      (reg ? '<details><summary>Lo último que pasó (para mandárselo a Claude)</summary><pre class="oc-albor-reg">' + esc(reg) + '</pre></details>' : '');
    await dialogo({ titulo: r.cancelado ? 'Se canceló la carga' : 'La orden no quedó cargada', cuerpo: cuerpo,
      botones: [{ texto: 'Entendido', clase: 'btn', valor: true }] });
    if (TB.abierta === wid) traerTarjeta(wid);
    return false;
  }
  window.__alborLog('Guardando el número y el PDF en la app…');
  let x;
  if (r.pdf) {
    window.__alborLog('Armando la orden para el proveedor…');
    const prov = await ordenParaProveedor(wid, r.numero);
    x = await apiLenta('cargarOrdenAMano', wid, r.numero, { id: 'J' + nuevoId(), nombre: 'Orden de compra ' + r.numero + ' (Albor)', base64: r.pdf }, r.proveedor || null, prov);
  }
  OC_ALBOR.cerrar();
  if (!r.pdf) {
    aviso('La orden ' + r.numero + ' quedó en Albor, pero no pude bajar su PDF: bajalo de Albor y cargalo a mano.', 'bad');
    cargarOrdenAManoUI(wid);
    return false;
  }
  if (!x.ok) { aviso('La orden ' + r.numero + ' quedó en Albor, pero no se guardó en la app (' + (x.error || 'sin señal') + '). Cargala a mano con ese número.', 'bad'); return false; }
  if (x.faltaProveedor) { aviso('La orden ' + r.numero + ' quedó en Albor y en la app, pero ' + MSJ_FALTA_PROV, 'bad'); if (TB.abierta === wid) traerTarjeta(wid); return true; }
  aviso(x.prueba ? 'Listo: la orden ' + r.numero + ' quedó en Albor y en la app (es una prueba: no se le mandó nada al proveedor).'
                 : 'Listo: la orden ' + r.numero + ' quedó en Albor y le llegó al proveedor con el PDF.');
  if (TB.abierta === wid) traerTarjeta(wid);
  return true;
}

/* ---------- La orden de compra para el proveedor (Feli, 29/10): hecha por la app con su plantilla, no la de Albor ----------
   En castellano, con el logo; sin "Entregar en" ni categoría; subtotal, IVA y total como en el presupuesto; "Autorizó" = quien
   compró. Se arma en PDF (jsPDF de cdnjs, como las planillas de Transferencias) con el número que dio Albor. */
const PDF_LIBS_OC = ['https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
                     'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js'];
let _librosOC = null;
function librosPDFOrden() {
  if (window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API.autoTable) return Promise.resolve(window.jspdf.jsPDF);
  if (!_librosOC) {
    _librosOC = PDF_LIBS_OC.reduce(function (p, src) {
      return p.then(function () {
        return new Promise(function (ok, mal) {
          const sc = document.createElement('script');
          sc.src = src; sc.onload = ok;
          sc.onerror = function () { sc.remove(); mal(new Error('No se pudo bajar lo que hace falta para armar el PDF.')); };
          document.head.appendChild(sc);
        });
      });
    }, Promise.resolve()).then(function () { return window.jspdf.jsPDF; });
    _librosOC.catch(function () { _librosOC = null; });
  }
  return _librosOC;
}
// La letra del PDF (Helvetica) solo tiene los caracteres latinos: lo demás (emojis, comillas raras) se cambia
function txtPDF(v) {
  return String(v == null ? '' : v).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, '-')
    .replace(/[  ]/g, ' ').replace(/[^\u0000-ÿ]/g, '');
}
function numPDF(n, dec) { return n === null || n === undefined || n === '' ? '' : Number(n).toLocaleString('es-AR', { minimumFractionDigits: dec, maximumFractionDigits: dec }); }
let _logoOC = null;
function logoOrden() {
  if (!_logoOC) {
    _logoOC = fetch('img/logo-la-quimera.jpg').then(function (r) { if (!r.ok) throw new Error('sin logo'); return r.blob(); })
      .then(function (b) { return new Promise(function (ok) { const fr = new FileReader(); fr.onload = function () { ok(fr.result); }; fr.readAsDataURL(b); }); })
      .catch(function () { _logoOC = null; return null; });
  }
  return _logoOC;
}

/** El PDF de la orden para el proveedor (base64, sin el "data:"). d = lo de datosOrdenProveedor. */
async function armarOrdenPDF(d) {
  const jsPDF = await librosPDFOrden();
  const logo = await logoOrden();
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const azul = [27, 36, 64], gris = [110, 110, 110], ancho = 210, m = 15;
  const mon = d.moneda === 'USD' ? 'US$' : '$';
  if (logo) doc.addImage(logo, 'JPEG', m, 8, 32, 32);
  doc.setTextColor.apply(doc, azul);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(22);
  doc.text('Orden de compra', ancho - m, 22, { align: 'right' });
  doc.setFontSize(13);
  doc.text(txtPDF('N° ' + d.numero), ancho - m, 30, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor.apply(doc, gris);
  doc.text(txtPDF('Fecha: ' + new Date(d.fecha || Date.now()).toLocaleDateString('es-AR')), ancho - m, 36, { align: 'right' });
  // Pedido por / Proveedor
  let y = 50;
  const bloque = function (x, titulo, lineas) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor.apply(doc, azul);
    doc.text(titulo, x, y);
    doc.setDrawColor.apply(doc, azul); doc.setLineWidth(0.5); doc.line(x, y + 1.5, x + 85, y + 1.5);
    doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 30, 30);
    let yy = y + 7;
    lineas.filter(Boolean).forEach(function (l, i) {
      if (i === 0) doc.setFont('helvetica', 'bold'); else doc.setFont('helvetica', 'normal');
      doc.text(txtPDF(l), x, yy, { maxWidth: 85 }); yy += 5.5;
    });
    return yy;
  };
  const p = d.proveedor || {}, e = d.empresa || {};
  const y1 = bloque(m, 'PEDIDO POR', [e.nombre, e.cuit ? 'CUIT ' + e.cuit : '', e.mail]);
  const y2 = bloque(110, 'PROVEEDOR', [p.nombre, p.cuit ? 'CUIT ' + p.cuit : '', p.mail]);        // sin contacto ni teléfono (Feli, 29/10)
  y = Math.max(y1, y2) + 4;
  // Detalle de la orden
  const cond = d.condiciones || {};
  const detalle = [['N° de orden', d.numero], ['Fecha', new Date(d.fecha || Date.now()).toLocaleDateString('es-AR')],
                   cond.plazo ? ['Plazo de entrega', cond.plazo] : null, ['Moneda', d.moneda === 'USD' ? 'Dólares' : 'Pesos']].filter(Boolean);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor.apply(doc, azul);
  doc.text('DETALLE DE LA ORDEN', m, y);
  doc.line(m, y + 1.5, ancho - m, y + 1.5);
  doc.autoTable({ startY: y + 3, theme: 'plain', margin: { left: m }, tableWidth: 110, styles: { fontSize: 10, cellPadding: 1.4, textColor: [30, 30, 30] },
                  columnStyles: { 0: { textColor: gris, cellWidth: 45 } }, body: detalle.map(function (r) { return [txtPDF(r[0]), txtPDF(r[1])]; }) });
  y = doc.lastAutoTable.finalY + 8;
  // Productos
  doc.setFont('helvetica', 'bold'); doc.setTextColor.apply(doc, azul);
  doc.text('PRODUCTOS', m, y);
  const cuerpo = (d.renglones || []).map(function (r) {
    const u = r.unidad && !/^(u|un|und|unid|unidad|unidades)\.?$/i.test(r.unidad) ? ' ' + r.unidad : '';
    return [txtPDF(r.texto), txtPDF(numPDF(r.cantidad, 0) + u), r.precio === null || r.precio === undefined ? '' : mon + ' ' + numPDF(r.precio, 2),
            r.importe === null || r.importe === undefined ? '' : mon + ' ' + numPDF(r.importe, 2)];
  });
  const conIva = d.conIva === 'si';     // Feli (8/12): con IVA, los precios ya lo traen
  doc.autoTable({ startY: y + 3, margin: { left: m, right: m }, head: [['Descripción', 'Cantidad', conIva ? 'Precio unitario (con IVA)' : 'Precio unitario', 'Total']], body: cuerpo,
                  styles: { fontSize: 10, cellPadding: 2, lineColor: [215, 215, 215], lineWidth: 0.2 },
                  headStyles: { fillColor: azul, textColor: 255, fontStyle: 'bold' },
                  columnStyles: { 1: { halign: 'right', cellWidth: 25 }, 2: { halign: 'right', cellWidth: 35 }, 3: { halign: 'right', cellWidth: 35, fontStyle: 'bold' } },
                  didParseCell: function (c) { if (c.section === 'head' && c.column.index > 0) c.cell.styles.halign = 'right'; } });
  y = doc.lastAutoTable.finalY + 6;
  // Totales
  const tot = [];
  if (conIva) tot.push(['Total (IVA incluido)', d.total]);
  else {
    tot.push([d.conIva === 'no' ? 'Subtotal (sin IVA)' : 'Subtotal', d.subtotal]);
    if (d.iva !== null && d.iva !== undefined) tot.push([d.ivaTasa ? 'IVA ' + String(d.ivaTasa).replace('.', ',') + ' %' : 'IVA', d.iva]);   // Feli (21/12)
    if (d.total !== null && d.total !== undefined) tot.push(['Total', d.total]);
  }
  tot.forEach(function (t, i) {
    const ult = i === tot.length - 1 && (tot.length > 1 || conIva);
    doc.setFont('helvetica', ult ? 'bold' : 'normal'); doc.setFontSize(ult ? 12 : 10); doc.setTextColor(30, 30, 30);
    doc.text(t[0], ancho - m - 45, y, { align: 'right' });
    doc.text(t[1] === null || t[1] === undefined ? '' : mon + ' ' + numPDF(t[1], 2), ancho - m, y, { align: 'right' });
    y += ult ? 7 : 6;
  });
  doc.setFont('helvetica', 'italic'); doc.setFontSize(8.5); doc.setTextColor.apply(doc, gris);
  doc.text('Precios según presupuesto.', ancho - m, y, { align: 'right' });
  y += 8;
  // Condiciones del presupuesto
  const cs = [['Forma de pago', cond.formaPago], ['Validez', cond.validez], ['Flete', cond.flete], ['Entrega', cond.entrega]].filter(function (c) { return c[1]; });
  if (cs.length) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor.apply(doc, azul);
    doc.text('CONDICIONES', m, y);
    doc.autoTable({ startY: y + 2, theme: 'plain', margin: { left: m }, tableWidth: ancho - 2 * m, styles: { fontSize: 10, cellPadding: 1.2, textColor: [30, 30, 30] },
                    columnStyles: { 0: { textColor: gris, cellWidth: 45 } }, body: cs.map(function (c) { return [txtPDF(c[0]), txtPDF(c[1])]; }) });
    y = doc.lastAutoTable.finalY + 8;
  }
  // Observaciones del presupuesto que se eligieron al comprar (Feli, 29/10)
  if (d.observaciones) {
    const lineas = doc.splitTextToSize(txtPDF(d.observaciones), ancho - 2 * m);
    if (y + 8 + lineas.length * 5 > 270) { doc.addPage(); y = 20; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor.apply(doc, azul);
    doc.text('OBSERVACIONES', m, y);
    doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 30, 30);
    doc.text(lineas, m, y + 6);
    y += 6 + lineas.length * 5 + 6;
  }
  if (y > 255) { doc.addPage(); y = 20; }
  // La factura y quién autorizó
  doc.setFillColor(240, 242, 247); doc.setDrawColor.apply(doc, azul);
  doc.rect(m, y, ancho - 2 * m, 16, 'FD');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor.apply(doc, azul);
  doc.text(txtPDF('Por favor, indicá en la factura el N° de orden ' + d.numero + (d.mailFacturas ? ' y enviala a ' + d.mailFacturas + '.' : '.')),
           m + 4, y + 9.5, { maxWidth: ancho - 2 * m - 8 });
  y += 26;
  doc.setFont('helvetica', 'normal'); doc.setTextColor(30, 30, 30);
  if (d.autorizo) doc.text(txtPDF('Autorizó: ' + d.autorizo), m, y);
  return doc.output('datauristring').replace(/^data:[^,]*,/, '');
}

/** La orden para el proveedor, como adjunto para cargarOrdenAMano o mandarOrden (o null si no se pudo armar).
    Feli (13/11): el 12/11 el servidor tardó y se le mandó la de Albor; ahora se prueba tres veces, con más tiempo, y sin
    ella no se le manda nada al proveedor (queda "Falta mandar la orden al proveedor"). */
async function ordenParaProveedor(wid, numero) {
  for (let i = 0; i < 3; i++) {
    try {
      const d = await apiLenta('datosOrdenProveedor', wid, numero);
      if (d.ok) return { id: 'J' + nuevoId(), nombre: 'Orden de compra ' + numero, base64: await armarOrdenPDF(d.orden) };
      if (!d.lento && !d.sinConexion && !d.google && !d.reintentar) return null;
    } catch (e) { /* no se pudo armar el PDF: se prueba de nuevo */ }
    await new Promise(function (ok) { setTimeout(ok, 3000); });
  }
  return null;
}
const MSJ_FALTA_PROV = 'no pude armar la orden para el proveedor (el servidor tardó en contestar), así que todavía no le mandé nada. ' +
                       'Tocá "Mandar la orden" en la tarjeta en un rato.';

/** "Mandar sin orden": la confirmación de siempre (en una prueba, no sale nada). */
async function mandarSinOrdenUI() {
  const wid = TB.abierta, c = TB.detalle && TB.detalle.compra, o = c && c.orden;
  if (!o) return;
  const si = await dialogo({ titulo: '¿Mandar sin orden de compra?',
    texto: o.prueba ? 'Es una prueba: la compra queda "Sin orden de compra" (en rojo en Contabilidad) y no se le manda nada al proveedor.'
                    : 'Al proveedor le llega la confirmación de siempre, sin orden. En Contabilidad queda en rojo, "Sin orden de compra".',
    botones: [{ texto: 'Volver', valor: null }, { texto: 'Mandar sin orden', clase: 'btn', valor: true }] });
  if (!si) return;
  aviso('Un momento…');
  const r = await api('mandarSinOrden', wid);
  if (!r.ok) return aviso(r.sinConexion ? '📶 Poca señal: probá de nuevo en un rato.' : r.error, 'bad');
  aviso(r.prueba ? 'Listo: quedó sin orden de compra (es una prueba: no se mandó nada).' : r.enviado ? 'Listo: le llegó la confirmación, sin orden.' : 'Quedó sin orden, pero el mensaje no salió: mandalo desde el chat.', r.enviado || r.prueba ? '' : 'bad');
  if (TB.abierta === wid) traerTarjeta(wid);
}

/** "Mandar la orden": de nuevo, si el mensaje no salió. */
async function mandarOrdenUI() {
  const wid = TB.abierta, o = TB.detalle && TB.detalle.compra && TB.detalle.compra.orden;
  aviso('Mandando la orden…');
  // Feli (13/11): si falta la orden para el proveedor, se arma ahora (nunca se le manda la de Albor)
  let prov = null;
  if (o && !o.pdfProveedor && !o.prueba) {
    prov = await ordenParaProveedor(wid, o.numero);
    if (!prov) return aviso('Todavía no pude armar la orden para el proveedor (el servidor tarda en contestar). Probá de nuevo en un rato.', 'bad');
  }
  const r = await apiLenta('mandarOrden', wid, prov);
  if (!r.ok) return aviso(r.sinConexion ? '📶 Poca señal: probá de nuevo en un rato.' : r.error, 'bad');
  aviso(r.prueba ? 'Listo (es una prueba: no se mandó nada).' : 'Listo: la orden le llegó al proveedor.');
  if (TB.abierta === wid) traerTarjeta(wid);
}

/** Las columnas de los terminados (Entregado y Cancelado). */
function columnasFinales() { return [colEntregado(), colCancelado()]; }

/**
 * Cancelar una tarjeta de seguimiento de una compra: se anula la compra (los productos vuelven a Decisión).
 * Va directo (con señal), y después ofrece avisarle al proveedor con un mensaje propuesto.
 */
async function anularCompraUI(ref, t) {
  const c = TB.detalle.compra;
  const cuerpo = document.createElement('div');
  cuerpo.className = 'cuerpo';
  cuerpo.innerHTML = '<label for="dg-motivo">¿Por qué se cancela?</label><textarea id="dg-motivo" placeholder="Ej: no tenía stock, se consiguió más barato…"></textarea>';
  const motivo = await dialogo({
    titulo: '¿Cancelar esta compra?',
    texto: 'Se anula la compra a ' + c.proveedor + ': sus productos vuelven a ' + c.codigo + ', en Decisión, para elegir de nuevo. No se borra nada.',
    cuerpo: cuerpo,
    botones: [{ texto: 'Sí, cancelar la compra', clase: 'btn peligro-btn', id: 'dg-ok', valor: function () { return $('dg-motivo').value.trim(); } },
              { texto: 'No, volver', valor: null }],
    alAbrir: function () {
      const ok = $('dg-ok'), m = $('dg-motivo');
      const revisar = function () { ok.disabled = m.value.trim().length < 3; };
      m.addEventListener('input', revisar);
      revisar();
      m.focus();
    }
  });
  if (!motivo) return;
  aviso('Cancelando la compra…');
  const r = await api('cancelarPedido', ref, motivo, t.columna);
  if (!r.ok) return aviso(r.sinConexion ? '📶 Hace falta señal para cancelar una compra. Probá cuando vuelva.' : r.error, 'bad');
  cerrarTarjeta();
  cargarTablero();
  aviso('Compra cancelada: los productos volvieron a ' + c.codigo + '.');
  const a = r.aviso;
  if (!a || !a.chat) return;
  await new Promise(function (ok) { setTimeout(ok, 500); });     // que termine de cerrarse la tarjeta (el "atrás" cierra los diálogos)
  const cuerpo2 = document.createElement('div');
  cuerpo2.className = 'cuerpo';
  const propuesto = 'Hola, cancelamos la compra de:\n' + a.productos.map(function (x) { return '- ' + x; }).join('\n') + '\n\n¡Gracias por entender!';
  cuerpo2.innerHTML = '<textarea id="dg-aviso" rows="7">' + esc(propuesto) + '</textarea>';
  const texto = await dialogo({ titulo: '¿Le querés avisar a ' + a.proveedor + ' que no se lo vas a comprar?', cuerpo: cuerpo2,
    botones: [{ texto: 'No avisar', valor: null }, { texto: 'Mandar el mensaje', clase: 'btn', valor: function () { return $('dg-aviso').value.trim(); } }] });
  if (!texto) return;
  // Paso 7: sale del WhatsApp donde está el chat de esa compra (aunque sea el del otro comprador)
  const m = await api('avisarAnulacion', { id: 'H' + nuevoId(), tarjeta: ref, texto: texto });
  aviso(m.ok ? 'Listo: se le avisó a ' + a.proveedor + '.' : (m.sinConexion ? '📶 Poca señal: no salió. Mandalo desde el chat.' : m.error), m.ok ? '' : 'bad');
}
