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
let ultimaEntrega = 'retiro';

const pago = () => form.elements.pago.value;
const entrega = () => form.elements.entrega.value;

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

function actualizarPanelesPago() {
  $('panel-mercadopago').hidden = pago() !== 'mercadopago';
  $('panel-transferencia').hidden = pago() !== 'transferencia';
  $('confirmar').textContent = pago() === 'mercadopago'
    ? 'Ir a pagar con Mercado Pago'
    : 'Confirmar compra';
}

// Autocompletar datos del usuario con sesión iniciada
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
  } catch {
    // Si falla el autocompletado, el usuario puede completar manualmente
  }
}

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
  $('direccion-box').hidden = entrega() !== 'domicilio';
  form.elements.direccion.required = entrega() === 'domicilio';
  actualizarPanelesPago();

  if (!evento || entrega() !== ultimaEntrega) {
    ultimaEntrega = entrega();
    actualizarResumen();
  }
}

form.addEventListener('change', update);

async function cargar() {
  $('confirmar').disabled = true;
  actualizarPanelesPago();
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

    // Si eligió Mercado Pago, redirigir al Checkout Pro de prueba
    if (datos.init_point) {
      window.location.href = datos.init_point;
      return;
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
