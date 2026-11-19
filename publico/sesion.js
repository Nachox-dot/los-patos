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

function inyectarEstilosAvatarPerfil() {
    if (document.getElementById('estilos-avatar-perfil')) return;
    const estilo = document.createElement('style');
    estilo.id = 'estilos-avatar-perfil';
    estilo.textContent = `
        .btn-avatar-header {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 38px;
            height: 38px;
            margin-left: 10px;
            border-radius: 50%;
            background-color: #1f3b2c;
            color: #ffffff !important;
            border: 2px solid #1f3b2c;
            font-size: 14px;
            font-weight: 700;
            text-decoration: none !important;
            overflow: hidden;
            cursor: pointer;
            flex-shrink: 0;
            vertical-align: middle;
            transition: transform 0.15s ease, box-shadow 0.2s ease;
        }
        .btn-avatar-header[hidden] {
            display: none !important;
        }
        .btn-avatar-header:hover {
            transform: scale(1.06);
            box-shadow: 0 0 0 3px rgba(31, 59, 44, 0.22);
        }
        .btn-avatar-header img {
            width: 100%;
            height: 100%;
            object-fit: cover;
            display: block;
        }
    `;
    document.head.appendChild(estilo);
}

async function comprobarSesion() {
    inyectarEstilosAvatarPerfil();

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

    // Mostrar u ocultar el botón circular de foto de perfil a la derecha del carrito
    const enlaceCarrito = document.querySelector('a[href="/carrito"], a[href="carrito.html"], .btn-carrito');
    let btnAvatar = document.getElementById('btn-avatar-perfil');

    if (conSesion && usuario && enlaceCarrito) {
        if (!btnAvatar) {
            btnAvatar = document.createElement('a');
            btnAvatar.id = 'btn-avatar-perfil';
            btnAvatar.href = '/perfil';
            btnAvatar.className = 'btn-avatar-header';
            btnAvatar.title = 'Mi perfil';
            btnAvatar.setAttribute('aria-label', 'Mi perfil');
            enlaceCarrito.insertAdjacentElement('afterend', btnAvatar);
        }

        const iniciales = ((usuario.nombre?.[0] || '') + (usuario.apellido?.[0] || '')).toUpperCase();

        if (usuario.foto_perfil) {
            btnAvatar.innerHTML = `<img src="${usuario.foto_perfil}" alt="Foto de perfil">`;
        } else if (iniciales) {
            btnAvatar.textContent = iniciales;
        } else {
            btnAvatar.innerHTML = `
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"
                     stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                    <circle cx="12" cy="7" r="4"></circle>
                </svg>`;
        }

        btnAvatar.hidden = false;
    } else if (btnAvatar) {
        btnAvatar.hidden = true;
    }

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
    actualizarAvisoSesionProducto(conSesion);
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

function actualizarAvisoSesionProducto(conSesion) {
    // 1. Interceptar cualquier intento de agregar al carrito si no tiene sesión
    if (!window._interceptorCarritoActivo) {
        window._interceptorCarritoActivo = true;
        document.addEventListener('click', (e) => {
            const boton = e.target.closest('button, a');
            if (!boton) return;

            const textoBtn = (boton.textContent || '').trim().toLowerCase();
            const esBotonAgregar =
                boton.id === 'btn-agregar' ||
                boton.classList.contains('btn-agregar') ||
                textoBtn.includes('agregar al carrito') ||
                textoBtn.includes('realizar compra') ||
                textoBtn.includes('finalizar compra');

            if (esBotonAgregar && window._usuarioLogueado === false) {
                e.preventDefault();
                e.stopImmediatePropagation();
                alert('Tenés que iniciar sesión o registrarte para agregar productos y realizar pedidos.');
                window.location.href = '/login';
            }
        }, true);
    }

    window._usuarioLogueado = Boolean(conSesion);

    // 2. Mostrar el banner informativo debajo del breadcrumb / arriba del producto si no hay sesión
    let cartel = document.getElementById('aviso-sesion-compra');
    if (conSesion) {
        if (cartel) cartel.remove();
        return;
    }

    const esPaginaProducto = window.location.pathname.includes('producto') || window.location.pathname.includes('carrito');
    if (!esPaginaProducto) return;

    if (!cartel) {
        cartel = document.createElement('div');
        cartel.id = 'aviso-sesion-compra';
        cartel.style.cssText = `
            max-width: 1120px;
            margin: 14px auto;
            padding: 14px 18px;
            background: #fef9c3;
            border: 1px solid #fde047;
            border-left: 4px solid #1f3b2c;
            border-radius: 8px;
            color: #1e2421;
            font-size: 14px;
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
        `;
        cartel.innerHTML = `
            <span>
                <strong>¿Querés agregar este producto o hacer un pedido?</strong>
                Necesitás tener una cuenta iniciada para usar el carrito.
            </span>
            <div style="display:flex; gap:8px;">
                <a href="/login" style="padding:7px 14px; background:#1f3b2c; color:#fff; text-decoration:none; border-radius:6px; font-weight:600; font-size:13px;">Iniciar sesión</a>
                <a href="/registro" style="padding:7px 14px; background:#22c55e; color:#fff; text-decoration:none; border-radius:6px; font-weight:600; font-size:13px;">Registrate</a>
            </div>
        `;

        const contenedorDestino =
            document.querySelector('main') ||
            document.querySelector('.producto-detalle') ||
            document.querySelector('.breadcrumb');

        if (contenedorDestino) {
            contenedorDestino.prepend(cartel);
        }
    }
}

