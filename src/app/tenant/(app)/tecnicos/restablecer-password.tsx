'use client';

import { useActionState, useState } from 'react';
import { restablecerPasswordAction, type EstadoRestablecer } from './actions';

const INICIAL: EstadoRestablecer = { estado: 'inicial' };

/**
 * Botón "Restablecer contraseña" de un técnico. La contraseña temporal vive
 * solo en el estado de este componente: al recargar o salir de la página
 * desaparece y no se puede volver a ver (hay que generar otra).
 */
export function RestablecerPassword({ id, nombre }: { id: string; nombre: string }) {
  const [state, formAction, pending] = useActionState(restablecerPasswordAction, INICIAL);
  const [copiada, setCopiada] = useState(false);
  const [oculta, setOculta] = useState<string | null>(null);

  const visible = state.estado === 'ok' && oculta !== state.password;

  async function copiar(password: string) {
    try {
      await navigator.clipboard.writeText(password);
      setCopiada(true);
    } catch {
      setCopiada(false);
    }
  }

  return (
    <div className="restablecer-password">
      <form
        action={(fd) => {
          setCopiada(false);
          formAction(fd);
        }}
        data-confirmar={`¿Restablecer la contraseña de ${nombre}? Su contraseña actual dejará de funcionar y se generará una temporal.`}
      >
        <input type="hidden" name="id" value={id} />
        <button type="submit" className="btn btn-secondary" disabled={pending}>
          {pending ? 'Generando…' : 'Restablecer contraseña'}
        </button>
      </form>

      {state.estado === 'error' ? <p className="form-error">{state.error}</p> : null}

      {state.estado === 'ok' && visible ? (
        <div className="password-temporal" role="status">
          <p>
            Contraseña temporal de <strong>{state.nombre}</strong> (solo se muestra esta vez):
          </p>
          <code>{state.password}</code>
          <div className="password-temporal-acciones">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => copiar(state.password)}>
              {copiada ? 'Copiada' : 'Copiar'}
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOculta(state.password)}>
              Ya la anoté
            </button>
          </div>
          <small>Pídele que la cambie en «Mi perfil» al entrar.</small>
        </div>
      ) : null}
    </div>
  );
}
