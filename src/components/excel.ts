/** Excel and file download helpers, shared by the admin export and the public board. ExcelJS is loaded on demand. */

export function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** Invisible direction marks help on the screen, but not in sheet and file names. */
const plain = (s: string) => s.replace(/[\u2066-\u2069]/g, '');

export async function newWorkbook() {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'athletics-app';
  return {
    sheet(name: string, columns: { header: string; key: string; width: number }[]) {
      // Excel sheet names: max 31 chars, no []:*?/\ and no leading/trailing apostrophe ("60 מ'")
      const safe = plain(name).replace(/[[\]:*?/\\]/g, ' ').replace(/'/g, '׳').slice(0, 31);
      const ws = wb.addWorksheet(safe, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
      ws.columns = columns;
      ws.getRow(1).font = { bold: true };
      return ws;
    },
    async download(filename: string) {
      const buf = await wb.xlsx.writeBuffer();
      downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), plain(filename));
    },
  };
}
