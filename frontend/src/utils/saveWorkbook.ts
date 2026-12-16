export type ExcelCellValue = string | number | boolean | null | undefined;

export interface WorkbookSheet {
  name: string;
  headers: string[];
  rows: ExcelCellValue[][];
  colWidths?: { wch: number }[];
}

type SavePicker = (options: object) => Promise<{
  createWritable: () => Promise<{ write: (data: ArrayBuffer) => Promise<void>; close: () => Promise<void> }>;
}>;

export async function saveWorkbook(sheets: WorkbookSheet[], fileName: string): Promise<boolean> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const formattedSheets = sheets.map((s) => ({
    sheet: (s.name || 'Sheet1').slice(0, 31),
    data: [
      s.headers.map((h) => ({ value: h, fontWeight: 'bold' as const })),
      ...s.rows.map((row) => row.map((cell) => (cell === undefined ? null : cell))),
    ],
    columns: s.colWidths?.map((w) => ({ width: w.wch })),
  }));

  const writer = writeXlsxFile(formattedSheets);
  const picker =
    typeof window === 'undefined'
      ? undefined
      : (window as Window & { showSaveFilePicker?: SavePicker }).showSaveFilePicker?.bind(window);

  if (!picker) {
    await writer.toFile(fileName);
    return false;
  }

  try {
    const handle = await picker({
      suggestedName: fileName,
      types: [
        {
          description: 'Excel',
          accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] },
        },
      ],
    });
    const writable = await handle.createWritable();
    await writable.write(await writer.toArrayBuffer());
    await writable.close();
    return true;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return false;
    throw error;
  }
}
