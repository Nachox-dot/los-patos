const $ = id => document.getElementById(id);
const peso = n => Number(n).toLocaleString('es-AR', { style: 'currency', currency: 'ARS' });

// Crear la fila de descuento igual que en checkout.js para cuando aplique el 10% OFF
const filaDescuento = document.createElement('div');
filaDescuento.className = 'sum-row';
filaDescuento.hidden = true;

const etiquetaDescuento = document.createElement('span');
etiquetaDescuento.textContent = 'Descuento primera compra (10% OFF)';
etiquetaDescuento.style.color = '#20834c';

const valorDescuento = document.createElement('strong');
valorDescuento.id = 'descuento';
valorDescuento.style.color = '#20834c';

filaDescuento.append(etiquetaDescuento, valorDescuento);

const filaEnvio = $('envio')?.closest('.sum-row');
if (filaEnvio) {
    filaEnvio.before(filaDescuento);
}

async function cargar() {
    const params = new URLSearchParams(location.search);
    const numero = params.get('pedido');
    const token = params.get('token');

    if (!numero || !token) {
        $('estado').textContent = 'No se indicó un pedido válido.';
        return;
    }

    try {
        const r = await fetch(
            `/api/pedidos/${encodeURIComponent(numero)}?token=${encodeURIComponent(token)}`,
            { credentials: 'same-origin' }
        );
        const o = await r.json();

        if (!r.ok) throw Error(o.error || 'No se encontró el pedido');

        $('estado').textContent = '';
        $('comprobante').hidden = false;
        $('gracias').textContent = `¡Gracias, ${o.cliente.trim().split(/\s+/)[0]}!`;
        $('numero').textContent = o.numero;
        $('cliente').textContent = o.cliente;
        $('email').textContent = o.email;
        $('telefono').textContent = o.telefono;
        $('direccion').textContent = o.entrega === 'domicilio'
            ? `Envío a: ${o.direccion}`
            : 'Retiro en el local';
        $('nota').textContent = o.nota ? `Nota: ${o.nota}` : '';
        $('pago-entrega').textContent = `Pago: ${
            o.pago === 'transferencia' ? 'Transferencia bancaria pendiente' : 'Efectivo al retirar'
        } · ${
            o.entrega === 'domicilio' ? 'Envío a domicilio' : 'Retiro en el local'
        }`;

        $('subtotal').textContent = peso(o.subtotal);

        if (Number(o.descuento) > 0) {
            filaDescuento.hidden = false;
            valorDescuento.textContent = '- ' + peso(o.descuento);
        } else {
            filaDescuento.hidden = true;
        }

        $('envio').textContent = Number(o.envio) ? peso(o.envio) : 'Gratis';
        $('total').textContent = peso(o.total);

        const container = $('detalle-items');
        container.replaceChildren();

        for (const item of o.items) {
            const div = document.createElement('div');
            div.className = 'order-item';

            const inf = document.createElement('div');
            const title = document.createElement('strong');
            title.textContent = `${item.nombre} ×${item.cantidad}`;

            const variant = document.createElement('small');
            variant.textContent = item.variante || 'Variante única';

            inf.append(title, variant);

            const amount = document.createElement('strong');
            amount.textContent = peso(item.subtotal);

            div.append(inf, amount);
            container.append(div);
        }
    } catch (e) {
        $('estado').textContent = e.message;
    }
}

cargar();

