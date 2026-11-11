// PEGAR EN server.js ANTES de app.listen(...).
// IMPORTANTE: agregar app.use(express.json()); junto a los otros app.use, ANTES de estas rutas.
// Este carrito se guarda en la sesión del navegador (sirve para desarrollo).
// En producción, utilizar un almacén persistente para express-session y un checkout transaccional.

function carritoSesion(req) {
  if (!req.session.carrito) req.session.carrito = {};
  return req.session.carrito;
}
function guardarSesion(req) {
  return new Promise((resolve, reject) => req.session.save((err) => err ? reject(err) : resolve()));
}
async function carritoCompleto(req) {
  const guardado = carritoSesion(req);
  const ids = Object.keys(guardado).filter(id => Number.isSafeInteger(Number(id)) && Number(id) > 0);
  if (!ids.length) return { items: [], unidades: 0, subtotal: 0 };
  const signos = ids.map(() => '?').join(',');
  const [filas] = await poolConexiones.query(
    `SELECT v.id AS variante_id, v.nombre_variante, p.id AS producto_id,
            p.nombre, c.nombre AS categoria,
            COALESCE(v.precio_override, p.precio_base) AS precio,
            COALESCE(i.cantidad_disponible - i.cantidad_reservada, 0) AS stock
     FROM variantes_producto v
     JOIN productos p ON p.id = v.producto_id AND p.activo = 1
     JOIN categorias c ON c.id = p.categoria_id AND c.activa = 1
     LEFT JOIN inventario i ON i.variante_id = v.id
     WHERE v.activo = 1 AND v.id IN (${signos})`, ids
  );
  const items = filas.map(f => {
    const cantidad = Number(guardado[f.variante_id]);
    const precio = Number(f.precio);
    return { ...f, precio, stock: Math.max(0,Number(f.stock)), cantidad,
             subtotal: Math.round(precio * cantidad * 100) / 100 };
  }).filter(f => Number.isInteger(f.cantidad) && f.cantidad > 0);
  const subtotal = Math.round(items.reduce((s, f) => s + f.subtotal, 0) * 100) / 100;
  return { items, unidades: items.reduce((s,f) => s + f.cantidad, 0), subtotal };
}
function cantidadValida(valor) {
  return Number.isInteger(valor) && valor >= 1 && valor <= 99;
}
async function existeVarianteDisponible(id) {
  const [filas] = await poolConexiones.query(
    `SELECT COALESCE(i.cantidad_disponible - i.cantidad_reservada,0) AS stock
     FROM variantes_producto v JOIN productos p ON p.id = v.producto_id
     JOIN categorias c ON c.id = p.categoria_id
     LEFT JOIN inventario i ON i.variante_id = v.id
     WHERE v.id = ? AND v.activo = 1 AND p.activo = 1 AND c.activa = 1`, [id]
  );
  return filas.length ? Math.max(0,Number(filas[0].stock)) : null;
}
app.get('/api/carrito', async (req,res) => {
  try { res.json(await carritoCompleto(req)); }
  catch (e) { console.error(e); res.status(500).json({error:'No se pudo cargar el carrito'}); }
});
app.post('/api/carrito', async (req,res) => {
  const id = Number(req.body?.variante_id);
  const cantidad = Number(req.body?.cantidad);
  if (!Number.isSafeInteger(id) || id < 1 || !cantidadValida(cantidad))
    return res.status(400).json({error:'Variante o cantidad inválida'});
  try {
    const stock = await existeVarianteDisponible(id);
    if (stock === null) return res.status(404).json({error:'La variante no existe'});
    const carrito = carritoSesion(req);
    const nuevaCantidad = (Number(carrito[id]) || 0) + cantidad;
    if (nuevaCantidad > stock) return res.status(409).json({error:`Stock insuficiente. Disponible: ${stock}`});
    if (nuevaCantidad > 99) return res.status(400).json({error:'Máximo 99 unidades por variante'});
    carrito[id] = nuevaCantidad;
    await guardarSesion(req);
    res.json(await carritoCompleto(req));
  } catch (e) { console.error(e); res.status(500).json({error:'No se pudo agregar el producto'}); }
});
app.patch('/api/carrito/:id', async (req,res) => {
  const id = Number(req.params.id), cantidad = Number(req.body?.cantidad);
  if (!Number.isSafeInteger(id) || id < 1 || !cantidadValida(cantidad))
    return res.status(400).json({error:'Cantidad inválida'});
  try {
    const carrito = carritoSesion(req);
    if (!carrito[id]) return res.status(404).json({error:'No está en el carrito'});
    const stock = await existeVarianteDisponible(id);
    if (stock === null || cantidad > stock) return res.status(409).json({error:`Stock insuficiente. Disponible: ${stock ?? 0}`});
    carrito[id] = cantidad;
    await guardarSesion(req);
    res.json(await carritoCompleto(req));
  } catch (e) { console.error(e); res.status(500).json({error:'No se pudo actualizar la cantidad'}); }
});
app.delete('/api/carrito/:id', async (req,res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({error:'Variante inválida'});
  try {
    delete carritoSesion(req)[id];
    await guardarSesion(req);
    res.json(await carritoCompleto(req));
  } catch (e) { console.error(e); res.status(500).json({error:'No se pudo eliminar el producto'}); }
});
