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

  addDisplaySheet(wb, report);
  if (report.detail) addDetailSheet(wb, report);

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function reportFilename(report) {
  const stamp = fmtDateTime(new Date()).replace(/[/: ]/g, (ch) => (ch === ' ' ? '_' : ch === ':' ? '' : '-'));
  const mode = { '7d': 'ultimos-7-dias', '30d': 'ultimos-30-dias', since_load: 'desde-ultima-carga', range: 'rango' }[report.period.mode];
  return `adaggio-reporte-${mode}-${stamp}.xlsx`;
}

function styleHeader(row, leftCols = 1) {
  row.eachCell((cell, i) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BORDO } };
    cell.alignment = { wrapText: true, vertical: 'middle', horizontal: i <= leftCols ? 'left' : 'center' };
  });
  row.height = 36;
}

/** Hoja "Vitrina": por sabor, cuánto se vendió estando en la vitrina y fuera de ella. */
function addDisplaySheet(wb, report) {
  const ws = wb.addWorksheet('Vitrina', { views: [{ state: 'frozen', ySplit: 3 }] });
  ws.getCell('A1').value = `Ventas en vitrina y fuera de vitrina — ${report.period.label}`;
  ws.getCell('A1').font = { bold: true, size: 13, color: { argb: BORDO } };
  const cols = [
    ['Sabor', 28], ['Pedidos en vitrina', 14], ['Pedidos fuera de vitrina', 14], ['% de pedidos en vitrina', 14],
    ['Kg vendidos en vitrina', 14], ['Kg vendidos fuera de vitrina', 14],
  ];
  const header = ws.getRow(3);
  cols.forEach(([h, w], i) => {
    header.getCell(i + 1).value = h;
    ws.getColumn(i + 1).width = w;
  });
  styleHeader(header);
  let r = 4;
  const write = (d, total) => {
    const row = ws.getRow(r++);
    const n = d.display_in_orders + d.display_out_orders;
    row.values = [
      d.flavor, d.display_in_orders, d.display_out_orders, n ? d.display_in_orders / n : null,
      d.display_in_sold_grams / 1000, d.display_out_sold_grams / 1000,
    ];
    row.getCell(4).numFmt = '0%';
    row.getCell(5).numFmt = '0.000';
    row.getCell(6).numFmt = '0.000';
    if (total) row.eachCell((c) => { c.font = { bold: true }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: CREMA } }; });
  };
  for (const d of report.rows) write(d);
  write({ ...report.totals, flavor: 'Total' }, true);
}

/** Hoja "Detalle de ventas": una fila por sabor vendido, con la vitrina de ese momento. */
function addDetailSheet(wb, report) {
  const ws = wb.addWorksheet('Detalle de ventas', { views: [{ state: 'frozen', ySplit: 1 }] });
  const headers = ['Fecha y hora', 'Pedido', 'Tamaño', 'Sabores del pedido', 'Sabor', 'Kg', 'En vitrina',
    ...Array.from({ length: 12 }, (_, i) => `Vitrina ${i + 1}`)];
  const widths = [17, 10, 13, 10, 26, 9, 10, ...Array(12).fill(18)];
  const header = ws.getRow(1);
  headers.forEach((h, i) => {
    header.getCell(i + 1).value = h;
    ws.getColumn(i + 1).width = widths[i];
  });
  styleHeader(header, 5);
  let r = 2;
  for (const d of report.detail) {
    const vit = d.display_flavors || [];
    const row = ws.getRow(r++);
    row.values = [
      d.occurred_label, String(d.order_id).slice(0, 8), d.size, d.flavor_count, d.flavor, d.grams / 1000,
      d.in_display ? 'Sí' : 'No', ...Array.from({ length: 12 }, (_, i) => vit[i] ?? ''),
    ];
    row.getCell(6).numFmt = '0.000';
  }
}
