// Calcula la grilla de sabores que aprovecha todo el espacio sin scroll:
// prueba distintas cantidades de columnas y se queda con la que permite la letra más grande
// en la que todos los nombres entran completos.
import { useLayoutEffect, useRef, useState } from 'react';

const MAX_FONT = 28;
const MIN_FONT = 12;
const LINE = 1.12; // alto de línea
const PAD_X = 12; // relleno horizontal total del botón
const PAD_Y = 8; // relleno vertical total del botón

let ctx;
function measure(text, size) {
  ctx ||= document.createElement('canvas').getContext('2d');
  ctx.font = `700 ${size}px "Open Sans", system-ui, sans-serif`;
  return ctx.measureText(text).width;
}

/** Cantidad de renglones que ocupa un nombre con ese ancho (Infinity si una palabra no entra). */
function linesFor(name, width, size) {
  const words = name.split(/\s+/);
  const space = measure(' ', size);
  let lines = 1;
  let cur = 0;
  for (const w of words) {
    const ww = measure(w, size);
    if (ww > width) return Infinity;
    if (cur === 0) cur = ww;
    else if (cur + space + ww <= width) cur += space + ww;
    else {
      lines += 1;
      cur = ww;
    }
  }
  return lines;
}

function bestFont(names, width, height) {
  for (let f = MAX_FONT; f >= MIN_FONT; f -= 0.5) {
    if (names.every((n) => linesFor(n, width, f) * f * LINE <= height)) return f;
  }
  return MIN_FONT;
}

/**
 * sections: [{ count }] en orden; names: todos los nombres.
 * headerH: alto de cada título de categoría (0 si no hay); gap: separación entre botones.
 */
export function computeLayout({ width, height, sections, names, headerH, sectionGap, gap, minCols = 4, maxCols = 10 }) {
  let best = null;
  for (let cols = minCols; cols <= maxCols; cols++) {
    const rowsPer = sections.map((s) => Math.max(1, Math.ceil(s.count / cols)));
    const rows = rowsPer.reduce((a, b) => a + b, 0);
    const fixed = sections.length * headerH + (sections.length - 1) * sectionGap + rowsPer.reduce((a, r) => a + (r - 1) * gap, 0);
    const rowH = Math.floor((height - fixed) / rows);
    const colW = (width - (cols - 1) * gap) / cols;
    if (rowH < 30 || colW < 60) continue;
    const font = bestFont(names, colW - PAD_X, rowH - PAD_Y);
    if (!best || font > best.font || (font === best.font && rowH > best.rowH)) best = { cols, rowH, font };
  }
  return best || { cols: 8, rowH: 46, font: 13 };
}

/** Mide el contenedor y recalcula cuando cambia de tamaño o terminan de cargar las fuentes. */
export function useFitGrid(opts) {
  const ref = useRef(null);
  const [layout, setLayout] = useState(null);
  const key = JSON.stringify([opts.sections, opts.names, opts.headerH, opts.sectionGap, opts.gap]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const run = () => {
      const { width, height } = el.getBoundingClientRect();
      if (width > 0 && height > 0) setLayout(computeLayout({ ...opts, width, height }));
    };
    run();
    document.fonts?.ready.then(run);
    const ro = new ResizeObserver(run);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return [ref, layout];
}
