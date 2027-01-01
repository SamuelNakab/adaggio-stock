import { Link } from 'react-router-dom';

const CARDS = [
  {
    to: '/visualizacion/gustos',
    title: 'Kilos vendidos por gusto',
    text: 'Qué gustos se venden más en cada categoría, y comparación entre los gustos que elijas.',
    icon: (
      <svg viewBox="0 0 48 48" aria-hidden="true"><rect x="6" y="8" width="30" height="6" rx="2" /><rect x="6" y="21" width="22" height="6" rx="2" /><rect x="6" y="34" width="12" height="6" rx="2" /></svg>
    ),
  },
  {
    to: '/visualizacion/tiempo',
    title: 'Ventas en el tiempo',
    text: 'Kilos vendidos por día, semana, mes o año, por categoría o de un gusto en particular.',
    icon: (
      <svg viewBox="0 0 48 48" aria-hidden="true"><rect x="6" y="26" width="6" height="14" rx="2" /><rect x="16" y="18" width="6" height="22" rx="2" /><rect x="26" y="22" width="6" height="18" rx="2" /><rect x="36" y="10" width="6" height="30" rx="2" /></svg>
    ),
  },
];

export default function Visualizacion() {
  return (
    <>
      <div>
        <h1>Visualización</h1>
        <p className="sub">Gráficos armados con las ventas registradas en la tablet. Cada gráfico se puede ver como tabla o descargar para Excel.</p>
      </div>
      <div className="viz-cards">
        {CARDS.map((c) => (
          <Link key={c.to} to={c.to} className="viz-card">
            <span className="viz-card-icon">{c.icon}</span>
            <span className="viz-card-title">{c.title}</span>
            <span className="viz-card-text">{c.text}</span>
            <span className="viz-card-go">Ver gráficos →</span>
          </Link>
        ))}
      </div>
    </>
  );
}
