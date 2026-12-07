// Read spreadsheets in a subprocess with time and memory limits.

process.once("message", async (workerData) => {
try {
  const data = Buffer.from(workerData.bytes);
    if (!(data[0] === 0x50 && data[1] === 0x4b) && !(data[0] === 0xd0 && data[1] === 0xcf)) throw new Error("Archivo Excel inválido.");
    const { default: XLSX } = await import("xlsx");
    const book = XLSX.read(data, { type: "buffer", cellFormula: true, cellHTML: false, cellDates: false, sheetRows: 1002 });
    if (book.SheetNames.length > 50) throw new Error("Excel admite hasta 50 hojas.");
    const sheets = [];
    for (const name of book.SheetNames) {
    const sheet = book.Sheets[name];
    const range = XLSX.utils.decode_range(sheet["!fullref"] || sheet["!ref"] || "A1");
    const table = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: "", blankrows: false, dateNF: "yyyy-mm-dd" });
    const recognized = table[0]?.[0] === "registro" || table[0]?.join(",") === "Fecha,Tipo,Categoría,Monto,Moneda,Cuenta,Tarjeta,Cuotas,Descripción";
    if (!recognized) { sheets.push({ name, table: [] }); continue; }
    if (range.e.r > 1000 || range.e.c > 13) throw new Error("Excel admite hasta 1000 filas y las 14 columnas de la plantilla.");
    for (const [address, cell] of Object.entries(sheet)) {
      if (address.startsWith("!")) continue;
      if (cell.f) throw new Error("Reemplazá las fórmulas por valores antes de importar.");
      // Monetary cells must be text: a spreadsheet number may have already lost precision.
      if ((table[0]?.[0] === "registro" ? /^[LM]\d+$/ : /^D\d+$/).test(address) && Number(address.slice(1)) > 1 && cell.t === "n") throw new Error("Las columnas importe y saldo_inicial deben estar en formato texto para conservar los decimales.");
    }
    sheets.push({ name, table });
    }
    process.send({ sheets });
} catch (error) { process.send({ error: error instanceof Error ? error.message : "No pudimos leer el archivo." }); }
});
