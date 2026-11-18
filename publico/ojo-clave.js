(function () {
  // 1. Inyectar los estilos automáticamente (no depende de style.css ni login.css)
  if (!document.getElementById('estilos-ojo-clave')) {
    const estilo = document.createElement('style');
    estilo.id = 'estilos-ojo-clave';
    estilo.textContent = `
      .ojo-clave-contenedor {
        position: relative;
        display: block;
        width: 100%;
      }
      .ojo-clave-contenedor input {
        width: 100% !important;
        padding-right: 42px !important;
        box-sizing: border-box !important;
      }
      .ojo-clave-boton {
        position: absolute;
        right: 10px;
        top: 50%;
        transform: translateY(-50%);
        background: transparent !important;
        border: none !important;
        padding: 4px !important;
        margin: 0 !important;
        width: auto !important;
        min-width: 0 !important;
        height: auto !important;
        color: #4b5563;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-shadow: none !important;
        z-index: 5;
      }
      .ojo-clave-boton:hover {
        color: #1f3b2c;
        background: transparent !important;
      }
      .ojo-clave-boton svg {
        width: 20px;
        height: 20px;
        display: block;
        pointer-events: none;
      }
    `;
    document.head.appendChild(estilo);
  }

  const svgOjo = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
         stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
      <circle cx="12" cy="12" r="3"></circle>
    </svg>`;

  const svgOjoTachado = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
         stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"></path>
      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"></path>
      <line x1="1" y1="1" x2="23" y2="23"></line>
    </svg>`;

  function activarOjos() {
    document.querySelectorAll('input[type="password"]').forEach((input) => {
      if (input.dataset.ojoListo === '1') return;
      input.dataset.ojoListo = '1';

      const envoltorio = document.createElement('div');
      envoltorio.className = 'ojo-clave-contenedor';

      input.parentNode.insertBefore(envoltorio, input);
      envoltorio.appendChild(input);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ojo-clave-boton';
      btn.title = 'Mostrar contraseña';
      btn.setAttribute('aria-label', 'Mostrar contraseña');
      btn.innerHTML = svgOjo;

      btn.addEventListener('click', () => {
        const esPassword = input.type === 'password';
        input.type = esPassword ? 'text' : 'password';
        btn.innerHTML = esPassword ? svgOjoTachado : svgOjo;
        btn.title = esPassword ? 'Ocultar contraseña' : 'Mostrar contraseña';
        btn.setAttribute('aria-label', btn.title);
      });

      envoltorio.appendChild(btn);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', activarOjos);
  } else {
    activarOjos();
  }
})();
