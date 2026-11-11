const mysql = require('mysql2/promise');

const config = {
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PUERTO) || 3306,
  user: process.env.DB_USUARIO,
  password: process.env.DB_CLAVE,
  database: process.env.DB_NOMBRE,
  connectionLimit: 10,
};

if (
  config.host &&
  config.host !== 'localhost' &&
  config.host !== '127.0.0.1'
) {
  config.ssl = { rejectUnauthorized: false };
}

const poolConexiones = mysql.createPool(config);

module.exports = poolConexiones;

