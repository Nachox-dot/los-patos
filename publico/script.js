// script.js

const frases = [
    "Nunca te rindas",
    "El esfuerzo trae resultados",
    "Hoy es un gran día",
    "Con paciencia todo sale",
    "La práctica hace al maestro",
    "Todo empieza con un primer paso",
    "Creé en vos mismo",
    "Aprender lleva tiempo"
];

function generarFrase() {

    const numeroRandom = Math.floor(Math.random() * frases.length);

    document.getElementById("frase").textContent = frases[numeroRandom];
}

// Ruta para obtener los productos desde la base de datos de MySQL
app.get('/api/productos', async (req, res) => {
    try {
        // Reemplaza 'productos' por el nombre exacto de tu tabla en MySQL Workbench
        const [filas] = await db.query('SELECT * FROM productos');
        res.json(filas);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Error al cargar los productos' });
    }
});

