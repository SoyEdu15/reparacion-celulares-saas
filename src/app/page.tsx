export default function RootPage() {
  return (
    <main className="auth-screen">
      <div className="auth-card">
        <h1>{process.env.PLATFORM_NAME ?? 'Tu App de Reparaciones'}</h1>
        <p className="auth-subtitle">
          Para entrar, abre el enlace de tu taller o escribe su nombre aquí.
        </p>
        <form method="get" action="/" className="auth-form">
          <label className="form-field">
            Nombre del taller
            <input
              name="taller"
              required
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="Ej. etech"
            />
          </label>
          <button type="submit" className="btn btn-primary">
            Entrar
          </button>
        </form>
        <p className="auth-legal">
          <a href="/legal/terminos">Términos</a> · <a href="/legal/privacidad">Privacidad</a>
        </p>
      </div>
    </main>
  );
}
