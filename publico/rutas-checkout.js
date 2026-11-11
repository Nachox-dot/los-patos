// PEGAR ESTE CONTENIDO DENTRO DE server.js, antes de app.listen(...)
// Requiere app.use(express.json()), express-session y poolConexiones definidos previamente.
// Requiere la tabla pedidos_web y pedido_web_items de crear-tablas.sql.
// Este checkout registra pedidos PENDIENTES: NO confirma transferencias ni procesa pagos.
// La tarifa de envío es un ejemplo; reemplazar por cotización real antes de vender.
const COSTO_ENVIO = 3500;
const valido = (v,max)=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=max;
const redondear = n=>Math.round(n*100)/100;

app.post('/api/pedidos', async (req,res)=>{
  const b=req.body||{};
  if(!valido(b.cliente,120)||!valido(b.email,150)|| !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)||!valido(b.telefono,40))
    return res.status(400).json({error:'Completá nombre, correo electrónico y teléfono válidos.'});
  if(!['transferencia','efectivo'].includes(b.pago)||!['retiro','domicilio'].includes(b.entrega))
    return res.status(400).json({error:'Seleccioná un método de pago y de entrega.'});
  if(b.pago==='efectivo'&&b.entrega!=='retiro')return res.status(400).json({error:'El pago en efectivo es solo al retirar en el local.'});
  if(b.entrega==='domicilio'&&!valido(b.direccion,240))return res.status(400).json({error:'Ingresá una dirección de entrega.'});
  if(b.nota!=null&&(typeof b.nota!=='string'||b.nota.length>500))return res.status(400).json({error:'Nota demasiado larga.'});
  const guardado=req.session.carrito||{};
  const ids=Object.keys(guardado).map(Number);
  if(!ids.length||ids.some(id=>!Number.isSafeInteger(id)||id<=0))return res.status(400).json({error:'El carrito está vacío o es inválido.'});
  // Orden fijo de bloqueo reduce la posibilidad de deadlocks en compras simultáneas.
  ids.sort((a,b)=>a-b);
  const conexion=await poolConexiones.getConnection();
  try {
    await conexion.beginTransaction();
    const items=[];
    for(const id of ids){
      const cantidad=Number(guardado[id]);
      if(!Number.isInteger(cantidad)||cantidad<1||cantidad>99)throw Object.assign(new Error('Cantidad inválida en el carrito.'),{http:400});
      const [f]=await conexion.query(
        `SELECT v.id AS variante_id,v.nombre_variante,p.nombre,
                COALESCE(v.precio_override,p.precio_base) AS precio,
                COALESCE(i.cantidad_disponible-i.cantidad_reservada,0) AS stock,
                i.variante_id AS tiene_inventario
         FROM variantes_producto v
         INNER JOIN productos p ON p.id=v.producto_id AND p.activo=1
         INNER JOIN categorias c ON c.id=p.categoria_id AND c.activa=1
         LEFT JOIN inventario i ON i.variante_id=v.id
         WHERE v.id=? AND v.activo=1 FOR UPDATE`,[id]);
      const item=f[0];
      if(!item||!item.tiene_inventario||Number(item.stock)<cantidad)throw Object.assign(new Error(`No hay stock suficiente para una variante del carrito.`),{http:409});
      const precio=Number(item.precio);
      if(!Number.isFinite(precio)||precio<0)throw Object.assign(new Error('Precio de producto inválido.'),{http:409});
      items.push({...item,cantidad,precio,subtotal:redondear(precio*cantidad)});
    }
    const subtotal=redondear(items.reduce((s,i)=>s+i.subtotal,0));
    const envio=b.entrega==='domicilio'?COSTO_ENVIO:0;
    const total=redondear(subtotal+envio);
    const token=crypto.randomBytes(32).toString('hex');
    const [result]=await conexion.query(
      `INSERT INTO pedidos_web (token_acceso,usuario_id,cliente,email,telefono,direccion,nota,pago,entrega,subtotal,costo_envio,total)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [token,req.session.usuario_id||null,b.cliente.trim(),b.email.trim(),b.telefono.trim(),b.entrega==='domicilio'?b.direccion.trim():null,(b.nota||'').trim()||null,b.pago,b.entrega,subtotal,envio,total]);
    for(const i of items){
      await conexion.query(`INSERT INTO pedido_web_items
        (pedido_id,variante_id,producto_nombre,variante_nombre,precio_unitario,cantidad,subtotal)
        VALUES (?,?,?,?,?,?,?)`,[result.insertId,i.variante_id,i.nombre,i.nombre_variante,i.precio,i.cantidad,i.subtotal]);
      const [upd]=await conexion.query(
        `UPDATE inventario SET cantidad_disponible=cantidad_disponible-? WHERE variante_id=? AND cantidad_disponible-cantidad_reservada>=?`,
        [i.cantidad,i.variante_id,i.cantidad]);
      if(upd.affectedRows!==1)throw Object.assign(new Error('El stock cambió durante la compra. Reintentá.'),{http:409});
    }
    await conexion.commit();
    req.session.carrito={};
    await new Promise((resolve,reject)=>req.session.save(e=>e?reject(e):resolve()));
    res.status(201).json({numero:result.insertId,token});
  }catch(e){await conexion.rollback().catch(()=>{});console.error('Error checkout:',e.message);res.status(e.http||500).json({error:e.http?e.message:'No se pudo registrar el pedido.'});}
  finally{conexion.release();}
});

app.get('/api/pedidos/:numero',async(req,res)=>{
  const numero=Number(req.params.numero),token=req.query.token;
  if(!Number.isSafeInteger(numero)||numero<1||typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))
    return res.status(400).json({error:'Datos del pedido inválidos.'});
  try{
    const [filas]=await poolConexiones.query(
      `SELECT id AS numero,cliente,email,telefono,direccion,nota,pago,entrega,subtotal,costo_envio AS envio,total,estado
       FROM pedidos_web WHERE id=? AND token_acceso=?`,[numero,token]);
    if(!filas.length)return res.status(404).json({error:'Pedido no encontrado.'});
    const [items]=await poolConexiones.query(
      `SELECT producto_nombre AS nombre,variante_nombre AS variante,cantidad,precio_unitario AS precio,subtotal
       FROM pedido_web_items WHERE pedido_id=? ORDER BY id`,[numero]);
    res.json({...filas[0],items});
  }catch(e){console.error(e);res.status(500).json({error:'No se pudo consultar el pedido.'});}
});
