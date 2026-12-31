export default function AdminLoading() {
  return (
    <section className="page" aria-busy="true">
      <header className="page-header">
        <div>
          <h1>Loading</h1>
          <p>Preparing this workspace page.</p>
        </div>
      </header>
      <div className="panel admin-loading-skeleton" role="status">
        <p className="empty-state">This should only take a moment.</p>
      </div>
    </section>
  )
}
