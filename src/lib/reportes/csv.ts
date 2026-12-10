export type FilaCsv = (string | number | null)[];

// BOM para que Excel abra los acentos correctamente.
const BOM = '﻿';

function csvEscape(value: unknown): string {
  if (value == null) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function lineaCsv(fila: unknown[]): string {
  return fila.map(csvEscape).join(',');
}

export function toCsv(headers: string[], rows: FilaCsv[]): string {
  const lineas = [lineaCsv(headers)];
  for (const fila of rows) {
    lineas.push(lineaCsv(fila));
  }
  return BOM + lineas.join('\r\n');
}

function encabezadosCsv(nombreArchivo: string): HeadersInit {
  return {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${nombreArchivo}"`,
  };
}

export function respuestaCsv(contenido: string, nombreArchivo: string): Response {
  return new Response(contenido, { headers: encabezadosCsv(nombreArchivo) });
}

/**
 * Igual que respuestaCsv, pero el archivo se va escribiendo lote por lote a
 * medida que se lee de la base de datos: nunca se tiene el reporte completo
 * en memoria, por grande que sea el taller.
 */
export function respuestaCsvPorLotes(headers: string[], lotes: AsyncIterable<FilaCsv[]>, nombreArchivo: string): Response {
  const encoder = new TextEncoder();
  const iterador = lotes[Symbol.asyncIterator]();
  let encabezadoEnviado = false;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!encabezadoEnviado) {
        encabezadoEnviado = true;
        controller.enqueue(encoder.encode(BOM + lineaCsv(headers)));
        return;
      }
      try {
        const { value, done } = await iterador.next();
        if (done) {
          controller.close();
          return;
        }
        if (value.length > 0) {
          controller.enqueue(encoder.encode(value.map((fila) => '\r\n' + lineaCsv(fila)).join('')));
        }
      } catch (err) {
        controller.error(err);
      }
    },
    async cancel() {
      await iterador.return?.();
    },
  });
  return new Response(stream, { headers: encabezadosCsv(nombreArchivo) });
}
