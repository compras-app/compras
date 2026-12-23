'use strict';
/* ============================================================
   BASE DE LA APP DESCARGADA: el servidor, lo guardado en el
   dispositivo, la bandeja de salida, la navegación y los avisos.
   Lo usan login.js y pantallas.js.
   La app abre sin señal (sw.js) con lo último que guardó. Lo que
   cambia datos va a la bandeja de salida y se manda solo cuando hay
   señal; cada envío lleva un número único, así un reintento no se
   procesa dos veces en el servidor (recordarEnvio_ en Api.js).
   ============================================================ */

const API = location.hostname === 'localhost'
  ? location.origin + '/exec'     // servidor de prueba en la compu de Claude: corre el mismo código del Apps Script
  : 'https://howlgipawqkwkctxpoon.supabase.co/functions/v1/api?forceFunctionRegion=sa-east-1';   // Supabase (Fase 5, desde el 13/10)
const FORMULARIO = new URL('../pedido/', document.currentScript.src).href;   // "Nuevo pedido"
// Apartados de la app (Fase extra): Compras (el tablero) y Transferencias (el Programa de Compras)
const APARTADOS = {
  compras: { nombre: 'Compras', url: new URL('../', document.currentScript.src).href },
  transferencias: { nombre: 'Transferencias', url: new URL('../transferencias/', document.currentScript.src).href },
  // Fase 6, Paso 4: Contabilidad vive en la misma página que Compras, con sus propias pestañas (contabilidad.js)
  contabilidad: { nombre: 'Contabilidad', url: new URL('../?ap=contabilidad', document.currentScript.src).href }
};
/* El mismo tamaño en todas las compus (Feli, 29/10): con la escala de Windows (125 %, 150 %) o el zoom del navegador, las
   tarjetas se veían más grandes y entraba menos. En la compu (mouse) la app compensa esa escala y además queda un 5 % más
   chica, para que entren más tarjetas, como en Trello. En el celular y la tablet no cambia nada. --z es ese factor (el CSS lo
   usa para las alturas con 100dvh); lo que se ubica con coordenadas de la pantalla divide por zoomApp(). */
function calcularZoomApp() {
  if (!(window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches)) return 1;
  const dpr = window.devicePixelRatio || 1;
  const base = /Windows/i.test(navigator.userAgent) ? 1 : (dpr >= 1.5 ? 2 : 1);     // Windows al 100 % = 1; Mac con retina = 2
  let f = Math.max(0.6, Math.min(1.4, base / dpr));
  if (Math.abs(f - 1) < 0.03) f = 1;
  return Math.round(f * 0.95 * 1000) / 1000;
}
let _zoomApp = 1;
function zoomApp() { return _zoomApp; }
function aplicarZoomApp() {
  const f = calcularZoomApp();
  if (f === _zoomApp && document.documentElement.style.zoom) return;
  _zoomApp = f;
  document.documentElement.style.zoom = f === 1 ? '' : String(f);
  document.documentElement.style.setProperty('--z', String(f));
}
aplicarZoomApp();
window.addEventListener('resize', aplicarZoomApp);           // el zoom del navegador cambia la escala y avisa con un resize

const K_APARTADO = 'compras_apartado';     // el último que se abrió en este dispositivo: la app vuelve a ese
const VERSION_APP = 'c988661996';            // subir-pagina.sh pone acá la misma huella que en sw.js
const LIMITE_MS = 25000;              // tiempo límite por llamada: nunca queda "cargando" para siempre

// Claves de lo guardado en el dispositivo. compras_token y compras_desde son las
// mismas que usaba la página vieja: quien ya había entrado sigue adentro.
const K = {
  token: 'compras_token', desde: 'compras_desde', inicio: 'compras_inicio',
  usuarios: 'compras_usuarios', css: 'compras_css', bandeja: 'compras_bandeja',
  cssMio: 'compras_css_mio', estilo: 'compras_estilo',   // el color y el estilo de tablero que eligió cada uno (Paso 6)
  error: 'compras_error'   // la última respuesta rara del servidor (se ve en Tu cuenta)
};
/** La foto de un archivo (adjunto, foto del pedido o del chat), del ancho pedido, para verla adentro de la app. */
function urlMiniatura(id, ancho) { return 'https://howlgipawqkwkctxpoon.supabase.co/storage/v1/object/public/archivos/' + encodeURIComponent(id); }

/* ---------- Al instante (Fase 5): la base avisa por Supabase Realtime cuando algo cambia ----------
   El aviso no trae datos (solo qué cambió: tablero, chats o notificaciones, y la versión nueva); lo nuevo se pide
   como siempre, con la sesión. Mientras el canal está vivo, las pantallas no preguntan cada pocos segundos. Si se
   corta, vuelven a preguntar y el canal se reconecta solo. Vacío (null): sin canal, como antes. */
// La clave "publishable" es pública a propósito: no deja leer ninguna tabla (todas tienen las reglas de acceso cerradas)
/* Unidad de la cantidad pedida (Feli, 22/10): las mismas que UNIDADES_PEDIDO de Datos.js. '' = Unidad (la de siempre). */
const UNIDADES_PEDIDO = [['', 'Unidad'], ['kg', 'Kilos'], ['g', 'Gramos'], ['l', 'Litros'], ['ml', 'Mililitros'], ['m', 'Metros'], ['m2', 'Metros cuadrados'],
                         ['cm', 'Centímetros'], ['par', 'Par'], ['juego', 'Juego'], ['docena', 'Docena'], ['pack', 'Pack'], ['caja', 'Caja'], ['bolsa', 'Bolsa']];
                         // Pack, Caja y Bolsa: Feli, 22/10; Litros, Mililitros, Metros cuadrados y Juego: 23/10
const UNIDADES_EN_PALABRAS = { m2: ['m²', 'm²'], par: ['par', 'pares'], juego: ['juego', 'juegos'], docena: ['docena', 'docenas'], pack: ['pack', 'packs'], caja: ['caja', 'cajas'],
                               bolsa: ['bolsa', 'bolsas'] };
function opcionesUnidad(elegida) {
  return UNIDADES_PEDIDO.map(function (u) { return '<option value="' + u[0] + '"' + (u[0] === (elegida || '') ? ' selected' : '') + '>' + u[1] + '</option>'; }).join('');
}
function nombreUnidad(u) { const x = UNIDADES_PEDIDO.filter(function (v) { return v[0] === (u || ''); })[0]; return x ? x[1].toLowerCase() : String(u); }
/** "20", "20 kg", "1 par", "3 pares", "2 docenas" (como cantidadConUnidad_ de Datos.js). */
function cantidadConUnidad(cantidad, unidad) {
  const c = String(cantidad === undefined || cantidad === null ? '' : cantidad).trim(), u = unidad || '';
  if (!c || !u) return c;
  const pal = UNIDADES_EN_PALABRAS[u];
  if (pal) return c + ' ' + pal[Number(c.replace(',', '.')) === 1 ? 0 : 1];
  return c + ' ' + u;
}
const TIEMPO_REAL = { url: 'wss://howlgipawqkwkctxpoon.supabase.co/realtime/v1/websocket', clave: 'sb_publishable_TkZ5kj7eRjCNwZpE0bwQQw_jppnoXFq' };
const TR = { ws: null, vivo: false, oyentes: [], latido: null, reintento: 0, ultimo: 0 };
function alCambiar(fn) { TR.oyentes.push(fn); }
function tiempoRealVivo() { return TR.vivo && Date.now() - TR.ultimo < 70000; }
function avisarCambio(c) { TR.oyentes.forEach(function (fn) { try { fn(c); } catch (e) { console.error(e); } }); }
function conectarTiempoReal() {
  if (!TIEMPO_REAL || TR.ws || !window.WebSocket) return;
  let ws, n = 0;
  try { ws = new WebSocket(TIEMPO_REAL.url + '?apikey=' + encodeURIComponent(TIEMPO_REAL.clave) + '&vsn=1.0.0'); } catch (e) { return; }
  TR.ws = ws;
  const mandar = function (o) { try { ws.send(JSON.stringify(Object.assign({ ref: String(++n) }, o))); } catch (e) { /* se reconecta */ } };
  ws.onopen = function () {
    mandar({ topic: 'realtime:compras', event: 'phx_join', payload: { config: { broadcast: { self: false }, private: false } } });
    TR.latido = setInterval(function () { mandar({ topic: 'phoenix', event: 'heartbeat', payload: {} }); }, 25000);
  };
  ws.onmessage = function (m) {
    let d;
    try { d = JSON.parse(m.data); } catch (e) { return; }
    TR.ultimo = Date.now();
    if (d.event === 'phx_reply' && d.topic === 'realtime:compras' && d.payload && d.payload.status === 'ok' && !TR.vivo) {
      TR.vivo = true; TR.reintento = 0;
      avisarCambio({ que: 'conectado' });            // lo que cambió mientras estaba cortado
    }
    if (d.event === 'broadcast' && d.payload && d.payload.event === 'cambio') avisarCambio(d.payload.payload || {});
  };
  ws.onclose = function () {
    clearInterval(TR.latido);
    TR.ws = null; TR.vivo = false;
    setTimeout(conectarTiempoReal, Math.min(60000, 2000 * Math.pow(2, TR.reintento++)));
  };
  ws.onerror = function () { try { ws.close(); } catch (e) { /* ya estaba cerrado */ } };
}
window.addEventListener('online', function () { if (TR.ws && !tiempoRealVivo()) { try { TR.ws.close(); } catch (e) {} } });

/* Fase 5 (Feli, 10/10): para Reportes → Flujo, cada vez que alguien vuelve a la app después de 10 minutos o más sin
   mirarla cuenta como una apertura (abrirla de cero ya lo cuenta inicioApp). */
let ocultaDesde = 0;
document.addEventListener('visibilitychange', function () {
  if (document.hidden) { ocultaDesde = Date.now(); return; }
  if (ocultaDesde && Date.now() - ocultaDesde >= 10 * 60000 && APP.token) api('anotarUso');
  ocultaDesde = 0;
});

const APP = { token: null, yo: null, config: null, actualizado: null, enLinea: true };

const $ = function (id) { return document.getElementById(id); };

/** Los apartados que ve cada uno (inicioApp). Un servidor viejo no los manda: solo Compras, como siempre. */
function misApartados(yo) {
  return yo && Array.isArray(yo.apartados) ? yo.apartados : ['compras'];
}

/** La barrita "Compras | Transferencias": solo si ve más de uno. actual = el apartado de esta página. */
function pintarApartados(cont, yo, actual) {
  if (!cont) return;
  const ap = misApartados(yo);
  cont.hidden = ap.length < 2;
  cont.innerHTML = '';
  ap.forEach(function (id) {
    const a = document.createElement('a');
    a.textContent = APARTADOS[id].nombre;
    a.href = APARTADOS[id].url;
    if (id === actual) a.setAttribute('aria-current', 'page');
    a.addEventListener('click', function () { guardado.guardar(K_APARTADO, id); });
    cont.appendChild(a);
  });
}

/* ---------- Guardado en el dispositivo (con try: puede fallar en modo privado) ---------- */
const guardado = {
  leer(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  guardar(k, v) { try { localStorage.setItem(k, v); return localStorage.getItem(k) === v; } catch (e) { return false; } },
  borrar(k) { try { localStorage.removeItem(k); } catch (e) {} },
  leerJSON(k, def) {
    const v = this.leer(k);
    if (v === null) return def;
    try { return JSON.parse(v); } catch (e) { return def; }
  },
  guardarJSON(k, v) { return this.guardar(k, JSON.stringify(v)); }
};

/** Número único (para los envíos y los renglones de la bandeja). */
function nuevoId() {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let r = '';
  const b = new Uint8Array(10);
  (window.crypto || window.msCrypto).getRandomValues(b);
  b.forEach(function (x) { r += a[x % a.length]; });
  return 'A' + Date.now().toString(36).toUpperCase() + '-' + r;
}

/* ---------- Servidor ---------- */

/**
 * Llama a una función de Api.js (por doPost). Devuelve su respuesta
 * ({ok, ...}). Si no hay señal o no contesta a tiempo, falla con
 * e.sinRed; si contesta algo que no es JSON, con e.servidor.
 * Google a veces contesta con su propia página de error (sobre todo al
 * "despertar"): en ese caso reintenta solo, con el mismo número de envío,
 * así un cambio no se repite (recordarEnvio_ en Api.js).
 */
async function llamar(fn, args, id, opciones) {
  id = id || nuevoId();
  const limite = (opciones && opciones.limiteMs) || LIMITE_MS;
  const esperas = [1500, 4000];
  let otraVez = !!LECTURAS[fn];   // Paso 8: una lectura que Google no pudo atender se pide solo una vez más
  for (let intento = 0; ; intento++) {
    let r;
    try {
      r = await llamarUnaVez(fn, args, id, limite);
    } catch (e) {
      if (!e.servidor || intento >= esperas.length) throw e;
      await new Promise(function (ok) { setTimeout(ok, esperas[intento]); });
      continue;
    }
    if (r && r.reintentar && otraVez) { otraVez = false; await new Promise(function (ok) { setTimeout(ok, 2000); }); continue; }
    return r;
  }
}

/* Paso 8 (Feli, 2026-10-09): lo que solo trae datos para mirar. Si Google no pudo, se pide otra vez; si tardó
   demasiado, se dice eso (no "poca señal"). Un cambio que tardó puede haberse hecho igual: se avisa. */
const LECTURAS = { getTablero: 1, getTarjeta: 1, getTarea: 1, getServicios: 1, getTareas: 1, getNotificaciones: 1, getChats: 1, getChat: 1,
  getPersonas: 1, getAjustes: 1, getProveedoresAdmin: 1, getPadronAdmin: 1, buscarPedidos: 1, datosCotizar: 1, datosCompraManual: 1,
  datosTransferencias: 1, listarPedidosGranja: 1, leerPedidoGranja: 1, ultimasExistencias: 1, getConsumoMensual: 1, buscarHistorialTransf: 1, verHistorialTransf: 1, datosProductos: 1,
  versionChats: 1, versionTablero: 1, audioChat: 1, verArchivo: 1, cuadroComparativo: 1, inicioApp: 1, datosFormulario: 1, getVelocidad: 1, getFacturasImprimir: 1, getMailsFacturas: 1, getTableroFacturas: 1, getDocumento: 1, comprasParaFactura: 1, getOrdenesDocumentos: 1, facturasParaOrden: 1, getPanoles: 1, getHerramienta: 1, getDatosEnBruto: 1 };
const MSJ_LENTO = 'El servidor está tardando en contestar. Probá de nuevo en un momento.';
const MSJ_LENTO_CAMBIO = 'El servidor tardó demasiado en contestar. Puede que se haya hecho igual: fijate antes de repetirlo.';

/* Lo que falló en este teléfono (sin señal, Google tardó, respuesta rara) queda guardado y se manda solo cuando
   vuelve la señal: así Admin → "Velocidad y errores" sabe si fue la señal o Google (Paso 8). */
const K_FALLAS = 'compras_fallas';
let mandandoFallas = 0;
function anotarFallaTelefono(fn, tipo, ms) {
  if (fn === 'reportarFallas') return;
  const l = guardado.leerJSON(K_FALLAS, []);
  l.push({ cuando: new Date().toISOString(), fn: fn, tipo: tipo, ms: ms, pantalla: location.pathname.split('/').filter(Boolean).slice(-1)[0] || '' });
  guardado.guardarJSON(K_FALLAS, l.slice(-100));
}
/* Y cuánto tardó cada llamada vista desde el teléfono (lo que ve la persona: Google despertando, su costo fijo y lo nuestro).
   Se junta por función y se manda con las fallas, como una "falla" de tipo tiempo. */
const K_TIEMPOS = 'compras_tiempos';
function anotarTiempoTelefono(fn, ms) {
  if (fn === 'reportarFallas') return;
  const t = guardado.leerJSON(K_TIEMPOS, {});
  const x = t[fn] || (t[fn] = [0, 0, 0]);
  x[0]++; x[1] += ms; x[2] = Math.max(x[2], ms);
  guardado.guardarJSON(K_TIEMPOS, t);
}
function mandarFallasTelefono() {
  const t = guardado.leerJSON(K_TIEMPOS, {});
  if (Object.keys(t).length && Date.now() - mandandoFallas >= 60000) {
    guardado.borrar(K_TIEMPOS);
    const l0 = guardado.leerJSON(K_FALLAS, []);
    Object.keys(t).forEach(function (fn) { l0.push({ cuando: new Date().toISOString(), fn: fn, tipo: 'tiempo', ms: t[fn][1], veces: t[fn][0], max: t[fn][2] }); });
    guardado.guardarJSON(K_FALLAS, l0.slice(-150));
  }
  const l = guardado.leerJSON(K_FALLAS, []);
  if (!l.length || !APP.token || Date.now() - mandandoFallas < 60000) return;
  mandandoFallas = Date.now();
  llamarUnaVez('reportarFallas', [APP.token, l], nuevoId(), LIMITE_MS).then(function (r) {
    if (!r || !r.ok) return;
    const ahora = guardado.leerJSON(K_FALLAS, []);     // las que se anotaron mientras tanto quedan
    guardado.guardarJSON(K_FALLAS, ahora.slice(l.length));
  }).catch(function () {});
}

/** Una sola llamada. Sin cabeceras propias: así el navegador no pide permiso antes (CORS). */
async function llamarUnaVez(fn, args, id, limite) {
  const ctl = window.AbortController ? new AbortController() : null;
  const vence = setTimeout(function () { if (ctl) ctl.abort(); }, limite);
  const t0 = Date.now();
  let resp;
  try {
    resp = await fetch(API, {
      method: 'POST', cache: 'no-store', signal: ctl ? ctl.signal : undefined,
      body: JSON.stringify({ fn: fn, args: args || [], id: id, t: Date.now() })   // t: para ver si llegó tarde al servidor (Feli, 13/11)
    });
  } catch (e) {
    // Si se cortó por tiempo, hay conexión pero Google está tardando: no es "poca señal"
    const lento = e && e.name === 'AbortError';
    // Paso 8 (Feli, 2026-10-09: "dice sin señal y estoy al lado del router"): si Google falla antes de llegar a la app,
    // el navegador solo dice "no se pudo". Se prueba si hay internet; si hay, fue Google, no la señal.
    const google = !lento && await hayInternet();
    if (!lento && !google) conexion(false);
    anotarFallaTelefono(fn, lento ? 'lento' : google ? 'google' : 'senal', Date.now() - t0);
    const x = new Error(lento ? 'El servidor tardó demasiado' : google ? 'El servidor no contestó' : 'sin señal');
    x.sinRed = true; x.lento = lento; x.google = google; throw x;
  } finally { clearTimeout(vence); }
  conexion(true);
  const texto = await resp.text().catch(function () { return ''; });
  try {
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const r = JSON.parse(texto);
    anotarTiempoTelefono(fn, Date.now() - t0);
    setTimeout(mandarFallasTelefono, 0);
    return r;
  } catch (e) {
    anotarFallaTelefono(fn, 'raro', Date.now() - t0);
    // Se guarda para verlo en Tu cuenta (sirve para saber qué contestó Google)
    guardado.guardarJSON(K.error, { cuando: new Date().toISOString(), fn: fn,
                                    detalle: e.message + ' · ' + texto.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) });
    const x = new Error('respuesta rara del servidor: ' + e.message); x.servidor = true; throw x;
  }
}

/** ¿Hay internet? Una consulta mínima a nuestra propia página (sin la guarda del teléfono: HEAD no pasa por sw.js). */
async function hayInternet() {
  if (navigator.onLine === false) return false;
  const ctl = window.AbortController ? new AbortController() : null;
  const vence = setTimeout(function () { if (ctl) ctl.abort(); }, 5000);
  try {
    await fetch(location.origin + '/?senal=' + Date.now(), { method: 'HEAD', cache: 'no-store', signal: ctl ? ctl.signal : undefined });
    return true;
  } catch (e) { return false; }
  finally { clearTimeout(vence); }
}

/** Lo que devuelven api() y apiLenta() cuando la llamada no llegó a contestar. */
function respuestaDeFalla(fn, e) {
  if (e.servidor) return { ok: false, error: 'Error del servidor. Probá de nuevo en un rato.' };
  if (e.lento) return { ok: false, lento: true, error: LECTURAS[fn] ? MSJ_LENTO : MSJ_LENTO_CAMBIO };
  if (e.google) return { ok: false, google: true, error: 'El servidor no contestó. Probá de nuevo en un momento.' };
  return { ok: false, sinConexion: true, error: 'Hay poca señal y no se pudo. Probá de nuevo en un rato.' };
}

/** Como api(), con más tiempo (leer un presupuesto, traer un archivo grande): las demás llamadas cortan a los 25 s. */
async function apiLenta(fn) {
  const args = [APP.token].concat(Array.prototype.slice.call(arguments, 1));
  try {
    const r = await llamar(fn, args, null, { limiteMs: 150000 });
    if (r && r.sinSesion) sesionPerdida(r.error);
    return r;
  } catch (e) {
    return respuestaDeFalla(fn, e);
  }
}

/**
 * Llama a una función de Api.js con la llave como primer parámetro.
 * Si la llave dejó de valer (revocada, usuario inactivo), vuelve sola al
 * login. Nunca falla: sin señal resuelve {ok:false, sinConexion:true}.
 */
async function api(fn) {
  const args = [APP.token].concat(Array.prototype.slice.call(arguments, 1));
  try {
    const r = await llamar(fn, args);
    if (r && r.sinSesion) sesionPerdida(r.error);
    return r;
  } catch (e) {
    return respuestaDeFalla(fn, e);
  }
}

/**
 * Actualización optimista: aplicar() cambia la pantalla ya, sin esperar al
 * servidor. Si el servidor dice que no, revertir() la deja como estaba y
 * aparece un aviso. (Los cambios que tienen que llegar aunque no haya
 * señal van por la bandeja de salida.)
 */
async function optimista(aplicar, revertir, fn) {
  const args = Array.prototype.slice.call(arguments, 2);
  aplicar();
  const r = await api.apply(null, args);
  if (!r.ok) {
    revertir();
    if (!r.sinSesion) aviso(r.error, 'bad');
  }
  return r;
}

/* ---------- Bandeja de salida ----------
   Cada renglón: {clave, id, fn, args, token, texto, creado, intentos}.
   clave identifica el renglón; id es el número de envío que va al servidor
   (en un reintento se repite a propósito, por eso no sirve como clave).
   La llave va en el renglón: un cierre de sesión sin señal se manda igual
   aunque en el dispositivo ya no esté la llave. */
const bandeja = {
  enviando: false,
  alTerminar: null,     // function (renglon, respuesta): la pantalla que la necesite
  lista() { return guardado.leerJSON(K.bandeja, []); },
  pendientes() { return this.lista().length; },
  guardarLista(l) { guardado.guardarJSON(K.bandeja, l); pintarSinRed(); },
  /** Devuelve la clave del renglón (sirve para sacarlo si todavía no se mandó, ej. "Deshacer"). */
  agregar(fn, args, texto) {
    // Entrar como (Feli, 2/11): mirando como otra persona no se guarda nada
    if (mirandoComo()) {
      const t = '👤 Estás viendo como ' + mirandoComo().nombre + ': no se guarda nada.';
      try { aviso(t, 'bad'); } catch (e) { alert(t); }          // Transferencias no tiene el cartelito de avisos
      return null;
    }
    const l = this.lista();
    const clave = nuevoId();
    l.push({ clave: clave, id: nuevoId(), fn: fn, args: args || [], token: APP.token,
             texto: texto || fn, creado: new Date().toISOString(), intentos: 0 });
    this.guardarLista(l);
    this.procesar();
    return clave;
  },
  /** true si el renglón sigue esperando (no se mandó todavía). */
  pendiente(clave) { return this.lista().some(function (x) { return x.clave === clave; }); },
  quitar(clave) { this.guardarLista(this.lista().filter(function (x) { return x.clave !== clave; })); },
  /**
   * Manda lo pendiente, en orden. Varios juntos en un solo viaje ('lote' en
   * Api.js): cada viaje a Google tarda unos segundos. Sin señal (o si Google
   * tarda demasiado) para y se reintenta después, con los mismos números.
   */
  async procesar() {
    if (this.enviando) return;
    this.enviando = true;
    pintarSinRed();
    try {
      while (true) {
        const tanda = this.lista().slice(0, 20);
        if (!tanda.length) break;
        let respuestas;
        try {
          if (tanda.length === 1) {
            respuestas = [await llamar(tanda[0].fn, [tanda[0].token].concat(tanda[0].args), tanda[0].id, { limiteMs: 60000 })];
          } else {
            const r = await llamar('lote', [tanda.map(function (m) { return { fn: m.fn, args: [m.token].concat(m.args), id: m.id }; })],
                                   null, { limiteMs: 90000 });
            if (r && r.reintentar) { const x = new Error('Google no pudo'); x.sinRed = true; throw x; }   // Paso 8: queda para después
            if (!r.ok || !Array.isArray(r.respuestas)) { const x = new Error(r.error || 'lote'); x.servidor = true; throw x; }
            respuestas = r.respuestas;
          }
        } catch (e) {
          if (e.sinRed) break;                          // sin señal o muy lento: se reintenta después, en orden
          // El servidor contestó algo raro: se reintenta, pero no para siempre
          const l = this.lista(), x = l.find(function (y) { return y.clave === tanda[0].clave; });
          if (x && ++x.intentos < 5) { this.guardarLista(l); break; }
          respuestas = tanda.map(function () { return { ok: false, error: 'el servidor no lo aceptó' }; });
        }
        const self = this;
        let otraVez = false;
        tanda.forEach(function (m, i) {
          const r = respuestas[i] || { ok: false, error: 'sin respuesta' };
          // Paso 8: Google no pudo o había muchos cambios a la vez: queda en la bandeja y se reintenta solo después
          if (r.reintentar) {
            const l = self.lista(), x = l.find(function (y) { return y.clave === m.clave; });
            if (x && ++x.intentos < 12) { self.guardarLista(l); otraVez = true; return; }
          }
          self.quitar(m.clave);
          if (!r.ok && !r.sinSesion) noAplicado(m.texto, r.error);
          if (r.sinSesion && APP.token === m.token) sesionPerdida(r.error);
          if (self.alTerminar) self.alTerminar(m, r);
        });
        if (otraVez) break;
      }
    } finally {
      this.enviando = false;
      pintarSinRed();
    }
  }
};

/* ---------- Cambios que no se aplicaron ----------
   Pedido de Feli: si un cambio hecho sin señal no se aplica (ej. otro admin
   movió la tarjeta mientras tanto), el aviso queda guardado aunque se cierre
   la app, y se muestra al abrirla hasta que se toque "Entendido". */
const K_NO_APLICADOS = 'compras_no_aplicados';
function noAplicado(texto, motivo) {
  const l = guardado.leerJSON(K_NO_APLICADOS, []);
  l.push({ texto: texto, motivo: motivo || '', cuando: new Date().toISOString() });
  guardado.guardarJSON(K_NO_APLICADOS, l.slice(-30));
  mostrarNoAplicados();
}
function mostrarNoAplicados() {
  const cont = $('no-aplicados');
  if (!cont) return;
  const l = guardado.leerJSON(K_NO_APLICADOS, []);
  if (!l.length || $('app').hidden) { cont.hidden = true; return; }
  $('na-lista').innerHTML = '';
  l.forEach(function (x) {
    const li = document.createElement('li');
    const b = document.createElement('b'); b.textContent = 'No se pudo ' + x.texto + '.';
    const m = document.createElement('span'); m.textContent = ' ' + x.motivo;
    const c = document.createElement('small');
    c.textContent = new Date(x.cuando).toLocaleString('es-AR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
    li.append(b, m, c);
    $('na-lista').appendChild(li);
  });
  $('na-titulo').textContent = l.length === 1 ? 'Un cambio no se aplicó' : l.length + ' cambios no se aplicaron';
  cont.hidden = false;
}
if ($('na-ok')) $('na-ok').addEventListener('click', function () {
  guardado.borrar(K_NO_APLICADOS);
  $('no-aplicados').hidden = true;
});

/* ---------- Señal ---------- */
function conexion(hay) {
  if (APP.enLinea === hay) return;
  APP.enLinea = hay;
  pintarSinRed();
  if (hay && bandeja.pendientes()) setTimeout(function () { bandeja.procesar(); }, 0);   // volvió la señal: sale ya lo que esperaba
  if (window.alCambiarLaSenal) alCambiarLaSenal(hay);
}

/**
 * El aviso de debajo de la barra: poca señal, o cambios esperando para
 * mandarse. Tiene que tranquilizar (pedido de Feli): la app sigue andando
 * y lo que se haga se manda solo; nunca "no anda" ni "sin conexión".
 */
function pintarSinRed() {
  const el = $('sinred');
  if (!el) return;
  const n = bandeja.pendientes(), m = APP.pedidosPendientes || 0, a = APP.adjuntosPendientes || 0;
  const que = [m ? (m === 1 ? '1 pedido' : m + ' pedidos') : '', a ? (a === 1 ? '1 adjunto' : a + ' adjuntos') : '',
               n ? (n === 1 ? '1 cambio' : n + ' cambios') : '']
                .filter(Boolean).join(' y ').replace(/ y (?=.* y )/, ', ');
  const varios = n + m + a > 1;
  let texto = '';
  if (!APP.enLinea) {
    texto = que ? '📶 Poca señal. ' + que + (varios ? ' guardados: se mandan solos' : ' guardado: se manda solo') + ' cuando vuelva la señal.'
                : '📶 Poca señal. Podés seguir usando la app: lo que hagas se manda solo cuando vuelva la señal.';
    // Si lo que se ve es viejo, que se sepa
    if (APP.actualizado && Date.now() - new Date(APP.actualizado) > 5 * 60000) texto += ' Lo que ves es de ' + hace(APP.actualizado) + '.';
  }   // con señal no se muestra nada: los cambios se ven al instante y se mandan por detrás (pedido de Feli)
  el.textContent = texto;
  el.hidden = !texto;
  // El tablero ocupa el alto que queda: necesita saber cuánto mide este aviso
  document.documentElement.style.setProperty('--alto-aviso', el.hidden ? '0px' : el.offsetHeight + 'px');
}

function hace(iso) {
  const min = Math.round((Date.now() - new Date(iso)) / 60000);
  if (min < 1) return 'recién';
  if (min < 60) return 'hace ' + min + ' min';
  const h = Math.round(min / 60);
  if (h < 24) return 'hace ' + h + (h === 1 ? ' hora' : ' horas');
  const d = Math.round(h / 24);
  return 'hace ' + d + (d === 1 ? ' día' : ' días');
}

/* ---------- Avisos ---------- */
let timerAviso = null;
function aviso(texto, tipo) {
  const el = $('toast');
  el.textContent = texto;
  el.className = 'toast' + (tipo ? ' ' + tipo : '');
  clearTimeout(timerAviso);
  el.hidden = !texto;                    // sin texto: se esconde (antes quedaba una barra blanca vacía)
  if (!texto) return;
  timerAviso = setTimeout(function () { el.hidden = true; }, tipo === 'bad' ? 6000 : 3000);
}

/** Estado dentro de un formulario (login y otras pantallas). */
function estado(id, texto, tipo) {
  const el = $(id);
  el.hidden = !texto;
  el.textContent = texto || '';
  el.className = 'estado ' + (tipo || 'bad');
}

/* ---------- Navegación ----------
   Cada pantalla se registra con pantalla(id, {titulo, tab, alMostrar}).
   ir(id, datos) cambia de pestaña; abrir(id, datos) apila una pantalla
   (ej. el detalle de un pedido) y muestra el botón Volver. */
const PANTALLAS = {};
const pila = [];

function pantalla(id, def) { PANTALLAS[id] = def; }

function mostrarPantalla(id, datos) {
  const def = PANTALLAS[id];
  if (!def) return;
  Object.keys(PANTALLAS).forEach(function (p) { $('s-' + p).hidden = p !== id; });
  document.body.dataset.pantalla = id;          // para estilos por pantalla (ej. el tablero usa todo el ancho)
  $('b-titulo').textContent = def.titulo;
  $('b-volver').hidden = pila.length < 2;
  document.querySelectorAll('.tabs .tab[data-tab]').forEach(function (t) {
    if (t.dataset.tab === (def.tab === undefined ? id : def.tab)) t.setAttribute('aria-current', 'page');
    else t.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
  if (def.alMostrar) def.alMostrar(datos || {});
}

function ir(id, datos) {
  pila.length = 0;
  pila.push({ id: id, datos: datos });
  mostrarPantalla(id, datos);
}

function abrir(id, datos) {
  pila.push({ id: id, datos: datos });
  mostrarPantalla(id, datos);
}

function volver() {
  if (pila.length < 2) return;
  pila.pop();
  const anterior = pila[pila.length - 1];
  mostrarPantalla(anterior.id, anterior.datos);
}

/* ---------- Dispositivo (para App_Sesiones) ---------- */
function dispositivo() {
  const ua = navigator.userAgent;
  const so = /iPhone|iPad|iPod/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android'
           : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : 'Otro';
  const nav = /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /EdgA?\//.test(ua) ? 'Edge'
            : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox'
            : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
  return so + ' · ' + nav + (instalada() ? ' (app instalada)' : '');
}

function instalada() {
  try { return !!navigator.standalone || matchMedia('(display-mode: standalone)').matches; } catch (e) { return false; }
}

/* ---------- Guardar la app en el dispositivo (sw.js) y actualizarla ----------
   Cuando hay una versión nueva, sw.js la guarda por detrás. Se recarga
   sola la próxima vez que se vuelve a la app, salvo en medio de entrar. */
let hayVersionNueva = false;
const RAIZ_APP = new URL('../', document.currentScript.src).href;   // .../compras/ (base.js está en js/)
if ('serviceWorker' in navigator) {
  const yaHabia = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register(RAIZ_APP + 'sw.js', { scope: RAIZ_APP }).catch(function () {});
  navigator.serviceWorker.addEventListener('controllerchange', function () { if (yaHabia) hayVersionNueva = true; });
}

/* ---------- Reintentos: al volver la señal, al volver a la app y cada 15 s si hay pendientes ---------- */
window.addEventListener('online', function () { bandeja.procesar(); if (window.alVolverLaSenal) alVolverLaSenal(); });
window.addEventListener('offline', function () { conexion(false); });
document.addEventListener('visibilitychange', function () {
  if (document.hidden) return;
  if (hayVersionNueva && !(window.enMedioDeEntrar && enMedioDeEntrar()) && !bandeja.enviando) return location.reload();
  bandeja.procesar();
  if (window.alVolverALaApp) alVolverALaApp();
});
// Sin señal se prueba cada 5 s (así apenas vuelve, se manda); con señal, cada 15 s
let vueltasReintento = 0;
setInterval(function () {
  vueltasReintento++;
  if (document.hidden) return;
  if (bandeja.pendientes()) { if (!APP.enLinea || vueltasReintento % 3 === 0) bandeja.procesar(); }
  // Con el aviso de poca señal puesto y nada para mandar: se prueba si volvió (así el aviso se va solo)
  else if (!APP.enLinea && vueltasReintento % 2 === 0) llamar('ping', []).catch(function () {});
}, 5000);

/* ---------- Sin zoom con los dedos (pedido de Feli: que no se agrande sin querer) ----------
   El iPhone ignora "user-scalable=no"; esto frena el pellizco en Safari. */
['gesturestart', 'gesturechange'].forEach(function (ev) {
  document.addEventListener(ev, function (e) { e.preventDefault(); }, { passive: false });
});
document.addEventListener('touchmove', function (e) { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });


/* ============================================================
   ENTRAR COMO (Feli, 2/11)
   Solo Feli (ver_como en el servidor): desde Tu cuenta entra a la app como otra persona para ver lo que ve ella. Es una
   sesión de esa persona, solo para mirar (el servidor frena todo lo que cambie algo) y por dos horas. La llave propia
   queda guardada aparte (compras_token_mio) y "Volver a mí" la pone de nuevo. Al cambiar, se borra lo que quedó
   guardado de la otra persona (tablero, tarjetas, chats…), así no se mezcla.
   ============================================================ */
const K_TOKEN_MIO = 'compras_token_mio';
const GUARDADO_DE_LA_PERSONA = ['compras_inicio', 'compras_desde', 'compras_tablero', 'compras_tarjetas', 'compras_contable', 'compras_chats',
  'compras_notificaciones', 'compras_servicios', 'compras_tareas', 'compras_tr_datos', 'compras_tr_enviados', 'compras_css_mio', 'compras_estilo',
  'compras_formulario'];

/** {nombre, quien, hasta} si se está mirando como otra persona; si no, null. */
function mirandoComo() {
  const yo = (typeof APP !== 'undefined' && APP.yo) || (guardado.leerJSON(K.inicio, {}) || {}).yo;
  return yo && yo.como ? { nombre: yo.nombre, quien: yo.como.quien, hasta: yo.como.hasta } : null;
}
function clavesDeLaPersona() {
  let l = GUARDADO_DE_LA_PERSONA.slice();
  try { l = l.concat(Object.keys(localStorage).filter(function (k) { return k.indexOf('compras_chat_') === 0; })); } catch (e) {}
  return l;
}
function borrarGuardadoDeLaPersona() {
  clavesDeLaPersona().forEach(function (k) { guardado.borrar(k); });
}
/* Feli (2/11): al volver, Transferencias quedó sin la lista de envíos y sin su color hasta que llegó lo del servidor.
   Ahora lo propio se copia aparte al entrar como otra persona y se repone al volver. */
const K_GUARDADO_MIO = 'compras_guardado_mio';
function copiarLoMio() {
  const c = {};
  clavesDeLaPersona().forEach(function (k) { const v = guardado.leer(k); if (v !== null) c[k] = v; });
  return guardado.guardarJSON(K_GUARDADO_MIO, c);
}
function reponerLoMio() {
  const c = guardado.leerJSON(K_GUARDADO_MIO, null);
  if (c) Object.keys(c).forEach(function (k) { guardado.guardar(k, c[k]); });
  guardado.borrar(K_GUARDADO_MIO);
}
/** Entra como esa persona (la llave nueva ya la dio el servidor). */
function cambiarAComo(token) {
  if (!guardado.leer(K_TOKEN_MIO)) {
    guardado.guardar(K_TOKEN_MIO, APP.token);
    if (!copiarLoMio()) guardado.borrar(K_GUARDADO_MIO);       // si no entra en el dispositivo, al volver se trae de nuevo
  }
  borrarGuardadoDeLaPersona();
  guardado.guardar(K.token, token);
  guardado.guardar(K_APARTADO, 'compras');
  location.replace(RAIZ_APP);
}
/** "Volver a mí": cierra la sesión de mirar y pone la llave propia. */
function volverAMi() {
  const mia = guardado.leer(K_TOKEN_MIO);
  if (!mia) return false;
  const de = guardado.leer(K.token);
  if (de && de !== mia) { try { llamar('salirComo', [de]); } catch (e) {} }
  borrarGuardadoDeLaPersona();
  reponerLoMio();
  guardado.guardar(K.token, mia);
  guardado.borrar(K_TOKEN_MIO);
  guardado.guardar(K_APARTADO, 'compras');
  setTimeout(function () { location.replace(RAIZ_APP); }, 300);       // que salga el aviso de cerrar la de mirar
  return true;
}
/** La franja de arriba mientras se mira como otra persona (en Compras, Transferencias y el formulario). */
function pintarFranjaComo() {
  const c = mirandoComo();
  let f = document.getElementById('franja-como');
  if (!c) { if (f) f.remove(); document.documentElement.classList.remove('mirando-como'); return; }
  if (!document.getElementById('franja-como-css')) {
    const st = document.createElement('style');
    st.id = 'franja-como-css';
    st.textContent = '#franja-como{position:fixed;top:0;left:0;right:0;z-index:9999;display:flex;gap:10px;align-items:center;justify-content:center;flex-wrap:wrap;' +
      'padding:6px 12px;background:#f2c94c;color:#1d1a12;font:600 13px/1.3 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.35)}' +
      '#franja-como button{font:inherit;font-weight:700;border:0;border-radius:999px;padding:4px 12px;background:#1d1a12;color:#f2c94c;cursor:pointer}' +
      'html.mirando-como body{padding-top:34px}';
    document.head.appendChild(st);
  }
  if (!f) {
    f = document.createElement('div');
    f.id = 'franja-como';
    document.body.insertBefore(f, document.body.firstChild);
  }
  f.innerHTML = '<span>👤 Estás viendo como <b></b> · solo para mirar</span><button type="button" id="franja-como-b">Volver a mí</button>';
  f.querySelector('b').textContent = c.nombre;
  document.documentElement.classList.add('mirando-como');
  document.getElementById('franja-como-b').onclick = function () { this.disabled = true; this.textContent = 'Volviendo…'; volverAMi(); };
}
document.addEventListener('DOMContentLoaded', pintarFranjaComo);
if (document.readyState !== 'loading') setTimeout(pintarFranjaComo, 0);

/* Feli (4/11): con el mouse (Windows), al seleccionar un texto y soltar afuera de la tarjeta o de una ventanita, se cerraba:
   el "clic" le llega al fondo, que cierra. Un clic que empezó adentro y terminó lejos es un arrastre: no cuenta. */
(function () {
  let abajo = null, x0 = 0, y0 = 0;
  document.addEventListener('mousedown', function (e) { abajo = e.target; x0 = e.clientX; y0 = e.clientY; }, true);
  document.addEventListener('click', function (e) {
    const desde = abajo;
    abajo = null;
    if (!desde || !e.detail) return;                      // un "clic" del teclado (Enter) no tiene mouse
    const lejos = Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) > 8;
    if (lejos && e.target !== desde && e.target.contains && e.target.contains(desde)) { e.stopPropagation(); e.preventDefault(); }
  }, true);
})();
