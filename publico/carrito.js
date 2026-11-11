const $ = (id) => document.getElementById(id);
const moneda = (valor) => Number(valor).toLocaleString('es-AR', {style:'currency', currency:'ARS'});
const lista = $('lista-carrito');
let carrito = [];

async function solicitar(url, opciones = {}) {
  const respuesta = await fetch(url, {credentials:'same-origin', ...opciones});
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) throw new Error(datos.error || 'Error al consultar el carrito');
  return datos;
}

function mostrarMensaje(texto) { $('mensaje').textContent = texto; }

async function cargarCarrito() {
  try {
    const datos = await solicitar('/api/carrito');
    carrito = datos.items || [];
    renderizar(datos);
    mostrarMensaje('');
  } catch (error) { mostrarMensaje(error.message); }
}

function renderizar(datos) {
  const items = datos.items || [];
  lista.replaceChildren();
  $('carrito-contenido').hidden = items.length === 0;
  $('carrito-vacio').hidden = items.length !== 0;
  $('cantidad-tipos').textContent = `(${items.length})`;
  $('unidades').textContent = datos.unidades;
  $('cart-count').textContent = datos.unidades;
  $('subtotal').textContent = moneda(datos.subtotal);
  $('total').textContent = moneda(datos.subtotal);
  
  for (const item of items) {
    const art = document.createElement('article'); art.className='producto';
    const foto = document.createElement('div'); foto.className='foto';
    
    // --- LÓGICA DE LA IMAGEN ---
    if (item.imagen && typeof item.imagen === 'string' && item.imagen.trim()) {
      const img = document.createElement('img');
      img.src = encodeURI(item.imagen.trim().replace(/^\/+/, ''));
      img.alt = item.nombre;
      img.loading = 'lazy';
      img.addEventListener('error', () => {
        img.remove();
        const sinImagen = document.createElement('span');
        sinImagen.className = 'sin-imagen';
        sinImagen.textContent = 'Imagen no disponible';
        foto.append(sinImagen);
      });
      foto.append(img);
    } else {
      const sinImagen = document.createElement('span');
      sinImagen.className = 'sin-imagen';
      sinImagen.textContent = 'Imagen del producto';
      foto.append(sinImagen);
    }
    // ---------------------------

    const info = document.createElement('div'); info.className='info';
    const cat = document.createElement('div'); cat.className='categoria'; cat.textContent = item.categoria || 'Producto';
    const titulo = document.createElement('h3'); titulo.textContent = item.nombre;
    const variante = document.createElement('p'); variante.className='variante'; variante.textContent = item.nombre_variante || 'Variante única';
    const controles = document.createElement('div'); controles.className='cantidad';
    
    const etiqueta = document.createElement('label'); 
    const select = document.createElement('select'); 
    const selectId = `cant-${item.variante_id}`; 
    select.id = selectId; 
    etiqueta.htmlFor = selectId; 
    etiqueta.textContent = 'Cantidad:';
    
    const max = Math.min(99, Math.max(0, Number(item.stock)));
    const topeOpciones = Math.max(1, max, Number(item.cantidad));
    for(let n = 1; n <= topeOpciones; n++){
      const opt = new Option(
        n > max ? `${n} (Stock máx: ${max})` : String(n),
        String(n)
      );
      if (n > max) opt.disabled = true;
      select.add(opt);
    }
    select.value = String(item.cantidad); 
    select.disabled = max === 0;
    
    select.addEventListener('change', async () => {
      try {
        const actual = await solicitar(`/api/carrito/${item.variante_id}`, {
          method:'PATCH',
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({cantidad:Number(select.value)})
        });
        renderizar(actual);
        mostrarMensaje('');
      } catch(error) { 
        mostrarMensaje(error.message); 
        cargarCarrito(); 
      }
    });
    
    controles.append(etiqueta, select);
    
    const eliminar = document.createElement('button'); 
    eliminar.type = 'button'; 
    eliminar.className = 'eliminar'; 
    eliminar.textContent = 'Eliminar';
    
    eliminar.addEventListener('click', async () => {
      try {
        const actual = await solicitar(`/api/carrito/${item.variante_id}`, {method:'DELETE'});
        renderizar(actual);
        mostrarMensaje('');
      } catch(error) { 
        mostrarMensaje(error.message); 
      }
    });
    
    info.append(cat, titulo, variante, controles, eliminar);
    
    const importe = document.createElement('div'); 
    importe.className = 'importe'; 
    importe.textContent = moneda(item.subtotal);
    
    const detalle = document.createElement('small'); 
    detalle.textContent = `${moneda(item.precio)} c/u`; 
    importe.append(detalle);
    
    art.append(foto, info, importe);
    lista.append(art);
  }
}

$('finalizar').addEventListener('click', () => {
    window.location.href = 'checkout.html';
});

cargarCarrito();

