'use strict';
/* ============================================================
   PAÑOLES (Feli, 10/12): Admin → 🧰 Pañoles, solo admins
   ------------------------------------------------------------
   Las herramientas y máquinas de cada granja, una ficha por unidad,
   con su foto y su historial de reparaciones y gastos.
   - La lista (#s-panoles): un botón por pañol, buscador y filtro por
     estado ("Dadas de baja" muestra las eliminadas).
   - La ficha (#s-herramienta): los datos, la foto, Editar, Eliminar
     (la da de baja con el motivo) y "Cargar nueva actividad".
   Todo necesita señal, como el resto de Admin. Las fotos y facturas
   se abren adentro de la app (verArchivo de tablero.js).
   ============================================================ */

const PN = {
  datos: null,          // {panoles, estados, herramientas}
  panol: '',            // el pañol que se está mirando
  fichas: {},           // id → la herramienta con su historial (lo último que llegó)
  abierta: ''           // la ficha a la vista
};
const K_PANOL = 'compras_panol';

pantalla('panoles', { titulo: 'Pañoles', tab: 'admin', alMostrar: mostrarPanoles });
pantalla('herramienta', { titulo: 'Herramienta', tab: 'admin', alMostrar: mostrarHerramienta });

/** "$ 15.000,50" (sin decimales si no tiene). */
function plataPn(n) {
  if (n === null || n === undefined || n === '') return '';
  return '$ ' + Number(n).toLocaleString('es-AR', { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 });
}
/** "2026-12-10" → "10/12/2026". */
function diaPn(d) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(d || '');
  return m ? m[3] + '/' + m[2] + '/' + m[1] : '';
}
/** Lo escrito como precio: "15.000,50", "15000.5", "$ 15.000" → 15000.5; vacío → null; mal escrito → NaN. */
function precioEscritoPn(t) {
  let s = String(t || '').replace(/[$\s]/g, '');
  if (!s) return null;
  if (s.indexOf(',') !== -1) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');     // "30.744" = treinta mil
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}
const CLASE_ESTADO_PN = { 'En uso': 'ok', 'En reparación': 'mal', 'Prestada': 'aviso', 'Sin uso': 'gris' };
function chipEstadoPn(h) {
  if (!h.activa) return '<span class="pn-est gris">Dada de baja</span>';
  return '<span class="pn-est ' + (CLASE_ESTADO_PN[h.estado] || '') + '">' + esc(h.estado) + '</span>';
}
function fotoPn(h, clase) {
  if (!h.foto) return '<span class="' + clase + ' pn-sinfoto" aria-hidden="true">🧰</span>';
  return '<img class="' + clase + '" alt="" loading="lazy" src="' + esc(urlMiniatura(h.foto.idDrive)) + '" onerror="this.outerHTML=\'<span class=&quot;' + clase + ' pn-sinfoto&quot; aria-hidden=&quot;true&quot;>🧰</span>\'">';
}

/* ---------- La lista ---------- */

async function mostrarPanoles() {
  if (!PN.datos) notaAd('pn-msj', 'Cargando…');
  else pintarPanoles();
  const r = await api('getPanoles');
  if (r.ok) { ponerDatosPn(r); notaAd('pn-msj', ''); pintarPanoles(); }
  else if (!PN.datos) notaAd('pn-msj', textoDeError(r));
}

function ponerDatosPn(r) {
  PN.datos = { panoles: r.panoles, estados: r.estados, herramientas: r.herramientas };
  if (PN.datos.panoles.indexOf(PN.panol) === -1) {
    const g = guardado.leer(K_PANOL);
    PN.panol = PN.datos.panoles.indexOf(g) !== -1 ? g : PN.datos.panoles[0];
  }
  const sel = $('pn-estado'), antes = sel.value;
  sel.innerHTML = '<option value="">Todas</option>' + PN.datos.estados.map(function (e) { return '<option>' + esc(e) + '</option>'; }).join('') +
    '<option value="baja">Dadas de baja</option>';
  sel.value = antes;
}

function pintarPanoles() {
  const d = PN.datos;
  const activas = function (p) { return d.herramientas.filter(function (h) { return h.panol === p && h.activa; }).length; };
  $('pn-panoles').innerHTML = d.panoles.map(function (p) {
    return '<button type="button" class="chip-sel" data-panol="' + esc(p) + '" aria-pressed="' + (p === PN.panol) + '">' + esc(p) + ' <small>' + activas(p) + '</small></button>';
  }).join('');
  $('pn-panoles').querySelectorAll('[data-panol]').forEach(function (b) {
    b.addEventListener('click', function () { PN.panol = b.dataset.panol; guardado.guardar(K_PANOL, PN.panol); pintarPanoles(); });
  });
  const q = sinTildes($('pn-q').value.trim()), est = $('pn-estado').value;
  const palabras = q.split(/\s+/).filter(Boolean);
  const l = d.herramientas.filter(function (h) {
    if (h.panol !== PN.panol) return false;
    if (est === 'baja' ? h.activa : !h.activa) return false;
    if (est && est !== 'baja' && h.estado !== est) return false;
    const texto = sinTildes([h.nombre, h.marca, h.modelo, h.notas, h.estado].join(' '));
    return palabras.every(function (w) { return texto.indexOf(w) !== -1; });
  });
  const todas = d.herramientas.filter(function (h) { return h.panol === PN.panol && h.activa; });
  const gasto = todas.reduce(function (t, h) { return t + (h.gasto || 0); }, 0);
  $('pn-resumen').textContent = todas.length ? todas.length + (todas.length === 1 ? ' herramienta' : ' herramientas') +
    (gasto ? ' · ' + plataPn(gasto) + ' en reparaciones y gastos' : '') : '';
  $('pn-lista').innerHTML = l.map(function (h) {
    const sub = [h.marca, h.modelo].filter(Boolean).join(' · ');
    return '<button type="button" class="ad-item pn-item' + (h.activa ? '' : ' baja') + '" data-id="' + esc(h.id) + '">' + fotoPn(h, 'pn-mini') +
      '<span class="ad-nom"><b>' + esc(h.nombre) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') +
      '<span class="pn-linea">' + chipEstadoPn(h) + (h.gasto ? '<small>' + esc(plataPn(h.gasto)) + '</small>' : '') + '</span></span>' +
      '<span class="ad-flecha" aria-hidden="true">›</span></button>';
  }).join('') || '<p class="nota">' + (q || est ? 'No hay ninguna con eso.' : 'Todavía no hay herramientas en este pañol. Tocá "＋ Agregar herramienta".') + '</p>';
  $('pn-lista').querySelectorAll('[data-id]').forEach(function (x) {
    x.addEventListener('click', function () { abrir('herramienta', { id: x.dataset.id }); });
  });
}
$('pn-q').addEventListener('input', function () { if (PN.datos) pintarPanoles(); });
$('pn-estado').addEventListener('change', function () { if (PN.datos) pintarPanoles(); });
$('pn-nuevo').addEventListener('click', function () { if (PN.datos) editarHerramienta(null); });

/* ---------- La ficha ---------- */

function mostrarHerramienta(datos) {
  PN.abierta = datos.id;
  const h = PN.fichas[datos.id] || (PN.datos && PN.datos.herramientas.filter(function (x) { return x.id === datos.id; })[0]);
  if (h) pintarHerramienta(h); else $('hr-ficha').innerHTML = '<p class="nota">Cargando…</p>';
  traerHerramienta(datos.id);
}

async function traerHerramienta(id) {
  const r = await api('getHerramienta', id);
  if (PN.abierta !== id) return;
  if (r.ok) ponerFichaPn(r);
  else if (!PN.fichas[id]) $('hr-ficha').innerHTML = '<p class="nota">' + esc(textoDeError(r)) + '</p>';
}

/** Lo que vuelve del servidor: la ficha (y la lista, si viene) y se pinta si está a la vista. */
function ponerFichaPn(r) {
  if (r.herramientas) ponerDatosPn(r);
  const h = r.herramienta;
  if (!h) return;
  PN.fichas[h.id] = h;
  if (PN.datos) {
    const i = PN.datos.herramientas.findIndex(function (x) { return x.id === h.id; });
    const corta = Object.assign({}, h); delete corta.historial;
    if (i === -1) PN.datos.herramientas.push(corta); else PN.datos.herramientas[i] = corta;
  }
  if (PN.abierta === h.id && document.body.dataset.pantalla === 'herramienta') pintarHerramienta(h);
}

function pintarHerramienta(h) {
  $('b-titulo').textContent = h.nombre;
  const dato = function (t, v) { return v ? '<dt>' + esc(t) + '</dt><dd>' + esc(v) + '</dd>' : ''; };
  const hist = h.historial;
  let html = '<div class="caja pn-ficha">' +
    '<div class="pn-cab">' +
      (h.foto ? '<button type="button" class="pn-fotob" id="hr-verfoto" aria-label="Ver la foto">' + fotoPn(h, 'pn-foto') + '</button>' : fotoPn(h, 'pn-foto')) +
      '<div class="pn-cab-t"><h2>' + esc(h.nombre) + '</h2>' + chipEstadoPn(h) +
        '<dl class="ad-datos">' + dato('Pañol', h.panol) + dato('Marca', h.marca) + dato('Modelo', h.modelo) +
          dato('Fecha de compra', diaPn(h.fechaCompra)) + '</dl></div>' +
    '</div>' +
    (h.notas ? '<p class="pn-notas">' + esc(h.notas) + '</p>' : '') +
    (!h.activa ? '<div class="pn-baja">🗑 Dada de baja' + (h.baja ? (h.baja.quien ? ' por ' + esc(h.baja.quien) : '') + (h.baja.cuando ? ' el ' + esc(fechaLinda(h.baja.cuando)) : '') +
       (h.baja.motivo ? ': ' + esc(h.baja.motivo) : '') : '') + '</div>' : '') +
    '<div class="ad-acciones">' +
      '<button type="button" class="btn2" id="hr-editar">✏️ Editar</button>' +
      '<label class="btn2 pn-archivo">📷 ' + (h.foto ? 'Cambiar la foto' : 'Poner foto') + '<input type="file" id="hr-foto" accept="image/*" hidden></label>' +
      (h.activa ? '<button type="button" class="btn2 peligro-btn2" id="hr-baja">🗑 Eliminar</button>'
                : '<button type="button" class="btn2" id="hr-alta">↩️ Volver a ponerla</button>') +
    '</div></div>';
  html += '<div class="caja pn-hist"><div class="pn-hist-cab"><h2>Reparaciones y gastos</h2>' +
    (h.gasto ? '<span class="pn-total">Total: <b>' + esc(plataPn(h.gasto)) + '</b></span>' : '') + '</div>' +
    '<button type="button" class="btn" id="hr-actividad">＋ Cargar nueva actividad</button>';
  if (!hist) html += '<p class="nota">Cargando el historial…</p>';
  else if (!hist.length) html += '<p class="nota">Todavía no tiene ninguna actividad cargada.</p>';
  else html += '<ul class="pn-acts">' + hist.map(function (a) {
    return '<li><div class="pn-act-cab"><b>' + esc(diaPn(a.dia)) + '</b>' + (a.precio !== null ? '<span class="pn-precio">' + esc(plataPn(a.precio)) + '</span>' : '') + '</div>' +
      '<p>' + esc(a.descripcion) + '</p>' +
      '<div class="pn-act-pie"><small>Cargó ' + esc(a.quien) + '</small>' +
        (a.adjunto ? '<button type="button" class="link-gris" data-ver="' + esc(a.adjunto.idDrive) + '">📎 Ver ' + (a.adjunto.tipo === 'pdf' ? 'el PDF' : 'la foto') + '</button>' : '') +
        '<button type="button" class="link-gris" data-quitar="' + esc(a.id) + '">Quitar</button></div></li>';
  }).join('') + '</ul>';
  html += '</div>';
  $('hr-ficha').innerHTML = html;

  if ($('hr-verfoto')) $('hr-verfoto').addEventListener('click', function () { verArchivo(h.foto.idDrive); });
  $('hr-editar').addEventListener('click', function () { editarHerramienta(h); });
  $('hr-foto').addEventListener('change', function () { const f = this.files[0]; this.value = ''; if (f) ponerFotoPn(h, f); });
  if ($('hr-baja')) $('hr-baja').addEventListener('click', function () { eliminarHerramienta(h); });
  if ($('hr-alta')) $('hr-alta').addEventListener('click', function () { volverAPonerHerramienta(h); });
  $('hr-actividad').addEventListener('click', function () { cargarActividadPn(h); });
  $('hr-ficha').querySelectorAll('[data-ver]').forEach(function (b) { b.addEventListener('click', function () { verArchivo(b.dataset.ver); }); });
  $('hr-ficha').querySelectorAll('[data-quitar]').forEach(function (b) {
    b.addEventListener('click', function () { quitarActividadPn(h, (hist || []).filter(function (a) { return a.id === b.dataset.quitar; })[0]); });
  });
}

/** Una foto o un PDF elegido, listo para mandar: {id: "J…", nombre, tipo, base64}. La foto, achicada. null si no se pudo. */
async function archivoParaMandarPn(f, soloFoto) {
  const esPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
  if (esPdf && soloFoto) { aviso('Elegí una foto.', 'bad'); return null; }
  if (!esPdf && !/^image\//.test(f.type)) { aviso('"' + f.name + '": tiene que ser una foto' + (soloFoto ? '.' : ' o un PDF.'), 'bad'); return null; }
  let blob = f, nombre = f.name;
  if (esPdf) {
    if (f.size > ADJUNTO_MAX_MB * 1024 * 1024) { aviso('"' + f.name + '" pesa más de ' + ADJUNTO_MAX_MB + ' MB.', 'bad'); return null; }
  } else {
    try { const c = await comprimirFoto(f); blob = c.blob; nombre = c.nombre; }
    catch (e) { aviso('No se pudo leer la foto "' + f.name + '".', 'bad'); return null; }
  }
  return { id: 'J' + nuevoId(), nombre: nombre, tipo: esPdf ? 'pdf' : 'foto', base64: await blobABase64(blob) };
}

async function ponerFotoPn(h, f) {
  const a = await archivoParaMandarPn(f, true);
  if (!a) return;
  aviso('Subiendo la foto…');
  const r = await apiLenta('fotoHerramienta', h.id, a);
  if (!r.ok) return aviso(textoDeError(r), 'bad');
  ponerFichaPn(r);
  aviso('Listo: se puso la foto.');
}

/** Agregar (h = null) o editar. previo: lo escrito, si el servidor no lo aceptó. */
async function editarHerramienta(h, previo) {
  const d = PN.datos;
  const v = previo || (h ? { panol: h.panol, nombre: h.nombre, marca: h.marca, modelo: h.modelo, fechaCompra: h.fechaCompra, estado: h.estado, notas: h.notas }
                         : { panol: PN.panol, nombre: '', marca: '', modelo: '', fechaCompra: '', estado: 'En uso', notas: '' });
  const cuerpo = document.createElement('div');
  cuerpo.className = 'cuerpo pn-dlg';
  cuerpo.innerHTML =
    '<div class="campo"><label for="pn-d-panol">Pañol</label><select id="pn-d-panol">' +
      d.panoles.map(function (p) { return '<option' + (p === v.panol ? ' selected' : '') + '>' + esc(p) + '</option>'; }).join('') + '</select></div>' +
    campoDlg('pn-d-nombre', 'Nombre', v.nombre, { max: 80, placeholder: 'Ej: Motoguadaña' }) +
    '<div class="fila-pn">' + campoDlg('pn-d-marca', 'Marca', v.marca, { max: 60, placeholder: 'Ej: Stihl' }) +
      campoDlg('pn-d-modelo', 'Modelo', v.modelo, { max: 60, placeholder: 'Ej: MS 382' }) + '</div>' +
    '<div class="fila-pn">' + campoDlg('pn-d-fecha', 'Fecha de compra', v.fechaCompra, { tipo: 'date' }) +
      '<div class="campo"><label for="pn-d-estado">Estado</label><select id="pn-d-estado">' +
        d.estados.map(function (e) { return '<option' + (e === v.estado ? ' selected' : '') + '>' + esc(e) + '</option>'; }).join('') + '</select></div></div>' +
    campoDlg('pn-d-notas', 'Notas', v.notas, { area: true, max: 1000, nota: 'Datos técnicos (potencia, voltaje) o aclaraciones (ej.: prestada a engorde).' }) +
    (h ? '' : '<div class="campo"><label for="pn-d-foto">Foto (si querés)</label><input type="file" id="pn-d-foto" accept="image/*"></div>');
  let foto = null;
  const datos = await dialogo({
    titulo: h ? h.nombre : 'Agregar herramienta', cuerpo: cuerpo,
    botones: [{ texto: 'Guardar', clase: 'btn', id: 'dg-ok', valor: function () {
      if ($('pn-d-foto')) foto = $('pn-d-foto').files[0] || null;
      return { id: h ? h.id : '', panol: $('pn-d-panol').value, nombre: $('pn-d-nombre').value.trim(), marca: $('pn-d-marca').value.trim(),
               modelo: $('pn-d-modelo').value.trim(), fechaCompra: $('pn-d-fecha').value, estado: $('pn-d-estado').value, notas: $('pn-d-notas').value.trim() };
    } }, { texto: 'Volver', valor: null }],
    alAbrir: function () {
      $('pn-d-fecha').max = hoyTexto();
      const revisar = function () { $('dg-ok').disabled = $('pn-d-nombre').value.trim().length < 2; };
      $('pn-d-nombre').addEventListener('input', revisar);
      revisar();
      if (!h) $('pn-d-nombre').focus();
    }
  });
  if (!datos) return;
  aviso('Guardando…');
  const r = await api('guardarHerramienta', datos);
  if (!r.ok) { aviso(textoDeError(r), 'bad'); return editarHerramienta(h, datos); }
  ponerFichaPn(r);
  if (PN.panol !== datos.panol) { PN.panol = datos.panol; guardado.guardar(K_PANOL, PN.panol); }
  if (document.body.dataset.pantalla === 'panoles') pintarPanoles();
  aviso('Listo: se guardó ' + datos.nombre + '.');
  if (foto) {
    const a = await archivoParaMandarPn(foto, true);
    if (a) {
      aviso('Subiendo la foto…');
      const x = await apiLenta('fotoHerramienta', r.id, a);
      if (x.ok) { ponerFichaPn(x); aviso('Listo: se guardó ' + datos.nombre + ' con su foto.'); if (document.body.dataset.pantalla === 'panoles') pintarPanoles(); }
      else aviso('Se guardó ' + datos.nombre + ', pero la foto no: ' + textoDeError(x) + ' La podés poner desde su ficha.', 'bad');
    }
  }
}

/** "Eliminar" (Feli, 10/12): queda dada de baja, con el motivo y su historial. */
async function eliminarHerramienta(h) {
  const cuerpo = document.createElement('div');
  cuerpo.className = 'cuerpo pn-dlg';
  cuerpo.innerHTML = campoDlg('pn-d-motivo', '¿Por qué se elimina?', '', { area: true, max: 300, nota: 'Ej.: se rompió y no tiene arreglo, se vendió, se perdió. Queda en la lista "Dadas de baja", con su historial.' });
  const motivo = await dialogo({
    titulo: 'Eliminar ' + h.nombre, cuerpo: cuerpo,
    botones: [{ texto: '🗑 Eliminar', clase: 'btn peligro-btn', id: 'dg-ok', valor: function () { return $('pn-d-motivo').value.trim(); } }, { texto: 'Volver', valor: null }],
    alAbrir: function () {
      const revisar = function () { $('dg-ok').disabled = $('pn-d-motivo').value.trim().length < 2; };
      $('pn-d-motivo').addEventListener('input', revisar);
      revisar();
      $('pn-d-motivo').focus();
    }
  });
  if (!motivo) return;
  const r = await api('bajaHerramienta', h.id, { baja: true, motivo: motivo });
  if (!r.ok) return aviso(textoDeError(r), 'bad');
  ponerFichaPn(r);
  aviso('Listo: ' + h.nombre + ' quedó dada de baja.');
}

async function volverAPonerHerramienta(h) {
  const r = await api('bajaHerramienta', h.id, { baja: false });
  if (!r.ok) return aviso(textoDeError(r), 'bad');
  ponerFichaPn(r);
  aviso('Listo: ' + h.nombre + ' está de nuevo en el pañol.');
}

/** "＋ Cargar nueva actividad": fecha, descripción, precio y una foto o PDF (la factura o el repuesto). */
async function cargarActividadPn(h, previo) {
  const v = previo || { dia: hoyTexto(), descripcion: '', precio: '' };
  const cuerpo = document.createElement('div');
  cuerpo.className = 'cuerpo pn-dlg';
  cuerpo.innerHTML = campoDlg('pn-a-dia', 'Fecha', v.dia, { tipo: 'date' }) +
    campoDlg('pn-a-desc', 'Descripción', v.descripcion, { area: true, max: 1000, nota: 'Qué se hizo o qué se compró. Ej.: cambio de cuerda y bujía.' }) +
    campoDlg('pn-a-precio', 'Precio ($)', v.precio, { max: 20, inputmode: 'decimal', placeholder: 'Ej: 15.000' }) +
    '<div class="campo"><label for="pn-a-arch">Foto o PDF (la factura o el repuesto)</label><input type="file" id="pn-a-arch" accept="image/*,application/pdf"></div>';
  let archivo = null;
  const datos = await dialogo({
    titulo: 'Nueva actividad · ' + h.nombre, cuerpo: cuerpo,
    botones: [{ texto: 'Guardar', clase: 'btn', id: 'dg-ok', valor: function () {
      archivo = $('pn-a-arch').files[0] || null;
      return { dia: $('pn-a-dia').value, descripcion: $('pn-a-desc').value.trim(), precio: $('pn-a-precio').value.trim() };
    } }, { texto: 'Volver', valor: null }],
    alAbrir: function () {
      $('pn-a-dia').max = hoyTexto();
      const revisar = function () {
        const p = precioEscritoPn($('pn-a-precio').value);
        $('dg-ok').disabled = $('pn-a-desc').value.trim().length < 2 || !$('pn-a-dia').value || (p !== null && isNaN(p));
      };
      ['pn-a-desc', 'pn-a-precio', 'pn-a-dia'].forEach(function (id) { $(id).addEventListener('input', revisar); });
      revisar();
      $('pn-a-desc').focus();
    }
  });
  if (!datos) return;
  const envio = { id: 'AV' + nuevoId(), herramienta: h.id, dia: datos.dia, descripcion: datos.descripcion, precio: precioEscritoPn(datos.precio) };
  if (archivo) {
    envio.adjunto = await archivoParaMandarPn(archivo, false);
    if (!envio.adjunto) return cargarActividadPn(h, datos);
  }
  aviso(archivo ? 'Guardando y subiendo el archivo…' : 'Guardando…');
  const r = await apiLenta('cargarActividadHerr', envio);
  if (!r.ok) { aviso(textoDeError(r), 'bad'); return cargarActividadPn(h, datos); }
  ponerFichaPn(r);
  aviso('Listo: se cargó la actividad.');
}

async function quitarActividadPn(h, a) {
  if (!a) return;
  const si = await dialogo({ titulo: '¿Quitar esta actividad?', texto: diaPn(a.dia) + ': ' + a.descripcion + (a.precio !== null ? ' (' + plataPn(a.precio) + ')' : ''),
    botones: [{ texto: 'Quitar', clase: 'btn peligro-btn', valor: true }, { texto: 'Volver', valor: null }] });
  if (!si) return;
  const r = await api('quitarActividadHerr', a.id);
  if (!r.ok) return aviso(textoDeError(r), 'bad');
  ponerFichaPn(r);
  aviso('Listo: se quitó la actividad.');
}
