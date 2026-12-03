(async function verificarSesionCheckout() {
  const res = await fetch('/api/yo', { credentials: 'same-origin' });
  if (!res.ok) {
    window.location.href = '/login';
  }
})();

const $ = id => document.getElementById(id);

const peso = n => Number(n).toLocaleString('es-AR', {
  style: 'currency',
  currency: 'ARS'
});

const form = $('checkout-form');

let cart = null;
let processing = false;
let resumen = null;
let ultimaSolicitud = 0;
let tarjetasGuardadas = [];
let ultimaEntrega = 'retiro';

const pago = () => form.elements.pago.value;
const entrega = () => form.elements.entrega.value;

function tarjetaSeleccionada() {
  const marcada = form.querySelector('input[name="tarjeta_id"]:checked');
  return marcada ? marcada.value : 'nueva';
}

function detectarMarcaTarjeta(numero) {
  const limpio = String(numero || '').replace(/\D/g, '');
  if (!limpio) return '';

  if (/^4/.test(limpio)) return 'Visa';
  if (/^(5[1-5]|222[1-9]|22[3-9]\d|2[3-6]\d{2}|27[01]\d|2720)/.test(limpio)) return 'Mastercard';
  if (/^3[47]/.test(limpio)) return 'American Express';
  if (/^589562/.test(limpio)) return 'Naranja';
  if (/^(6042|6043|6044|589657)/.test(limpio)) return 'Cabal';
  if (/^(50|5[6-9]|6\d)/.test(limpio)) return 'Maestro';

  return 'Otra tarjeta';
}

// Crear la fila del descuento en el resumen
const filaDescuento = document.createElement('div');
filaDescuento.className = 'sum-row';
filaDescuento.hidden = true;

const etiquetaDescuento = document.createElement('span');
etiquetaDescuento.textContent = 'Primera compra (10% OFF)';
etiquetaDescuento.style.color = '#20834c';

const valorDescuento = document.createElement('strong');
valorDescuento.id = 'descuento';
valorDescuento.style.color = '#20834c';

filaDescuento.append(etiquetaDescuento, valorDescuento);

const filaEnvio = $('envio').closest('.sum-row');
filaEnvio.before(filaDescuento);

function mostrarResumen(datos) {
  resumen = datos;

  $('subtotal').textContent = peso(datos.subtotal);
  $('envio').textContent = datos.envio > 0 ? peso(datos.envio) : 'Gratis';

  if (datos.descuento > 0) {
    filaDescuento.hidden = false;
    valorDescuento.textContent = '- ' + peso(datos.descuento);
  } else {
    filaDescuento.hidden = true;
  }

  $('total').textContent = peso(datos.total);
}

function renderizarTarjetasGuardadas() {
  const caja = $('tarjetas-guardadas-box');
  const lista = $('tarjetas-guardadas-list');
  lista.replaceChildren();

  if (!tarjetasGuardadas.length) {
    caja.hidden = true;
    return;
  }

  caja.hidden = false;

  tarjetasGuardadas.forEach((t, idx) => {
    const label = document.createElement('label');
    label.className = 'saved-card-item';

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'tarjeta_id';
    radio.value = String(t.id);
    if (idx === 0) radio.checked = true;

    const texto = document.createElement('span');
    const tipoTexto = t.tipo === 'credito' ? 'Crédito' : 'Débito';
    const titulo = document.createElement('strong');
    titulo.textContent = `${t.alias_banco} (${tipoTexto}) •••• ${t.ultimos_4}`;

    const sub = document.createElement('small');
    sub.textContent = `Titular: ${t.titular} · Vence ${t.vencimiento}`;

    texto.append(titulo, sub);
    label.append(radio, texto);
    lista.append(label);
  });

  const labelNueva = document.createElement('label');
  labelNueva.className = 'saved-card-item';

  const radioNueva = document.createElement('input');
  radioNueva.type = 'radio';
  radioNueva.name = 'tarjeta_id';
  radioNueva.value = 'nueva';

  const spanNueva = document.createElement('span');
  const strongNueva = document.createElement('strong');
  strongNueva.textContent = '+ Usar otra tarjeta';
  spanNueva.append(strongNueva);

  labelNueva.append(radioNueva, spanNueva);
  lista.append(labelNueva);
}

function actualizarCamposTarjeta() {
  const esTarjeta = pago() === 'tarjeta';
  $('panel-tarjeta').hidden = !esTarjeta;
  $('panel-transferencia').hidden = pago() !== 'transferencia';

  const usarNueva = !tarjetasGuardadas.length || tarjetaSeleccionada() === 'nueva';

  $('nueva-tarjeta-box').hidden = !esTarjeta || !usarNueva;
  $('cvv-guardada-box').hidden = !esTarjeta || usarNueva;

  const camposNueva = [
    $('tarjeta-banco'),
    $('tarjeta-numero'),
    $('tarjeta-titular'),
    $('tarjeta-vencimiento'),
    $('tarjeta-cvv')
  ];

  for (const campo of camposNueva) {
    campo.required = esTarjeta && usarNueva;
    campo.disabled = !esTarjeta || !usarNueva;
  }

  $('tarjeta-tipo').disabled = !esTarjeta || !usarNueva;
  $('guardar-tarjeta').disabled = !esTarjeta || !usarNueva;

  $('cvv-guardada').required = esTarjeta && !usarNueva;
  $('cvv-guardada').disabled = !esTarjeta || usarNueva;
}

// Autocompletar datos del usuario y cargar sus tarjetas guardadas
async function autocompletarCliente() {
  try {
    const res = await fetch('/api/perfil', { credentials: 'same-origin' });
    if (!res.ok) return;
    const datos = await res.json();
    const usuario = datos.usuario || {};

    const nombreCompleto = [usuario.nombre, usuario.apellido]
      .filter(Boolean)
      .join(' ')
      .trim();

    if (nombreCompleto && !form.elements.cliente.value) {
      form.elements.cliente.value = nombreCompleto;
    }
    if (usuario.email && !form.elements.email.value) {
      form.elements.email.value = usuario.email;
    }
    if (usuario.telefono && !form.elements.telefono.value) {
      form.elements.telefono.value = usuario.telefono;
    }

    if (Array.isArray(datos.direcciones) && datos.direcciones.length && !form.elements.direccion.value) {
      const d = datos.direcciones[0];
      const partes = [
        `${d.calle} ${d.numero || ''}`.trim(),
        d.piso_depto || '',
        d.ciudad || '',
        d.provincia || ''
      ].filter(Boolean);
      form.elements.direccion.value = partes.join(', ');
    }

    tarjetasGuardadas = Array.isArray(datos.tarjetas) ? datos.tarjetas : [];
    renderizarTarjetasGuardadas();
    actualizarCamposTarjeta();
  } catch {
    actualizarCamposTarjeta();
  }
}

// Formato automático de número, detección de marca y vencimiento
$('tarjeta-numero').addEventListener('input', (e) => {
  const soloDigitos = e.target.value.replace(/\D/g, '').slice(0, 16);
  e.target.value = soloDigitos.replace(/(.{4})/g, '$1 ').trim();
  $('tarjeta-banco').value = detectarMarcaTarjeta(soloDigitos);
});

$('tarjeta-vencimiento').addEventListener('input', (e) => {
  const soloDigitos = e.target.value.replace(/\D/g, '').slice(0, 6);
  e.target.value = soloDigitos.length > 2
    ? `${soloDigitos.slice(0, 2)}/${soloDigitos.slice(2)}`
    : soloDigitos;
});

async function actualizarResumen() {
  if (!cart?.items?.length) return;

  const solicitud = ++ultimaSolicitud;
  $('confirmar').disabled = true;

  try {
    const respuesta = await fetch(
      '/api/checkout/resumen?entrega=' + encodeURIComponent(entrega()),
      { credentials: 'same-origin' }
    );

    const datos = await respuesta.json();

    if (!respuesta.ok) {
      if (respuesta.status === 401) {
        throw new Error('Iniciá sesión o registrate para confirmar tu compra.');
      }
      throw new Error(datos.error || 'No se pudo calcular el total.');
    }

    if (solicitud !== ultimaSolicitud) return;

    mostrarResumen(datos);
    $('mensaje').textContent = '';

    if (!processing) {
      $('confirmar').disabled = false;
    }
  } catch (error) {
    if (solicitud !== ultimaSolicitud) return;

    resumen = null;
    $('mensaje').textContent = error.message;
    $('confirmar').disabled = true;
  }
}

function update(evento) {
  if (pago() === 'efectivo' && entrega() === 'domicilio') {
    form.elements.pago.value = 'transferencia';
  }

  $('direccion-box').hidden = entrega() !== 'domicilio';
  form.elements.direccion.required = entrega() === 'domicilio';

  actualizarCamposTarjeta();

  if (!evento || entrega() !== ultimaEntrega) {
    ultimaEntrega = entrega();
    actualizarResumen();
  }
}

form.addEventListener('change', update);

async function cargar() {
  $('confirmar').disabled = true;
  actualizarCamposTarjeta();
  await autocompletarCliente();

  try {
    const respuesta = await fetch('/api/carrito', {
      credentials: 'same-origin'
    });

    const datos = await respuesta.json();

    if (!respuesta.ok) {
      throw new Error(datos.error || 'No se pudo cargar el carrito');
    }

    cart = datos;

    if (!datos.items?.length) {
      $('mensaje').textContent =
        'Tu carrito está vacío. Elegí un producto antes de confirmar.';
      return;
    }

    const lista = $('items');
    lista.replaceChildren();

    for (const item of datos.items) {
      const elemento = document.createElement('div');
      elemento.className = 'order-item';

      const info = document.createElement('div');

      const nombre = document.createElement('strong');
      nombre.textContent = `${item.nombre} ×${item.cantidad}`;

      const variante = document.createElement('small');
      variante.textContent = item.nombre_variante || 'Variante única';

      info.append(nombre, variante);

      const importe = document.createElement('strong');
      importe.textContent = peso(item.subtotal);

      elemento.append(info, importe);
      lista.append(elemento);
    }

    ultimaEntrega = entrega();
    await actualizarResumen();
  } catch (error) {
    $('mensaje').textContent = error.message;
  }
}

form.addEventListener('submit', async evento => {
  evento.preventDefault();

  if (processing || !cart?.items?.length || !resumen) {
    return;
  }

  processing = true;
  $('confirmar').disabled = true;
  $('mensaje').textContent = '';

  try {
    const datosFormulario = new FormData(form);
    const body = Object.fromEntries(datosFormulario.entries());

    if (pago() === 'tarjeta') {
      const sel = tarjetaSeleccionada();
      body.tarjeta_id = sel;
      if (sel !== 'nueva') {
        body.tarjeta_cvv = $('cvv-guardada').value.trim();
      } else {
        body.tarjeta_numero = $('tarjeta-numero').value.replace(/\D/g, '');
        body.tarjeta_banco = $('tarjeta-banco').value.trim() || detectarMarcaTarjeta(body.tarjeta_numero);
        body.guardar_tarjeta = $('guardar-tarjeta').checked;
      }
    }

    const respuesta = await fetch('/api/pedidos', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });

    const datos = await respuesta.json().catch(() => ({}));

    if (!respuesta.ok) {
      throw new Error(datos.error || 'No se pudo confirmar el pedido');
    }

    window.location.href =
      `confirmacion.html?pedido=${encodeURIComponent(datos.numero)}` +
      `&token=${encodeURIComponent(datos.token)}`;
  } catch (error) {
    $('mensaje').textContent = error.message;
    processing = false;
    await actualizarResumen();
  }
});

cargar();
