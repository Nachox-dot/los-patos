require('dotenv').config();
const mysql = require('mysql2/promise');

const poolConexiones = mysql.createPool({
  host: (process.env.DB_HOST || 'mysql-2fb12d09-los-patos.d.aivencloud.com').trim(),
  port: Number(process.env.DB_PUERTO || process.env.DB_PORT || 26608),
  user: (process.env.DB_USUARIO || process.env.DB_USER || 'avnadmin').trim(),
  password: (process.env.DB_CLAVE || process.env.DB_PASSWORD || process.env.DB_PASS || '').trim(),
  database: (process.env.DB_NOMBRE || process.env.DB_NAME || 'los_patos').trim(),
  waitForConnections: true,
  connectionLimit: 10,
  connectTimeout: 15000,
  ssl: {
    rejectUnauthorized: false
  }
});

module.exports = poolConexiones;

