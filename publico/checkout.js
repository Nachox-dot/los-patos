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

// Insertar descuento entre subtotal y envío
const filaEnvio = $('envio').closest('.sum-row');
filaEnvio.before(filaDescuento);

// Mostrar importes calculados por el servidor
function mostrarResumen(datos) {
    resumen = datos;

    $('subtotal').textContent = peso(datos.subtotal);

    $('envio').textContent =
        datos.envio > 0 ? peso(datos.envio) : 'Gratis';

    if (datos.descuento > 0) {
        filaDescuento.hidden = false;
        valorDescuento.textContent = '- ' + peso(datos.descuento);
    } else {
        filaDescuento.hidden = true;
    }

    $('total').textContent = peso(datos.total);
}

// Ejemplo al agregar al carrito (en producto.js) o al ir a checkout (en carrito.js):
const res = await fetch('/api/carrito', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  credentials: 'same-origin',
  body: JSON.stringify({ variante_id, cantidad })
});

if (res.status === 401) {
  alert('Tenés que iniciar sesión o registrarte para agregar productos y realizar pedidos.');
  window.location.href = '/login';
  return;
}


// Autocompletar datos del usuario con sesión iniciada
async function autocompletarCliente() {
    try {
        const res = await fetch('/api/yo', { credentials: 'same-origin' });
        if (!res.ok) return;
        const usuario = await res.json();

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
    } catch {
        // Si no hay sesión, el resumen mostrará el aviso correspondiente
    }
}

// Consultar precio y descuento real en MySQL
async function actualizarResumen() {
    if (!cart?.items?.length) return;

    const solicitud = ++ultimaSolicitud;

    $('confirmar').disabled = true;

    try {
        const respuesta = await fetch(
            '/api/checkout/resumen?entrega=' +
            encodeURIComponent(entrega()),
            { credentials: 'same-origin' }
        );

        const datos = await respuesta.json();

        if (!respuesta.ok) {
            if (respuesta.status === 401) {
                throw new Error(
                    'Iniciá sesión o registrate para confirmar tu compra.'
                );
            }

            throw new Error(
                datos.error || 'No se pudo calcular el total.'
            );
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

// Cambiar métodos de pago y entrega
function update() {
    if (pago() === 'efectivo' && entrega() === 'domicilio') {
        form.elements.pago.value = 'transferencia';
    }

    $('direccion-box').hidden = entrega() !== 'domicilio';

    form.elements.direccion.required =
        entrega() === 'domicilio';

    actualizarResumen();
}

form.addEventListener('change', update);

// Cargar productos del carrito
async function cargar() {
    $('confirmar').disabled = true;
    autocompletarCliente();

    try {
        const respuesta = await fetch('/api/carrito', {
            credentials: 'same-origin'
        });

        const datos = await respuesta.json();

        if (!respuesta.ok) {
            throw new Error(
                datos.error || 'No se pudo cargar el carrito'
            );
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
            nombre.textContent =
                `${item.nombre} ×${item.cantidad}`;

            const variante = document.createElement('small');
            variante.textContent =
                item.nombre_variante || 'Variante única';

            info.append(nombre, variante);

            const importe = document.createElement('strong');
            importe.textContent = peso(item.subtotal);

            elemento.append(info, importe);
            lista.append(elemento);
        }

        await actualizarResumen();

    } catch (error) {
        $('mensaje').textContent = error.message;
    }
}

// Confirmar pedido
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
        const body = Object.fromEntries(
            datosFormulario.entries()
        );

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
            throw new Error(
                datos.error || 'No se pudo confirmar el pedido'
            );
        }

        // Ir a confirmación con el pedido registrado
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

