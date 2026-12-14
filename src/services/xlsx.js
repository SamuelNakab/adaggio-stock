import ExcelJS from 'exceljs';
import { REPEAT_COLUMNS } from './report.js';
import { fmtDateTime } from '../time.js';

const BORDO = 'FF73122C';
const CREMA = 'FFF3EBDD';

/** Genera el Excel del reporte y devuelve un Buffer. */
export async function reportToXlsx(report) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Adaggio — Control de stock';
  wb.created = new Date();
  const ws = wb.addWorksheet('Reporte', { views: [{ state: 'frozen', xSplit: 1, ySplit: 5 }] });

  const columns = [
    { header: 'Sabor', key: 'flavor', width: 28 },
    { header: 'Desde', key: 'since_label', width: 18 },
    { header: 'Stock inicial (kg)', key: 'stock_start', width: 14, kg: true },
    ...REPEAT_COLUMNS.map(([key, , , header]) => ({ header, key, width: 16 })),
    { header: 'Degustaciones', key: 'tastings', width: 14 },
    { header: 'Peso vendido (kg)', key: 'sold', width: 14, kg: true },
    { header: 'Peso perdido (kg)', key: 'lost', width: 14, kg: true },
    { header: 'Cantidad de pedidos totales', key: 'orders', width: 16 },
    { header: 'Stock actual (kg)', key: 'stock_end', width: 14, kg: true },
  ];

  ws.getCell('A1').value = 'Adaggio — Reporte de sabores';
  ws.getCell('A1').font = { bold: true, size: 14, color: { argb: BORDO } };
  const p = report.period;
  ws.getCell('A2').value = `Período: ${p.label}${p.start_label ? ` (${p.start_label} a ${p.end_label})` : ` (hasta ${p.end_label})`}`;
  ws.getCell('A3').value = `Generado: ${fmtDateTime(new Date())} · Peso perdido = degustaciones + servido extra + mermas + ajustes`;
  ws.getCell('A2').font = { color: { argb: 'FF555555' } };
  ws.getCell('A3').font = { color: { argb: 'FF555555' } };

  const headerRow = ws.getRow(5);
  columns.forEach((c, i) => {
    ws.getColumn(i + 1).width = c.width;
    const cell = headerRow.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BORDO } };
    cell.alignment = { wrapText: true, vertical: 'middle', horizontal: i < 2 ? 'left' : 'center' };
  });
  headerRow.height = 48;

  const toRow = (r) => ({
    flavor: r.flavor,
    since_label: r.since_label ?? '',
    stock_start: r.stock_start_grams / 1000,
    ...Object.fromEntries(REPEAT_COLUMNS.map(([k]) => [k, r[k]])),
    tastings: r.tastings,
    sold: r.sold_grams / 1000,
    lost: r.lost_grams / 1000,
    orders: r.orders,
    stock_end: r.stock_end_grams / 1000,
  });

  let rowIdx = 6;
  const writeRow = (data, opts = {}) => {
    const row = ws.getRow(rowIdx++);
    columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      cell.value = data[c.key] ?? null;
      if (c.kg) cell.numFmt = '0.000';
      if (opts.total) {
        cell.font = { bold: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: CREMA } };
      }
    });
  };
  for (const r of report.rows) writeRow(toRow(r));
  writeRow({ ...toRow({ ...report.totals, since_label: '' }), flavor: 'Total' }, { total: true });

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function reportFilename(report) {
  const stamp = fmtDateTime(new Date()).replace(/[/: ]/g, (ch) => (ch === ' ' ? '_' : ch === ':' ? '' : '-'));
  const mode = { '7d': 'ultimos-7-dias', '30d': 'ultimos-30-dias', since_load: 'desde-ultima-carga', range: 'rango' }[report.period.mode];
  return `adaggio-reporte-${mode}-${stamp}.xlsx`;
}
