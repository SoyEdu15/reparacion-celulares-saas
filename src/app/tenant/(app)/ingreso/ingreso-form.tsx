'use client';

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from 'react';
import { METODO_PAGO_LABELS } from '@/lib/cuentas-labels';
import type { GarantiaVigente } from '@/server/services/garantias';
import { crearReparacionAction, type EstadoIngreso } from './actions';
import { FOTOS_MAXIMO, FOTOS_MINIMO, TAMANO_MAXIMO_ENVIO, TIPOS_FOTO } from './fotos';

type EquipoCliente = { id: string; marca: string; modelo: string; imei: string | null };

type Props = {
  cliente: { id: string; nombre: string; equipos: EquipoCliente[] } | null;
  garantiasCliente: GarantiaVigente[];
  tecnicos: { id: string; nombre: string }[];
  custodia: { diasGratis: number; tarifaDiaria: number };
  hoy: string; // yyyy-mm-dd en Bogotá
};

type Foto = { key: number; file: File; url: string };

const INICIAL: EstadoIngreso = { error: null };

/** Lado mayor de las fotos que se envían: suficiente para ver rayones, y 4+ fotos caben en el límite de envío. */
const LADO_MAXIMO = 1600;
const COMPRIMIR_DESDE = 1.5 * 1024 * 1024;

function fechaLarga(iso: string): string {
  return new Date(iso).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long' });
}

function megas(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Reduce las fotos grandes de la cámara del celular (3-8 MB cada una) a JPG
 * de ~1600 px: así 4 o más fotos caben en un solo envío. Si el navegador no
 * puede leer la imagen (p. ej. HEIC en un computador) y tampoco es un tipo
 * aceptado, se avisa.
 */
async function prepararFoto(file: File): Promise<File> {
  const tipoAceptado = TIPOS_FOTO.includes(file.type);
  if (tipoAceptado && file.size <= COMPRIMIR_DESDE) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const escala = Math.min(1, LADO_MAXIMO / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * escala);
    canvas.height = Math.round(bitmap.height * escala);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.82));
    if (!blob) throw new Error('sin blob');
    const nombre = file.name.replace(/\.[^.]+$/, '') || 'foto';
    return new File([blob], `${nombre}.jpg`, { type: 'image/jpeg' });
  } catch {
    if (tipoAceptado) return file;
    throw new Error(`"${file.name}" no está en un formato compatible. Usa fotos JPG o PNG.`);
  }
}

/**
 * ProteccionFormularios (global) deshabilita los botones al enviar y los
 * libera cuando la página cambia. Este formulario no navega si hay error,
 * así que los libera él mismo (después de que el protector los deshabilitó).
 */
function liberarFormulario(form: HTMLFormElement | null) {
  if (!form) return;
  setTimeout(() => {
    delete form.dataset.enviando;
    form.querySelectorAll<HTMLButtonElement>('button.enviando').forEach((b) => {
      b.disabled = false;
      b.classList.remove('enviando');
    });
  }, 0);
}

export function IngresoForm({ cliente, garantiasCliente, tecnicos, custodia, hoy }: Props) {
  const [state, formAction, pending] = useActionState(crearReparacionAction, INICIAL);
  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);

  const [errorLocal, setErrorLocal] = useState<string | null>(null);
  const [equipoId, setEquipoId] = useState('');
  const [imei, setImei] = useState('');
  const [garantiasImei, setGarantiasImei] = useState<{ imei: string; garantias: GarantiaVigente[] }>({
    imei: '',
    garantias: [],
  });
  const [garantiaElegida, setGarantiaElegida] = useState<string | null>(null);
  const [fotos, setFotos] = useState<Foto[]>([]);
  const [procesandoFotos, setProcesandoFotos] = useState(false);
  const siguienteKey = useRef(1);

  // Garantías que aplican a lo que se está ingresando: las del equipo elegido,
  // o las que coinciden con el IMEI escrito para un equipo nuevo.
  const imeiLimpio = imei.trim();
  const garantias = equipoId
    ? garantiasCliente.filter((g) => g.equipoId === equipoId)
    : imeiLimpio.length >= 5 && garantiasImei.imei === imeiLimpio
      ? garantiasImei.garantias
      : [];
  const garantia = garantias.find((g) => g.reparacionId === garantiaElegida) ?? null;

  // Busca garantías por IMEI mientras se escribe (con pausa, solo con equipo nuevo).
  useEffect(() => {
    const valor = imei.trim();
    if (equipoId || valor.length < 5) return;
    const control = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/ingreso/garantia?imei=${encodeURIComponent(valor)}`, { signal: control.signal });
        if (!r.ok) return;
        const data = (await r.json()) as { garantias: GarantiaVigente[] };
        setGarantiasImei({ imei: valor, garantias: data.garantias });
      } catch {
        // Sin conexión o cancelado: el aviso es una ayuda, no bloquea el ingreso.
      }
    }, 500);
    return () => {
      clearTimeout(t);
      control.abort();
    };
  }, [imei, equipoId]);

  // Cuando el servidor responde con error: liberar el botón y mostrar el mensaje.
  useEffect(() => {
    if (state.error) {
      liberarFormulario(formRef.current);
      errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [state]);

  // Liberar las vistas previas al salir.
  const fotosRef = useRef(fotos);
  useEffect(() => {
    fotosRef.current = fotos;
  }, [fotos]);
  useEffect(() => () => fotosRef.current.forEach((f) => URL.revokeObjectURL(f.url)), []);

  async function agregarFotos(lista: FileList | null, input: HTMLInputElement) {
    const archivos = Array.from(lista ?? []);
    input.value = '';
    if (archivos.length === 0) return;
    setProcesandoFotos(true);
    setErrorLocal(null);
    const espacio = FOTOS_MAXIMO - fotosRef.current.length;
    if (archivos.length > espacio) setErrorLocal(`Máximo ${FOTOS_MAXIMO} fotos por ingreso`);
    const nuevas: Foto[] = [];
    for (const archivo of archivos.slice(0, Math.max(espacio, 0))) {
      try {
        const file = await prepararFoto(archivo);
        nuevas.push({ key: siguienteKey.current++, file, url: URL.createObjectURL(file) });
      } catch (e) {
        setErrorLocal(e instanceof Error ? e.message : 'No se pudo leer una de las fotos');
      }
    }
    setFotos((prev) => [...prev, ...nuevas]);
    setProcesandoFotos(false);
  }

  function quitarFoto(key: number) {
    setFotos((prev) => {
      const f = prev.find((x) => x.key === key);
      if (f) URL.revokeObjectURL(f.url);
      return prev.filter((x) => x.key !== key);
    });
  }

  function elegirGarantia(g: GarantiaVigente, marcada: boolean) {
    if (!marcada) {
      setGarantiaElegida(null);
      return;
    }
    setGarantiaElegida(g.reparacionId);
    // Si el IMEI es de un equipo de este mismo cliente, se usa ese equipo.
    if (!equipoId && cliente && g.clienteId === cliente.id && cliente.equipos.some((e) => e.id === g.equipoId)) {
      setEquipoId(g.equipoId);
    }
  }

  function mostrarError(mensaje: string) {
    setErrorLocal(mensaje);
    liberarFormulario(formRef.current);
    requestAnimationFrame(() => errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const form = e.currentTarget;
    setErrorLocal(null);

    if (procesandoFotos) return mostrarError('Espera a que terminen de cargar las fotos');
    if (fotos.length < FOTOS_MINIMO) {
      return mostrarError(`Faltan fotos: adjunta mínimo ${FOTOS_MINIMO} (llevas ${fotos.length})`);
    }
    const total = fotos.reduce((s, f) => s + f.file.size, 0);
    if (total > TAMANO_MAXIMO_ENVIO) {
      return mostrarError(`Las fotos pesan ${megas(total)} en total; el máximo es ${megas(TAMANO_MAXIMO_ENVIO)}. Quita alguna.`);
    }
    const fecha = String(new FormData(form).get('fechaEstimadaEntrega') ?? '');
    if (fecha && fecha < hoy) return mostrarError('La fecha estimada de entrega no puede ser anterior a hoy');

    const fd = new FormData(form);
    fd.delete('fotos');
    for (const f of fotos) fd.append('fotos', f.file);
    startTransition(() => formAction(fd));
  }

  const error = errorLocal ?? (pending ? null : state.error);
  const equipoElegido = cliente?.equipos.find((e) => e.id === equipoId) ?? null;

  return (
    <form ref={formRef} method="post" onSubmit={enviar} className="card">
      {error ? (
        <p ref={errorRef} className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      {cliente ? (
        <input type="hidden" name="clienteId" value={cliente.id} />
      ) : (
        <>
          <h2>Datos del cliente nuevo</h2>
          <div className="form-grid" style={{ marginBottom: 20 }}>
            <label className="form-field">
              Nombre
              <input name="clienteNombre" maxLength={160} required />
            </label>
            <label className="form-field">
              Teléfono
              <div className="input-prefijo">
                <span className="input-prefijo-tag">+57</span>
                <input
                  name="clienteTelefono"
                  inputMode="numeric"
                  maxLength={10}
                  pattern="[0-9]{7,10}"
                  title="Solo números, de 7 a 10 dígitos"
                  placeholder="3001234567"
                  required
                />
              </div>
            </label>
            <label className="form-field">
              Cédula (opcional)
              <input name="clienteCedula" maxLength={20} />
            </label>
            <label className="form-field">
              Email (opcional)
              <input name="clienteEmail" type="email" maxLength={200} />
            </label>
          </div>
        </>
      )}

      <h2>2. Equipo</h2>
      {cliente && cliente.equipos.length > 0 ? (
        <div className="form-field" style={{ marginBottom: 12 }}>
          ¿Es un equipo que ya trajo antes?
          <select name="equipoId" value={equipoId} onChange={(e) => setEquipoId(e.target.value)}>
            <option value="">— No, registrar equipo nuevo —</option>
            {cliente.equipos.map((e) => (
              <option key={e.id} value={e.id}>
                {e.marca} {e.modelo} {e.imei ? `(${e.imei})` : ''}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {equipoElegido ? (
        <p className="ingreso-equipo-elegido">
          Se usa el equipo registrado: <strong>{equipoElegido.marca} {equipoElegido.modelo}</strong>
          {equipoElegido.imei ? ` · IMEI/serial ${equipoElegido.imei}` : ''}
        </p>
      ) : null}

      {/* Datos del equipo nuevo: ocultos (y sin enviarse) cuando se eligió uno existente. */}
      <fieldset className="form-grid ingreso-equipo-nuevo" hidden={!!equipoId} disabled={!!equipoId}>
        <label className="form-field">
          Marca
          <input name="equipoMarca" maxLength={60} required placeholder="Ej. Samsung" />
        </label>
        <label className="form-field">
          Modelo
          <input name="equipoModelo" maxLength={60} required placeholder="Ej. A54" />
        </label>
        <label className="form-field">
          Color (opcional)
          <input name="equipoColor" maxLength={40} />
        </label>
        <label className="form-field">
          IMEI/Serial (opcional)
          <input name="equipoImei" maxLength={40} value={imei} onChange={(e) => setImei(e.target.value)} />
        </label>
      </fieldset>

      {garantias.length > 0 ? (
        <div className="aviso-garantia" role="status">
          {garantias.map((g) => (
            <div key={g.reparacionId} className="aviso-garantia-item">
              <p>
                Este equipo tiene garantía hasta <strong>{fechaLarga(g.fechaFinGarantia)}</strong> por la{' '}
                <a href={`/reparaciones/${g.reparacionId}`} target="_blank" rel="noreferrer">
                  orden #{g.numeroOrden}
                </a>{' '}
                ({g.trabajo}){!equipoId ? ` — ${g.equipo}` : ''}.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={garantiaElegida === g.reparacionId}
                  onChange={(e) => elegirGarantia(g, e.target.checked)}
                />
                Registrar este ingreso como garantía de la orden #{g.numeroOrden} (sin cobro)
              </label>
            </div>
          ))}
        </div>
      ) : null}
      {garantia ? <input type="hidden" name="esGarantiaDeId" value={garantia.reparacionId} /> : null}

      <h2 style={{ marginTop: 20 }}>3. Estado del equipo</h2>
      <div className="form-grid" style={{ marginBottom: 20 }}>
        <label className="form-field" style={{ gridColumn: '1 / -1' }}>
          {garantia ? 'Qué falla ahora (reclamo de garantía)' : 'Daño o falla reportada por el cliente'}
          <textarea name="danosReportados" rows={3} required minLength={3} maxLength={2000} />
        </label>
        <label className="form-field" style={{ gridColumn: '1 / -1' }}>
          Estado físico (rayones, golpes, pantalla rota, etc.)
          <textarea name="estadoFisico" rows={2} maxLength={2000} />
        </label>
      </div>

      {tecnicos.length > 0 ? (
        <>
          <h2>4. Técnico (opcional)</h2>
          <p className="ingreso-ayuda">
            Si dejas esto vacío, el equipo queda en la cola de espera y cualquier técnico puede tomarlo o el dueño
            asignarlo después.
          </p>
          <div className="form-grid" style={{ marginBottom: 20 }}>
            <label className="form-field">
              Asignar directamente a
              <select name="tecnicoAsignadoId" defaultValue="">
                <option value="">— Dejar en cola —</option>
                {tecnicos.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nombre}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </>
      ) : null}

      <h2>5. Fotos del equipo (mínimo {FOTOS_MINIMO})</h2>
      <p className="ingreso-ayuda">
        Frente, respaldo y los costados, mostrando los rayones o golpes que ya tiene. Puedes tomarlas con la cámara o
        elegirlas de la galería.
      </p>
      <div className="ingreso-fotos-botones">
        <label className="btn btn-secondary">
          Tomar foto
          <input
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => agregarFotos(e.target.files, e.currentTarget)}
          />
        </label>
        <label className="btn btn-secondary">
          Elegir de la galería
          <input
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => agregarFotos(e.target.files, e.currentTarget)}
          />
        </label>
        <span className={fotos.length >= FOTOS_MINIMO ? 'texto-ok' : 'ingreso-ayuda'}>
          {procesandoFotos ? 'Cargando fotos…' : `${fotos.length} de ${FOTOS_MINIMO} mínimo`}
        </span>
      </div>
      {fotos.length > 0 ? (
        <ul className="ingreso-fotos">
          {fotos.map((f, i) => (
            <li key={f.key}>
              {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:) */}
              <img src={f.url} alt={`Foto ${i + 1}`} />
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => quitarFoto(f.key)}>
                Quitar
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <h2 style={{ marginTop: 20 }}>6. Tiempo estimado y presupuesto</h2>
      {garantia ? (
        <p className="ingreso-ayuda">
          Es garantía de la orden #{garantia.numeroOrden}: queda con presupuesto $0 y sin abono.
        </p>
      ) : null}
      <div className="form-grid" style={{ marginBottom: 12 }}>
        <label className="form-field">
          Fecha estimada de entrega
          <input type="date" name="fechaEstimadaEntrega" min={hoy} />
        </label>
        <label className="form-field">
          Presupuesto estimado (COP, opcional)
          <input type="number" name="presupuestoEstimado" min={0} step={1000} disabled={!!garantia} />
        </label>
        <label className="form-field">
          Abono que deja el cliente (COP, opcional)
          <input type="number" name="anticipo" min={0} step={1000} disabled={!!garantia} />
        </label>
        <label className="form-field">
          ¿Cómo pagó el abono?
          <select name="anticipoMetodoPago" defaultValue="EFECTIVO" disabled={!!garantia}>
            {Object.entries(METODO_PAGO_LABELS).map(([valor, etiqueta]) => (
              <option key={valor} value={valor}>
                {etiqueta}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!garantia ? (
        <label className="ingreso-check" style={{ marginBottom: 20 }}>
          <input type="checkbox" name="presupuestoEstimadoAceptado" />
          El cliente acepta este presupuesto estimado (si el diagnóstico lo confirma, se repara directo sin volver a
          pedir aprobación)
        </label>
      ) : null}

      <h2 style={{ marginTop: 20 }}>7. PIN o patrón de desbloqueo (opcional)</h2>
      <p className="ingreso-ayuda">
        Solo para probar el software tras la reparación. Explica al cliente para qué se usa antes de pedir su
        autorización — sin el checkbox marcado, este dato no se guarda.
      </p>
      <div className="form-grid" style={{ marginBottom: 12 }}>
        <label className="form-field">
          Tipo
          <select name="pinTipo" defaultValue="">
            <option value="">— No aplica —</option>
            <option value="PIN">PIN numérico</option>
            <option value="PATRON">Patrón</option>
            <option value="CONTRASENA">Contraseña</option>
            <option value="OTRO">Otro</option>
          </select>
        </label>
        <label className="form-field">
          Valor
          <input name="pinValor" maxLength={200} autoComplete="off" placeholder="Ej: 1234, o descripción del patrón" />
        </label>
      </div>
      <label className="ingreso-check" style={{ marginBottom: 20 }}>
        <input type="checkbox" name="consentimientoPin" />
        El cliente autoriza explícitamente el uso de este PIN/patrón únicamente para probar el software tras la
        reparación
      </label>

      <div className="card" style={{ background: 'var(--bg)', marginBottom: 20 }}>
        <p style={{ margin: 0, fontSize: '0.8125rem' }}>
          Política de custodia: {custodia.diasGratis} días gratis desde el ingreso. Después, bodegaje de{' '}
          {custodia.tarifaDiaria.toLocaleString('es-CO')} COP por día. Se le informa al cliente en el comprobante.
        </p>
      </div>

      <label className="ingreso-check" style={{ alignItems: 'flex-start', marginBottom: 20 }}>
        <input type="checkbox" name="consentimientoDatos" required style={{ marginTop: 3 }} />
        <span>
          El cliente autoriza el tratamiento de sus datos personales conforme a la Ley 1581 de 2012 (Habeas Data) y a
          la{' '}
          <a href="/legal/politica-datos" target="_blank" rel="noreferrer">
            política de tratamiento de datos del taller
          </a>
          , que se le informó.
        </span>
      </label>

      <button type="submit" className="btn btn-primary" disabled={pending || procesandoFotos}>
        {pending ? 'Registrando…' : 'Registrar ingreso'}
      </button>
    </form>
  );
}
