// A report as data (Finance → Cash reports): the server builds it once, and the screen, the print, the
// CSV and the Excel file all show the same thing. A certified report keeps its document as it was
// when it was signed, so a reprint, a CSV or an Excel file of it never changes.
//
//   { title, appendix, status, header: [[label, value]], tables: [{ title, columns: [{ label, money }],
//     rows: [{ cells, cancelled }], foot: [{ cells }] }], notes: [text], certs: [{ label, text, name, title }] }

// The rows of a spreadsheet (CSV or .xlsx): a cell is a string, a number, null, or
// { v, bold, money, title } (server/xlsx.js reads the flags; CSV keeps only v).
export function docRows(doc) {
  const out = [];
  if (doc.appendix) out.push([doc.appendix]);
  out.push([{ v: doc.title, title: true }]);
  if (doc.subtitle) out.push([doc.subtitle]);
  if (doc.status) out.push([doc.status]);
  out.push([]);
  for (const [label, value] of doc.header || []) out.push([{ v: label, bold: true }, typeof value === 'number' ? { v: value, money: true } : value ?? '']);
  for (const t of doc.tables || []) {
    out.push([]);
    if (t.title) out.push([{ v: t.title, bold: true }]);
    out.push(t.columns.map((c) => ({ v: c.label, bold: true })));
    const cell = (c, v, bold) => (c?.money && typeof v === 'number' ? { v, money: true, bold } : bold ? { v: v ?? '', bold } : v ?? '');
    for (const r of t.rows) out.push(r.cells.map((v, i) => cell(t.columns[i], v)));
    for (const r of t.foot || []) out.push(r.cells.map((v, i) => cell(t.columns[i], v, true)));
  }
  if (doc.notes?.length) {
    out.push([]);
    for (const n of doc.notes) out.push([n]);
  }
  if (doc.certs?.length) {
    out.push([]);
    for (const c of doc.certs) {
      if (c.text) out.push([c.text]);
      out.push([{ v: c.label, bold: true }, c.name || '', c.title || '']);
    }
  }
  return out;
}

// Plain values for CSV.
export const docCsvRows = (doc) => docRows(doc).map((r) => r.map((c) => (c && typeof c === 'object' ? c.v : c)));

// A file name for the report: letters, digits and dashes.
export const docFileName = (doc, ext) => `${String(doc.fileName || doc.title || 'report').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 90) || 'report'}.${ext}`;
