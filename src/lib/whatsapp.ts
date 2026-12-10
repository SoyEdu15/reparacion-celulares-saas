import { formatoCOP } from '@/lib/cuentas-labels';

/**
 * Enlaces "click to chat" de WhatsApp (https://wa.me/...) con el mensaje ya
 * escrito. No se envía nada desde el servidor: abre WhatsApp en el celular o
 * en WhatsApp Web y quien atiende decide si lo manda.
 */

/**
 * Deja el teléfono como lo pide wa.me: solo dígitos con el indicativo 57.
 * Los teléfonos se guardan como "+57XXXXXXXXXX", pero se aceptan también
 * registros viejos sin prefijo. Solo celulares colombianos (10 dígitos que
 * empiezan por 3); un fijo no tiene WhatsApp, así que devuelve null.
 */
export function telefonoParaWhatsApp(telefono: string | null | undefined): string | null {
  if (!telefono) return null;
  let digitos = telefono.replace(/\D/g, '');
  if (digitos.length === 12 && digitos.startsWith('57')) digitos = digitos.slice(2);
  if (!/^3\d{9}$/.test(digitos)) return null;
  return `57${digitos}`;
}

export function enlaceWhatsApp(telefono: string | null | undefined, mensaje: string): string | null {
  const numero = telefonoParaWhatsApp(telefono);
  if (!numero) return null;
  return `https://wa.me/${numero}?text=${encodeURIComponent(mensaje)}`;
}

function primerNombre(nombre: string): string {
  return nombre.trim().split(/\s+/)[0] ?? nombre;
}

/** Saludo corto, para escribirle al cliente sin un motivo puntual. */
export function mensajeSaludo(cliente: string, taller: string): string {
  return saludo(cliente, taller);
}

function saludo(cliente: string, taller: string): string {
  return `Hola ${primerNombre(cliente)}, te saludamos de ${taller}.`;
}

function fechaCorta(fecha: Date): string {
  return new Date(fecha).toLocaleDateString('es-CO', { dateStyle: 'long' });
}

export type DatosMensajeOrden = {
  taller: string;
  clienteNombre: string;
  numeroOrden: number;
  equipo: string;
  estado: string;
  presupuesto: number | null;
  saldo: number | null;
  diagnostico?: string | null;
  fechaFinGarantia?: Date | null;
};

/** Mensaje según el estado de la orden. */
export function mensajeEstadoOrden(d: DatosMensajeOrden): string {
  const hola = saludo(d.clienteNombre, d.taller);
  const orden = `tu ${d.equipo} (orden #${d.numeroOrden})`;
  switch (d.estado) {
    case 'RECIBIDO':
    case 'ESPERANDO_TECNICO':
      return `${hola} Recibimos ${orden}. Pronto un técnico lo revisa y te contamos qué tiene.`;
    case 'DIAGNOSTICO':
      return `${hola} Estamos revisando ${orden}. Apenas tengamos el diagnóstico te avisamos.`;
    case 'ESPERANDO_APROBACION_CLIENTE': {
      const diag = d.diagnostico?.trim() ? ` Diagnóstico: ${d.diagnostico.trim()}.` : '';
      const precio = d.presupuesto != null ? ` El arreglo cuesta ${formatoCOP(d.presupuesto)}.` : '';
      return `${hola} Ya revisamos ${orden}.${diag}${precio} ¿Nos confirmas si seguimos con la reparación?`;
    }
    case 'REPARANDO':
    case 'TESTEO':
      return `${hola} Ya estamos reparando ${orden}. Te avisamos apenas esté listo.`;
    case 'LISTO_PARA_ENTREGA': {
      const cobro =
        d.saldo != null && d.saldo > 0 ? ` Al recogerlo pagas ${formatoCOP(d.saldo)}.` : ' Ya está todo pago.';
      return `${hola} ¡Buenas noticias! ${orden.charAt(0).toUpperCase()}${orden.slice(1)} ya está listo para recoger.${cobro}`;
    }
    case 'ENTREGADO': {
      const garantia = d.fechaFinGarantia
        ? ` Recuerda que la reparación tiene garantía hasta el ${fechaCorta(d.fechaFinGarantia)}.`
        : '';
      return `${hola} Gracias por confiar en nosotros con ${orden}.${garantia} Cualquier cosa nos escribes.`;
    }
    case 'NO_REPARABLE':
      return `${hola} Lo sentimos: ${orden} no se pudo reparar. Puedes pasar a recogerlo cuando quieras.`;
    case 'CANCELADO':
      return `${hola} La orden #${d.numeroOrden} de tu ${d.equipo} quedó cancelada. Puedes pasar a recogerlo cuando quieras.`;
    default:
      return `${hola} Te escribimos por ${orden}.`;
  }
}

/** Recordatorio de cobro de una orden. */
export function mensajeCobroOrden(d: {
  taller: string;
  clienteNombre: string;
  numeroOrden: number;
  equipo: string;
  saldo: number;
}): string {
  return `${saludo(d.clienteNombre, d.taller)} Te recordamos que la orden #${d.numeroOrden} (${d.equipo}) tiene un saldo pendiente de ${formatoCOP(d.saldo)}. Puedes pagarlo cuando pases por el local. ¡Gracias!`;
}

/** Recordatorio de cobro con todas las órdenes que el cliente debe. */
export function mensajeCobroCliente(d: {
  taller: string;
  clienteNombre: string;
  ordenes: { numeroOrden: number; saldo: number }[];
}): string {
  const total = d.ordenes.reduce((s, o) => s + o.saldo, 0);
  const [unica] = d.ordenes;
  if (d.ordenes.length === 1 && unica) {
    return `${saludo(d.clienteNombre, d.taller)} Te recordamos que la orden #${unica.numeroOrden} tiene un saldo pendiente de ${formatoCOP(total)}. ¡Gracias!`;
  }
  const lista = d.ordenes.map((o) => `#${o.numeroOrden}: ${formatoCOP(o.saldo)}`).join(', ');
  return `${saludo(d.clienteNombre, d.taller)} Te recordamos que tienes un saldo pendiente de ${formatoCOP(total)} (órdenes ${lista}). ¡Gracias!`;
}

export function nombreTaller(tenant: { nombreComercial: string | null } | null): string {
  return tenant?.nombreComercial?.trim() || 'el taller';
}
