const params = new URLSearchParams(window.location.search);
const idProducto = params.get('id');
const mensaje = document.getElementById('mensaje');
const selector = document.getElementById('variante');
const cantidad = document.getElementById('cantidad');
const textoPrecio = document.getElementById('precio');
const botonAgregar = document.getElementById('boton-agregar');
const formulario = document.getElementById('formulario-agregar');
const disponibilidad = document.getElementById('disponibilidad');
let variantes = [];
const formato = (valor) => Number(valor).toLocaleString('es-AR', { style: 'currency', currency: 'ARS' });
const varianteSeleccionada = () => variantes.find(v => String(v.id) === selector.value);

function mostrarEstado() {
  const variante = varianteSeleccionada();
  const stock = Math.max(0, Number(variante?.stock) || 0);
  const disponible = Boolean(variante && stock > 0);
  textoPrecio.textContent = formato(variante?.precio ?? window.precioBase ?? 0);
  document.getElementById('acciones-compra').hidden = !disponible;
  document.getElementById('sin-stock').hidden = disponible;
  cantidad.disabled = !disponible;
  botonAgregar.disabled = !disponible;
  cantidad.max = disponible ? String(Math.min(stock, 99)) : '1';
  if (!disponible) cantidad.value = 1;
  else if (Number(cantidad.value) > Math.min(stock, 99) || Number(cantidad.value) < 1) cantidad.value = 1;
  disponibilidad.textContent = disponible ? `${stock} unidades disponibles` : 'Sin unidades disponibles';
}

function cambiarCantidad(delta) {
  if (cantidad.disabled) return;
  const actual = Number(cantidad.value) || 1;
  cantidad.value = Math.max(1, Math.min(Number(cantidad.max) || 99, actual + delta));
}

document.getElementById('menos').addEventListener('click', () => cambiarCantidad(-1));
document.getElementById('mas').addEventListener('click', () => cambiarCantidad(1));
cantidad.addEventListener('change', () => cambiarCantidad(0));
selector.addEventListener('change', mostrarEstado);

function cargarImagen(producto) {
  const listaBruta = Array.isArray(producto.imagenes) && producto.imagenes.length
    ? producto.imagenes
    : [producto.imagen_url || producto.imagen];

  const srcs = listaBruta
    .filter(s => typeof s === 'string' && /^(https?:\/\/|\/|img\/)/i.test(s.trim()))
    .map(s => encodeURI(s.trim().replace(/^\/+/, '')));

  if (!srcs.length) return;

  const foto = document.getElementById('foto-producto');
  const miniaturas = document.getElementById('miniaturas');
  miniaturas.replaceChildren();

  function seleccionarFoto(indice) {
    foto.onload = () => { foto.hidden = false; document.getElementById('imagen-placeholder').hidden = true; };
    foto.onerror = () => { foto.hidden = true; document.getElementById('imagen-placeholder').hidden = false; };
    foto.alt = `${producto.nombre} (${indice + 1})`;
    foto.src = srcs[indice];
    miniaturas.querySelectorAll('.thumbnail').forEach((btn, i) => {
      btn.classList.toggle('active', i === indice);
    });
  }

  srcs.forEach((src, idx) => {
    const thumb = document.createElement('button');
    thumb.type = 'button';
    thumb.className = idx === 0 ? 'thumbnail active' : 'thumbnail';
    thumb.setAttribute('aria-label', `Ver imagen ${idx + 1}`);
    const mini = document.createElement('img');
    mini.alt = '';
    mini.src = src;
    thumb.append(mini);
    thumb.addEventListener('click', () => seleccionarFoto(idx));
    miniaturas.append(thumb);
  });

  seleccionarFoto(0);
}

async function iniciar() {
  if (!idProducto || !/^\d+$/.test(idProducto)) {
    mensaje.className = 'error';
    mensaje.textContent = 'Producto inválido.';
    return;
  }
  try {
    const respuesta = await fetch(`/api/productos/${encodeURIComponent(idProducto)}`);
    if (!respuesta.ok) throw new Error('No se pudo cargar el producto.');
    const producto = await respuesta.json();
    variantes = Array.isArray(producto.variantes) ? producto.variantes : [];
    window.precioBase = producto.precio_base;
    document.title = `${producto.nombre} | Los Patos`;
    document.getElementById('nombre').textContent = producto.nombre;
    document.getElementById('miga-producto').textContent = producto.nombre;
    document.getElementById('descripcion').textContent = producto.descripcion || 'Descubrí este producto de nuestra colección.';
    document.getElementById('descripcion-detalle').textContent = producto.descripcion || 'Para conocer más detalles, contactanos.';
    renderizarInteraccion(producto);
    cargarImagen(producto);
    selector.replaceChildren();
    if (!variantes.length) {
      const opcion = document.createElement('option');
      opcion.textContent = 'Sin variantes disponibles';
      opcion.value = '';
      selector.append(opcion);
    }
    for (const variante of variantes) {
      const opcion = document.createElement('option');
      opcion.value = variante.id;
      opcion.textContent = `${variante.nombre_variante || 'Única'}${Number(variante.stock) <= 0 ? ' (sin stock)' : ''}`;
      opcion.disabled = Number(variante.stock) <= 0;
      selector.append(opcion);
    }
    const primera = variantes.find(v => Number(v.stock) > 0);
    if (primera) selector.value = String(primera.id);
    selector.disabled = !primera;
    mostrarEstado();
    document.getElementById('producto').hidden = false;
  } catch (error) {
    mensaje.className = 'error';
    mensaje.textContent = error.message || 'No se pudo cargar el producto.';
  }
}

formulario.addEventListener('submit', async evento => {
  evento.preventDefault();
  mensaje.textContent = '';
  mensaje.className = '';
  const variante = varianteSeleccionada();
  const n = Number(cantidad.value);
  if (!variante || !Number.isInteger(n) || n < 1 || n > Math.min(99, Number(variante.stock))) {
    mensaje.className = 'error';
    mensaje.textContent = 'Elegí una variante con stock y una cantidad válida.';
    return;
  }
  botonAgregar.disabled = true;
  try {
    const respuesta = await fetch('/api/carrito', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ variante_id: variante.id, cantidad: n })
    });
    if (respuesta.status === 401) {
      mensaje.className = 'error';
      mensaje.innerHTML = `
        Para comprar este producto necesitás
        <a href="/login">iniciar sesión</a>
        o <a href="/registro">registrarte</a>.
      `;
      return;
    }
    const datos = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) {
      mensaje.className = 'error';
      mensaje.textContent = datos.error || 'No se pudo agregar al carrito.';
      return;
    }
    mensaje.textContent = 'Producto agregado al carrito.';
    if (typeof actualizarContador === 'function') actualizarContador();
  } catch {
    mensaje.className = 'error';
    mensaje.textContent = 'No se pudo conectar con el servidor.';
  } finally {
    botonAgregar.disabled = false;
  }
});


function renderizarInteraccion(producto) {
  const llenas = Math.round(Number(producto.promedio_estrellas) || 0);
  const totalOp = Number(producto.total_opiniones) || 0;
  const estrellasTexto = `${'★'.repeat(llenas)}${'☆'.repeat(5 - llenas)}`;
  const detalleTexto = totalOp > 0
    ? `${Number(producto.promedio_estrellas).toFixed(1)} de 5 (${totalOp} ${totalOp === 1 ? 'opinión' : 'opiniones'})`
    : 'Sin calificaciones todavía';

  const cab = document.getElementById('rating-cabecera');
  if (cab) {
    cab.innerHTML = `${estrellasTexto} <span style="color:#5f6c65;font-size:13px;font-weight:500;">${detalleTexto}</span>`;
  }

  const resOp = document.getElementById('resumenEstrellasProducto');
  if (resOp) {
    resOp.innerHTML = `${estrellasTexto} <span style="color:#1e2421;font-size:14px;">${detalleTexto}</span>`;
  }

  const listaOp = document.getElementById('listaOpiniones');
  if (listaOp) {
    const opiniones = Array.isArray(producto.opiniones) ? producto.opiniones : [];
    listaOp.innerHTML = opiniones.length
      ? opiniones.map(o => `
          <div style="border-top:1px solid #eee;padding-top:10px;">
            <div style="color:#f59e0b;font-size:14px;">
              ${'★'.repeat(o.estrellas)}${'☆'.repeat(5 - o.estrellas)}
              <strong style="color:#1e2421;margin-left:4px;">${o.nombre} ${o.apellido}</strong>
              <small style="color:#777;margin-left:6px;">${new Date(o.creado_en).toLocaleDateString('es-AR')}</small>
            </div>
            <p style="margin:4px 0 0;font-size:14px;color:#333;">${o.comentario}</p>
          </div>
        `).join('')
      : '<p style="color:#666;font-size:13px;margin:0;">Todavía no hay opiniones. ¡Sé el primero en calificar!</p>';
  }

  const listaPreg = document.getElementById('listaPreguntas');
  if (listaPreg) {
    const preguntas = Array.isArray(producto.preguntas) ? producto.preguntas : [];
    listaPreg.innerHTML = preguntas.length
      ? preguntas.map(q => `
          <div style="border-top:1px solid #eee;padding-top:10px;">
            <div style="font-size:14px;">
              <strong>${q.nombre}:</strong> ${q.pregunta}
              <small style="color:#777;margin-left:6px;">${new Date(q.creado_en).toLocaleDateString('es-AR')}</small>
            </div>
            ${q.respuesta
              ? `<div style="margin:6px 0 0 12px;padding:8px 10px;background:#f4f6f5;border-left:3px solid #1f3b2c;font-size:13px;"><strong>Los Patos:</strong> ${q.respuesta}</div>`
              : `<div style="margin:4px 0 0 12px;font-size:12px;color:#777;">Pendiente de respuesta</div>`}
          </div>
        `).join('')
      : '<p style="color:#666;font-size:13px;margin:0;">Todavía no hay preguntas sobre este producto.</p>';
  }
}

async function recargarInteraccion() {
  try {
    const res = await fetch(`/api/productos/${encodeURIComponent(idProducto)}`);
    if (!res.ok) return;
    const prod = await res.json();
    renderizarInteraccion(prod);
  } catch {}
}

const estrellasSpans = document.querySelectorAll('#selectorEstrellas span');
const inputEstrellas = document.getElementById('inputEstrellas');
if (estrellasSpans.length && inputEstrellas) {
  const pintar = val => estrellasSpans.forEach(s => { s.textContent = Number(s.dataset.val) <= val ? '★' : '☆'; });
  estrellasSpans.forEach(s => {
    s.addEventListener('click', () => {
      inputEstrellas.value = s.dataset.val;
      pintar(Number(s.dataset.val));
    });
  });
  pintar(5);
}

document.getElementById('formOpinion')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const res = await fetch(`/api/productos/${encodeURIComponent(idProducto)}/opiniones`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      estrellas: Number(inputEstrellas.value),
      comentario: document.getElementById('inputOpinion').value
    })
  });
  if (res.status === 401) {
    alert('Iniciá sesión para calificar el producto.');
    window.location.href = '/login';
    return;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return alert(data.error || 'No se pudo publicar tu opinión.');
  document.getElementById('inputOpinion').value = '';
  recargarInteraccion();
});

document.getElementById('formPregunta')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const res = await fetch(`/api/productos/${encodeURIComponent(idProducto)}/preguntas`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pregunta: document.getElementById('inputPregunta').value
    })
  });
  if (res.status === 401) {
    alert('Iniciá sesión para hacer una pregunta.');
    window.location.href = '/login';
    return;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return alert(data.error || 'No se pudo enviar tu pregunta.');
  document.getElementById('inputPregunta').value = '';
  recargarInteraccion();
});

iniciar();
