async function actualizarContador() {
    try {
        const respuesta = await fetch('/api/carrito', {
            credentials: 'same-origin'
        });

        if (!respuesta.ok) throw new Error('Carrito no disponible');

        const datos = await respuesta.json();

        const unidades = Array.isArray(datos)
            ? datos.reduce((suma, item) => suma + (Number(item.cantidad) || 0), 0)
            : Number(datos.unidades) || 0;

        document.querySelectorAll('.cart-count').forEach(elemento => {
            elemento.textContent = unidades;
        });

    } catch (error) {
        document.querySelectorAll('.cart-count').forEach(elemento => {
            elemento.textContent = '0';
        });
    }
}

async function comprobarSesion() {
    let conSesion = false;

    try {
        const respuesta = await fetch('/api/yo', {
            credentials: 'same-origin'
        });
        conSesion = respuesta.ok;
    } catch (error) {
        conSesion = false;
    }

    const login = document.getElementById('enlace-login');
    const registro = document.getElementById('enlace-registro');
    const salir = document.getElementById('formulario-salir');

    if (login) login.hidden = conSesion;
    if (registro) registro.hidden = conSesion;
    if (salir) salir.hidden = !conSesion;

    await actualizarContador();
}

comprobarSesion();

window.addEventListener('pageshow', comprobarSesion);

