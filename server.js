require('dotenv').config();

const crypto = require('crypto');
const dns = require('dns').promises;
const fs = require('fs');
const path = require('path');
const { promisify } = require('util');
const express = require('express');
const session = require('express-session');
const nodemailer = require('nodemailer');
const poolConexiones = require('./db');

const scrypt = promisify(crypto.scrypt);
const app = express();

if (!process.env.SECRETO_SESION) {
  throw new Error('Falta SECRETO_SESION en el archivo .env');
}

// Necesario para que las cookies de sesión funcionen detrás del HTTPS de Render
app.set('trust proxy', 1);

const transporter =
  process.env.EMAIL_USUARIO && process.env.EMAIL_PASSWORD
    ? nodemailer.createTransport({
        service: 'gmail',
        auth: {
          user: process.env.EMAIL_USUARIO.trim(),
          pass: process.env.EMAIL_PASSWORD.replace(/\s+/g, '')
        }
      })
    : null;

// Límite ampliado a 10MB para permitir subir fotos desde el panel admin
app.use(express.urlencoded({ extended: false, limit: '10mb' }));
app.use(express.json({ limit: '10mb' }));

app.use(session({
  secret: process.env.SECRETO_SESION,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 1000 * 60 * 60 * 8
  }
}));

// Normalizador de rutas de imagen para el modo cliente
function normalizarRutaImagen(id, img) {
  if (!img) return 'img/Logo.png';
  const limpio = String(img).trim();
  if (limpio.startsWith('data:image')) {
    return `img/db-${id}.jpg`;
  }
  if (limpio.startsWith('http://') || limpio.startsWith('https://')) {
    return limpio;
  }
  const sinPublico = limpio.replace(/^\/?(publico|Publico)\//, '').replace(/^\/+/, '');
  return sinPublico.startsWith('img/') || sinPublico.startsWith('Img/')
    ? `img/${sinPublico.slice(4)}`
    : `img/${sinPublico}`;
}

// ---------- PANEL DE ADMINISTRACIÓN INTEGRADO (EDITAR + ELIMINAR + CREAR PRODUCTOS) ----------

app.get(['/admin', '/admin.html'], (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Panel de Administración | Los Patos</title>
  <style>
    body { font-family: Arial, sans-serif; background: #f4f7f5; color: #222; margin: 0; padding: 20px; }
    .wrapper { max-width: 980px; margin: 20px auto; }
    .header-bar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; flex-wrap: wrap; gap: 10px; }
    .header-bar h1 { color: #1f3b2c; margin: 0; font-size: 26px; }
    .back-link { color: #1f3b2c; font-weight: bold; text-decoration: none; background: #fff; padding: 10px 16px; border-radius: 8px; box-shadow: 0 2px 6px rgba(0,0,0,0.06); }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: 24px; align-items: start; }
    .card { background: #fff; padding: 24px; border-radius: 10px; box-shadow: 0 4px 12px rgba(0,0,0,0.08); }
    .card h2 { color: #1f3b2c; margin-top: 0; font-size: 20px; border-bottom: 2px solid #e8efeb; padding-bottom: 10px; }
    .form-group { margin-bottom: 14px; }
    .form-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    label { display: block; margin-bottom: 5px; font-weight: bold; font-size: 14px; color: #333; }
    small { display: block; color: #666; font-size: 12px; margin-top: 3px; }
    input, select, textarea { width: 100%; padding: 10px; border: 1px solid #ccc; border-radius: 6px; box-sizing: border-box; font-size: 14px; font-family: inherit; }
    textarea { resize: vertical; min-height: 65px; }
    button { width: 100%; background: #1f3b2c; color: #fff; border: none; padding: 12px 20px; font-weight: bold; border-radius: 6px; cursor: pointer; font-size: 15px; margin-top: 8px; transition: background 0.2s; }
    button:hover { background: #2b523e; }
    .btn-secundario { background: #20834c; }
    .btn-secundario:hover { background: #196b3d; }
    .btn-peligro { background: #b42318; margin-top: 10px; }
    .btn-peligro:hover { background: #8f1c13; }
    .mensaje { margin-top: 15px; padding: 12px; border-radius: 6px; display: none; font-weight: bold; font-size: 14px; }
    .exito { background: #e2f0d9; color: #274e13; border: 1px solid #b6d7a8; }
    .error { background: #fce4d6; color: #a61c00; border: 1px solid #f4cccc; }
    .preview-box { margin-top: 8px; text-align: center; display: none; }
    .preview-box img { max-height: 140px; border-radius: 8px; border: 1px solid #ddd; object-fit: cover; }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="header-bar">
      <h1>Panel de Administración - Los Patos</h1>
      <a href="/catalogo.html" class="back-link">← Ir al Catálogo</a>
    </div>

    <div class="card" style="margin-bottom: 24px;">
      <label for="adminPassword">🔑 Contraseña de Administrador (requerida para cualquier cambio):</label>
      <input type="password" id="adminPassword" required placeholder="Ingresá la clave de admin (ej: patosadmin2026)">
    </div>

    <div class="grid">
      <!-- COLUMNA 1: MODIFICAR O ELIMINAR PRODUCTO EXISTENTE -->
      <div class="card">
        <h2>✏️ Modificar / Eliminar Producto</h2>
        <p style="font-size: 14px; color: #555;">Actualizá el precio, el stock, la foto o eliminá un producto existente.</p>
        
        <form id="formEditar">
          <div class="form-group">
            <label for="productoId">Seleccionar Producto:</label>
            <select id="productoId" required>
              <option value="">Cargando productos...</option>
            </select>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label for="nuevoPrecio">Nuevo Precio (ARS):</label>
              <input type="number" step="0.01" id="nuevoPrecio" required placeholder="Ej: 28000">
            </div>
            <div class="form-group">
              <label for="nuevoStock">Nuevo Stock (Opcional):</label>
              <input type="number" id="nuevoStock" placeholder="Dejar vacío para no tocar">
            </div>
          </div>
          <div class="form-group">
            <label for="archivoImgEditar">Cambiar Foto (Opcional):</label>
            <input type="file" id="archivoImgEditar" accept="image/*">
            <div class="preview-box" id="previewBoxEditar">
              <img id="previewImgEditar" src="" alt="Vista previa">
            </div>
          </div>
          <button type="submit">Actualizar Producto</button>
          <button type="button" id="btnEliminar" class="btn-peligro">🗑️ Eliminar Producto Seleccionado</button>
        </form>
        <div id="alertaEditar" class="mensaje"></div>
      </div>

      <!-- COLUMNA 2: AGREGAR NUEVO PRODUCTO COMPLETO -->
      <div class="card">
        <h2>➕ Agregar Nuevo Producto</h2>
        <p style="font-size: 14px; color: #555;">Se publicará en el catálogo con su categoría, variante e inventario listos para comprar.</p>

        <form id="formCrear">
          <div class="form-group">
            <label for="catNuevo">Categoría:</label>
            <select id="catNuevo" required>
              <option value="">Cargando categorías...</option>
            </select>
          </div>

          <div class="form-group">
            <label for="nombreNuevo">Nombre del Producto:</label>
            <input type="text" id="nombreNuevo" required placeholder="Ej: Perfume floral / Remera básica">
          </div>

          <div class="form-group">
            <label for="descNuevo">Descripción corta:</label>
            <textarea id="descNuevo" required placeholder="Ej: Perfume de fragancia floral / Remera de uso diario"></textarea>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label for="precioNuevo">Precio Base (ARS):</label>
              <input type="number" step="0.01" id="precioNuevo" required placeholder="Ej: 28000">
            </div>
            <div class="form-group">
              <label for="stockNuevo">Stock Disponible:</label>
              <input type="number" id="stockNuevo" required value="15" min="0" placeholder="Ej: 15">
            </div>
          </div>

          <div class="form-group">
            <label for="varianteNuevo">Nombre de Variante (Talle / Color / Presentación):</label>
            <input type="text" id="varianteNuevo" required value="Única" placeholder="Ej: Negro - Talle M / 100ml / Única">
            <small>Aparece en el desplegable "Elegí tu variante" en la ficha del producto.</small>
          </div>

          <div class="form-group">
            <label for="archivoImg">Subir Foto desde tu PC / Celular:</label>
            <input type="file" id="archivoImg" accept="image/*">
            <small>O si preferís usar una foto que ya está en GitHub o un link, escribila abajo:</small>
            <input type="text" id="rutaImg" style="margin-top:6px;" placeholder="Ej: img/Difusor.jpg o https://...">
            <div class="preview-box" id="previewBox">
              <img id="previewImg" src="" alt="Vista previa">
            </div>
          </div>

          <button type="submit" class="btn-secundario">Publicar Producto en la Tienda</button>
        </form>
        <div id="alertaCrear" class="mensaje"></div>
      </div>
    </div>
  </div>

  <script>
    let imagenBase64Cargada = '';
    let imagenBase64Editar = '';

    function procesarArchivoImagen(file, callback) {
      if (!file) return callback('');
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const maxDim = 800;
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w > h) { h = Math.round(h * (maxDim / w)); w = maxDim; }
            else { w = Math.round(w * (maxDim / h)); h = maxDim; }
          }
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          callback(canvas.toDataURL('image/jpeg', 0.82));
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    }

    document.getElementById('archivoImg').addEventListener('change', (e) => {
      procesarArchivoImagen(e.target.files[0], (base64) => {
        imagenBase64Cargada = base64;
        const box = document.getElementById('previewBox');
        if (base64) {
          document.getElementById('previewImg').src = base64;
          box.style.display = 'block';
        } else {
          box.style.display = 'none';
        }
      });
    });

    document.getElementById('archivoImgEditar').addEventListener('change', (e) => {
      procesarArchivoImagen(e.target.files[0], (base64) => {
        imagenBase64Editar = base64;
        const box = document.getElementById('previewBoxEditar');
        if (base64) {
          document.getElementById('previewImgEditar').src = base64;
          box.style.display = 'block';
        } else {
          box.style.display = 'none';
        }
      });
    });

    async function cargarDatosIniciales() {
      const selectProd = document.getElementById('productoId');
      const selectCat = document.getElementById('catNuevo');

      try {
        const res = await fetch('/api/admin/productos');
        const datos = await res.json();
        if (!res.ok || !Array.isArray(datos)) throw new Error(datos.error || 'Error');
        selectProd.innerHTML = '<option value="">-- Seleccioná un producto --</option>';
        datos.forEach(p => {
          const opt = document.createElement('option');
          opt.value = p.id;
          opt.dataset.precio = p.precio_base;
          opt.textContent = '#' + p.id + ' - ' + p.nombre + ' ($' + p.precio_base + ' | Stock: ' + p.stock_total + ')';
          selectProd.appendChild(opt);
        });
      } catch (e) {
        selectProd.innerHTML = '<option value="">Error BD: ' + e.message + '</option>';
      }

      try {
        const resCat = await fetch('/api/categorias');
        const cats = await resCat.json();
        if (Array.isArray(cats) && cats.length > 0) {
          selectCat.innerHTML = '<option value="">-- Seleccioná una categoría --</option>';
          cats.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.id;
            opt.textContent = c.nombre;
            selectCat.appendChild(opt);
          });
        } else {
          selectCat.innerHTML = '<option value="1">Categoría General (#1)</option>';
        }
      } catch (e) {
        selectCat.innerHTML = '<option value="1">Categoría General (#1)</option>';
      }
    }

    document.getElementById('productoId').addEventListener('change', (e) => {
      const opt = e.target.selectedOptions[0];
      if (opt && opt.dataset.precio) {
        document.getElementById('nuevoPrecio').value = opt.dataset.precio;
      }
    });

    cargarDatosIniciales();

    // Evento: Actualizar Producto Existente
    document.getElementById('formEditar').addEventListener('submit', async (e) => {
      e.preventDefault();
      const password = document.getElementById('adminPassword').value;
      const productoId = document.getElementById('productoId').value;
      const precio = document.getElementById('nuevoPrecio').value;
      const stock = document.getElementById('nuevoStock').value;
      const alerta = document.getElementById('alertaEditar');

      if (!password) {
        alerta.style.display = 'block';
        alerta.className = 'mensaje error';
        alerta.textContent = 'Ingresá la contraseña de administrador arriba de todo.';
        return;
      }

      try {
        const respuesta = await fetch('/api/admin/actualizar-precio', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            password,
            productoId,
            precio,
            stock,
            imagen: imagenBase64Editar || undefined
          })
        });
        const resultado = await respuesta.json();
        alerta.style.display = 'block';
        if (respuesta.ok) {
          alerta.className = 'mensaje exito';
          alerta.textContent = resultado.mensaje;
          document.getElementById('nuevoStock').value = '';
          document.getElementById('archivoImgEditar').value = '';
          document.getElementById('previewBoxEditar').style.display = 'none';
          imagenBase64Editar = '';
          cargarDatosIniciales();
        } else {
          alerta.className = 'mensaje error';
          alerta.textContent = resultado.error || 'Error al actualizar';
        }
      } catch (err) {
        alerta.style.display = 'block';
        alerta.className = 'mensaje error';
        alerta.textContent = 'Error de conexión con el servidor.';
      }
    });

    // Evento: Eliminar Producto
    document.getElementById('btnEliminar').addEventListener('click', async () => {
      const password = document.getElementById('adminPassword').value;
      const productoId = document.getElementById('productoId').value;
      const alerta = document.getElementById('alertaEditar');

      if (!password) {
        alerta.style.display = 'block';
        alerta.className = 'mensaje error';
        alerta.textContent = 'Ingresá la contraseña de administrador arriba de todo.';
        return;
      }
      if (!productoId) {
        alerta.style.display = 'block';
        alerta.className = 'mensaje error';
        alerta.textContent = 'Seleccioná primero qué producto querés eliminar.';
        return;
      }
      if (!confirm('¿Estás seguro de que querés eliminar el producto #' + productoId + ' del catálogo?')) {
        return;
      }

      try {
        const respuesta = await fetch('/api/admin/eliminar-producto', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password, productoId })
        });
        const resultado = await respuesta.json();
        alerta.style.display = 'block';
        if (respuesta.ok) {
          alerta.className = 'mensaje exito';
          alerta.textContent = resultado.mensaje;
          document.getElementById('nuevoPrecio').value = '';
          cargarDatosIniciales();
        } else {
          alerta.className = 'mensaje error';
          alerta.textContent = resultado.error || 'No se pudo eliminar.';
        }
      } catch (err) {
        alerta.style.display = 'block';
        alerta.className = 'mensaje error';
        alerta.textContent = 'Error de conexión con el servidor.';
      }
    });

    // Evento: Crear Nuevo Producto
    document.getElementById('formCrear').addEventListener('submit', async (e) => {
      e.preventDefault();
      const password = document.getElementById('adminPassword').value;
      const alerta = document.getElementById('alertaCrear');

      if (!password) {
        alerta.style.display = 'block';
        alerta.className = 'mensaje error';
        alerta.textContent = 'Ingresá la contraseña de administrador arriba de todo.';
        return;
      }

      const imagenFinal = imagenBase64Cargada || document.getElementById('rutaImg').value.trim();
      if (!imagenFinal) {
        alerta.style.display = 'block';
        alerta.className = 'mensaje error';
        alerta.textContent = 'Subí una foto desde tu dispositivo o escribí la ruta de la imagen.';
        return;
      }

      const payload = {
        password,
        categoriaId: document.getElementById('catNuevo').value,
        nombre: document.getElementById('nombreNuevo').value.trim(),
        descripcion: document.getElementById('descNuevo').value.trim(),
        precio: document.getElementById('precioNuevo').value,
        stock: document.getElementById('stockNuevo').value,
        nombreVariante: document.getElementById('varianteNuevo').value.trim() || 'Única',
        imagen: imagenFinal
      };

      try {
        const respuesta = await fetch('/api/admin/crear-producto', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const resultado = await respuesta.json();
        alerta.style.display = 'block';

        if (respuesta.ok) {
          alerta.className = 'mensaje exito';
          alerta.textContent = resultado.mensaje;
          document.getElementById('formCrear').reset();
          document.getElementById('previewBox').style.display = 'none';
          imagenBase64Cargada = '';
          cargarDatosIniciales();
        } else {
          alerta.className = 'mensaje error';
          alerta.textContent = resultado.error || 'No se pudo crear el producto.';
        }
      } catch (err) {
        alerta.style.display = 'block';
        alerta.className = 'mensaje error';
        alerta.textContent = 'Error de conexión con el servidor.';
      }
    });
  </script>
</body>
</html>`);
});

// Ruta para listar productos activos con su stock total en el Admin
app.get('/api/admin/productos', async (req, res) => {
  try {
    const [productos] = await poolConexiones.query(
      `SELECT 
         p.id, 
         p.nombre, 
         p.precio_base,
         COALESCE(SUM(i.cantidad_disponible - i.cantidad_reservada), 0) AS stock_total
       FROM productos p
       LEFT JOIN variantes_producto v ON v.producto_id = p.id
       LEFT JOIN inventario i ON i.variante_id = v.id
       WHERE p.activo = 1
       GROUP BY p.id, p.nombre, p.precio_base
       ORDER BY p.id ASC`
    );
    res.json(productos);
  } catch (error) {
    console.error('Error SQL en admin productos:', error);
    res.status(500).json({
      error: `${error.code || 'ERROR_BD'}: ${error.sqlMessage || error.message}`
    });
  }
});

// Ruta para actualizar precio (y opcionalmente stock e imagen)
app.post('/api/admin/actualizar-precio', async (req, res) => {
  const { password, productoId, precio, stock, imagen } = req.body;

  if (password !== 'patosadmin2026') {
    return res.status(401).json({ error: 'Contraseña de administración incorrecta.' });
  }

  const idProd = Number(productoId);
  const nuevoPrecio = Number(precio);

  if (!Number.isSafeInteger(idProd) || idProd <= 0 || !Number.isFinite(nuevoPrecio) || nuevoPrecio < 0) {
    return res.status(400).json({ error: 'Datos de producto o precio inválidos.' });
  }

  try {
    await poolConexiones.query(`ALTER TABLE productos MODIFY COLUMN imagen LONGTEXT`).catch(() => {});

    let resultado;
    if (typeof imagen === 'string' && imagen.trim()) {
      [resultado] = await poolConexiones.query(
        `UPDATE productos SET precio_base = ?, imagen = ?, actualizado_en = NOW() WHERE id = ?`,
        [nuevoPrecio, imagen.trim(), idProd]
      );
    } else {
      [resultado] = await poolConexiones.query(
        `UPDATE productos SET precio_base = ?, actualizado_en = NOW() WHERE id = ?`,
        [nuevoPrecio, idProd]
      );
    }

    if (resultado.affectedRows === 0) {
      return res.status(404).json({ error: 'No se encontró un producto con ese ID.' });
    }

    if (stock !== undefined && stock !== null && String(stock).trim() !== '') {
      const nuevoStock = Math.max(0, parseInt(stock, 10));
      if (Number.isInteger(nuevoStock)) {
        await poolConexiones.query(
          `UPDATE inventario i
           JOIN variantes_producto v ON v.id = i.variante_id
           SET i.cantidad_disponible = ?
           WHERE v.producto_id = ?`,
          [nuevoStock, idProd]
        );
      }
    }

    res.json({ mensaje: `¡Producto #${idProd} actualizado correctamente!` });
  } catch (error) {
    console.error('Error en panel admin:', error);
    res.status(500).json({
      error: `Error BD (${error.code || 'SQL'}): ${error.sqlMessage || error.message}`
    });
  }
});

// Ruta para eliminar o dar de baja un producto desde el panel admin
app.post('/api/admin/eliminar-producto', async (req, res) => {
  const { password, productoId } = req.body;

  if (password !== 'patosadmin2026') {
    return res.status(401).json({ error: 'Contraseña de administración incorrecta.' });
  }

  const idProd = Number(productoId);
  if (!Number.isSafeInteger(idProd) || idProd <= 0) {
    return res.status(400).json({ error: 'ID de producto inválido.' });
  }

  let conexion;
  try {
    conexion = await poolConexiones.getConnection();
    await conexion.beginTransaction();

    await conexion.query(
      `DELETE i FROM inventario i
       INNER JOIN variantes_producto v ON v.id = i.variante_id
       WHERE v.producto_id = ?`,
      [idProd]
    );
    await conexion.query(`DELETE FROM variantes_producto WHERE producto_id = ?`, [idProd]);
    await conexion.query(`DELETE FROM productos WHERE id = ?`, [idProd]);

    await conexion.commit();
    res.json({ mensaje: `¡Producto #${idProd} eliminado definitivamente de la tienda!` });
  } catch (error) {
    if (conexion) await conexion.rollback().catch(() => {});
    // Si ya tenía compras asociadas por clave foránea, lo ocultamos (baja lógica)
    try {
      await poolConexiones.query(`UPDATE productos SET activo = 0 WHERE id = ?`, [idProd]);
      await poolConexiones.query(`UPDATE variantes_producto SET activo = 0 WHERE producto_id = ?`, [idProd]);
      return res.json({ mensaje: `¡Producto #${idProd} retirado del catálogo!` });
    } catch (err2) {
      return res.status(500).json({ error: 'No se pudo eliminar el producto.' });
    }
  } finally {
    if (conexion) conexion.release();
  }
});

// Ruta para crear un producto completo (Producto + Variante + Stock en Inventario)
app.post('/api/admin/crear-producto', async (req, res) => {
  const { password, categoriaId, nombre, descripcion, precio, stock, nombreVariante, imagen } = req.body;

  if (password !== 'patosadmin2026') {
    return res.status(401).json({ error: 'Contraseña de administración incorrecta.' });
  }

  const catId = Number(categoriaId) || 1;
  const precioBase = Number(precio);
  const stockInicial = Math.max(0, parseInt(stock, 10) || 0);
  const nombreLimpio = typeof nombre === 'string' ? nombre.trim() : '';
  const descLimpia = typeof descripcion === 'string' ? descripcion.trim() : '';
  const varianteLimpia = typeof nombreVariante === 'string' && nombreVariante.trim() ? nombreVariante.trim() : 'Única';
  const imgLimpia = typeof imagen === 'string' ? imagen.trim() : '';

  if (!nombreLimpio || !descLimpia || !Number.isFinite(precioBase) || precioBase < 0 || !imgLimpia) {
    return res.status(400).json({ error: 'Completá nombre, descripción, precio válido e imagen.' });
  }

  let conexion;
  try {
    conexion = await poolConexiones.getConnection();

    await conexion.query(`ALTER TABLE productos MODIFY COLUMN imagen LONGTEXT`).catch(() => {});

    await conexion.beginTransaction();

    const [resProd] = await conexion.query(
      `INSERT INTO productos (categoria_id, nombre, descripcion, precio_base, imagen, activo, creado_en, actualizado_en)
       VALUES (?, ?, ?, ?, ?, 1, NOW(), NOW())`,
      [catId, nombreLimpio, descLimpia, precioBase, imgLimpia]
    );

    const nuevoProductoId = resProd.insertId;
    const skuGenerado = `PROD-${nuevoProductoId}-${Date.now().toString().slice(-4)}`;

    const [resVar] = await conexion.query(
      `INSERT INTO variantes_producto (producto_id, sku, nombre_variante, precio_override, activo)
       VALUES (?, ?, ?, NULL, 1)`,
      [nuevoProductoId, skuGenerado, varianteLimpia]
    );

    const nuevaVarianteId = resVar.insertId;

    await conexion.query(
      `INSERT INTO inventario (variante_id, cantidad_disponible, cantidad_reservada)
       VALUES (?, ?, 0)`,
      [nuevaVarianteId, stockInicial]
    );

    await conexion.commit();

    res.status(201).json({
      mensaje: `¡Producto "${nombreLimpio}" (#${nuevoProductoId}) creado con éxito con ${stockInicial} unidades de stock!`
    });
  } catch (error) {
    if (conexion) await conexion.rollback().catch(() => {});
    console.error('Error al crear producto:', error);
    res.status(500).json({
      error: `Error BD (${error.code || 'SQL'}): ${error.sqlMessage || error.message}`
    });
  } finally {
    if (conexion) conexion.release();
  }
});

// Buscador inteligente de imágenes: sirve fotos subidas a la BD (db-ID.jpg) y archivos de publico/img sin importar mayúsculas/minúsculas
app.use('/img', async (req, res, next) => {
  const archivoPedido = decodeURIComponent(req.path).replace(/^\/+/, '');
  const archivoMinuscula = archivoPedido.toLowerCase();

  // 1. Si es una imagen subida desde el panel admin guardada en la base de datos (formato: db-15.jpg)
  const matchDb = archivoMinuscula.match(/^db-(\d+)\.jpg$/);
  if (matchDb) {
    try {
      const idProd = Number(matchDb[1]);
      const [filas] = await poolConexiones.query('SELECT imagen FROM productos WHERE id = ?', [idProd]);
      if (filas.length && filas[0].imagen && filas[0].imagen.startsWith('data:image')) {
        const partes = filas[0].imagen.split(',');
        const mime = partes[0].match(/:(.*?);/)?.[1] || 'image/jpeg';
        const buffer = Buffer.from(partes[1], 'base64');
        res.setHeader('Content-Type', mime);
        res.setHeader('Cache-Control', 'no-cache');
        return res.send(buffer);
      }
    } catch (e) {
      console.error('Error sirviendo imagen desde BD:', e);
    }
  }

  // 2. Si es un archivo dentro de publico/img (ignorando mayúsculas/minúsculas y extensión .jpg/.png)
  const carpetasPosibles = [
    path.join(__dirname, 'publico', 'img'),
    path.join(__dirname, 'Publico', 'img')
  ];
  const nombreSinExt = archivoMinuscula.replace(/\.(jpg|jpeg|png|webp)$/, '');

  for (const carpeta of carpetasPosibles) {
    if (fs.existsSync(carpeta)) {
      try {
        const archivos = fs.readdirSync(carpeta);
        const encontrado =
          archivos.find(a => a.toLowerCase() === archivoMinuscula) ||
          archivos.find(a => a.toLowerCase().replace(/\.(jpg|jpeg|png|webp)$/, '') === nombreSinExt);
        if (encontrado) {
          return res.sendFile(path.join(carpeta, encontrado));
        }
      } catch (e) {
        // Ignorar error de lectura
      }
    }
  }
  next();
});

// Soporta tanto 'Publico' como 'publico' en servidores Linux
app.use(express.static(path.join(__dirname, 'Publico')));
app.use(express.static(path.join(__dirname, 'publico')));

// ---------- UTILIDADES ----------

async function hashearClave(clave) {
  const sal = crypto.randomBytes(16);
  const hash = await scrypt(clave, sal, 64);
  return `${sal.toString('hex')}:${hash.toString('hex')}`;
}

async function claveCorrecta(clave, guardado) {
  const [sal, hash] = guardado.split(':');
  const calculado = await scrypt(
    clave,
    Buffer.from(sal, 'hex'),
    64
  );
  return crypto.timingSafeEqual(
    calculado,
    Buffer.from(hash, 'hex')
  );
}

function responderError(res, codigo, mensaje) {
  if (res.req.accepts(['html', 'json']) === 'json') {
    return res.status(codigo).json({ error: mensaje });
  }
  res.status(codigo).send(
    `${mensaje}. <a href="javascript:history.back()">Volver</a>`
  );
}

function iniciarSesion(req, res, usuario) {
  req.session.regenerate((error) => {
    if (error) {
      return responderError(res, 500, 'Error al iniciar sesión');
    }
    req.session.usuario_id = usuario.id;
    req.session.rol = usuario.rol;
    res.redirect('/index.html');
  });
}

const texto = (valor, maximo) =>
  typeof valor === 'string' &&
  valor.trim().length > 0 &&
  valor.length <= maximo;

function exigirSesion(req, res, next) {
  if (!req.session.usuario_id) {
    return res.status(401).json({
      error: 'Iniciá sesión o registrate para comprar.'
    });
  }
  next();
}

function redondear(n) {
  return Math.round(n * 100) / 100;
}

function formatoMoneda(valor) {
  return Number(valor).toLocaleString('es-AR', {
    style: 'currency',
    currency: 'ARS'
  });
}

function capitalizarTexto(cadena) {
  return String(cadena)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/(^|\s)\S/g, (letra) => letra.toUpperCase());
}

const regexSoloLetras = /^(?!.*([A-Za-zÁÉÍÓÚáéíóúÑñ])\1\1)[A-Za-zÁÉÍÓÚáéíóúÑñ\s]{2,100}$/;
const regexEmail = /^(?=[^@]*[A-Za-z])[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/;
const regexTelefono = /^(?!.*(\d)\1{6})\+?[0-9]{8,15}$/;
const regexCalle = /^(?!.*([A-Za-zÁÉÍÓÚáéíóúÑñ])\1\1)(?=.*[A-Za-zÁÉÍÓÚáéíóúÑñ])[A-Za-zÁÉÍÓÚáéíóúÑñ0-9\s\.]{3,150}$/;
const regexAltura = /^([0-9]{1,6}|s\/n)$/i;
const regexUbicacion = /^(?!.*([A-Za-zÁÉÍÓÚáéíóúÑñ])\1\1)[A-Za-zÁÉÍÓÚáéíóúÑñ\s\.]{3,100}$/;
const regexCP = /^([0-9]{4}|[A-Za-z][0-9]{4}[A-Za-z]{0,3})$/;

const DOMINIOS_BLOQUEADOS = new Set([
  'web.com',
  'test.com',
  'example.com',
  'ejemplo.com',
  '123.com',
  'abc.com',
  'mail.com',
  'email.com',
  'yopmail.com',
  'tempmail.com',
  '10minutemail.com',
  'guerrillamail.com',
  'mailinator.com',
  'trashmail.com',
  'sharklasers.com',
  'getnada.com',
  'temp-mail.org'
]);

const PROVINCIAS_VALIDAS = new Set([
  'Ciudad Autónoma de Buenos Aires',
  'Buenos Aires',
  'Catamarca',
  'Chaco',
  'Chubut',
  'Córdoba',
  'Corrientes',
  'Entre Ríos',
  'Formosa',
  'Jujuy',
  'La Pampa',
  'La Rioja',
  'Mendoza',
  'Misiones',
  'Neuquén',
  'Río Negro',
  'Salta',
  'San Juan',
  'San Luis',
  'Santa Cruz',
  'Santa Fe',
  'Santiago del Estero',
  'Tierra del Fuego',
  'Tucumán'
]);

async function esCorreoConServidorReal(email) {
  const partes = String(email).trim().toLowerCase().split('@');
  if (partes.length !== 2) return false;
  const dominio = partes[1];

  if (DOMINIOS_BLOQUEADOS.has(dominio)) {
    return false;
  }

  try {
    const registrosMx = await dns.resolveMx(dominio);
    return (
      Array.isArray(registrosMx) &&
      registrosMx.length > 0 &&
      registrosMx.some((r) => r.exchange && r.exchange.trim().length > 0)
    );
  } catch {
    return false;
  }
}

async function enviarEmailVerificacion(emailDestino, nombreCliente, codigo) {
  if (!transporter) {
    throw new Error('Falta configurar EMAIL_USUARIO y EMAIL_PASSWORD en .env');
  }

  await transporter.sendMail({
    from: `"Los Patos Tienda" <${process.env.EMAIL_USUARIO.trim()}>`,
    to: emailDestino,
    subject: `Tu código de verificación es ${codigo} | Los Patos`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #e0e0e0; border-radius: 10px; color: #222;">
        <h2 style="margin-top: 0; color: #1f3b2c;">¡Hola, ${nombreCliente}!</h2>
        <p>Gracias por registrarte en <strong>Los Patos</strong>. Para validar que este correo es tuyo y poder enviarte tus comprobantes de compra, ingresá el siguiente código de 6 dígitos en la página:</p>
        <div style="margin: 24px 0; padding: 16px; background: #f4f7f5; border-radius: 8px; text-align: center; font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #1f3b2c;">
          ${codigo}
        </div>
        <p style="font-size: 13px; color: #666;">Si no creaste una cuenta en Los Patos, podés ignorar este mensaje.</p>
      </div>
    `
  });
}

async function enviarComprobantePedido(pedido) {
  if (!transporter) return;

  const filasHtml = pedido.items
    .map(
      (item) => `
      <tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #eee;">
          <strong>${item.nombre}</strong> × ${item.cantidad}<br>
          <small style="color: #666;">${item.nombre_variante || 'Variante única'}</small>
        </td>
        <td style="padding: 8px 0; border-bottom: 1px solid #eee; text-align: right;">
          ${formatoMoneda(item.subtotal)}
        </td>
      </tr>`
    )
    .join('');

  const filaDescuentoHtml =
    pedido.descuento > 0
      ? `<tr>
          <td style="padding: 6px 0; color: #20834c;">Descuento primera compra (10% OFF)</td>
          <td style="padding: 6px 0; text-align: right; color: #20834c;">- ${formatoMoneda(pedido.descuento)}</td>
        </tr>`
      : '';

  const baseUrl = (process.env.URL_BASE || 'http://localhost:3000').replace(/\/+$/, '');
  const urlComprobante = `${baseUrl}/confirmacion.html?pedido=${encodeURIComponent(
    pedido.numero
  )}&token=${encodeURIComponent(pedido.token)}`;

  await transporter.sendMail({
    from: `"Los Patos Tienda" <${process.env.EMAIL_USUARIO.trim()}>`,
    to: pedido.email,
    subject: `Comprobante de tu pedido #${pedido.numero} | Los Patos`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e0e0e0; border-radius: 10px; color: #222;">
        <h2 style="margin-top: 0; color: #1f3b2c;">¡Gracias por tu compra, ${pedido.cliente}!</h2>
        <p>Tu pedido <strong>#${pedido.numero}</strong> fue registrado correctamente en <strong>Los Patos</strong>.</p>
        
        <h3 style="border-bottom: 2px solid #1f3b2c; padding-bottom: 6px;">Detalle del pedido</h3>
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px;">
          ${filasHtml}
          <tr>
            <td style="padding: 8px 0 4px;">Subtotal</td>
            <td style="padding: 8px 0 4px; text-align: right;">${formatoMoneda(pedido.subtotal)}</td>
          </tr>
          ${filaDescuentoHtml}
          <tr>
            <td style="padding: 4px 0;">Envío</td>
            <td style="padding: 4px 0; text-align: right;">${pedido.envio > 0 ? formatoMoneda(pedido.envio) : 'Gratis'}</td>
          </tr>
          <tr>
            <td style="padding: 10px 0; font-size: 18px; font-weight: bold; border-top: 2px solid #ddd;">Total</td>
            <td style="padding: 10px 0; font-size: 18px; font-weight: bold; text-align: right; border-top: 2px solid #ddd;">${formatoMoneda(pedido.total)}</td>
          </tr>
        </table>

        <p style="margin: 6px 0;"><strong>Método de pago:</strong> ${
          pedido.pago === 'transferencia' ? 'Transferencia bancaria' : 'Efectivo al retirar en el local'
        }</p>
        <p style="margin: 6px 0;"><strong>Entrega:</strong> ${
          pedido.entrega === 'domicilio' ? `Envío a domicilio (${pedido.direccion})` : 'Retiro en el local'
        }</p>
        ${pedido.nota ? `<p style="margin: 6px 0;"><strong>Nota:</strong> ${pedido.nota}</p>` : ''}

        <div style="margin-top: 24px; text-align: center;">
          <a href="${urlComprobante}" style="display: inline-block; padding: 12px 20px; background: #1f3b2c; color: #fff; text-decoration: none; border-radius: 6px; font-weight: bold;">
            Ver comprobante online
          </a>
        </div>
      </div>
    `
  });
}

// ---------- REGISTRO CON VERIFICACIÓN REAL DE EMAIL ----------

app.post('/registro', async (req, res) => {
  const b = req.body;

  if (
    !texto(b.nombre, 100) ||
    !regexSoloLetras.test(b.nombre.trim()) ||
    !texto(b.apellido, 100) ||
    !regexSoloLetras.test(b.apellido.trim())
  ) {
    return responderError(res, 400, 'Ingresá un nombre y apellido reales (solo letras, sin repeticiones inválidas)');
  }

  const emailLimpio = texto(b.email, 150) ? b.email.trim().toLowerCase() : '';

  if (!emailLimpio || !regexEmail.test(emailLimpio)) {
    return responderError(res, 400, 'Correo electrónico inválido (debe incluir letras antes del @)');
  }

  if (!(await esCorreoConServidorReal(emailLimpio))) {
    return responderError(
      res,
      400,
      'El correo ingresado no pertenece a un proveedor de correo real o válido. Usá un correo verdadero (ej: Gmail, Outlook, Yahoo, etc.)'
    );
  }

  if (
    !texto(b.telefono, 30) ||
    !regexTelefono.test(b.telefono.trim())
  ) {
    return responderError(res, 400, 'Ingresá un teléfono válido (solo números, entre 8 y 15 dígitos)');
  }

  if (
    typeof b.password !== 'string' ||
    b.password.length < 8 ||
    b.password.length > 200
  ) {
    return responderError(
      res,
      400,
      'La contraseña debe tener entre 8 y 200 caracteres'
    );
  }

  if (b.password !== b.confirmar_password) {
    return responderError(res, 400, 'Las contraseñas no coinciden');
  }

  if (
    !texto(b.calle, 150) ||
    !regexCalle.test(b.calle.trim()) ||
    !texto(b.numero, 20) ||
    !regexAltura.test(b.numero.trim()) ||
    !texto(b.ciudad, 100) ||
    !regexUbicacion.test(b.ciudad.trim()) ||
    !texto(b.provincia, 100) ||
    !PROVINCIAS_VALIDAS.has(b.provincia.trim()) ||
    !texto(b.codigo_postal, 20) ||
    !regexCP.test(b.codigo_postal.trim())
  ) {
    return responderError(res, 400, 'Completá una calle, altura, ciudad, provincia válida de la lista y código postal real');
  }

  if (!b.terminos || !b.privacidad) {
    return responderError(
      res,
      400,
      'Tenés que aceptar los términos y la política de privacidad'
    );
  }

  let conexion;

  try {
    conexion = await poolConexiones.getConnection();
    const hashClave = await hashearClave(b.password);
    const codigoVerificacion = String(crypto.randomInt(100000, 1000000));
    const nombreFormateado = capitalizarTexto(b.nombre);

    await conexion.beginTransaction();

    const [resultado] = await conexion.query(
      `INSERT INTO usuarios
       (email, password_hash, nombre, apellido, telefono, rol, codigo_verificacion, activo,
        creado_en, actualizado_en)
       VALUES (?, ?, ?, ?, ?, 'cliente', ?, 0, NOW(), NOW())`,
      [
        emailLimpio,
        hashClave,
        nombreFormateado,
        capitalizarTexto(b.apellido),
        b.telefono.trim(),
        codigoVerificacion
      ]
    );

    await conexion.query(
      `INSERT INTO direcciones
       (usuario_id, nombre_referencia, calle, numero,
        piso_departamento, ciudad, provincia, codigo_postal,
        es_predeterminada, creado_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        resultado.insertId,
        b.nombre_referencia ? capitalizarTexto(b.nombre_referencia) : null,
        capitalizarTexto(b.calle),
        b.numero.trim().toUpperCase(),
        b.piso_departamento ? b.piso_departamento.trim().toUpperCase() : null,
        capitalizarTexto(b.ciudad),
        b.provincia.trim(),
        b.codigo_postal.trim().toUpperCase(),
        b.es_predeterminada === '1'
      ]
    );

    await enviarEmailVerificacion(emailLimpio, nombreFormateado, codigoVerificacion);

    await conexion.commit();

    res.redirect(`/verificar.html?email=${encodeURIComponent(emailLimpio)}`);

  } catch (error) {
    if (conexion) await conexion.rollback().catch(() => {});

    if (error.code === 'ER_DUP_ENTRY') {
      return responderError(res, 409, 'Ese correo ya está registrado');
    }

    console.error('Error en registro:', error);
    responderError(
      res,
      500,
      'No se pudo enviar el correo de verificación. Revisá que el correo exista y que EMAIL_USUARIO / EMAIL_PASSWORD estén bien configurados'
    );

  } finally {
    if (conexion) conexion.release();
  }
});

// ---------- VERIFICAR CÓDIGO DE CORREO ----------

app.post('/verificar-email', async (req, res) => {
  const email = texto(req.body?.email, 150) ? req.body.email.trim().toLowerCase() : '';
  const codigo = typeof req.body?.codigo === 'string' ? req.body.codigo.trim() : '';

  if (!email || !/^[0-9]{6}$/.test(codigo)) {
    return responderError(res, 400, 'Ingresá tu correo y el código de 6 dígitos');
  }

  try {
    const [filas] = await poolConexiones.query(
      `SELECT id, rol, activo, codigo_verificacion
       FROM usuarios
       WHERE email = ?`,
      [email]
    );

    const usuario = filas[0];

    if (!usuario) {
      return responderError(res, 404, 'No encontramos una cuenta con ese correo');
    }

    if (usuario.activo) {
      return iniciarSesion(req, res, usuario);
    }

    if (!usuario.codigo_verificacion || usuario.codigo_verificacion !== codigo) {
      return responderError(res, 400, 'El código ingresado es incorrecto');
    }

    await poolConexiones.query(
      `UPDATE usuarios
       SET activo = 1, codigo_verificacion = NULL, actualizado_en = NOW()
       WHERE id = ?`,
      [usuario.id]
    );

    iniciarSesion(req, res, usuario);

  } catch (error) {
    console.error('Error al verificar email:', error);
    responderError(res, 500, 'Error al verificar el código');
  }
});

// ---------- REENVIAR CÓDIGO DE VERIFICACIÓN ----------

app.post('/reenviar-codigo', async (req, res) => {
  const email = texto(req.body?.email, 150) ? req.body.email.trim().toLowerCase() : '';

  if (!email) {
    return res.status(400).json({ error: 'Correo inválido' });
  }

  try {
    const [filas] = await poolConexiones.query(
      `SELECT id, nombre, activo
       FROM usuarios
       WHERE email = ?`,
      [email]
    );

    const usuario = filas[0];
    if (!usuario) {
      return res.status(404).json({ error: 'No existe un registro pendiente con ese correo' });
    }

    if (usuario.activo) {
      return res.status(400).json({ error: 'Esta cuenta ya está verificada. Podés iniciar sesión.' });
    }

    const nuevoCodigo = String(crypto.randomInt(100000, 1000000));

    await poolConexiones.query(
      `UPDATE usuarios
       SET codigo_verificacion = ?, actualizado_en = NOW()
       WHERE id = ?`,
      [nuevoCodigo, usuario.id]
    );

    await enviarEmailVerificacion(email, usuario.nombre, nuevoCodigo);

    res.json({ mensaje: '¡Nuevo código enviado! Revisá tu correo.' });

  } catch (error) {
    console.error('Error al reenviar código:', error);
    res.status(500).json({ error: 'No se pudo enviar el correo en este momento.' });
  }
});

// ---------- INICIAR SESIÓN ----------

app.post('/login', async (req, res) => {
  const { email, password } = req.body;

  if (
    !texto(email, 150) ||
    typeof password !== 'string' ||
    password.length > 200
  ) {
    return responderError(res, 400, 'Datos inválidos');
  }

  try {
    const emailLimpio = email.trim().toLowerCase();

    const [filas] = await poolConexiones.query(
      `SELECT id, password_hash, rol, activo
       FROM usuarios
       WHERE email = ?`,
      [emailLimpio]
    );

    const usuario = filas[0];

    if (
      !usuario ||
      !usuario.password_hash ||
      !(await claveCorrecta(password, usuario.password_hash))
    ) {
      return responderError(
        res,
        401,
        'Correo o contraseña incorrectos'
      );
    }

    if (!usuario.activo) {
      return responderError(
        res,
        403,
        'Tu cuenta todavía no está verificada. Revisá el código enviado a tu correo en /verificar.html?email=' +
          encodeURIComponent(emailLimpio)
      );
    }

    iniciarSesion(req, res, usuario);

  } catch (error) {
    console.error(error);
    responderError(res, 500, 'Error al iniciar sesión');
  }
});

// ---------- CERRAR SESIÓN ----------

app.post('/logout', (req, res) => {
  req.session.destroy((error) => {
    if (error) {
      return responderError(res, 500, 'Error al cerrar sesión');
    }

    res.clearCookie('connect.sid');
    res.redirect('/index.html');
  });
});

// ---------- USUARIO ACTUAL ----------

app.get('/api/yo', async (req, res) => {
  if (!req.session.usuario_id) {
    return res.status(401).json({ error: 'No autenticado' });
  }

  try {
    const [filas] = await poolConexiones.query(
      `SELECT id, email, nombre, apellido, rol
       FROM usuarios WHERE id = ?`,
      [req.session.usuario_id]
    );

    if (!filas.length) {
      return res.status(401).json({ error: 'Usuario no encontrado' });
    }

    res.json(filas[0]);

  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error al obtener el usuario' });
  }
});

// ---------- CATEGORÍAS ----------

app.get('/api/categorias', async (req, res) => {
  try {
    const [categorias] = await poolConexiones.query(
      `SELECT id, categoria_padre_id, nombre, slug, descripcion
       FROM categorias WHERE activa = TRUE`
    );

    res.json(categorias);

  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error al obtener categorías' });
  }
});

// ---------- TODOS LOS PRODUCTOS ----------

app.get('/api/productos', async (req, res) => {
  const slugCategoria =
    typeof req.query.categoria === 'string'
      ? req.query.categoria
      : null;

  try {
    const [productos] = await poolConexiones.query(
      `SELECT
         p.id,
         p.nombre,
         p.descripcion,
         p.precio_base,
         p.imagen,
         c.nombre AS categoria
       FROM productos p
       JOIN categorias c ON c.id = p.categoria_id
       WHERE p.activo = TRUE
         AND c.activa = TRUE
         AND (? IS NULL OR c.slug = ?)
       ORDER BY p.id DESC
       LIMIT 100`,
      [slugCategoria, slugCategoria]
    );

    res.json(productos.map(p => ({ ...p, imagen: normalizarRutaImagen(p.id, p.imagen) })));

  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error al obtener productos' });
  }
});

// ---------- DETALLE DE PRODUCTO ----------

app.get('/api/productos/:id', async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isSafeInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'ID inválido' });
  }

  try {
    const [productos] = await poolConexiones.query(
      `SELECT id, categoria_id, nombre, descripcion,
              precio_base, imagen
       FROM productos
       WHERE id = ? AND activo = TRUE`,
      [id]
    );

    if (!productos.length) {
      return res.status(404).json({
        error: 'Producto no encontrado'
      });
    }

    const [variantes] = await poolConexiones.query(
      `SELECT
         v.id,
         v.sku,
         v.nombre_variante,
         COALESCE(v.precio_override, ?) AS precio,
         COALESCE(
           i.cantidad_disponible - i.cantidad_reservada,
           0
         ) AS stock
       FROM variantes_producto v
       LEFT JOIN inventario i ON i.variante_id = v.id
       WHERE v.producto_id = ?
         AND v.activo = TRUE`,
      [productos[0].precio_base, id]
    );

    res.json({
      ...productos[0],
      imagen: normalizarRutaImagen(productos[0].id, productos[0].imagen),
      variantes
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error al obtener el producto' });
  }
});

// ---------- CARRITO ----------

function carritoSesion(req) {
  if (!req.session.carrito) {
    req.session.carrito = {};
  }
  return req.session.carrito;
}

function guardarSesion(req) {
  return new Promise((resolve, reject) => {
    req.session.save((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

async function carritoCompleto(req) {
  const guardado = carritoSesion(req);

  const ids = Object.keys(guardado).filter(
    id => Number.isSafeInteger(Number(id)) && Number(id) > 0
  );

  if (!ids.length) {
    return { items: [], unidades: 0, subtotal: 0 };
  }

  const signos = ids.map(() => '?').join(',');

  const [filas] = await poolConexiones.query(
    `SELECT
       v.id AS variante_id,
       v.nombre_variante,
       p.id AS producto_id,
       p.nombre,
       p.imagen,
       c.nombre AS categoria,
       COALESCE(v.precio_override, p.precio_base) AS precio,
       COALESCE(
         i.cantidad_disponible - i.cantidad_reservada,
         0
       ) AS stock
     FROM variantes_producto v
     JOIN productos p ON p.id = v.producto_id AND p.activo = 1
     JOIN categorias c ON c.id = p.categoria_id AND c.activa = 1
     LEFT JOIN inventario i ON i.variante_id = v.id
     WHERE v.activo = 1 AND v.id IN (${signos})`,
    ids
  );

  const items = filas.map(f => {
    const cantidad = Number(guardado[f.variante_id]);
    const precio = Number(f.precio);

    return {
      ...f,
      imagen: normalizarRutaImagen(f.producto_id, f.imagen),
      precio,
      stock: Math.max(0, Number(f.stock)),
      cantidad,
      subtotal: redondear(precio * cantidad)
    };
  }).filter(f =>
    Number.isInteger(f.cantidad) && f.cantidad > 0
  );

  const subtotal = redondear(
    items.reduce((s, f) => s + f.subtotal, 0)
  );

  return {
    items,
    unidades: items.reduce((s, f) => s + f.cantidad, 0),
    subtotal
  };
}

function cantidadValida(valor) {
  return Number.isInteger(valor) && valor >= 1 && valor <= 99;
}

async function existeVarianteDisponible(id) {
  const [filas] = await poolConexiones.query(
    `SELECT
       COALESCE(
         i.cantidad_disponible - i.cantidad_reservada,
         0
       ) AS stock
     FROM variantes_producto v
     JOIN productos p ON p.id = v.producto_id
     JOIN categorias c ON c.id = p.categoria_id
     LEFT JOIN inventario i ON i.variante_id = v.id
     WHERE v.id = ?
       AND v.activo = 1
       AND p.activo = 1
       AND c.activa = 1`,
    [id]
  );

  return filas.length
    ? Math.max(0, Number(filas[0].stock))
    : null;
}

// ---------- CONSULTAR CARRITO ----------

app.get('/api/carrito', async (req, res) => {
  try {
    res.json(await carritoCompleto(req));
  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: 'No se pudo cargar el carrito'
    });
  }
});

// ---------- AGREGAR AL CARRITO ----------

app.post('/api/carrito', exigirSesion, async (req, res) => {
  const id = Number(req.body?.variante_id);
  const cantidad = Number(req.body?.cantidad);

  if (
    !Number.isSafeInteger(id) ||
    id < 1 ||
    !cantidadValida(cantidad)
  ) {
    return res.status(400).json({
      error: 'Variante o cantidad inválida'
    });
  }

  try {
    const stock = await existeVarianteDisponible(id);

    if (stock === null) {
      return res.status(404).json({
        error: 'La variante no existe'
      });
    }

    const carrito = carritoSesion(req);
    const nuevaCantidad = (Number(carrito[id]) || 0) + cantidad;

    if (nuevaCantidad > stock) {
      return res.status(409).json({
        error: `Stock insuficiente. Disponible: ${stock}`
      });
    }

    if (nuevaCantidad > 99) {
      return res.status(400).json({
        error: 'Máximo 99 unidades por variante'
      });
    }

    carrito[id] = nuevaCantidad;

    await guardarSesion(req);
    res.json(await carritoCompleto(req));

  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: 'No se pudo agregar el producto'
    });
  }
});

// ---------- ACTUALIZAR CANTIDAD ----------

app.patch('/api/carrito/:id', exigirSesion, async (req, res) => {
  const id = Number(req.params.id);
  const cantidad = Number(req.body?.cantidad);

  if (
    !Number.isSafeInteger(id) ||
    id < 1 ||
    !cantidadValida(cantidad)
  ) {
    return res.status(400).json({
      error: 'Cantidad inválida'
    });
  }

  try {
    const carrito = carritoSesion(req);

    if (!carrito[id]) {
      return res.status(404).json({
        error: 'No está en el carrito'
      });
    }

    const stock = await existeVarianteDisponible(id);

    if (stock === null || cantidad > stock) {
      return res.status(409).json({
        error: `Stock insuficiente. Disponible: ${stock ?? 0}`
      });
    }

    carrito[id] = cantidad;

    await guardarSesion(req);
    res.json(await carritoCompleto(req));

  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: 'No se pudo actualizar la cantidad'
    });
  }
});

// ---------- ELIMINAR PRODUCTO ----------

app.delete('/api/carrito/:id', exigirSesion, async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({
      error: 'Variante inválida'
    });
  }

  try {
    delete carritoSesion(req)[id];

    await guardarSesion(req);
    res.json(await carritoCompleto(req));

  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: 'No se pudo eliminar el producto'
    });
  }
});

// ---------- CHECKOUT Y PEDIDOS ----------

const COSTO_ENVIO = 3500;

const valido = (valor, maximo) =>
  typeof valor === 'string' &&
  valor.trim().length > 0 &&
  valor.trim().length <= maximo;

// ---------- RESUMEN DEL CHECKOUT ----------

app.get('/api/checkout/resumen', exigirSesion, async (req, res) => {
  try {
    const carrito = await carritoCompleto(req);

    if (!carrito.items.length) {
      return res.status(400).json({
        error: 'El carrito está vacío.'
      });
    }

    if (
      carrito.items.some(
        item => item.cantidad > item.stock
      )
    ) {
      return res.status(409).json({
        error: 'Uno de los productos no tiene stock suficiente.'
      });
    }

    const entrega = req.query.entrega;

    if (!['retiro', 'domicilio'].includes(entrega)) {
      return res.status(400).json({
        error: 'Método de entrega inválido.'
      });
    }

    const usuarioId = req.session.usuario_id;

    const [pedidos] = await poolConexiones.query(
      `SELECT COUNT(*) AS total
       FROM pedidos_web
       WHERE usuario_id = ?`,
      [usuarioId]
    );

    const primeraCompra = Number(pedidos[0].total) === 0;

    const subtotal = redondear(carrito.subtotal);

    const descuento = primeraCompra
      ? redondear(subtotal * 0.10)
      : 0;

    const envio = entrega === 'domicilio'
      ? COSTO_ENVIO
      : 0;

    const total = redondear(
      subtotal - descuento + envio
    );

    res.json({
      subtotal,
      primeraCompra,
      descuento,
      envio,
      total
    });

  } catch (error) {
    console.error('Error resumen checkout:', error);

    res.status(500).json({
      error: 'No se pudo calcular el resumen del pedido.'
    });
  }
});

// ---------- CONFIRMAR PEDIDO Y ENVIAR COMPROBANTE POR EMAIL ----------

app.post('/api/pedidos', exigirSesion, async (req, res) => {
  const b = req.body || {};

  if (
    !valido(b.cliente, 120) ||
    !regexSoloLetras.test(b.cliente.trim()) ||
    !valido(b.email, 150) ||
    !regexEmail.test(b.email.trim()) ||
    !valido(b.telefono, 40) ||
    !regexTelefono.test(b.telefono.trim())
  ) {
    return res.status(400).json({
      error: 'Completá nombre (solo letras), correo electrónico y teléfono (solo números) válidos.'
    });
  }

  if (
    !['transferencia', 'efectivo'].includes(b.pago) ||
    !['retiro', 'domicilio'].includes(b.entrega)
  ) {
    return res.status(400).json({
      error: 'Seleccioná un método de pago y de entrega.'
    });
  }

  if (b.pago === 'efectivo' && b.entrega !== 'retiro') {
    return res.status(400).json({
      error: 'El pago en efectivo es solo al retirar en el local.'
    });
  }

  if (
    b.entrega === 'domicilio' &&
    (!valido(b.direccion, 240) || !regexCalle.test(b.direccion.trim()))
  ) {
    return res.status(400).json({
      error: 'Ingresá una dirección de entrega válida.'
    });
  }

  if (
    b.nota != null &&
    (typeof b.nota !== 'string' || b.nota.length > 500)
  ) {
    return res.status(400).json({
      error: 'Nota demasiado larga.'
    });
  }

  const guardado = req.session.carrito || {};
  const ids = Object.keys(guardado).map(Number);

  if (
    !ids.length ||
    ids.some(id => !Number.isSafeInteger(id) || id <= 0)
  ) {
    return res.status(400).json({
      error: 'El carrito está vacío o es inválido.'
    });
  }

  ids.sort((a, b) => a - b);

  let conexion;
  let confirmada = false;

  try {
    conexion = await poolConexiones.getConnection();
    await conexion.beginTransaction();

    const usuarioId = req.session.usuario_id;

    const [usuarios] = await conexion.query(
      'SELECT id FROM usuarios WHERE id = ? FOR UPDATE',
      [usuarioId]
    );

    if (!usuarios.length) {
      throw Object.assign(
        new Error('Usuario no encontrado.'),
        { http: 401 }
      );
    }

    const items = [];

    for (const id of ids) {
      const cantidad = Number(guardado[id]);

      if (
        !Number.isInteger(cantidad) ||
        cantidad < 1 ||
        cantidad > 99
      ) {
        throw Object.assign(
          new Error('Cantidad inválida en el carrito.'),
          { http: 400 }
        );
      }

      const [filas] = await conexion.query(
        `SELECT
           v.id AS variante_id,
           v.nombre_variante,
           p.nombre,
           COALESCE(v.precio_override, p.precio_base) AS precio,
           COALESCE(
             i.cantidad_disponible - i.cantidad_reservada,
             0
           ) AS stock,
           i.variante_id AS tiene_inventario
         FROM variantes_producto v
         INNER JOIN productos p
           ON p.id = v.producto_id AND p.activo = 1
         INNER JOIN categorias c
           ON c.id = p.categoria_id AND c.activa = 1
         LEFT JOIN inventario i
           ON i.variante_id = v.id
         WHERE v.id = ? AND v.activo = 1
         FOR UPDATE`,
        [id]
      );

      const item = filas[0];

      if (
        !item ||
        !item.tiene_inventario ||
        Number(item.stock) < cantidad
      ) {
        throw Object.assign(
          new Error('No hay stock suficiente para una variante del carrito.'),
          { http: 409 }
        );
      }

      const precio = Number(item.precio);

      if (!Number.isFinite(precio) || precio < 0) {
        throw Object.assign(
          new Error('Precio de producto inválido.'),
          { http: 409 }
        );
      }

      items.push({
        ...item,
        cantidad,
        precio,
        subtotal: redondear(precio * cantidad)
      });
    }

    const subtotal = redondear(
      items.reduce((s, i) => s + i.subtotal, 0)
    );

    const [anteriores] = await conexion.query(
      `SELECT COUNT(*) AS total
       FROM pedidos_web
       WHERE usuario_id = ?`,
      [usuarioId]
    );

    const primeraCompra =
      Number(anteriores[0].total) === 0;

    const descuento = primeraCompra
      ? redondear(subtotal * 0.10)
      : 0;

    const envio = b.entrega === 'domicilio'
      ? COSTO_ENVIO
      : 0;

    const total = redondear(
      subtotal - descuento + envio
    );

    const token = crypto.randomBytes(32).toString('hex');
    const clienteFormateado = capitalizarTexto(b.cliente);
    const emailLimpio = b.email.trim().toLowerCase();
    const direccionFormateada =
      b.entrega === 'domicilio' ? capitalizarTexto(b.direccion) : null;
    const notaLimpia = (b.nota || '').trim() || null;

    const [result] = await conexion.query(
      `INSERT INTO pedidos_web
       (
         token_acceso,
         usuario_id,
         cliente,
         email,
         telefono,
         direccion,
         nota,
         pago,
         entrega,
         subtotal,
         descuento,
         costo_envio,
         total
       )
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        token,
        usuarioId,
        clienteFormateado,
        emailLimpio,
        b.telefono.trim(),
        direccionFormateada,
        notaLimpia,
        b.pago,
        b.entrega,
        subtotal,
        descuento,
        envio,
        total
      ]
    );

    for (const item of items) {
      await conexion.query(
        `INSERT INTO pedido_web_items
         (
           pedido_id,
           variante_id,
           producto_nombre,
           variante_nombre,
           precio_unitario,
           cantidad,
           subtotal
         )
         VALUES (?,?,?,?,?,?,?)`,
        [
          result.insertId,
          item.variante_id,
          item.nombre,
          item.nombre_variante,
          item.precio,
          item.cantidad,
          item.subtotal
        ]
      );

      const [actualizacion] = await conexion.query(
        `UPDATE inventario
         SET cantidad_disponible = cantidad_disponible - ?
         WHERE variante_id = ?
           AND cantidad_disponible - cantidad_reservada >= ?`,
        [
          item.cantidad,
          item.variante_id,
          item.cantidad
        ]
      );

      if (actualizacion.affectedRows !== 1) {
        throw Object.assign(
          new Error('El stock cambió durante la compra. Reintentá.'),
          { http: 409 }
        );
      }
    }

    await conexion.commit();
    confirmada = true;

    req.session.carrito = {};

    try {
      await guardarSesion(req);
    } catch (error) {
      console.error(
        'Pedido guardado, pero no se pudo vaciar el carrito:',
        error
      );
    }

    enviarComprobantePedido({
      numero: result.insertId,
      token,
      cliente: clienteFormateado,
      email: emailLimpio,
      pago: b.pago,
      entrega: b.entrega,
      direccion: direccionFormateada,
      nota: notaLimpia,
      subtotal,
      descuento,
      envio,
      total,
      items
    }).catch((err) => {
      console.error('No se pudo enviar el comprobante por email:', err);
    });

    res.status(201).json({
      numero: result.insertId,
      token,
      subtotal,
      descuento,
      envio,
      total
    });

  } catch (error) {
    if (conexion && !confirmada) {
      await conexion.rollback().catch(() => {});
    }

    console.error('Error checkout:', error);

    if (!res.headersSent) {
      res.status(error.http || 500).json({
        error: error.http
          ? error.message
          : 'No se pudo registrar el pedido.'
      });
    }

  } finally {
    if (conexion) conexion.release();
  }
});

// ---------- CONSULTAR PEDIDO ----------

app.get('/api/pedidos/:numero', async (req, res) => {
  const numero = Number(req.params.numero);
  const token = req.query.token;

  if (
    !Number.isSafeInteger(numero) ||
    numero < 1 ||
    typeof token !== 'string' ||
    !/^[a-f0-9]{64}$/.test(token)
  ) {
    return res.status(400).json({
      error: 'Datos del pedido inválidos.'
    });
  }

  try {
    const [filas] = await poolConexiones.query(
      `SELECT
         id AS numero,
         cliente,
         email,
         telefono,
         direccion,
         nota,
         pago,
         entrega,
         subtotal,
         descuento,
         costo_envio AS envio,
         total,
         estado
       FROM pedidos_web
       WHERE id = ? AND token_acceso = ?`,
      [numero, token]
    );

    if (!filas.length) {
      return res.status(404).json({
        error: 'Pedido no encontrado.'
      });
    }

    const [items] = await poolConexiones.query(
      `SELECT
         producto_nombre AS nombre,
         variante_nombre AS variante,
         cantidad,
         precio_unitario AS precio,
         subtotal
       FROM pedido_web_items
       WHERE pedido_id = ?
       ORDER BY id`,
      [numero]
    );

    res.json({
      ...filas[0],
      items
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: 'No se pudo consultar el pedido.'
    });
  }
});

// ---------- BLOQUEO DE ACCESO A ADMIN ----------
// Middleware que bloquea a clientes no logueados o sin permiso de staff
function exigirAccesoStaff(req, res, next) {
  // 1. Si no inició sesión en absoluto, lo mandamos al login
  if (!req.session || !req.session.usuario_id) {
    // Si pidió datos por fetch (API), devolvemos error 401 JSON
    if (req.path.startsWith('/api/')) {
      return res.status(401).json({ error: 'No autenticado. Iniciá sesión.' });
    }
    // Si entró por navegador, lo redirigimos a la pantalla de acceso
    return res.redirect('/acceso-equipo');
  }

  // 2. Si inició sesión, pero es un 'cliente' común, le prohibimos la entrada (Error 403)
  if (req.session.rol === 'cliente') {
    if (req.path.startsWith('/api/')) {
      return res.status(403).json({ error: 'Acceso denegado: zona exclusiva del equipo.' });
    }
    return res.status(403).send(`
      <div style="font-family:sans-serif;text-align:center;margin-top:60px;">
        <h1 style="color:#b42318;">403 - Acceso Restringido</h1>
        <p>Esta sección es exclusiva para personal autorizado de Los Patos.</p>
        <a href="/catalogo">Volver a la tienda</a>
      </div>
    `);
  }

  // 3. Si es 'admin' o 'empleado', lo dejamos pasar
  next();
}

// ---------- URLs LIMPIAS ----------

// 1. Ruta limpia y protegida para el panel interno (solo empleados y admin)
app.get('/admin', exigirAccesoStaff, (req, res) => {
  // Acá servimos el HTML del panel interno (o res.sendFile desde una carpeta privada 'vistas/')
  res.sendFile(path.join(__dirname, 'privado', 'admin.html'));
});

// 2. Bloqueamos explícitamente intentos viejos de entrar a /admin o /admin.html
app.get(['/admin', '/admin.html'], (req, res) => {
  res.redirect('/admin');
});

// 3. URLs limpias para toda la tienda (ej: /catalogo en vez de /catalogo.html)
const paginasPublicas = ['index', 'catalogo', 'producto', 'carrito', 'checkout', 'login', 'registro', 'verificar', 'confirmacion'];
paginasPublicas.forEach((pagina) => {
  app.get(`/${pagina}`, (req, res) => {
    res.sendFile(path.join(__dirname, 'publico', `${pagina}.html`));
  });
});

// ---------- INICIAR SERVIDOR ----------

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor corriendo en http://localhost:${PORT}`);
});

