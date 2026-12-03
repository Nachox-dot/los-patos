require('dotenv').config();

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { promisify } = require('util');
const express = require('express');
const session = require('express-session');
const poolConexiones = require('./db');

const scrypt = promisify(crypto.scrypt);
const app = express();

if (!process.env.SECRETO_SESION) {
  throw new Error('Falta SECRETO_SESION en el archivo .env');
}

const CARPETA_PUBLICA = fs.existsSync(path.join(__dirname, 'publico'))
  ? path.join(__dirname, 'publico')
  : path.join(__dirname, 'Publico');

app.set('trust proxy', 1);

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

// ---------- INICIALIZACIÓN DE TABLAS Y COLUMNAS ----------

async function inicializarTablasInternas() {
  try {
    await poolConexiones.query(`ALTER TABLE usuarios ADD COLUMN dni VARCHAR(20) NULL`).catch(() => {});
    await poolConexiones.query(`ALTER TABLE usuarios ADD COLUMN foto_perfil LONGTEXT NULL`).catch(() => {});
    await poolConexiones.query(`ALTER TABLE pedidos_web MODIFY COLUMN pago VARCHAR(40) NOT NULL DEFAULT 'transferencia'`).catch(() => {});
    await poolConexiones.query(`ALTER TABLE pedidos_web ADD COLUMN detalle_pago VARCHAR(255) NULL`).catch(() => {});

    await poolConexiones.query(`
      CREATE TABLE IF NOT EXISTS permisos_staff (
        usuario_id INT PRIMARY KEY,
        puede_crear_productos TINYINT(1) NOT NULL DEFAULT 0,
        puede_editar_productos TINYINT(1) NOT NULL DEFAULT 0,
        puede_eliminar_productos TINYINT(1) NOT NULL DEFAULT 0,
        puede_ver_pedidos TINYINT(1) NOT NULL DEFAULT 1,
        puede_gestionar_equipo TINYINT(1) NOT NULL DEFAULT 0,
        actualizado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_permisos_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
      )
    `);

    await poolConexiones.query(`
      CREATE TABLE IF NOT EXISTS auditoria_admin (
        id INT AUTO_INCREMENT PRIMARY KEY,
        usuario_id INT NULL,
        usuario_nombre VARCHAR(160) NOT NULL,
        usuario_email VARCHAR(160) NOT NULL,
        accion VARCHAR(80) NOT NULL,
        detalle VARCHAR(500) NOT NULL,
        creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await poolConexiones.query(`
      CREATE TABLE IF NOT EXISTS producto_imagenes (
        id INT AUTO_INCREMENT PRIMARY KEY,
        producto_id INT NOT NULL,
        imagen LONGTEXT NOT NULL,
        orden INT NOT NULL DEFAULT 0,
        creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_img_producto FOREIGN KEY (producto_id) REFERENCES productos(id) ON DELETE CASCADE
      )
    `);

    await poolConexiones.query(`
      CREATE TABLE IF NOT EXISTS producto_opiniones (
        id INT AUTO_INCREMENT PRIMARY KEY,
        producto_id INT NOT NULL,
        usuario_id INT NOT NULL,
        estrellas TINYINT NOT NULL,
        comentario VARCHAR(1000) NOT NULL,
        creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        actualizado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_opinion_prod_user (producto_id, usuario_id),
        CONSTRAINT fk_op_producto FOREIGN KEY (producto_id) REFERENCES productos(id) ON DELETE CASCADE,
        CONSTRAINT fk_op_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
      )
    `);

    await poolConexiones.query(`
      CREATE TABLE IF NOT EXISTS producto_preguntas (
        id INT AUTO_INCREMENT PRIMARY KEY,
        producto_id INT NOT NULL,
        usuario_id INT NOT NULL,
        pregunta VARCHAR(800) NOT NULL,
        respuesta VARCHAR(1000) NULL,
        respondido_por VARCHAR(160) NULL,
        respondido_en DATETIME NULL,
        creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_preg_producto FOREIGN KEY (producto_id) REFERENCES productos(id) ON DELETE CASCADE,
        CONSTRAINT fk_preg_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
      )
    `);

    await poolConexiones.query(`
      CREATE TABLE IF NOT EXISTS tarjetas_usuario (
        id INT AUTO_INCREMENT PRIMARY KEY,
        usuario_id INT NOT NULL,
        alias_banco VARCHAR(80) NOT NULL,
        ultimos_4 VARCHAR(4) NOT NULL,
        titular VARCHAR(120) NOT NULL,
        vencimiento VARCHAR(7) NOT NULL,
        tipo ENUM('credito', 'debito') NOT NULL DEFAULT 'debito',
        creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_tarjetas_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
      )
    `);

    await poolConexiones.query(`
      INSERT INTO permisos_staff (
        usuario_id,
        puede_crear_productos,
        puede_editar_productos,
        puede_eliminar_productos,
        puede_ver_pedidos,
        puede_gestionar_equipo
      )
      SELECT id, 1, 1, 1, 1, 1
      FROM usuarios
      WHERE rol = 'admin'
      ON DUPLICATE KEY UPDATE
        puede_crear_productos = 1,
        puede_editar_productos = 1,
        puede_eliminar_productos = 1,
        puede_ver_pedidos = 1,
        puede_gestionar_equipo = 1
    `);
  } catch (error) {
    console.error('Error al inicializar tablas internas:', error);
  }
}

inicializarTablasInternas();

async function obtenerPermisosUsuario(usuarioId, rol) {
  if (rol === 'admin') {
    return {
      puede_crear_productos: 1,
      puede_editar_productos: 1,
      puede_eliminar_productos: 1,
      puede_ver_pedidos: 1,
      puede_gestionar_equipo: 1
    };
  }

  const [filas] = await poolConexiones.query(
    `SELECT
       puede_crear_productos,
       puede_editar_productos,
       puede_eliminar_productos,
       puede_ver_pedidos,
       puede_gestionar_equipo
     FROM permisos_staff
     WHERE usuario_id = ?`,
    [usuarioId]
  );

  if (!filas.length) {
    return {
      puede_crear_productos: 0,
      puede_editar_productos: 0,
      puede_eliminar_productos: 0,
      puede_ver_pedidos: 0,
      puede_gestionar_equipo: 0
    };
  }

  return {
    puede_crear_productos: Number(filas[0].puede_crear_productos) ? 1 : 0,
    puede_editar_productos: Number(filas[0].puede_editar_productos) ? 1 : 0,
    puede_eliminar_productos: Number(filas[0].puede_eliminar_productos) ? 1 : 0,
    puede_ver_pedidos: Number(filas[0].puede_ver_pedidos) ? 1 : 0,
    puede_gestionar_equipo: Number(filas[0].puede_gestionar_equipo) ? 1 : 0
  };
}

async function registrarAuditoria(req, accion, detalle) {
  try {
    const uid = req.session?.usuario_id || null;
    let nombre = 'Sistema';
    let email = 'sistema@lospatos';

    if (uid) {
      const [u] = await poolConexiones.query(
        'SELECT nombre, apellido, email FROM usuarios WHERE id = ?',
        [uid]
      );
      if (u.length) {
        nombre = `${u[0].nombre} ${u[0].apellido}`.trim();
        email = u[0].email;
      }
    }

    await poolConexiones.query(
      `INSERT INTO auditoria_admin (usuario_id, usuario_nombre, usuario_email, accion, detalle, creado_en)
       VALUES (?, ?, ?, ?, ?, NOW())`,
      [uid, nombre, email, accion, String(detalle).slice(0, 500)]
    );
  } catch (error) {
    console.error('Error registrando auditoría:', error);
  }
}

// ---------- MIDDLEWARES DE SEGURIDAD Y PERMISOS ----------

function exigirUsuarioLogueado(req, res, next) {
  if (!req.session || !req.session.usuario_id) {
    if (req.path.startsWith('/api/')) {
      return res.status(401).json({ error: 'Debés iniciar sesión.' });
    }
    return res.redirect('/login');
  }
  next();
}

async function exigirAccesoStaff(req, res, next) {
  if (!req.session || !req.session.usuario_id) {
    if (req.path.startsWith('/api/')) {
      return res.status(401).json({ error: 'No autenticado. Iniciá sesión con tu cuenta del equipo.' });
    }
    return res.redirect('/login');
  }

  try {
    const [filas] = await poolConexiones.query(
      'SELECT id, nombre, apellido, email, rol, activo FROM usuarios WHERE id = ?',
      [req.session.usuario_id]
    );

    const usuario = filas[0];
    if (!usuario || !usuario.activo || usuario.rol === 'cliente') {
      if (req.path.startsWith('/api/')) {
        return res.status(403).json({ error: 'Acceso denegado: cuenta sin acceso al panel interno.' });
      }
      return res.status(403).send(`
        <div style="font-family: Arial, sans-serif; text-align: center; margin-top: 80px; color: #222;">
          <h1 style="color: #b42318;">403 - Acceso Restringido</h1>
          <p>Esta sección es exclusiva para el personal autorizado de <strong>Los Patos</strong>.</p>
          <a href="/catalogo" style="display: inline-block; margin-top: 15px; padding: 10px 18px; background: #1f3b2c; color: #fff; text-decoration: none; border-radius: 6px;">Volver a la tienda</a>
        </div>
      `);
    }

    req.session.rol = usuario.rol;
    req.staffUsuario = usuario;
    req.staffPermisos = await obtenerPermisosUsuario(usuario.id, usuario.rol);
    next();
  } catch (error) {
    console.error('Error verificando sesión de staff:', error);
    res.status(500).json({ error: 'Error verificando permisos de sesión.' });
  }
}

function exigirPermiso(clavePermiso) {
  return (req, res, next) => {
    if (!req.staffPermisos || !req.staffPermisos[clavePermiso]) {
      return res.status(403).json({
        error: 'No tenés permiso habilitado para realizar esta acción. Consultá con un administrador.'
      });
    }
    next();
  };
}

// ---------- GESTIÓN DE URLs LIMPIAS (SIN .HTML) ----------

app.get(['/admin.html', '/gestion'], (req, res) => {
  res.redirect(301, '/admin');
});

app.get('/admin', exigirAccesoStaff, (req, res) => {
  const rutaPrivada = path.join(__dirname, 'privado', 'admin.html');
  if (!fs.existsSync(rutaPrivada)) {
    return res.status(500).send('Falta crear el archivo privado/admin.html en el repositorio.');
  }
  res.sendFile(rutaPrivada);
});

app.get('/perfil', exigirUsuarioLogueado, (req, res) => {
  res.sendFile(path.join(CARPETA_PUBLICA, 'perfil.html'));
});

app.get(['/checkout', '/carrito'], (req, res, next) => {
  if (!req.session || !req.session.usuario_id) {
    return res.redirect('/login');
  }
  next();
});

app.get(/^\/([a-zA-Z0-9_-]+)\.html$/, (req, res, next) => {
  const nombrePagina = req.params[0];
  const archivoFisico = path.join(CARPETA_PUBLICA, `${nombrePagina}.html`);

  if (fs.existsSync(archivoFisico)) {
    const queryIndex = req.originalUrl.indexOf('?');
    const queryString = queryIndex !== -1 ? req.originalUrl.slice(queryIndex) : '';
    const destino = nombrePagina === 'index' ? '/' : `/${nombrePagina}`;
    return res.redirect(301, `${destino}${queryString}`);
  }
  next();
});

app.get('/', (req, res) => {
  res.sendFile(path.join(CARPETA_PUBLICA, 'index.html'));
});

app.get(/^\/([a-zA-Z0-9_-]+)$/, (req, res, next) => {
  const nombrePagina = req.params[0];
  const archivoFisico = path.join(CARPETA_PUBLICA, `${nombrePagina}.html`);

  if (fs.existsSync(archivoFisico)) {
    return res.sendFile(archivoFisico);
  }
  next();
});

// ---------- NORMALIZADOR Y SERVIDOR DE IMÁGENES ----------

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

app.use('/img', async (req, res, next) => {
  const archivoPedido = decodeURIComponent(req.path).replace(/^\/+/, '');
  const archivoMinuscula = archivoPedido.toLowerCase();

  const matchGaleria = archivoMinuscula.match(/^galeria-(\d+)\.jpg$/);
  if (matchGaleria) {
    try {
      const idImg = Number(matchGaleria[1]);
      const [filas] = await poolConexiones.query('SELECT imagen FROM producto_imagenes WHERE id = ?', [idImg]);
      if (filas.length && filas[0].imagen && filas[0].imagen.startsWith('data:image')) {
        const partes = filas[0].imagen.split(',');
        const mime = partes[0].match(/:(.*?);/)?.[1] || 'image/jpeg';
        const buffer = Buffer.from(partes[1], 'base64');
        res.setHeader('Content-Type', mime);
        res.setHeader('Cache-Control', 'no-cache');
        return res.send(buffer);
      }
    } catch (e) {
      console.error('Error sirviendo imagen de galería desde BD:', e);
    }
  }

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

  const carpetaImg = path.join(CARPETA_PUBLICA, 'img');
  const nombreSinExt = archivoMinuscula.replace(/\.(jpg|jpeg|png|webp)$/, '');

  if (fs.existsSync(carpetaImg)) {
    try {
      const archivos = fs.readdirSync(carpetaImg);
      const encontrado =
        archivos.find(a => a.toLowerCase() === archivoMinuscula) ||
        archivos.find(a => a.toLowerCase().replace(/\.(jpg|jpeg|png|webp)$/, '') === nombreSinExt);
      if (encontrado) {
        return res.sendFile(path.join(carpetaImg, encontrado));
      }
    } catch (e) {}
  }
  next();
});

app.use(express.static(CARPETA_PUBLICA));

// ---------- RUTAS PROTEGIDAS DEL PANEL INTERNO ----------

app.get('/api/admin/sesion', exigirAccesoStaff, (req, res) => {
  res.json({
    usuario: req.staffUsuario,
    permisos: req.staffPermisos
  });
});

app.get('/api/admin/productos', exigirAccesoStaff, async (req, res) => {
  try {
    const [productos] = await poolConexiones.query(
      `SELECT 
         p.id, 
         p.nombre, 
         p.precio_base,
         c.nombre AS categoria,
         COALESCE(SUM(i.cantidad_disponible - i.cantidad_reservada), 0) AS stock_total
       FROM productos p
       LEFT JOIN categorias c ON c.id = p.categoria_id
       LEFT JOIN variantes_producto v ON v.producto_id = p.id
       LEFT JOIN inventario i ON i.variante_id = v.id
       WHERE p.activo = 1
       GROUP BY p.id, p.nombre, p.precio_base, c.nombre
       ORDER BY p.id ASC`
    );
    res.json(productos);
  } catch (error) {
    res.status(500).json({ error: `${error.code || 'ERROR_BD'}: ${error.sqlMessage || error.message}` });
  }
});

app.post(
  '/api/admin/actualizar-precio',
  exigirAccesoStaff,
  exigirPermiso('puede_editar_productos'),
  async (req, res) => {
    const { productoId, precio, stock, imagen } = req.body;
    const idProd = Number(productoId);
    const nuevoPrecio = Number(precio);

    if (!Number.isSafeInteger(idProd) || idProd <= 0 || !Number.isFinite(nuevoPrecio) || nuevoPrecio < 0) {
      return res.status(400).json({ error: 'Datos de producto o precio inválidos.' });
    }

    try {
      await poolConexiones.query(`ALTER TABLE productos MODIFY COLUMN imagen LONGTEXT`).catch(() => {});

      const [previos] = await poolConexiones.query(
        'SELECT nombre, precio_base FROM productos WHERE id = ?',
        [idProd]
      );
      if (!previos.length) {
        return res.status(404).json({ error: 'No se encontró un producto con ese ID.' });
      }

      const listaImagenes = Array.isArray(req.body.imagenes)
        ? req.body.imagenes.filter(img => typeof img === 'string' && img.trim().length > 0).map(img => img.trim())
        : [];
      const imagenPrincipal = listaImagenes.length > 0
        ? listaImagenes[0]
        : (typeof imagen === 'string' && imagen.trim().length > 0 ? imagen.trim() : '');
      const cambioImagen = imagenPrincipal.length > 0;

      if (cambioImagen) {
        await poolConexiones.query(
          `UPDATE productos SET precio_base = ?, imagen = ?, actualizado_en = NOW() WHERE id = ?`,
          [nuevoPrecio, imagenPrincipal, idProd]
        );
        await poolConexiones.query('DELETE FROM producto_imagenes WHERE producto_id = ?', [idProd]);
        if (listaImagenes.length > 1) {
          for (let idx = 1; idx < listaImagenes.length; idx++) {
            await poolConexiones.query(
              'INSERT INTO producto_imagenes (producto_id, imagen, orden) VALUES (?, ?, ?)',
              [idProd, listaImagenes[idx], idx]
            );
          }
        }
      } else {
        await poolConexiones.query(
          `UPDATE productos SET precio_base = ?, actualizado_en = NOW() WHERE id = ?`,
          [nuevoPrecio, idProd]
        );
      }

      let detalleStock = '';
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
          detalleStock = ` | Stock fijado en ${nuevoStock} u.`;
        }
      }

      await registrarAuditoria(
        req,
        'EDITAR_PRODUCTO',
        `Producto #${idProd} (${previos[0].nombre}): precio ${formatoMoneda(previos[0].precio_base)} -> ${formatoMoneda(nuevoPrecio)}${detalleStock}${cambioImagen ? ' | Foto actualizada' : ''}`
      );

      res.json({ mensaje: `¡Producto #${idProd} actualizado correctamente!` });
    } catch (error) {
      res.status(500).json({ error: `Error BD (${error.code || 'SQL'}): ${error.sqlMessage || error.message}` });
    }
  }
);

app.post(
  '/api/admin/crear-producto',
  exigirAccesoStaff,
  exigirPermiso('puede_crear_productos'),
  async (req, res) => {
    const { categoriaId, nombre, descripcion, precio, stock, nombreVariante, imagen, imagenes } = req.body;
    const catId = Number(categoriaId) || 1;
    const precioBase = Number(precio);
    const stockInicial = Math.max(0, parseInt(stock, 10) || 0);
    const nombreLimpio = typeof nombre === 'string' ? nombre.trim() : '';
    const descLimpia = typeof descripcion === 'string' ? descripcion.trim() : '';
    const varianteLimpia = typeof nombreVariante === 'string' && nombreVariante.trim() ? nombreVariante.trim() : 'Única';
    const listaImagenes = Array.isArray(imagenes)
      ? imagenes.filter(img => typeof img === 'string' && img.trim().length > 0).map(img => img.trim())
      : [];
    const imgLimpia = listaImagenes.length > 0
      ? listaImagenes[0]
      : (typeof imagen === 'string' ? imagen.trim() : '');

    if (!nombreLimpio || !descLimpia || !Number.isFinite(precioBase) || precioBase < 0 || !imgLimpia) {
      return res.status(400).json({ error: 'Completá nombre, descripción, precio válido y al menos una imagen.' });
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

      if (listaImagenes.length > 1) {
        for (let idx = 1; idx < listaImagenes.length; idx++) {
          await conexion.query(
            `INSERT INTO producto_imagenes (producto_id, imagen, orden) VALUES (?, ?, ?)`,
            [nuevoProductoId, listaImagenes[idx], idx]
          );
        }
      }
      const skuGenerado = `PROD-${nuevoProductoId}-${Date.now().toString().slice(-4)}`;

      const [resVar] = await conexion.query(
        `INSERT INTO variantes_producto (producto_id, sku, nombre_variante, precio_override, activo)
         VALUES (?, ?, ?, NULL, 1)`,
        [nuevoProductoId, skuGenerado, varianteLimpia]
      );

      await conexion.query(
        `INSERT INTO inventario (variante_id, cantidad_disponible, cantidad_reservada)
         VALUES (?, ?, 0)`,
        [resVar.insertId, stockInicial]
      );

      await conexion.commit();

      await registrarAuditoria(
        req,
        'CREAR_PRODUCTO',
        `Creó #${nuevoProductoId} "${nombreLimpio}" (${formatoMoneda(precioBase)}, stock: ${stockInicial})`
      );

      res.status(201).json({
        mensaje: `¡Producto "${nombreLimpio}" (#${nuevoProductoId}) creado con éxito con ${stockInicial} unidades de stock!`
      });
    } catch (error) {
      if (conexion) await conexion.rollback().catch(() => {});
      res.status(500).json({ error: `Error BD (${error.code || 'SQL'}): ${error.sqlMessage || error.message}` });
    } finally {
      if (conexion) conexion.release();
    }
  }
);

app.post(
  '/api/admin/eliminar-producto',
  exigirAccesoStaff,
  exigirPermiso('puede_eliminar_productos'),
  async (req, res) => {
    const idProd = Number(req.body?.productoId);
    if (!Number.isSafeInteger(idProd) || idProd <= 0) {
      return res.status(400).json({ error: 'ID de producto inválido.' });
    }

    try {
      const [previos] = await poolConexiones.query('SELECT nombre FROM productos WHERE id = ?', [idProd]);
      if (!previos.length) {
        return res.status(404).json({ error: 'Producto no encontrado.' });
      }

      await poolConexiones.query('UPDATE productos SET activo = 0, actualizado_en = NOW() WHERE id = ?', [idProd]);
      await registrarAuditoria(req, 'ELIMINAR_PRODUCTO', `Desactivó producto #${idProd} (${previos[0].nombre})`);

      res.json({ mensaje: `Producto #${idProd} eliminado del catálogo.` });
    } catch (error) {
      res.status(500).json({ error: 'No se pudo eliminar el producto.' });
    }
  }
);

// ---------- PEDIDOS WEB (PANEL INTERNO) ----------

app.get(
  '/api/admin/pedidos',
  exigirAccesoStaff,
  exigirPermiso('puede_ver_pedidos'),
  async (req, res) => {
    try {
      const [pedidos] = await poolConexiones.query(
        `SELECT id, cliente, email, telefono, entrega, direccion, pago, detalle_pago, total, estado, creado_en
         FROM pedidos_web
         ORDER BY id DESC
         LIMIT 50`
      );
      res.json(pedidos);
    } catch (error) {
      res.status(500).json({ error: 'No se pudieron cargar los pedidos.' });
    }
  }
);

app.patch(
  '/api/admin/pedidos/:id/estado',
  exigirAccesoStaff,
  exigirPermiso('puede_ver_pedidos'),
  async (req, res) => {
    const idPedido = Number(req.params.id);
    const nuevoEstado = String(req.body?.estado || '').trim();
    const estadosValidos = new Set(['pendiente', 'confirmado', 'preparando', 'enviado', 'entregado', 'cancelado']);

    if (!Number.isSafeInteger(idPedido) || idPedido <= 0 || !estadosValidos.has(nuevoEstado)) {
      return res.status(400).json({ error: 'Pedido o estado inválido.' });
    }

    try {
      const [resUpd] = await poolConexiones.query(
        'UPDATE pedidos_web SET estado = ? WHERE id = ?',
        [nuevoEstado, idPedido]
      );
      if (!resUpd.affectedRows) {
        return res.status(404).json({ error: 'Pedido no encontrado.' });
      }

      await registrarAuditoria(req, 'ESTADO_PEDIDO', `Pedido #${idPedido} cambiado a "${nuevoEstado}"`);
      res.json({ mensaje: `Estado del pedido #${idPedido} actualizado a "${nuevoEstado}".` });
    } catch (error) {
      res.status(500).json({ error: 'No se pudo actualizar el estado del pedido.' });
    }
  }
);

// ---------- GESTIÓN DE EQUIPO, ROLES, PERMISOS GRANULARES Y AUDITORÍA ----------

app.get(
  '/api/admin/equipo',
  exigirAccesoStaff,
  exigirPermiso('puede_gestionar_equipo'),
  async (req, res) => {
    try {
      const [miembros] = await poolConexiones.query(
        `SELECT
           u.id,
           u.nombre,
           u.apellido,
           u.email,
           u.telefono,
           u.rol,
           u.activo,
           COALESCE(p.puede_crear_productos, IF(u.rol = 'admin', 1, 0)) AS puede_crear_productos,
           COALESCE(p.puede_editar_productos, IF(u.rol = 'admin', 1, 0)) AS puede_editar_productos,
           COALESCE(p.puede_eliminar_productos, IF(u.rol = 'admin', 1, 0)) AS puede_eliminar_productos,
           COALESCE(p.puede_ver_pedidos, IF(u.rol = 'admin', 1, 0)) AS puede_ver_pedidos,
           COALESCE(p.puede_gestionar_equipo, IF(u.rol = 'admin', 1, 0)) AS puede_gestionar_equipo
         FROM usuarios u
         LEFT JOIN permisos_staff p ON p.usuario_id = u.id
         WHERE u.rol <> 'cliente'
         ORDER BY FIELD(u.rol, 'admin', 'empleado'), u.id ASC`
      );
      res.json(miembros);
    } catch (error) {
      res.status(500).json({ error: 'No se pudo cargar el listado del equipo.' });
    }
  }
);

app.post(
  '/api/admin/equipo',
  exigirAccesoStaff,
  exigirPermiso('puede_gestionar_equipo'),
  async (req, res) => {
    if (req.staffUsuario?.rol !== 'admin') {
      return res.status(403).json({
        error: 'Solo las cuentas con rol de Administrador pueden dar de alta nuevos empleados o administradores.'
      });
    }
    const b = req.body || {};
    const nombre = String(b.nombre || '').trim();
    const apellido = String(b.apellido || '').trim();
    const email = String(b.email || '').trim().toLowerCase();
    const password = String(b.password || '').trim();
    const rol = b.rol === 'admin' ? 'admin' : 'empleado';

    if (!nombre || !apellido || !email || password.length < 8) {
      return res.status(400).json({
        error: 'Completá nombre, apellido, correo y una contraseña de al menos 8 caracteres.'
      });
    }

    const perms = rol === 'admin'
      ? { crear: 1, editar: 1, eliminar: 1, pedidos: 1, equipo: 1 }
      : {
          crear: b.puede_crear_productos ? 1 : 0,
          editar: b.puede_editar_productos ? 1 : 0,
          eliminar: b.puede_eliminar_productos ? 1 : 0,
          pedidos: b.puede_ver_pedidos ? 1 : 0,
          equipo: b.puede_gestionar_equipo ? 1 : 0
        };

    const confirmarCambio = Boolean(b.confirmarCambio);

    try {
      await poolConexiones.query(
        `ALTER TABLE usuarios MODIFY COLUMN rol ENUM('cliente', 'empleado', 'admin') NOT NULL DEFAULT 'cliente'`
      ).catch(() => {});

      const [existentes] = await poolConexiones.query(
        'SELECT id, nombre, apellido, rol, activo FROM usuarios WHERE email = ? LIMIT 1',
        [email]
      );

      let usuarioId;
      let esReactivacion = false;

      if (existentes.length) {
        if (existentes[0].id === req.session.usuario_id && rol !== 'admin') {
          return res.status(400).json({
            error: 'No podés cambiar tu propia cuenta de Administrador a Empleado.'
          });
        }

        if (!confirmarCambio) {
          return res.status(409).json({
            requiereConfirmacion: true,
            usuarioExistente: {
              nombre: existentes[0].nombre,
              apellido: existentes[0].apellido,
              rol: existentes[0].rol,
              activo: Number(existentes[0].activo)
            }
          });
        }

        const hash = await hashearClave(password);
        usuarioId = existentes[0].id;
        esReactivacion = true;
        await poolConexiones.query(
          'UPDATE usuarios SET nombre = ?, apellido = ?, password_hash = ?, rol = ?, activo = 1 WHERE id = ?',
          [nombre, apellido, hash, rol, usuarioId]
        );
      } else {
        const hash = await hashearClave(password);
        const [ins] = await poolConexiones.query(
          'INSERT INTO usuarios (nombre, apellido, email, password_hash, rol, activo) VALUES (?, ?, ?, ?, ?, 1)',
          [nombre, apellido, email, hash, rol]
        );
        usuarioId = ins.insertId;
      }

      await poolConexiones.query('DELETE FROM permisos_staff WHERE usuario_id = ?', [usuarioId]);
      await poolConexiones.query(
        `INSERT INTO permisos_staff
         (usuario_id, puede_crear_productos, puede_editar_productos, puede_eliminar_productos, puede_ver_pedidos, puede_gestionar_equipo)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [usuarioId, perms.crear, perms.editar, perms.eliminar, perms.pedidos, perms.equipo]
      );

      await registrarAuditoria(
        req,
        esReactivacion ? 'REACTIVAR_EMPLEADO' : 'ALTA_EMPLEADO',
        `${esReactivacion ? 'Reincorporó' : 'Creó'} cuenta de ${rol}: ${nombre} ${apellido} (${email})`
      ).catch(() => {});

      res.json({
        mensaje: esReactivacion
          ? `Se reincorporó al equipo a ${nombre} ${apellido} (${rol}).`
          : `Cuenta de ${rol} creada para ${nombre} ${apellido}.`
      });
    } catch (error) {
      console.error('Error dando de alta al integrante:', error);
      res.status(500).json({
        error: `Error al crear cuenta (${error.code || 'SQL'}): ${error.sqlMessage || error.message}`
      });
    }
  }
);

app.put(
  '/api/admin/equipo/:id/permisos',
  exigirAccesoStaff,
  exigirPermiso('puede_gestionar_equipo'),
  async (req, res) => {
    const idTarget = Number(req.params.id);
    if (!Number.isSafeInteger(idTarget) || idTarget <= 0) {
      return res.status(400).json({ error: 'ID de usuario inválido.' });
    }

    const b = req.body || {};
    const rol = b.rol === 'admin' ? 'admin' : 'empleado';
    const activo = b.activo === false || b.activo === 0 ? 0 : 1;

    if (idTarget === req.session.usuario_id && (!activo || rol !== 'admin')) {
      return res.status(400).json({
        error: 'No podés desactivar tu propia cuenta ni quitarte el rol de administrador.'
      });
    }

    const perms = rol === 'admin'
      ? { crear: 1, editar: 1, eliminar: 1, pedidos: 1, equipo: 1 }
      : {
          crear: b.puede_crear_productos ? 1 : 0,
          editar: b.puede_editar_productos ? 1 : 0,
          eliminar: b.puede_eliminar_productos ? 1 : 0,
          pedidos: b.puede_ver_pedidos ? 1 : 0,
          equipo: b.puede_gestionar_equipo ? 1 : 0
        };

    try {
      await poolConexiones.query(
        `ALTER TABLE usuarios MODIFY COLUMN rol ENUM('cliente', 'empleado', 'admin') NOT NULL DEFAULT 'cliente'`
      ).catch(() => {});

      const [filas] = await poolConexiones.query(
        "SELECT nombre, apellido, email FROM usuarios WHERE id = ? AND rol <> 'cliente'",
        [idTarget]
      );
      if (!filas.length) {
        return res.status(404).json({ error: 'Integrante no encontrado.' });
      }

      const nuevaPass = typeof b.password === 'string' ? b.password.trim() : '';
      if (nuevaPass.length > 0) {
        if (nuevaPass.length < 8) {
          return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 8 caracteres.' });
        }
        const nuevoHash = await hashearClave(nuevaPass);
        await poolConexiones.query(
          'UPDATE usuarios SET rol = ?, activo = ?, password_hash = ? WHERE id = ?',
          [rol, activo, nuevoHash, idTarget]
        );
      } else {
        await poolConexiones.query(
          'UPDATE usuarios SET rol = ?, activo = ? WHERE id = ?',
          [rol, activo, idTarget]
        );
      }

      await poolConexiones.query('DELETE FROM permisos_staff WHERE usuario_id = ?', [idTarget]);
      await poolConexiones.query(
        `INSERT INTO permisos_staff
         (usuario_id, puede_crear_productos, puede_editar_productos, puede_eliminar_productos, puede_ver_pedidos, puede_gestionar_equipo)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [idTarget, perms.crear, perms.editar, perms.eliminar, perms.pedidos, perms.equipo]
      );

      await registrarAuditoria(
        req,
        'ACTUALIZAR_PERMISOS',
        `Actualizó a ${filas[0].nombre} ${filas[0].apellido} (${filas[0].email}) -> rol: ${rol}, activo: ${activo ? 'Sí' : 'No'}`
      ).catch(() => {});

      res.json({ mensaje: `Permisos de ${filas[0].nombre} actualizados correctamente.` });
    } catch (error) {
      console.error('Error guardando permisos:', error);
      res.status(500).json({
        error: `Error al guardar permisos (${error.code || 'SQL'}): ${error.sqlMessage || error.message}`
      });
    }
  }
);

app.delete(
  '/api/admin/equipo/:id',
  exigirAccesoStaff,
  exigirPermiso('puede_gestionar_equipo'),
  async (req, res) => {
    const idTarget = Number(req.params.id);
    if (!Number.isSafeInteger(idTarget) || idTarget <= 0) {
      return res.status(400).json({ error: 'ID de usuario inválido.' });
    }

    if (idTarget === req.session.usuario_id) {
      return res.status(400).json({ error: 'No podés dar de baja tu propia cuenta de administrador.' });
    }

    try {
      const [filas] = await poolConexiones.query(
        "SELECT nombre, apellido, email, rol FROM usuarios WHERE id = ? AND rol <> 'cliente'",
        [idTarget]
      );
      if (!filas.length) {
        return res.status(404).json({ error: 'Integrante no encontrado.' });
      }

      await poolConexiones.query(
        'DELETE FROM permisos_staff WHERE usuario_id = ?',
        [idTarget]
      ).catch(() => {});

      await poolConexiones.query(
        "UPDATE usuarios SET rol = 'cliente', activo = 0 WHERE id = ?",
        [idTarget]
      );

      await registrarAuditoria(
        req,
        'BAJA_EMPLEADO',
        `Dio de baja del equipo a ${filas[0].nombre} ${filas[0].apellido} (${filas[0].email})`
      ).catch(() => {});

      res.json({ mensaje: `Se dio de baja a ${filas[0].nombre} ${filas[0].apellido} del equipo.` });
    } catch (error) {
      console.error('Error dando de baja al integrante:', error);
      res.status(500).json({
        error: `Error SQL (${error.code || 'ERR'}): ${error.sqlMessage || error.message}`
      });
    }
  }
);

app.get(
  '/api/admin/clientes',
  exigirAccesoStaff,
  exigirPermiso('puede_gestionar_equipo'),
  async (req, res) => {
    try {
      const [clientes] = await poolConexiones.query(
        `SELECT id, nombre, apellido, email, telefono, activo, creado_en
         FROM usuarios
         WHERE rol = 'cliente'
         ORDER BY id DESC`
      );
      res.json(clientes);
    } catch (error) {
      console.error('Error cargando clientes registrados:', error);
      res.status(500).json({ error: 'No se pudo cargar el registro de clientes.' });
    }
  }
);

app.get(
  '/api/admin/auditoria',
  exigirAccesoStaff,
  exigirPermiso('puede_gestionar_equipo'),
  async (req, res) => {
    try {
      const [logs] = await poolConexiones.query(
        `SELECT id, usuario_nombre, usuario_email, accion, detalle, creado_en
         FROM auditoria_admin
         ORDER BY id DESC
         LIMIT 100`
      );
      res.json(logs);
    } catch (error) {
      res.status(500).json({ error: 'No se pudo cargar el registro de auditoría.' });
    }
  }
);

// ---------- UTILIDADES Y ENVÍO DE EMAILS POR GMAIL SCRIPT ----------

async function hashearClave(clave) {
  const sal = crypto.randomBytes(16);
  const hash = await scrypt(clave, sal, 64);
  return `${sal.toString('hex')}:${hash.toString('hex')}`;
}

async function claveCorrecta(clave, guardado) {
  const [sal, hash] = guardado.split(':');
  const calculado = await scrypt(clave, Buffer.from(sal, 'hex'), 64);
  return crypto.timingSafeEqual(calculado, Buffer.from(hash, 'hex'));
}

function responderError(res, codigo, mensaje) {
  if (res.req.accepts(['html', 'json']) === 'json') {
    return res.status(codigo).json({ error: mensaje });
  }
  res.status(codigo).send(`${mensaje}. <a href="javascript:history.back()">Volver</a>`);
}

function iniciarSesion(req, res, usuario) {
  req.session.regenerate((error) => {
    if (error) {
      return responderError(res, 500, 'Error al iniciar sesión');
    }
    req.session.usuario_id = usuario.id;
    req.session.rol = usuario.rol;
    if (usuario.rol && usuario.rol !== 'cliente') {
      return res.redirect('/admin');
    }
    res.redirect('/');
  });
}

const texto = (valor, maximo) =>
  typeof valor === 'string' &&
  valor.trim().length > 0 &&
  valor.length <= maximo;

function exigirSesion(req, res, next) {
  if (!req.session.usuario_id) {
    return res.status(401).json({ error: 'Iniciá sesión o registrate para comprar.' });
  }
  next();
}

function redondear(n) {
  return Math.round(n * 100) / 100;
}

function formatoMoneda(valor) {
  return Number(valor).toLocaleString('es-AR', { style: 'currency', currency: 'ARS' });
}

function capitalizarTexto(cadena) {
  return String(cadena)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/(^|\s)\S/g, (letra) => letra.toUpperCase());
}

function etiquetaPago(pago, detallePago) {
  if (pago === 'mercadopago') {
    return detallePago || 'Mercado Pago (Checkout Pro)';
  }
  if (pago === 'transferencia') {
    return 'Transferencia bancaria / Billetera virtual';
  }
  return 'Efectivo al retirar en el local';
}

const regexSoloLetras = /^(?!.*([A-Za-zÁÉÍÓÚáéíóúÑñ])\1\1)[A-Za-zÁÉÍÓÚáéíóúÑñ\s]{2,100}$/;
const regexEmail = /^(?=[^@]*[A-Za-z])[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/;
const regexTelefono = /^(?!.*(\d)\1{6})\+?[0-9]{8,15}$/;
const regexCalle = /^(?!.*([A-Za-zÁÉÍÓÚáéíóúÑñ])\1\1)(?=.*[A-Za-zÁÉÍÓÚáéíóúÑñ])[A-Za-zÁÉÍÓÚáéíóúÑñ0-9\s\.]{3,150}$/;
const regexAltura = /^([0-9]{1,6}|s\/n)$/i;
const regexUbicacion = /^(?!.*([A-Za-zÁÉÍÓÚáéíóúÑñ])\1\1)[A-Za-zÁÉÍÓÚáéíóúÑñ\s\.]{3,100}$/;
const regexCP = /^([0-9]{4}|[A-Za-z][0-9]{4}[A-Za-z]{0,3})$/;

const DOMINIOS_BLOQUEADOS = new Set([
  'web.com', 'test.com', 'example.com', 'ejemplo.com', '123.com', 'abc.com',
  'mail.com', 'email.com', 'yopmail.com', 'tempmail.com', '10minutemail.com',
  'guerrillamail.com', 'mailinator.com', 'trashmail.com', 'sharklasers.com',
  'getnada.com', 'temp-mail.org'
]);

const PROVINCIAS_VALIDAS = new Set([
  'Ciudad Autónoma de Buenos Aires', 'Buenos Aires', 'Catamarca', 'Chaco',
  'Chubut', 'Córdoba', 'Corrientes', 'Entre Ríos', 'Formosa', 'Jujuy',
  'La Pampa', 'La Rioja', 'Mendoza', 'Misiones', 'Neuquén', 'Río Negro',
  'Salta', 'San Juan', 'San Luis', 'Santa Cruz', 'Santa Fe',
  'Santiago del Estero', 'Tierra del Fuego', 'Tucumán'
]);

async function enviarEmailPorGmail({ para, asunto, html }) {
  const scriptUrl = process.env.GMAIL_SCRIPT_URL ? process.env.GMAIL_SCRIPT_URL.trim() : '';

  if (!scriptUrl) {
    throw new Error('Falta configurar GMAIL_SCRIPT_URL en las variables de entorno de Render');
  }

  const respuesta = await fetch(scriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ para, asunto, html }),
    redirect: 'follow'
  });

  const textoRespuesta = (await respuesta.text()).trim();

  if (!respuesta.ok || textoRespuesta !== 'OK') {
    const detalle = textoRespuesta.startsWith('<!DOCTYPE') || textoRespuesta.startsWith('<html')
      ? 'Google devolvió una página HTML (revisá que "Quién tiene acceso" sea "Cualquier persona")'
      : textoRespuesta.slice(0, 140);
    throw new Error(`Apps Script no envió el correo: ${detalle}`);
  }
}

async function enviarEmailVerificacion(emailDestino, nombreCliente, codigo) {
  await enviarEmailPorGmail({
    para: emailDestino,
    asunto: `Tu código de verificación es ${codigo} | Los Patos`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #e0e0e0; border-radius: 10px; color: #222;">
        <h2 style="margin-top: 0; color: #1f3b2c;">¡Hola, ${nombreCliente}!</h2>
        <p>Gracias por registrarte en <strong>Los Patos</strong>. Para validar tu cuenta y recibir tus comprobantes de compra, ingresá el siguiente código de 6 dígitos en la web:</p>
        <div style="margin: 24px 0; padding: 16px; background: #f4f7f5; border-radius: 8px; text-align: center; font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #1f3b2c;">
          ${codigo}
        </div>
        <p style="font-size: 13px; color: #666;">Si no creaste una cuenta en Los Patos, podés ignorar este mensaje.</p>
      </div>
    `
  });
}

async function enviarComprobantePedido(pedido) {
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

  const baseUrl = (process.env.URL_BASE || 'https://los-patos.onrender.com').replace(/\/+$/, '');
  const urlComprobante = `${baseUrl}/confirmacion?pedido=${encodeURIComponent(
    pedido.numero
  )}&token=${encodeURIComponent(pedido.token)}`;

  await enviarEmailPorGmail({
    para: pedido.email,
    asunto: `Comprobante de tu pedido #${pedido.numero} | Los Patos`,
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
        <p style="margin: 6px 0;"><strong>Método de pago:</strong> ${etiquetaPago(pedido.pago, pedido.detalle_pago)}</p>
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
  const dominio = emailLimpio.split('@')[1] || '';

  if (!emailLimpio || !regexEmail.test(emailLimpio) || DOMINIOS_BLOQUEADOS.has(dominio)) {
    return responderError(res, 400, 'Ingresá un correo electrónico real y válido');
  }

  if (!texto(b.telefono, 30) || !regexTelefono.test(b.telefono.trim())) {
    return responderError(res, 400, 'Ingresá un teléfono válido (solo números, entre 8 y 15 dígitos)');
  }

  if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 200) {
    return responderError(res, 400, 'La contraseña debe tener entre 8 y 200 caracteres');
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
    return responderError(res, 400, 'Tenés que aceptar los términos y la política de privacidad');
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

    res.redirect(`/verificar?email=${encodeURIComponent(emailLimpio)}`);

  } catch (error) {
    if (conexion) await conexion.rollback().catch(() => {});

    if (error.code === 'ER_DUP_ENTRY') {
      return responderError(res, 409, 'Ese correo ya está registrado');
    }

    console.error('Error en registro:', error);
    responderError(
      res,
      500,
      `No se pudo enviar el correo de verificación (${error.message})`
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

  if (!texto(email, 150) || typeof password !== 'string' || password.length > 200) {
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

    if (!usuario || !usuario.password_hash || !(await claveCorrecta(password, usuario.password_hash))) {
      return responderError(res, 401, 'Correo o contraseña incorrectos');
    }

    if (!usuario.activo) {
      return responderError(
        res,
        403,
        'Tu cuenta todavía no está verificada. Revisá el código enviado a tu correo en /verificar?email=' +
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
    res.redirect('/');
  });
});

// ---------- USUARIO ACTUAL ----------

app.get('/api/yo', async (req, res) => {
  if (!req.session.usuario_id) {
    return res.status(401).json({ error: 'No autenticado' });
  }

  try {
    const [filas] = await poolConexiones.query(
      'SELECT id, nombre, apellido, email, rol, foto_perfil FROM usuarios WHERE id = ?',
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

// ---------- MÓDULO DE PERFIL DE USUARIO (/perfil) ----------

app.get('/api/perfil', exigirUsuarioLogueado, async (req, res) => {
  try {
    const uid = req.session.usuario_id;
    const [[usuario]] = await poolConexiones.query(
      'SELECT id, nombre, apellido, dni, email, telefono, rol, foto_perfil FROM usuarios WHERE id = ?',
      [uid]
    );
    const [tarjetas] = await poolConexiones.query(
      'SELECT id, alias_banco, ultimos_4, titular, vencimiento, tipo FROM tarjetas_usuario WHERE usuario_id = ? ORDER BY id DESC',
      [uid]
    );
    const [direcciones] = await poolConexiones.query(
      `SELECT id, calle, numero, piso_departamento AS piso_depto, ciudad, provincia, codigo_postal, nombre_referencia AS referencias
       FROM direcciones
       WHERE usuario_id = ?
       ORDER BY id DESC`,
      [uid]
    );

    const [pedidos] = await poolConexiones.query(
      `SELECT id, token_acceso, entrega, direccion, pago, detalle_pago, subtotal, descuento, costo_envio, total, estado, creado_en
       FROM pedidos_web
       WHERE usuario_id = ?
       ORDER BY id DESC`,
      [uid]
    );

    let compras = [];
    if (pedidos.length) {
      const pedidoIds = pedidos.map(p => p.id);
      const signos = pedidoIds.map(() => '?').join(',');
      const [itemsPedidos] = await poolConexiones.query(
        `SELECT
           i.id,
           i.pedido_id,
           i.producto_nombre,
           i.variante_nombre,
           i.precio_unitario,
           i.cantidad,
           i.subtotal,
           p.id AS producto_id,
           p.imagen
         FROM pedido_web_items i
         LEFT JOIN variantes_producto v ON v.id = i.variante_id
         LEFT JOIN productos p ON p.id = v.producto_id
         WHERE i.pedido_id IN (${signos})
         ORDER BY i.id ASC`,
        pedidoIds
      );

      const mapaItems = new Map();
      for (const it of itemsPedidos) {
        if (!mapaItems.has(it.pedido_id)) mapaItems.set(it.pedido_id, []);
        mapaItems.get(it.pedido_id).push({
          ...it,
          imagen: it.producto_id ? normalizarRutaImagen(it.producto_id, it.imagen) : 'img/Logo.png'
        });
      }

      compras = pedidos.map(p => ({
        ...p,
        items: mapaItems.get(p.id) || []
      }));
    }

    res.json({ usuario, tarjetas, direcciones, compras });
  } catch (error) {
    console.error('Error cargando perfil:', error);
    res.status(500).json({ error: 'No se pudo cargar la información del perfil.' });
  }
});

app.put('/api/perfil/foto', exigirUsuarioLogueado, async (req, res) => {
  try {
    const uid = req.session.usuario_id;
    const { foto } = req.body;

    if (foto && (typeof foto !== 'string' || !foto.startsWith('data:image/') || foto.length > 700000)) {
      return res.status(400).json({ error: 'Formato o tamaño de imagen no válido (máx. 500 KB).' });
    }

    await poolConexiones.query(
      'UPDATE usuarios SET foto_perfil = ?, actualizado_en = NOW() WHERE id = ?',
      [foto || null, uid]
    );
    res.json({ mensaje: foto ? 'Foto de perfil actualizada.' : 'Foto eliminada.' });
  } catch (error) {
    console.error('Error guardando foto de perfil:', error);
    res.status(500).json({ error: 'No se pudo actualizar la foto de perfil.' });
  }
});

app.put('/api/perfil/personal', exigirUsuarioLogueado, async (req, res) => {
  try {
    const uid = req.session.usuario_id;
    const nombre = (req.body.nombre || '').trim();
    const apellido = (req.body.apellido || '').trim();
    const dni = (req.body.dni || '').replace(/\D/g, '').slice(0, 12);

    if (!nombre || !apellido) {
      return res.status(400).json({ error: 'Nombre y apellido son obligatorios.' });
    }

    await poolConexiones.query(
      'UPDATE usuarios SET nombre = ?, apellido = ?, dni = ?, actualizado_en = NOW() WHERE id = ?',
      [nombre, apellido, dni || null, uid]
    );
    res.json({ mensaje: 'Información personal actualizada.' });
  } catch (error) {
    console.error('Error actualizando datos personales:', error);
    res.status(500).json({ error: 'No se pudieron guardar los cambios.' });
  }
});

app.put('/api/perfil/email', exigirUsuarioLogueado, async (req, res) => {
  try {
    const uid = req.session.usuario_id;
    const email = (req.body.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Ingresá un correo válido.' });
    }
    await poolConexiones.query(
      'UPDATE usuarios SET email = ?, actualizado_en = NOW() WHERE id = ?',
      [email, uid]
    );
    res.json({ mensaje: 'Email actualizado correctamente.' });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Ese correo ya está en uso por otra cuenta.' });
    }
    res.status(500).json({ error: 'No se pudo actualizar el email.' });
  }
});

app.put('/api/perfil/password', exigirUsuarioLogueado, async (req, res) => {
  try {
    const uid = req.session.usuario_id;
    const { actual, nueva } = req.body;
    if (!actual || !nueva || nueva.length < 8) {
      return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 8 caracteres.' });
    }
    const [[user]] = await poolConexiones.query('SELECT password_hash FROM usuarios WHERE id = ?', [uid]);
    const valida = await claveCorrecta(actual, user.password_hash);
    if (!valida) {
      return res.status(400).json({ error: 'La contraseña actual es incorrecta.' });
    }
    const nuevoHash = await hashearClave(nueva);
    await poolConexiones.query(
      'UPDATE usuarios SET password_hash = ?, actualizado_en = NOW() WHERE id = ?',
      [nuevoHash, uid]
    );
    res.json({ mensaje: 'Contraseña actualizada correctamente.' });
  } catch (error) {
    console.error('Error cambiando clave:', error);
    res.status(500).json({ error: 'No se pudo cambiar la contraseña.' });
  }
});

app.post('/api/perfil/tarjetas', exigirUsuarioLogueado, async (req, res) => {
  try {
    const uid = req.session.usuario_id;
    const alias_banco = (req.body.alias_banco || '').trim();
    const numero = (req.body.numero || '').replace(/\D/g, '');
    const titular = (req.body.titular || '').trim();
    const vencimiento = (req.body.vencimiento || '').trim();
    const tipo = req.body.tipo === 'credito' ? 'credito' : 'debito';

    if (!alias_banco || numero.length < 4 || !titular || !/^\d{2}\/\d{4}$/.test(vencimiento)) {
      return res.status(400).json({ error: 'Completá banco/nombre, número válido, titular y vencimiento (MM/AAAA).' });
    }

    const ultimos_4 = numero.slice(-4);
    await poolConexiones.query(
      'INSERT INTO tarjetas_usuario (usuario_id, alias_banco, ultimos_4, titular, vencimiento, tipo) VALUES (?, ?, ?, ?, ?, ?)',
      [uid, alias_banco, ultimos_4, titular, vencimiento, tipo]
    );
    res.status(201).json({ mensaje: 'Tarjeta agregada.' });
  } catch (error) {
    res.status(500).json({ error: 'No se pudo guardar la tarjeta.' });
  }
});

app.put('/api/perfil/tarjetas/:id', exigirUsuarioLogueado, async (req, res) => {
  try {
    const uid = req.session.usuario_id;
    const alias_banco = (req.body.alias_banco || '').trim();
    const titular = (req.body.titular || '').trim();
    const vencimiento = (req.body.vencimiento || '').trim();
    const tipo = req.body.tipo === 'credito' ? 'credito' : 'debito';

    if (!alias_banco || !titular || !/^\d{2}\/\d{4}$/.test(vencimiento)) {
      return res.status(400).json({ error: 'Datos inválidos para editar la tarjeta.' });
    }

    await poolConexiones.query(
      'UPDATE tarjetas_usuario SET alias_banco = ?, titular = ?, vencimiento = ?, tipo = ? WHERE id = ? AND usuario_id = ?',
      [alias_banco, titular, vencimiento, tipo, req.params.id, uid]
    );
    res.json({ mensaje: 'Tarjeta actualizada.' });
  } catch (error) {
    res.status(500).json({ error: 'No se pudo actualizar la tarjeta.' });
  }
});

app.delete('/api/perfil/tarjetas/:id', exigirUsuarioLogueado, async (req, res) => {
  try {
    await poolConexiones.query(
      'DELETE FROM tarjetas_usuario WHERE id = ? AND usuario_id = ?',
      [req.params.id, req.session.usuario_id]
    );
    res.json({ mensaje: 'Tarjeta eliminada.' });
  } catch (error) {
    res.status(500).json({ error: 'No se pudo eliminar la tarjeta.' });
  }
});

app.post('/api/perfil/direcciones', exigirUsuarioLogueado, async (req, res) => {
  try {
    const uid = req.session.usuario_id;
    const b = req.body;
    if (!b.calle || !b.ciudad || !b.provincia || !b.codigo_postal) {
      return res.status(400).json({ error: 'Completá calle, ciudad, provincia y código postal.' });
    }
    await poolConexiones.query(
      `INSERT INTO direcciones (usuario_id, nombre_referencia, calle, numero, piso_departamento, ciudad, provincia, codigo_postal, es_predeterminada, creado_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NOW())`,
      [
        uid,
        (b.referencias || '').trim() || null,
        b.calle.trim(),
        (b.numero || 'S/N').trim(),
        (b.piso_depto || '').trim() || null,
        b.ciudad.trim(),
        b.provincia.trim(),
        b.codigo_postal.trim().toUpperCase()
      ]
    );
    res.status(201).json({ mensaje: 'Dirección agregada.' });
  } catch (error) {
    console.error('Error agregando dirección:', error);
    res.status(500).json({ error: 'No se pudo guardar la dirección.' });
  }
});

app.put('/api/perfil/direcciones/:id', exigirUsuarioLogueado, async (req, res) => {
  try {
    const uid = req.session.usuario_id;
    const b = req.body;
    await poolConexiones.query(
      `UPDATE direcciones
       SET nombre_referencia = ?, calle = ?, numero = ?, piso_departamento = ?, ciudad = ?, provincia = ?, codigo_postal = ?
       WHERE id = ? AND usuario_id = ?`,
      [
        (b.referencias || '').trim() || null,
        b.calle.trim(),
        (b.numero || 'S/N').trim(),
        (b.piso_depto || '').trim() || null,
        b.ciudad.trim(),
        b.provincia.trim(),
        b.codigo_postal.trim().toUpperCase(),
        req.params.id,
        uid
      ]
    );
    res.json({ mensaje: 'Dirección actualizada.' });
  } catch (error) {
    console.error('Error editando dirección:', error);
    res.status(500).json({ error: 'No se pudo actualizar la dirección.' });
  }
});

app.delete('/api/perfil/direcciones/:id', exigirUsuarioLogueado, async (req, res) => {
  try {
    await poolConexiones.query(
      'DELETE FROM direcciones WHERE id = ? AND usuario_id = ?',
      [req.params.id, req.session.usuario_id]
    );
    res.json({ mensaje: 'Dirección eliminada.' });
  } catch (error) {
    res.status(500).json({ error: 'No se pudo eliminar la dirección.' });
  }
});
app.delete('/api/perfil', exigirUsuarioLogueado, async (req, res) => {
  const usuarioId = req.session.usuario_id;
  const passwordActual = typeof req.body?.passwordActual === 'string' ? req.body.passwordActual : '';

  if (!passwordActual) {
    return res.status(400).json({
      error: 'Debés ingresar tu contraseña actual para confirmar la eliminación de la cuenta.'
    });
  }

  let conexion;
  try {
    conexion = await poolConexiones.getConnection();
    await conexion.beginTransaction();

    const [filas] = await conexion.query(
      'SELECT id, rol, password_hash FROM usuarios WHERE id = ? FOR UPDATE',
      [usuarioId]
    );

    if (!filas.length) {
      await conexion.rollback();
      return res.status(404).json({ error: 'Usuario no encontrado.' });
    }

    const usuario = filas[0];

    if (!usuario.password_hash || !usuario.password_hash.includes(':') || !(await claveCorrecta(passwordActual, usuario.password_hash))) {
      await conexion.rollback();
      return res.status(401).json({ error: 'La contraseña actual es incorrecta.' });
    }

    if (usuario.rol === 'admin') {
      const [[conteoAdmins]] = await conexion.query(
        `SELECT COUNT(*) AS total FROM usuarios WHERE rol = 'admin' AND activo = 1 AND id <> ?`,
        [usuarioId]
      );
      if (Number(conteoAdmins.total) === 0) {
        await conexion.rollback();
        return res.status(400).json({
          error: 'No podés eliminar la única cuenta de administrador activa del sistema.'
        });
      }
      await conexion.query('DELETE FROM permisos_staff WHERE usuario_id = ?', [usuarioId]);
    }

    await conexion.query('DELETE FROM tarjetas_usuario WHERE usuario_id = ?', [usuarioId]);
    await conexion.query('DELETE FROM direcciones WHERE usuario_id = ?', [usuarioId]);

    const emailAnonimo = `eliminado_${usuarioId}_${Date.now()}@eliminado.local`;
    await conexion.query(
      `UPDATE usuarios
          SET nombre = 'Cuenta eliminada',
              apellido = '',
              email = ?,
              telefono = '',
              password_hash = NULL,
              dni = NULL,
              foto_perfil = NULL,
              codigo_verificacion = NULL,
              rol = 'cliente',
              activo = 0,
              actualizado_en = NOW()
        WHERE id = ?`,
      [emailAnonimo, usuarioId]
    );

    await conexion.commit();

    req.session.destroy((err) => {
      if (err) {
        console.error('Error al destruir sesión tras borrar cuenta:', err);
      }
      res.clearCookie('connect.sid');
      return res.json({
        mensaje: 'Tu cuenta fue eliminada correctamente.'
      });
    });
  } catch (error) {
    if (conexion) {
      await conexion.rollback().catch(() => {});
    }
    console.error('Error en DELETE /api/perfil:', error);
    return res.status(500).json({ error: 'Ocurrió un error al intentar borrar la cuenta.' });
  } finally {
    if (conexion) conexion.release();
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
         c.nombre AS categoria,
         COALESCE(op.promedio_estrellas, 0) AS promedio_estrellas,
         COALESCE(op.total_opiniones, 0) AS total_opiniones
       FROM productos p
       JOIN categorias c ON c.id = p.categoria_id
       LEFT JOIN (
         SELECT
           producto_id,
           ROUND(AVG(estrellas), 1) AS promedio_estrellas,
           COUNT(id) AS total_opiniones
         FROM producto_opiniones
         GROUP BY producto_id
       ) op ON op.producto_id = p.id
       WHERE p.activo = TRUE
         AND c.activa = TRUE
         AND (? IS NULL OR c.slug = ?)
       ORDER BY p.id DESC
       LIMIT 100`,
      [slugCategoria, slugCategoria]
    );

    res.json(productos.map(p => ({
      ...p,
      imagen: normalizarRutaImagen(p.id, p.imagen),
      promedio_estrellas: Number(p.promedio_estrellas || 0),
      total_opiniones: Number(p.total_opiniones || 0)
    })));

  } catch (error) {
    console.error('Error en GET /api/productos:', error);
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
      return res.status(404).json({ error: 'Producto no encontrado' });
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

    const [[resumenOp]] = await poolConexiones.query(
      `SELECT COALESCE(ROUND(AVG(estrellas), 1), 0) AS promedio, COUNT(*) AS total
       FROM producto_opiniones
       WHERE producto_id = ?`,
      [id]
    );

    const [opiniones] = await poolConexiones.query(
      `SELECT o.id, o.estrellas, o.comentario, o.creado_en, u.nombre, u.apellido
       FROM producto_opiniones o
       JOIN usuarios u ON u.id = o.usuario_id
       WHERE o.producto_id = ?
       ORDER BY o.creado_en DESC`,
      [id]
    );

    const [preguntas] = await poolConexiones.query(
      `SELECT q.id, q.pregunta, q.respuesta, q.respondido_por, q.respondido_en, q.creado_en, u.nombre, u.apellido
       FROM producto_preguntas q
       JOIN usuarios u ON u.id = q.usuario_id
       WHERE q.producto_id = ?
       ORDER BY q.creado_en DESC`,
      [id]
    );

    const [extrasRows] = await poolConexiones.query(
      `SELECT id, imagen FROM producto_imagenes WHERE producto_id = ? ORDER BY orden ASC, id ASC`,
      [id]
    ).catch(() => [[]]);

    const imgPrincipalUrl = normalizarRutaImagen(productos[0].id, productos[0].imagen);
    const imagenesGaleria = [
      imgPrincipalUrl,
      ...extrasRows.map(r => (
        r.imagen && r.imagen.startsWith('data:image')
          ? `img/galeria-${r.id}.jpg`
          : normalizarRutaImagen(productos[0].id, r.imagen)
      ))
    ];

    res.json({
      ...productos[0],
      imagen: imgPrincipalUrl,
      imagenes: imagenesGaleria,
      variantes,
      promedio_estrellas: Number(resumenOp?.promedio || 0),
      total_opiniones: Number(resumenOp?.total || 0),
      opiniones,
      preguntas
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error al obtener el producto' });
  }
});

// Opiniones reales destacadas para la portada (máximo 3, ordenadas por mejor puntuación)
app.get('/api/opiniones-destacadas', async (req, res) => {
  try {
    const [opiniones] = await poolConexiones.query(
      `SELECT
         o.id,
         o.estrellas,
         o.comentario,
         o.creado_en,
         u.nombre,
         u.apellido,
         p.nombre AS producto_nombre
       FROM producto_opiniones o
       JOIN usuarios u ON u.id = o.usuario_id
       JOIN productos p ON p.id = o.producto_id AND p.activo = 1
       WHERE TRIM(o.comentario) <> ''
       ORDER BY o.estrellas DESC, o.actualizado_en DESC, o.id DESC
       LIMIT 3`
    );
    res.json(opiniones);
  } catch (error) {
    console.error('Error cargando opiniones destacadas:', error);
    res.status(500).json({ error: 'No se pudieron cargar las opiniones.' });
  }
});

// Publicar o actualizar calificación y opinión de un producto (requiere sesión)
app.post('/api/productos/:id/opiniones', exigirSesion, async (req, res) => {
  const id = Number(req.params.id);
  const estrellas = Number(req.body?.estrellas);
  const comentario = String(req.body?.comentario || '').trim();

  if (!Number.isSafeInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Producto inválido.' });
  }
  if (!Number.isInteger(estrellas) || estrellas < 1 || estrellas > 5) {
    return res.status(400).json({ error: 'Seleccioná una calificación de 1 a 5 estrellas.' });
  }
  if (comentario.length < 3 || comentario.length > 1000) {
    return res.status(400).json({ error: 'Escribí una opinión de entre 3 y 1000 caracteres.' });
  }

  try {
    const [prod] = await poolConexiones.query('SELECT id FROM productos WHERE id = ? AND activo = 1', [id]);
    if (!prod.length) {
      return res.status(404).json({ error: 'Producto no encontrado.' });
    }

    await poolConexiones.query(
      `INSERT INTO producto_opiniones (producto_id, usuario_id, estrellas, comentario, creado_en)
       VALUES (?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE
         estrellas = VALUES(estrellas),
         comentario = VALUES(comentario),
         actualizado_en = NOW()`,
      [id, req.session.usuario_id, estrellas, comentario]
    );

    res.status(201).json({ mensaje: '¡Tu calificación y opinión fueron publicadas!' });
  } catch (error) {
    console.error('Error guardando opinión:', error);
    res.status(500).json({ error: 'No se pudo guardar tu opinión.' });
  }
});

// Publicar una pregunta / duda sobre un producto (requiere sesión)
app.post('/api/productos/:id/preguntas', exigirSesion, async (req, res) => {
  const id = Number(req.params.id);
  const pregunta = String(req.body?.pregunta || '').trim();

  if (!Number.isSafeInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Producto inválido.' });
  }
  if (pregunta.length < 5 || pregunta.length > 800) {
    return res.status(400).json({ error: 'Escribí tu pregunta (entre 5 y 800 caracteres).' });
  }

  try {
    const [prod] = await poolConexiones.query('SELECT id FROM productos WHERE id = ? AND activo = 1', [id]);
    if (!prod.length) {
      return res.status(404).json({ error: 'Producto no encontrado.' });
    }

    await poolConexiones.query(
      `INSERT INTO producto_preguntas (producto_id, usuario_id, pregunta, creado_en)
       VALUES (?, ?, ?, NOW())`,
      [id, req.session.usuario_id, pregunta]
    );

    res.status(201).json({ mensaje: '¡Tu pregunta fue enviada! Pronto te responderemos.' });
  } catch (error) {
    console.error('Error guardando pregunta:', error);
    res.status(500).json({ error: 'No se pudo enviar la pregunta.' });
  }
});

// Listar todas las preguntas de productos para responder en Gestión Interna
app.get('/api/admin/preguntas', exigirAccesoStaff, async (req, res) => {
  try {
    const [preguntas] = await poolConexiones.query(
      `SELECT q.id, q.producto_id, p.nombre AS producto_nombre, q.pregunta, q.respuesta, q.respondido_por, q.respondido_en, q.creado_en, u.nombre, u.apellido, u.email
       FROM producto_preguntas q
       JOIN productos p ON p.id = q.producto_id
       JOIN usuarios u ON u.id = q.usuario_id
       ORDER BY (q.respuesta IS NULL) DESC, q.creado_en DESC
       LIMIT 100`
    );
    res.json(preguntas);
  } catch (error) {
    console.error('Error cargando preguntas en admin:', error);
    res.status(500).json({ error: 'No se pudieron cargar las preguntas.' });
  }
});

// Responder pregunta desde el equipo / administración
app.put('/api/admin/preguntas/:id/responder', exigirAccesoStaff, async (req, res) => {
  const idPregunta = Number(req.params.id);
  const respuesta = String(req.body?.respuesta || '').trim();

  if (!Number.isSafeInteger(idPregunta) || idPregunta <= 0 || !respuesta || respuesta.length > 1000) {
    return res.status(400).json({ error: 'Respuesta inválida.' });
  }

  try {
    const nombreStaff = `${req.staffUsuario.nombre} ${req.staffUsuario.apellido}`.trim();
    const [upd] = await poolConexiones.query(
      `UPDATE producto_preguntas
       SET respuesta = ?, respondido_por = ?, respondido_en = NOW()
       WHERE id = ?`,
      [respuesta, nombreStaff, idPregunta]
    );
    if (!upd.affectedRows) {
      return res.status(404).json({ error: 'Pregunta no encontrada.' });
    }
    res.json({ mensaje: 'Respuesta publicada correctamente.' });
  } catch (error) {
    console.error('Error respondiendo pregunta:', error);
    res.status(500).json({ error: 'No se pudo guardar la respuesta.' });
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

  const subtotal = redondear(items.reduce((s, f) => s + f.subtotal, 0));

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

  return filas.length ? Math.max(0, Number(filas[0].stock)) : null;
}

app.get('/api/carrito', async (req, res) => {
  try {
    res.json(await carritoCompleto(req));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'No se pudo cargar el carrito' });
  }
});

app.post('/api/carrito', exigirSesion, async (req, res) => {
  const id = Number(req.body?.variante_id);
  const cantidad = Number(req.body?.cantidad);

  if (!Number.isSafeInteger(id) || id < 1 || !cantidadValida(cantidad)) {
    return res.status(400).json({ error: 'Variante o cantidad inválida' });
  }

  try {
    const stock = await existeVarianteDisponible(id);
    if (stock === null) {
      return res.status(404).json({ error: 'La variante no existe' });
    }

    const carrito = carritoSesion(req);
    const nuevaCantidad = (Number(carrito[id]) || 0) + cantidad;

    if (nuevaCantidad > stock) {
      return res.status(409).json({ error: `Stock insuficiente. Disponible: ${stock}` });
    }

    if (nuevaCantidad > 99) {
      return res.status(400).json({ error: 'Máximo 99 unidades por variante' });
    }

    carrito[id] = nuevaCantidad;
    await guardarSesion(req);
    res.json(await carritoCompleto(req));

  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'No se pudo agregar el producto' });
  }
});

app.patch('/api/carrito/:id', exigirSesion, async (req, res) => {
  const id = Number(req.params.id);
  const cantidad = Number(req.body?.cantidad);

  if (!Number.isSafeInteger(id) || id < 1 || !cantidadValida(cantidad)) {
    return res.status(400).json({ error: 'Cantidad inválida' });
  }

  try {
    const carrito = carritoSesion(req);
    if (!carrito[id]) {
      return res.status(404).json({ error: 'No está en el carrito' });
    }

    const stock = await existeVarianteDisponible(id);
    if (stock === null || cantidad > stock) {
      return res.status(409).json({ error: `Stock insuficiente. Disponible: ${stock ?? 0}` });
    }

    carrito[id] = cantidad;
    await guardarSesion(req);
    res.json(await carritoCompleto(req));

  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'No se pudo actualizar la cantidad' });
  }
});

app.delete('/api/carrito/:id', exigirSesion, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ error: 'Variante inválida' });
  }

  try {
    delete carritoSesion(req)[id];
    await guardarSesion(req);
    res.json(await carritoCompleto(req));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'No se pudo eliminar el producto' });
  }
});

// ---------- CHECKOUT Y PEDIDOS ----------

const COSTO_ENVIO = 3500;
const valido = (valor, maximo) =>
  typeof valor === 'string' &&
  valor.trim().length > 0 &&
  valor.trim().length <= maximo;

app.get('/api/checkout/resumen', exigirSesion, async (req, res) => {
  try {
    const carrito = await carritoCompleto(req);
    if (!carrito.items.length) {
      return res.status(400).json({ error: 'El carrito está vacío.' });
    }

    if (carrito.items.some(item => item.cantidad > item.stock)) {
      return res.status(409).json({ error: 'Uno de los productos no tiene stock suficiente.' });
    }

    const entrega = req.query.entrega;
    if (!['retiro', 'domicilio'].includes(entrega)) {
      return res.status(400).json({ error: 'Método de entrega inválido.' });
    }

    const usuarioId = req.session.usuario_id;
    const [pedidos] = await poolConexiones.query(
      `SELECT COUNT(*) AS total FROM pedidos_web WHERE usuario_id = ?`,
      [usuarioId]
    );

    const primeraCompra = Number(pedidos[0].total) === 0;
    const subtotal = redondear(carrito.subtotal);
    const descuento = primeraCompra ? redondear(subtotal * 0.10) : 0;
    const envio = entrega === 'domicilio' ? COSTO_ENVIO : 0;
    const total = redondear(subtotal - descuento + envio);

    res.json({ subtotal, primeraCompra, descuento, envio, total });
  } catch (error) {
    console.error('Error resumen checkout:', error);
    res.status(500).json({ error: 'No se pudo calcular el resumen del pedido.' });
  }
});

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

  if (!['mercadopago', 'transferencia'].includes(b.pago) || !['retiro', 'domicilio'].includes(b.entrega)) {
    return res.status(400).json({ error: 'Seleccioná un método de pago y de entrega válidos.' });
  }

  const mpAccessToken = (process.env.MP_ACCESS_TOKEN || '').trim();
  if (b.pago === 'mercadopago' && !mpAccessToken) {
    return res.status(500).json({
      error: 'Falta configurar MP_ACCESS_TOKEN en las variables de entorno (.env / Render).'
    });
  }

  if (b.entrega === 'domicilio' && (!valido(b.direccion, 240) || !regexCalle.test(b.direccion.trim()))) {
    return res.status(400).json({ error: 'Ingresá una dirección de entrega válida.' });
  }

  if (b.nota != null && (typeof b.nota !== 'string' || b.nota.length > 500)) {
    return res.status(400).json({ error: 'Nota demasiado larga.' });
  }

  const guardado = req.session.carrito || {};
  const ids = Object.keys(guardado).map(Number);

  if (!ids.length || ids.some(id => !Number.isSafeInteger(id) || id <= 0)) {
    return res.status(400).json({ error: 'El carrito está vacío o es inválido.' });
  }

  ids.sort((a, b) => a - b);

  let conexion;
  let confirmada = false;

  try {
    conexion = await poolConexiones.getConnection();
    await conexion.beginTransaction();

    const usuarioId = req.session.usuario_id;
    const [usuarios] = await conexion.query('SELECT id FROM usuarios WHERE id = ? FOR UPDATE', [usuarioId]);

    if (!usuarios.length) {
      throw Object.assign(new Error('Usuario no encontrado.'), { http: 401 });
    }

    const detallePago = b.pago === 'mercadopago'
      ? 'Mercado Pago (Pendiente de acreditación)'
      : 'Transferencia bancaria / Billetera virtual';

    const items = [];

    for (const id of ids) {
      const cantidad = Number(guardado[id]);
      if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 99) {
        throw Object.assign(new Error('Cantidad inválida en el carrito.'), { http: 400 });
      }

      const [filas] = await conexion.query(
        `SELECT
           v.id AS variante_id,
           v.nombre_variante,
           p.nombre,
           COALESCE(v.precio_override, p.precio_base) AS precio,
           COALESCE(i.cantidad_disponible - i.cantidad_reservada, 0) AS stock,
           i.variante_id AS tiene_inventario
         FROM variantes_producto v
         INNER JOIN productos p ON p.id = v.producto_id AND p.activo = 1
         INNER JOIN categorias c ON c.id = p.categoria_id AND c.activa = 1
         LEFT JOIN inventario i ON i.variante_id = v.id
         WHERE v.id = ? AND v.activo = 1
         FOR UPDATE`,
        [id]
      );

      const item = filas[0];
      if (!item || !item.tiene_inventario || Number(item.stock) < cantidad) {
        throw Object.assign(new Error('No hay stock suficiente para una variante del carrito.'), { http: 409 });
      }

      const precio = Number(item.precio);
      if (!Number.isFinite(precio) || precio < 0) {
        throw Object.assign(new Error('Precio de producto inválido.'), { http: 409 });
      }

      items.push({ ...item, cantidad, precio, subtotal: redondear(precio * cantidad) });
    }

    const subtotal = redondear(items.reduce((s, i) => s + i.subtotal, 0));
    const [anteriores] = await conexion.query(`SELECT COUNT(*) AS total FROM pedidos_web WHERE usuario_id = ?`, [usuarioId]);
    const primeraCompra = Number(anteriores[0].total) === 0;
    const descuento = primeraCompra ? redondear(subtotal * 0.10) : 0;
    const envio = b.entrega === 'domicilio' ? COSTO_ENVIO : 0;
    const total = redondear(subtotal - descuento + envio);

    const token = crypto.randomBytes(32).toString('hex');
    const clienteFormateado = capitalizarTexto(b.cliente);
    const emailLimpio = b.email.trim().toLowerCase();
    const direccionFormateada = b.entrega === 'domicilio' ? capitalizarTexto(b.direccion) : null;
    const notaLimpia = (b.nota || '').trim() || null;

    const [result] = await conexion.query(
      `INSERT INTO pedidos_web
       (token_acceso, usuario_id, cliente, email, telefono, direccion, nota, pago, detalle_pago, entrega, subtotal, descuento, costo_envio, total)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [token, usuarioId, clienteFormateado, emailLimpio, b.telefono.trim(), direccionFormateada, notaLimpia, b.pago, detallePago, b.entrega, subtotal, descuento, envio, total]
    );

    for (const item of items) {
      await conexion.query(
        `INSERT INTO pedido_web_items
         (pedido_id, variante_id, producto_nombre, variante_nombre, precio_unitario, cantidad, subtotal)
         VALUES (?,?,?,?,?,?,?)`,
        [result.insertId, item.variante_id, item.nombre, item.nombre_variante, item.precio, item.cantidad, item.subtotal]
      );

      const [actualizacion] = await conexion.query(
        `UPDATE inventario
         SET cantidad_disponible = cantidad_disponible - ?
         WHERE variante_id = ?
           AND cantidad_disponible - cantidad_reservada >= ?`,
        [item.cantidad, item.variante_id, item.cantidad]
      );

      if (actualizacion.affectedRows !== 1) {
        throw Object.assign(new Error('El stock cambió durante la compra. Reintentá.'), { http: 409 });
      }
    }

    await conexion.commit();
    confirmada = true;
    req.session.carrito = {};

    try {
      await guardarSesion(req);
    } catch (error) {
      console.error('Pedido guardado, pero no se pudo vaciar el carrito:', error);
    }

    enviarComprobantePedido({
      numero: result.insertId,
      token,
      cliente: clienteFormateado,
      email: emailLimpio,
      pago: b.pago,
      detalle_pago: detallePago,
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

    let initPoint = null;

    if (b.pago === 'mercadopago') {
      const baseUrl = (process.env.URL_BASE || 'https://los-patos.onrender.com').replace(/\/+$/, '');
      const urlConfirmacion = `${baseUrl}/confirmacion?pedido=${encodeURIComponent(result.insertId)}&token=${encodeURIComponent(token)}`;

      const preferenciaBody = {
        items: [
          {
            id: String(result.insertId),
            title: `Pedido #${result.insertId} - Los Patos`,
            quantity: 1,
            currency_id: 'ARS',
            unit_price: Number(total)
          }
        ],
        payer: {
          name: clienteFormateado,
          email: emailLimpio
        },
        external_reference: String(result.insertId),
        back_urls: {
          success: `${urlConfirmacion}&mp_status=approved`,
          pending: `${urlConfirmacion}&mp_status=pending`,
          failure: `${urlConfirmacion}&mp_status=failure`
        },
        auto_return: 'approved',
        notification_url: `${baseUrl}/api/webhooks/mercadopago`
      };

      const mpRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${mpAccessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(preferenciaBody)
      });

      const mpData = await mpRes.json().catch(() => ({}));
      if (!mpRes.ok || (!mpData.init_point && !mpData.sandbox_init_point)) {
        console.error('Error creando preferencia de Mercado Pago:', mpData);
        return res.status(502).json({
          error: 'Tu pedido se registró, pero no se pudo iniciar Mercado Pago. Revisá tu MP_ACCESS_TOKEN.'
        });
      }

      initPoint = mpData.init_point || mpData.sandbox_init_point;
    }

    res.status(201).json({
      numero: result.insertId,
      token,
      subtotal,
      descuento,
      envio,
      total,
      init_point: initPoint
    });

  } catch (error) {
    if (conexion && !confirmada) {
      await conexion.rollback().catch(() => {});
    }
    console.error('Error checkout:', error);
    if (!res.headersSent) {
      res.status(error.http || 500).json({
        error: error.http ? error.message : 'No se pudo registrar el pedido.'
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

  if (!Number.isSafeInteger(numero) || numero < 1 || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
    return res.status(400).json({ error: 'Datos del pedido inválidos.' });
  }

  try {
    const [filas] = await poolConexiones.query(
      `SELECT id AS numero, cliente, email, telefono, direccion, nota, pago, detalle_pago, entrega, subtotal, descuento, costo_envio AS envio, total, estado
       FROM pedidos_web
       WHERE id = ? AND token_acceso = ?`,
      [numero, token]
    );

    if (!filas.length) {
      return res.status(404).json({ error: 'Pedido no encontrado.' });
    }

    const [items] = await poolConexiones.query(
      `SELECT producto_nombre AS nombre, variante_nombre AS variante, cantidad, precio_unitario AS precio, subtotal
       FROM pedido_web_items
       WHERE pedido_id = ?
       ORDER BY id`,
      [numero]
    );

    res.json({ ...filas[0], items });

  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'No se pudo consultar el pedido.' });
  }
});

// ---------- WEBHOOK DE MERCADO PAGO ----------

app.post('/api/webhooks/mercadopago', async (req, res) => {
  res.sendStatus(200);

  try {
    const mpAccessToken = (process.env.MP_ACCESS_TOKEN || '').trim();
    if (!mpAccessToken) return;

    const tipo = req.body?.type || req.query?.type || req.query?.topic;
    const paymentId = req.body?.data?.id || req.query?.['data.id'] || req.query?.id;

    if (tipo !== 'payment' || !paymentId) return;

    const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
      headers: { 'Authorization': `Bearer ${mpAccessToken}` }
    });

    if (!mpRes.ok) return;
    const pagoData = await mpRes.json();

    const pedidoId = Number(pagoData.external_reference);
    if (!Number.isSafeInteger(pedidoId) || pedidoId <= 0) return;

    if (pagoData.status === 'approved') {
      await poolConexiones.query(
        `UPDATE pedidos_web
         SET estado = 'confirmado', detalle_pago = ?
         WHERE id = ?`,
        [`Mercado Pago (Aprobado #${paymentId})`, pedidoId]
      );
    } else if (pagoData.status === 'rejected' || pagoData.status === 'cancelled') {
      await poolConexiones.query(
        `UPDATE pedidos_web
         SET estado = 'cancelado', detalle_pago = ?
         WHERE id = ?`,
        [`Mercado Pago (${pagoData.status} #${paymentId})`, pedidoId]
      );
    }
  } catch (error) {
    console.error('Error procesando webhook de Mercado Pago:', error);
  }
});

// ---------- INICIAR SERVIDOR ----------

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor corriendo en http://localhost:${PORT}`);
});
