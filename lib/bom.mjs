// BOM parsing for lceda-netgate.
// Actual getBomFile(name, 'csv') output (client 4.1.128): text whose columns are TAB separated;
// header: No. / Quantity / Comment / Designator / Footprint / Value / Manufacturer Part / Manufacturer / Supplier Part / Supplier
// Designator can contain merged refdes, e.g. "C1,C2". BOM is supplemental metadata only (non-blocking).

function cleanCell(s) {
  let v = String(s === undefined || s === null ? '' : s).trim();
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1).replace(/""/g, '"').trim();
  return v;
}

export function splitDesignators(cell) {
  return String(cell || '')
    .split(/[,，;；\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseBomCsv(text) {
  const empty = {
    ok: false, error: null, delimiter: null, header: [], lineItems: 0, designatorCount: 0,
    designators: [], byDesignator: new Map(), sampleRows: []
  };
  if (typeof text !== 'string' || text.trim() === '') {
    empty.error = 'BOM 为空（API 未返回文本）';
    return empty;
  }
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length < 1) {
    empty.error = 'BOM 无有效行';
    return empty;
  }
  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const splitRow = (line) => line.split(delimiter).map(cleanCell);
  const header = splitRow(lines[0]);
  const idx = {};
  header.forEach((h, i) => { idx[h] = i; });
  const col = (name) => (idx[name] !== undefined ? idx[name] : -1);
  const iComment = col('Comment');
  const iDesignator = col('Designator');
  const iFootprint = col('Footprint');
  if (iDesignator < 0 || iFootprint < 0) {
    empty.error = `BOM 表头缺少必要列（Designator=${iDesignator >= 0}，Footprint=${iFootprint >= 0}）；实际表头：${header.join(' | ')}`;
    empty.header = header;
    empty.delimiter = delimiter === '\t' ? 'TAB' : 'COMMA';
    return empty;
  }
  const iValue = col('Value');
  const iNo = col('No.');
  const iQty = col('Quantity');
  const iMfrPart = col('Manufacturer Part');
  const iSupplierPart = col('Supplier Part');

  const byDesignator = new Map();
  const rows = [];
  const dups = [];
  for (const line of lines.slice(1)) {
    const cells = splitRow(line);
    const designators = splitDesignators(cells[iDesignator]);
    const row = {
      no: iNo >= 0 ? cells[iNo] : null,
      quantity: iQty >= 0 ? cells[iQty] : null,
      comment: iComment >= 0 ? (cells[iComment] || null) : null,
      designators,
      footprint: cells[iFootprint] || null,
      value: iValue >= 0 ? (cells[iValue] || null) : null,
      manufacturerPart: iMfrPart >= 0 ? (cells[iMfrPart] || null) : null,
      supplierPart: iSupplierPart >= 0 ? (cells[iSupplierPart] || null) : null
    };
    rows.push(row);
    for (const d of designators) {
      if (byDesignator.has(d)) dups.push(d);
      byDesignator.set(d, { designator: d, footprint: row.footprint, comment: row.comment, value: row.value, rowNo: row.no });
    }
  }

  return {
    ok: true,
    error: null,
    delimiter: delimiter === '\t' ? 'TAB' : 'COMMA',
    header,
    lineItems: rows.length,
    designatorCount: byDesignator.size,
    designators: [...byDesignator.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
    duplicateDesignators: dups,
    byDesignator,
    sampleRows: rows.slice(0, 3).map((r) => ({ no: r.no, quantity: r.quantity, comment: r.comment, designators: r.designators, footprint: r.footprint, value: r.value }))
  };
}

/** Optional, non-blocking footprint/comment consistency hint between the two BOMs. */
export function compareBoms(schBom, pcbBom) {
  const res = { comparable: false, mismatches: [], onlyInSchematic: [], onlyInPcb: [] };
  if (!schBom || !pcbBom || !schBom.ok || !pcbBom.ok) {
    res.comparable = false;
    res.note = '至少一侧 BOM 不可用，跳过 BOM 一致性提示';
    return res;
  }
  res.comparable = true;
  const all = new Set([...schBom.byDesignator.keys(), ...pcbBom.byDesignator.keys()]);
  for (const d of [...all].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) {
    const a = schBom.byDesignator.get(d);
    const b = pcbBom.byDesignator.get(d);
    if (a && !b) { res.onlyInSchematic.push(d); continue; }
    if (!a && b) { res.onlyInPcb.push(d); continue; }
    for (const field of ['footprint', 'comment']) {
      if ((a[field] || '') !== (b[field] || '')) {
        res.mismatches.push({ designator: d, field, schematic: a[field], pcb: b[field] });
      }
    }
  }
  return res;
}
