import { enlaceWhatsApp } from '@/lib/whatsapp';

/**
 * Abre WhatsApp (app o WhatsApp Web) con el mensaje ya escrito para el
 * cliente. Si el teléfono no es un celular válido, muestra un aviso corto
 * en vez del botón.
 */
export function BotonWhatsApp({
  telefono,
  mensaje,
  texto = 'Avisar por WhatsApp',
  pequeno = false,
}: {
  telefono: string | null | undefined;
  mensaje: string;
  texto?: string;
  pequeno?: boolean;
}) {
  const href = enlaceWhatsApp(telefono, mensaje);
  if (!href) {
    return (
      <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }} title="El teléfono no es un celular colombiano de 10 dígitos">
        Sin WhatsApp
      </span>
    );
  }
  return (
    <a
      className={`btn btn-secondary${pequeno ? ' btn-sm' : ''}`}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={mensaje}
      style={{ whiteSpace: 'nowrap' }}
    >
      {texto}
    </a>
  );
}
