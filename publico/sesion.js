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


function inicializarBotonesVerClave() {
    const iconoOjoAbierto = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
             stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
            <circle cx="12" cy="12" r="3"></circle>
        </svg>`;

    const iconoOjoTachado = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
             stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"></path>
            <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"></path>
            <line x1="1" y1="1" x2="23" y2="23"></line>
        </svg>`;

    document.querySelectorAll('input[type="password"]').forEach(input => {
        if (input.dataset.conOjo === '1') return;
        input.dataset.conOjo = '1';

        const envoltura = document.createElement('div');
        envoltura.className = 'campo-password-envoltura';

        input.parentNode.insertBefore(envoltura, input);
        envoltura.appendChild(input);

        const boton = document.createElement('button');
        boton.type = 'button';
        boton.className = 'btn-ver-password';
        boton.setAttribute('aria-label', 'Mostrar contraseña');
        boton.innerHTML = iconoOjoAbierto;

        boton.addEventListener('click', () => {
            const mostrar = input.type === 'password';
            input.type = mostrar ? 'text' : 'password';
            boton.innerHTML = mostrar ? iconoOjoTachado : iconoOjoAbierto;
            boton.setAttribute('aria-label', mostrar ? 'Ocultar contraseña' : 'Mostrar contraseña');
        });

        envoltura.appendChild(boton);
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', inicializarBotonesVerClave);
} else {
    inicializarBotonesVerClave();
}

