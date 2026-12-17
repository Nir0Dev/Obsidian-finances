// Read spreadsheets in a subprocess with time and memory limits.

function normalizeHeader(row) {
  return (row ?? []).map((cell) => String(cell ?? "").trim());
}

function classifySheet(header) {
  if (header[0] === "registro") return "obsidian";
  if (header.join(",") === "Fecha,Tipo,Categoría,Monto,Moneda,Cuenta,Tarjeta,Cuotas,Descripción") {
    return "sandia_movements";
  }
  if (
    header[0] === "Nombre" &&
    header[1] === "Tipo" &&
    header[2] === "Moneda" &&
    (header[3] === "Saldo inicial" || header[3] === "Saldo Inicial")
  ) {
    return "sandia_accounts";
  }
  if (
    header[0] === "Nombre" &&
    header[1] === "Tipo" &&
    header.includes("Color") &&
    (header.includes("Ícono") || header.includes("Icono"))
  ) {
    return "sandia_categories";
  }
  return null;
}

function formatSafeNumericMoney(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (Math.abs(value) >= 1e13) return null;
  const scaled = value * 100;
  const rounded = Math.round(scaled);
  if (!Number.isSafeInteger(rounded) || Math.abs(scaled - rounded) >= 1e-6) return null;
  return (rounded / 100).toFixed(2);
}

process.once("message", async (workerData) => {
  try {
    const data = Buffer.from(workerData.bytes);
    if (!(data[0] === 0x50 && data[1] === 0x4b) && !(data[0] === 0xd0 && data[1] === 0xcf)) {
      throw new Error("Archivo Excel inválido.");
    }
    const { default: XLSX } = await import("xlsx");
    const book = XLSX.read(data, {
      type: "buffer",
      cellFormula: true,
      cellHTML: false,
      cellDates: false,
      sheetRows: 1002,
    });
    if (book.SheetNames.length > 50) throw new Error("Excel admite hasta 50 hojas.");
    const sheets = [];
    for (const name of book.SheetNames) {
      const sheet = book.Sheets[name];
      const range = XLSX.utils.decode_range(sheet["!fullref"] || sheet["!ref"] || "A1");
      const rawTable = XLSX.utils.sheet_to_json(sheet, {
        header: 1,
        raw: false,
        defval: "",
        blankrows: false,
        dateNF: "yyyy-mm-dd",
      });
      const kind = classifySheet(normalizeHeader(rawTable[0]));
      if (!kind) {
        sheets.push({ name, kind: null, table: [] });
        continue;
      }
      if (range.e.r > 1000 || range.e.c > 13) {
        throw new Error("Excel admite hasta 1000 filas y las 14 columnas de la plantilla.");
      }

      const moneyColumns =
        kind === "obsidian"
          ? /^[LM]\d+$/
          : kind === "sandia_movements" || kind === "sandia_accounts"
            ? /^D\d+$/
            : null;

      const numericMoneyValues = new Map();
      for (const [address, cell] of Object.entries(sheet)) {
        if (address.startsWith("!")) continue;
        if (cell.f) throw new Error("Reemplazá las fórmulas por valores antes de importar.");
        if (moneyColumns && moneyColumns.test(address) && Number(address.slice(1)) > 1 && cell.t === "n") {
          if (kind === "obsidian") {
            throw new Error("Las columnas importe y saldo_inicial deben estar en formato texto para conservar los decimales.");
          }
          const exact = formatSafeNumericMoney(cell.v);
          if (exact === null) {
            throw new Error("Las columnas importe y saldo_inicial deben estar en formato texto para conservar los decimales.");
          }
          numericMoneyValues.set(address, exact);
        }
      }

      // Normalize exact numeric monetary cells on Sandía sheets so locale formatting never corrupts decimals.
      let table = rawTable;
      if (numericMoneyValues.size > 0) {
        const refRange = XLSX.utils.decode_range(sheet["!ref"] || "A1");
        const rebuilt = [];
        for (let r = refRange.s.r; r <= refRange.e.r; r++) {
          const row = [];
          let nonEmpty = false;
          for (let c = refRange.s.c; c <= refRange.e.c; c++) {
            const addr = XLSX.utils.encode_cell({ r, c });
            const cell = sheet[addr];
            let text = "";
            if (numericMoneyValues.has(addr)) {
              text = numericMoneyValues.get(addr);
            } else if (cell) {
              text = XLSX.utils.format_cell(cell, undefined, { dateNF: "yyyy-mm-dd" });
            }
            if (String(text).trim() !== "") nonEmpty = true;
            row.push(String(text));
          }
          if (nonEmpty) rebuilt.push(row);
        }
        table = rebuilt;
      }

      sheets.push({ name, kind, table });
    }
    process.send({ sheets });
  } catch (error) {
    process.send({ error: error instanceof Error ? error.message : "No pudimos leer el archivo." });
  }
});
