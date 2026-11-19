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
const formato = (valor) => Number(valor).toLocaleString('es-AR', {style:'currency',currency:'ARS'});
const varianteSeleccionada = () => variantes.find(v => String(v.id) === selector.value);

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
  else if (Number(cantidad.value) > Math.min(stock,99) || Number(cantidad.value) < 1) cantidad.value = 1;
  disponibilidad.textContent = disponible ? `${stock} unidades disponibles` : 'Sin unidades disponibles';
}

function cambiarCantidad(delta) {
  if (cantidad.disabled) return;
  const actual = Number(cantidad.value) || 1;
  cantidad.value = Math.max(1, Math.min(Number(cantidad.max) || 99, actual + delta));
}

document.getElementById('menos').addEventListener('click',()=>cambiarCantidad(-1));
document.getElementById('mas').addEventListener('click',()=>cambiarCantidad(1));
cantidad.addEventListener('change', () => cambiarCantidad(0));
selector.addEventListener('change',mostrarEstado);

function cargarImagen(producto) {
  const rawSrc = producto.imagen_url || producto.imagen || null;
  if (!rawSrc || typeof rawSrc !== 'string' || !/^(https?:\/\/|\/|img\/)/i.test(rawSrc.trim())) return;
  const src = encodeURI(rawSrc.trim().replace(/^\/+/, ''));
  const foto = document.getElementById('foto-producto');
  const miniaturas = document.getElementById('miniaturas');
  miniaturas.replaceChildren();
  foto.onload = () => {foto.hidden=false;document.getElementById('imagen-placeholder').hidden=true;};
  foto.onerror = () => {foto.hidden=true;document.getElementById('imagen-placeholder').hidden=false;};
  foto.alt = producto.nombre;
  foto.src = src;
  const thumb = document.createElement('button');
  thumb.type='button';thumb.className='thumbnail active';thumb.setAttribute('aria-label','Imagen principal');
  const mini = document.createElement('img');mini.alt='';mini.src=src;thumb.append(mini);
  miniaturas.append(thumb);
}

async function iniciar() {
  if (!idProducto || !/^\d+$/.test(idProducto)) {mensaje.className='error';mensaje.textContent='Producto inválido.';return;}
  try {
    const respuesta=await fetch(`/api/productos/${encodeURIComponent(idProducto)}`);
    if (!respuesta.ok) throw new Error('No se pudo cargar el producto.');
    const producto=await respuesta.json();
    variantes=Array.isArray(producto.variantes) ? producto.variantes : [];
    window.precioBase=producto.precio_base;
    document.title=`${producto.nombre} | Los Patos`;
    document.getElementById('nombre').textContent=producto.nombre;
    document.getElementById('miga-producto').textContent=producto.nombre;
    document.getElementById('descripcion').textContent=producto.descripcion || 'Descubrí este producto de nuestra colección.';
    document.getElementById('descripcion-detalle').textContent=producto.descripcion || 'Para conocer más detalles, contactanos.';
    cargarImagen(producto);
    selector.replaceChildren();
    if (!variantes.length) {
      const opcion=document.createElement('option');opcion.textContent='Sin variantes disponibles';opcion.value='';selector.append(opcion);
    }
    for(const variante of variantes){
      const opcion=document.createElement('option');
      opcion.value=variante.id;
      opcion.textContent=`${variante.nombre_variante || 'Única'}${Number(variante.stock)<=0?' (sin stock)':''}`;
      opcion.disabled=Number(variante.stock)<=0;
      selector.append(opcion);
    }
    const primera=variantes.find(v=>Number(v.stock)>0);
    if(primera) selector.value=String(primera.id);
    selector.disabled=!primera;
    mostrarEstado();
    document.getElementById('producto').hidden=false;
  }catch(error){mensaje.className='error';mensaje.textContent=error.message || 'No se pudo cargar el producto.';}
}

formulario.addEventListener('submit',async evento=>{
  evento.preventDefault();mensaje.textContent='';mensaje.className='';
  const variante=varianteSeleccionada();
  const n=Number(cantidad.value);
  if(!variante||!Number.isInteger(n)||n<1||n>Math.min(99,Number(variante.stock))){mensaje.className='error';mensaje.textContent='Elegí una variante con stock y una cantidad válida.';return;}
  botonAgregar.disabled=true;
  try{
    const respuesta=await fetch('/api/carrito',{
      method:'POST',
      credentials:'same-origin',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({variante_id:variante.id,cantidad:n})
    });
    if (respuesta.status === 401) {
      mensaje.className = 'error';
      mensaje.innerHTML = `
          Para comprar este producto necesitás
          <a href="login.html">iniciar sesión</a>
          o <a href="registro.html">registrarte</a>.
      `;
      return;
    }
    const datos=await respuesta.json().catch(()=>({}));
    if(!respuesta.ok){mensaje.className='error';mensaje.textContent=datos.error||'No se pudo agregar al carrito.';return;}
    mensaje.textContent='Producto agregado al carrito.';
    if(typeof actualizarContador==='function') actualizarContador();
  }catch{mensaje.className='error';mensaje.textContent='No se pudo conectar con el servidor.';}
  finally{botonAgregar.disabled=false;}
});

iniciar();

