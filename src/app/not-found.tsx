export default function NoEncontrado() {
  return (
    <main className="auth-screen">
      <div className="auth-card">
        <h1>Página no encontrada</h1>
        <p className="auth-subtitle">La dirección no existe o ya no está disponible.</p>
        <a className="btn btn-primary" href="/dashboard">
          Ir al inicio
        </a>
      </div>
    </main>
  );
}
