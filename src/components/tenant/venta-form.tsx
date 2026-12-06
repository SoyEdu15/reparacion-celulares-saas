'use client';

import { useId, useMemo, useRef, useState } from 'react';

type ProductoOpcion = {
  id: string;
  nombre: string;
  categoria: 'ACCESORIO' | 'REPUESTO';
  precioVenta: number;
  stock: number;
  codigo: string | null;
};

type Linea = {
  key: number;
  productoId: string; // '' = ítem libre
  tipo: 'ACCESORIO' | 'REPUESTO' | 'REPARACION';
  descripcion: string;
  cantidad: string;
  precioUnitario: string;
  costoUnitario: string;
};

function soloDigitos(v: string): string {
  return v.replace(/[^\d]/g, '');
}

function aNumero(v: string): number {
  const n = Number(soloDigitos(v));
  return Number.isFinite(n) ? n : 0;
}

function cop(n: number): string {
  return n.toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
}

function miles(v: string): string {
  const d = soloDigitos(v);
  return d === '' ? '' : Number(d).toLocaleString('es-CO');
}

/** Minúsculas y sin tildes, para que "cargador" encuentre "Cargadór" y "IPHONE" encuentre "iPhone". */
function normalizar(v: string): string {
  return v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

/** Productos cuyo nombre o código contienen todas las palabras buscadas. */
function filtrarProductos(productos: ProductoOpcion[], texto: string): ProductoOpcion[] {
  const palabras = normalizar(texto).split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return productos;
  const q = normalizar(texto).replace(/\s+/g, '');
  const primera = palabras[0] ?? '';
  return productos
    .filter((p) => {
      const donde = normalizar(`${p.nombre} ${p.codigo ?? ''}`);
      return palabras.every((w) => donde.includes(w));
    })
    .sort((a, b) => {
      // Primero el código exacto (lector de código de barras), después los que empiezan igual.
      const exacto = (p: ProductoOpcion) => (p.codigo && normalizar(p.codigo) === q ? 0 : 1);
      const empieza = (p: ProductoOpcion) =>
        normalizar(p.nombre).startsWith(primera) || normalizar(p.codigo ?? '').startsWith(primera) ? 0 : 1;
      return exacto(a) - exacto(b) || empieza(a) - empieza(b) || a.nombre.localeCompare(b.nombre, 'es');
    });
}

const MAX_RESULTADOS = 8;

/**
 * Buscador de productos del inventario: se escribe parte del nombre o el código
 * (o se pasa el lector de código de barras) y se elige de la lista. Con Enter se
 * toma el resaltado. Si no se elige ninguno, la línea queda como ítem libre.
 */
function BuscadorProducto({
  productos,
  elegido,
  primera,
  onElegir,
  onItemLibre,
}: {
  productos: ProductoOpcion[];
  elegido: ProductoOpcion | undefined;
  primera: boolean;
  onElegir: (p: ProductoOpcion | null) => void;
  onItemLibre: (texto: string) => void;
}) {
  const [texto, setTexto] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const idLista = useId();

  const resultados = useMemo(() => filtrarProductos(productos, texto), [productos, texto]);
  const visibles = resultados.slice(0, MAX_RESULTADOS);
  const etiqueta = primera ? 'Producto' : <span className="sr-only">Producto</span>;

  if (elegido) {
    return (
      <div className="form-field venta-linea-producto">
        {primera ? <span>Producto</span> : null}
        <div className="buscador-elegido">
          <span>
            {elegido.nombre}
            {elegido.codigo ? <small className="buscador-codigo">{elegido.codigo}</small> : null}
          </span>
          <button
            type="button"
            className="buscador-cambiar"
            aria-label={`Cambiar producto (${elegido.nombre})`}
            onClick={() => {
              onElegir(null);
              setTexto('');
              setAbierto(true);
              setTimeout(() => inputRef.current?.focus(), 0);
            }}
          >
            Cambiar
          </button>
        </div>
      </div>
    );
  }

  function elegir(p: ProductoOpcion) {
    if (p.stock <= 0) return;
    onElegir(p);
    setTexto('');
    setAbierto(false);
  }

  function teclado(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setAbierto(true);
      setActivo((a) => Math.min(a + 1, visibles.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActivo((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      // Enter nunca manda el formulario desde el buscador.
      e.preventDefault();
      const p = visibles[activo];
      if (abierto && p && p.stock > 0) elegir(p);
    } else if (e.key === 'Escape') {
      // Solo cierra la lista; sin esto el campo de búsqueda borra el texto.
      e.preventDefault();
      setAbierto(false);
    }
  }

  const hayTexto = texto.trim() !== '';

  return (
    <div className="form-field venta-linea-producto buscador">
      <label htmlFor={`${idLista}-input`}>{etiqueta}</label>
      <input
        id={`${idLista}-input`}
        ref={inputRef}
        type="search"
        role="combobox"
        aria-expanded={abierto}
        aria-controls={idLista}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder={productos.length ? 'Buscar por nombre o código…' : 'No hay productos en inventario'}
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          setActivo(0);
          setAbierto(true);
        }}
        onFocus={() => setAbierto(true)}
        onBlur={() => setAbierto(false)}
        onKeyDown={teclado}
      />
      {abierto && (productos.length > 0 || hayTexto) ? (
        <ul className="buscador-lista" id={idLista} role="listbox">
          {visibles.map((p, i) => (
            <li
              key={p.id}
              role="option"
              aria-selected={i === activo}
              aria-disabled={p.stock <= 0}
              className={`${i === activo ? 'activo' : ''} ${p.stock <= 0 ? 'agotado' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActivo(i)}
              onClick={() => elegir(p)}
            >
              <span className="buscador-nombre">
                {p.nombre}
                {p.codigo ? <small className="buscador-codigo">{p.codigo}</small> : null}
              </span>
              <span className="buscador-meta">
                {cop(p.precioVenta)} · {p.stock > 0 ? `${p.stock} disp.` : 'agotado'}
              </span>
            </li>
          ))}
          {hayTexto && resultados.length === 0 ? (
            <li className="buscador-vacio" aria-disabled>
              No hay productos con “{texto.trim()}”.
            </li>
          ) : null}
          {resultados.length > MAX_RESULTADOS ? (
            <li className="buscador-vacio" aria-disabled>
              {resultados.length - MAX_RESULTADOS} más… sigue escribiendo para afinar.
            </li>
          ) : null}
          {hayTexto ? (
            <li
              role="option"
              aria-selected={false}
              className="buscador-libre"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onItemLibre(texto.trim());
                setTexto('');
                setAbierto(false);
              }}
            >
              Usar “{texto.trim()}” como ítem que no está en inventario
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

let siguienteKey = 1;
function lineaVacia(tipo: Linea['tipo'] = 'ACCESORIO'): Linea {
  return {
    key: siguienteKey++,
    productoId: '',
    tipo,
    descripcion: '',
    cantidad: '1',
    precioUnitario: '',
    costoUnitario: '',
  };
}

export function VentaForm({
  productos,
  action,
  hoy,
}: {
  productos: ProductoOpcion[];
  action: (formData: FormData) => void | Promise<void>;
  hoy: string;
}) {
  const [lineas, setLineas] = useState<Linea[]>(() => [lineaVacia()]);
  const porId = useMemo(() => new Map(productos.map((p) => [p.id, p])), [productos]);

  function actualizar(key: number, cambios: Partial<Linea>) {
    setLineas((ls) => ls.map((l) => (l.key === key ? { ...l, ...cambios } : l)));
  }

  function elegirProducto(key: number, p: ProductoOpcion | null) {
    if (p) {
      actualizar(key, {
        productoId: p.id,
        tipo: p.categoria,
        descripcion: '',
        precioUnitario: miles(String(p.precioVenta)),
        costoUnitario: '',
      });
    } else {
      actualizar(key, { productoId: '', descripcion: '', precioUnitario: '' });
    }
  }

  const total = lineas.reduce((s, l) => s + aNumero(l.cantidad) * aNumero(l.precioUnitario), 0);

  const itemsJson = JSON.stringify(
    lineas.map((l) => ({
      productoId: l.productoId || null,
      tipo: l.tipo,
      descripcion: l.descripcion.trim(),
      cantidad: aNumero(l.cantidad),
      precioUnitario: aNumero(l.precioUnitario),
      costoUnitario: l.productoId ? 0 : aNumero(l.costoUnitario),
    })),
  );

  return (
    <form action={action}>
      <input type="hidden" name="items" value={itemsJson} />

      <div className="venta-lineas">
        {lineas.map((l, idx) => {
          const producto = l.productoId ? porId.get(l.productoId) : undefined;
          const excede = producto != null && aNumero(l.cantidad) > producto.stock;
          return (
            <div key={l.key} className="venta-linea">
              <BuscadorProducto
                productos={productos}
                elegido={producto}
                primera={idx === 0}
                onElegir={(p) => elegirProducto(l.key, p)}
                onItemLibre={(texto) => actualizar(l.key, { productoId: '', descripcion: texto.slice(0, 200) })}
              />

              {!l.productoId ? (
                <>
                  <label className="form-field">
                    {idx === 0 ? 'Tipo' : <span className="sr-only">Tipo</span>}
                    <select
                      value={l.tipo}
                      onChange={(e) => actualizar(l.key, { tipo: e.target.value as Linea['tipo'] })}
                    >
                      <option value="ACCESORIO">Accesorio</option>
                      <option value="REPUESTO">Repuesto</option>
                      <option value="REPARACION">Reparación / servicio</option>
                    </select>
                  </label>
                  <label className="form-field venta-linea-desc">
                    {idx === 0 ? 'Descripción' : <span className="sr-only">Descripción</span>}
                    <input
                      value={l.descripcion}
                      maxLength={200}
                      placeholder="Ej. Cambio de pin de carga"
                      onChange={(e) => actualizar(l.key, { descripcion: e.target.value })}
                      required
                    />
                  </label>
                </>
              ) : null}

              <label className="form-field venta-linea-cant">
                {idx === 0 ? 'Cant.' : <span className="sr-only">Cantidad</span>}
                <input
                  inputMode="numeric"
                  value={l.cantidad}
                  onChange={(e) => actualizar(l.key, { cantidad: soloDigitos(e.target.value) })}
                  required
                  aria-invalid={excede}
                />
              </label>

              <label className="form-field">
                {idx === 0 ? 'Precio unidad' : <span className="sr-only">Precio unidad</span>}
                <div className="input-prefijo">
                  <span className="input-prefijo-tag">$</span>
                  <input
                    inputMode="numeric"
                    value={l.precioUnitario}
                    placeholder="0"
                    onChange={(e) => actualizar(l.key, { precioUnitario: miles(e.target.value) })}
                    required
                  />
                </div>
              </label>

              {!l.productoId ? (
                <label className="form-field" title="Lo que te costó a ti (repuesto, insumos). Sirve para calcular la ganancia.">
                  {idx === 0 ? 'Me costó (opcional)' : <span className="sr-only">Me costó</span>}
                  <div className="input-prefijo">
                    <span className="input-prefijo-tag">$</span>
                    <input
                      inputMode="numeric"
                      value={l.costoUnitario}
                      placeholder="0"
                      onChange={(e) => actualizar(l.key, { costoUnitario: miles(e.target.value) })}
                    />
                  </div>
                </label>
              ) : null}

              <div className="venta-linea-subtotal">
                {cop(aNumero(l.cantidad) * aNumero(l.precioUnitario))}
                {excede ? <small className="texto-danger">Solo hay {producto!.stock}</small> : null}
              </div>

              {lineas.length > 1 ? (
                <button
                  type="button"
                  className="btn btn-secondary venta-linea-quitar"
                  aria-label="Quitar ítem"
                  onClick={() => setLineas((ls) => ls.filter((x) => x.key !== l.key))}
                >
                  ✕
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '8px 0 20px' }}>
        <button type="button" className="btn btn-secondary" onClick={() => setLineas((ls) => [...ls, lineaVacia()])}>
          + Agregar ítem
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setLineas((ls) => [...ls, lineaVacia('REPARACION')])}
        >
          + Reparación rápida (sin orden)
        </button>
      </div>

      <div className="form-grid">
        <label className="form-field">
          Método de pago
          <select name="metodoPago" defaultValue="EFECTIVO">
            <option value="EFECTIVO">Efectivo</option>
            <option value="TRANSFERENCIA">Transferencia / Nequi</option>
            <option value="TARJETA">Tarjeta</option>
            <option value="OTRO">Otro</option>
          </select>
        </label>
        <label className="form-field">
          Cliente (opcional)
          <input name="cliente" maxLength={120} />
        </label>
        <label className="form-field">
          Fecha
          <input type="date" name="fecha" defaultValue={hoy} max={hoy} />
        </label>
        <label className="form-field">
          Nota (opcional)
          <input name="nota" maxLength={200} />
        </label>
      </div>

      <div className="venta-total">
        <span>Total</span>
        <strong>{cop(total)}</strong>
        <button type="submit" className="btn btn-primary" disabled={total <= 0}>
          Registrar venta
        </button>
      </div>
    </form>
  );
}
