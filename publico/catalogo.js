// Consume las rutas existentes de server.js: GET /api/productos y GET /api/categorias.
const grilla = document.getElementById('products-grid');
const categoriasContenedor = document.getElementById('category-links');
const orden = document.getElementById('orden');
const buscar = document.getElementById('buscar');
const titulo = document.getElementById('catalog-title');
const descripcion = document.getElementById('catalog-description');
const contador = document.getElementById('contador-productos');
const mensaje = document.getElementById('mensaje-catalogo');

const slugElegido = new URLSearchParams(location.search).get('categoria') || '';
let productos = [];
let categorias = [];

const moneda = (n) => Number(n).toLocaleString('es-AR', {style:'currency', currency:'ARS', maximumFractionDigits:0});

function emojiCategoria(nombre) {
  const n = String(nombre || '').toLowerCase();
  if (/ropa|remera|indumentaria/.test(n)) return '👕';
  if (/perfume|perfumer|fragancia|belleza|cuidado|cosm/.test(n)) return '🧴';
  if (/hogar|taza|decoraci/.test(n)) return '☕';
  if (/maquillaje/.test(n)) return '💄';
  if (/accesorio/.test(n)) return '👜';
  if (/regalo/.test(n)) return '🎁';
  return '🛍️';
}

function crearTarjeta(producto) {
  const articulo = document.createElement('article');
  articulo.className = 'product-card';
  const enlaceFoto = document.createElement('a');
  enlaceFoto.className = 'product-photo';
  enlaceFoto.href = `producto.html?id=${encodeURIComponent(producto.id)}`;

  const rutaImagen = producto.imagen || producto.imagen_url;

  if (typeof rutaImagen === 'string' && rutaImagen.trim()) {
    const imagen = document.createElement('img');
    imagen.src = encodeURI(rutaImagen.trim().replace(/^\/+/, ''));
    imagen.alt = producto.nombre;
    imagen.loading = 'lazy';
    imagen.addEventListener('error', () => { imagen.remove(); enlaceFoto.append(crearPlaceholder(producto)); });
    enlaceFoto.append(imagen);
  } else {
    enlaceFoto.append(crearPlaceholder(producto));
  }

  const info = document.createElement('div');
  info.className = 'product-info';
  const categoria = document.createElement('div');
  categoria.className = 'product-category';
  categoria.textContent = producto.categoria || 'Producto';
  const nombre = document.createElement('h3');
  nombre.className = 'product-name';
  nombre.textContent = producto.nombre;
  const rating = document.createElement('div');
  rating.className = 'product-rating';
  rating.style.cssText = 'color:#f59e0b;font-size:14px;margin:4px 0;';
  const llenas = Math.round(Number(producto.promedio_estrellas) || 0);
  const totalOp = Number(producto.total_opiniones) || 0;
  const textoOp = totalOp > 0 ? `${Number(producto.promedio_estrellas).toFixed(1)} (${totalOp})` : 'Sin calificaciones';
  rating.innerHTML = `${'★'.repeat(llenas)}${'☆'.repeat(5 - llenas)} <span style="color:#5f6c65;font-size:12px;">${textoOp}</span>`;
  const desc = document.createElement('p');
  desc.className = 'product-description';
  desc.textContent = producto.descripcion || '';
  const precio = document.createElement('div');
  precio.className = 'product-price';
  precio.textContent = moneda(producto.precio_base);
  const enlace = document.createElement('a');
  enlace.className = 'product-action';
  enlace.href = enlaceFoto.href;
  enlace.textContent = 'Ver producto →';
  info.append(categoria, nombre, rating, desc, precio, enlace);
  articulo.append(enlaceFoto, info);
  return articulo;
}

function crearPlaceholder(producto) {
  const bloque = document.createElement('div');
  bloque.className = 'product-fallback';
  const icono = document.createElement('span');
  icono.className = 'emoji';
  icono.textContent = emojiCategoria(producto.categoria || producto.nombre);
  const leyenda = document.createElement('span');
  leyenda.textContent = 'Imagen próximamente';
  bloque.append(icono, leyenda);
  return bloque;
}

function dibujarProductos() {
  const term = buscar.value.trim().toLocaleLowerCase('es');
  let visibles = productos.filter(p =>
    !term || `${p.nombre} ${p.descripcion || ''} ${p.categoria || ''}`.toLocaleLowerCase('es').includes(term)
  );
  if (orden.value === 'menor') visibles.sort((a,b) => Number(a.precio_base) - Number(b.precio_base));
  else if (orden.value === 'mayor') visibles.sort((a,b) => Number(b.precio_base) - Number(a.precio_base));
  else if (orden.value === 'nombre') visibles.sort((a,b) => a.nombre.localeCompare(b.nombre, 'es'));
  contador.textContent = `${visibles.length} ${visibles.length === 1 ? 'producto' : 'productos'}`;
  grilla.replaceChildren(...visibles.map(crearTarjeta));
  mensaje.hidden = visibles.length > 0;
  if (!visibles.length) mensaje.textContent = 'No se encontraron productos con estos filtros.';
}

function crearCategorias() {
  categoriasContenedor.replaceChildren();
  const opciones = [{nombre:'Todos los productos',slug:''}, ...categorias.map(c=>({nombre:c.nombre,slug:c.slug}))];
  for (const cat of opciones) {
    const a = document.createElement('a');
    a.className = `filter-link${cat.slug === slugElegido ? ' active' : ''}`;
    a.href = cat.slug ? `catalogo.html?categoria=${encodeURIComponent(cat.slug)}` : 'catalogo.html';
    a.textContent = cat.nombre;
    if (cat.slug === slugElegido) a.setAttribute('aria-current','page');
    categoriasContenedor.append(a);
  }
  const actual = categorias.find(c=>c.slug === slugElegido);
  titulo.textContent = actual ? actual.nombre : 'Todos los productos';
  descripcion.textContent = actual ? `Explorá los productos de ${actual.nombre}.` : 'Explorá nuestro catálogo.';
}

async function cargarCatalogo() {
  mensaje.hidden = true;
  try {
    const [resCategorias, resProductos] = await Promise.all([
      fetch('/api/categorias'),
      fetch(`/api/productos${slugElegido ? '?categoria=' + encodeURIComponent(slugElegido) : ''}`)
    ]);
    if (!resCategorias.ok || !resProductos.ok) throw new Error('Error del servidor');
    categorias = await resCategorias.json();
    productos = await resProductos.json();
    if (!Array.isArray(categorias) || !Array.isArray(productos)) throw new Error('Formato de respuesta inválido');
    crearCategorias();
    dibujarProductos();
  } catch (error) {
    console.error('Catálogo:', error);
    contador.textContent = 'No se pudo cargar el catálogo';
    mensaje.hidden = false;
    mensaje.textContent = 'No se pudieron cargar los productos. Comprobá que el servidor esté iniciado y que las rutas /api/productos y /api/categorias funcionen.';
  }
}
orden.addEventListener('change', dibujarProductos);
buscar.addEventListener('input', dibujarProductos);
cargarCatalogo();
