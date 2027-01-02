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
  {
    to: '/visualizacion/vitrina',
    title: 'Efecto vitrina',
    text: 'Cuánto más se vende un gusto cuando está en la vitrina, y qué parte de las ventas viene de lo que está expuesto.',
    icon: (
      <svg viewBox="0 0 48 48" aria-hidden="true"><rect x="5" y="9" width="38" height="30" rx="4" fill="none" stroke="currentColor" strokeWidth="3.5" /><rect x="10" y="15" width="8" height="8" rx="2" /><rect x="20" y="15" width="8" height="8" rx="2" /><rect x="30" y="15" width="8" height="8" rx="2" /><rect x="10" y="26" width="8" height="8" rx="2" /><rect x="20" y="26" width="8" height="8" rx="2" /><rect x="30" y="26" width="8" height="8" rx="2" /></svg>
    ),
  },
  {
    to: '/visualizacion/horarios',
    title: 'Horarios y días',
    text: 'A qué hora y qué días hay más movimiento, y cuánto se vende en promedio cada día de la semana.',
    icon: (
      <svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="17" fill="none" stroke="currentColor" strokeWidth="3.5" /><path d="M24 13v12l8 5" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" /></svg>
    ),
  },
  {
    to: '/visualizacion/tamanos',
    title: 'Tamaños',
    text: 'Cuántos cucuruchos, cuartos, medios y kilos se venden, y cómo cambia cada tamaño con el tiempo.',
    icon: (
      <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 18h12l-2 20h-8z" /><path d="M24 14h16l-2.5 24h-11z" /></svg>
    ),
  },
  {
    to: '/visualizacion/mermas',
    title: 'Servido extra y mermas',
    text: 'El helado que sale sin cobrarse: servido extra, degustaciones, mermas y faltantes, por gusto.',
    icon: (
      <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 6c6 9 12 15 12 23a12 12 0 0 1-24 0c0-8 6-14 12-23z" /></svg>
    ),
  },
  {
    to: '/visualizacion/baldes',
    title: 'Cuándo se termina cada balde',
    text: 'Días de stock que le quedan a cada gusto y complemento al ritmo de venta actual.',
    icon: (
      <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M10 14h28l-3 26H13z" /><rect x="8" y="9" width="32" height="5" rx="2" /></svg>
    ),
  },
  {
    to: '/visualizacion/comparacion',
    title: 'Comparación con el período anterior',
    text: 'Esta semana contra la pasada, este mes contra el anterior: qué gustos crecieron y cuáles cayeron.',
    icon: (
      <svg viewBox="0 0 48 48" aria-hidden="true"><rect x="8" y="20" width="9" height="20" rx="2" opacity=".45" /><rect x="20" y="12" width="9" height="28" rx="2" /><path d="M32 18l6-7 4 4" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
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
