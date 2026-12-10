'use client';

import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

/**
 * Protege TODOS los formularios de la app sin tocar cada uno:
 *  - Doble clic / doble Enter: el segundo envío se cancela mientras el primero
 *    está en camino (antes quedaban dos abonos, dos gastos, dos ventas...).
 *    Los botones se ven deshabilitados y con "Enviando…" hasta que la página
 *    cambia; si algo falla sin navegar, se liberan a los 10 s.
 *  - `data-confirmar="..."` en un <form>: pide confirmación antes de enviarlo
 *    (borrar un abono, eliminar un gasto, anular una venta).
 * Formularios GET (buscadores, filtros) no se bloquean.
 */
export function ProteccionFormularios() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    function alEnviar(e: SubmitEvent) {
      const form = e.target as HTMLFormElement | null;
      if (!form || form.method?.toLowerCase() === 'get') return;
      if (form.dataset.enviando === '1') {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      const pregunta = form.dataset.confirmar;
      if (pregunta && !window.confirm(pregunta)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      form.dataset.enviando = '1';
      // Se deshabilita después de que el navegador tomó el botón que envió
      // (si se deshabilita antes, su name/value no viajaría en el formulario).
      setTimeout(() => {
        form.querySelectorAll<HTMLButtonElement>('button[type="submit"], button:not([type])').forEach((b) => {
          b.dataset.textoOriginal = b.textContent ?? '';
          b.disabled = true;
          b.classList.add('enviando');
        });
      }, 0);
      setTimeout(() => liberar(form), 10000);
    }
    // React reinicia el formulario cuando su acción termina: ahí se libera.
    function alReiniciar(e: Event) {
      liberar(e.target as HTMLFormElement);
    }
    document.addEventListener('submit', alEnviar, true);
    document.addEventListener('reset', alReiniciar, true);
    return () => {
      document.removeEventListener('submit', alEnviar, true);
      document.removeEventListener('reset', alReiniciar, true);
    };
  }, []);

  // Al cambiar de página (o de parámetros, p. ej. ?error= / ?ok=) se liberan.
  useEffect(() => {
    document.querySelectorAll<HTMLFormElement>('form[data-enviando="1"]').forEach(liberar);
  }, [pathname, searchParams]);

  return null;
}

function liberar(form: HTMLFormElement) {
  delete form.dataset.enviando;
  form.querySelectorAll<HTMLButtonElement>('button.enviando').forEach((b) => {
    b.disabled = false;
    b.classList.remove('enviando');
  });
}
