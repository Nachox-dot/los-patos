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
    let usuario = null;

    try {
        const respuesta = await fetch('/api/yo', {
            credentials: 'same-origin'
        });
        conSesion = respuesta.ok;
        if (conSesion) {
            usuario = await respuesta.json();
        }
    } catch (error) {
        conSesion = false;
        usuario = null;
    }

    const login = document.getElementById('enlace-login');
    const registro = document.getElementById('enlace-registro');
    const salir = document.getElementById('formulario-salir');

    if (login) login.hidden = conSesion;
    if (registro) registro.hidden = conSesion;
    if (salir) salir.hidden = !conSesion;

    // Mostrar u ocultar el botón "Gestión Interna" junto a Cerrar Sesión
    const esStaff = Boolean(conSesion && usuario && usuario.rol && usuario.rol !== 'cliente');
    let btnGestion = document.getElementById('enlace-gestion-interna');

    if (esStaff && salir && salir.parentElement) {
        if (!btnGestion) {
            btnGestion = document.createElement('a');
            btnGestion.id = 'enlace-gestion-interna';
            btnGestion.href = '/admin';
            btnGestion.textContent = 'Gestión Interna';
            btnGestion.className = 'btn-gestion-interna';
            salir.parentElement.insertBefore(btnGestion, salir);
        }
        btnGestion.hidden = false;
    } else if (btnGestion) {
        btnGestion.hidden = true;
    }

    await actualizarContador();
}

comprobarSesion();

window.addEventListener('pageshow', comprobarSesion);
