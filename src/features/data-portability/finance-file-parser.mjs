// Read spreadsheets and digital bank statement PDFs in a subprocess with time and memory limits.
import { inflateSync } from "node:zlib";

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

// --- Digital PDF text extraction (isolated subprocess, zero external deps) ---

function decodePdfLiteralString(raw) {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "\\" && i + 1 < raw.length) {
      const next = raw[++i];
      if (next === "n") out += "\n";
      else if (next === "r") out += "\r";
      else if (next === "t") out += "\t";
      else if (next === "b") out += "\b";
      else if (next === "f") out += "\f";
      else if (next === "(" || next === ")" || next === "\\") out += next;
      else if (/[0-7]/.test(next)) {
        let oct = next;
        if (i + 1 < raw.length && /[0-7]/.test(raw[i + 1])) oct += raw[++i];
        if (i + 1 < raw.length && /[0-7]/.test(raw[i + 1])) oct += raw[++i];
        out += String.fromCharCode(parseInt(oct, 8));
      } else {
        out += next;
      }
    } else {
      out += ch;
    }
  }
  return out;
}

function decodeHexString(hex, cmap) {
  const clean = hex.replace(/\s+/g, "");
  if (cmap.size > 0) {
    let out = "";
    for (let i = 0; i < clean.length; ) {
      const k4 = clean.slice(i, i + 4).toUpperCase();
      if (k4.length === 4 && cmap.has(k4)) {
        out += cmap.get(k4);
        i += 4;
        continue;
      }
      const k2 = clean.slice(i, i + 2).toUpperCase();
      if (k2.length === 2 && cmap.has(k2)) {
        out += cmap.get(k2);
        i += 2;
        continue;
      }
      if (k2.length === 2) {
        const code = parseInt(k2, 16);
        if (code >= 32) out += String.fromCharCode(code);
      }
      i += 2;
    }
    return out;
  }
  let out = "";
  for (let i = 0; i + 1 < clean.length; i += 2) {
    out += String.fromCharCode(parseInt(clean.slice(i, i + 2), 16));
  }
  return out;
}

function parseToUnicodeCMap(text, cmap) {
  for (const m of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of m[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const key = pair[1].toUpperCase();
      const valHex = pair[2];
      let str = "";
      for (let i = 0; i + 3 < valHex.length; i += 4) {
        str += String.fromCharCode(parseInt(valHex.slice(i, i + 4), 16));
      }
      if (!str && valHex.length === 2) str = String.fromCharCode(parseInt(valHex, 16));
      if (str) cmap.set(key, str);
    }
  }
  for (const m of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const line of m[1].split(/\r?\n/)) {
      const range = line.match(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/);
      if (!range) continue;
      const start = parseInt(range[1], 16);
      const end = parseInt(range[2], 16);
      let dst = parseInt(range[3], 16);
      const width = range[1].length;
      if (end - start > 512) continue;
      for (let code = start; code <= end; code++, dst++) {
        cmap.set(code.toString(16).toUpperCase().padStart(width, "0"), String.fromCharCode(dst));
      }
    }
  }
}

function extractLinesFromContentStream(streamText, cmap) {
  const fragments = [];
  let x = 0;
  let y = 0;
  let order = 0;

  for (const blockMatch of streamText.matchAll(/BT([\s\S]*?)ET/g)) {
    const body = blockMatch[1];
    x = 0;
    y = 0;
    const tokenRe =
      /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+Tm|(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+T[dD]|T\*|\[((?:[^\]\\]|\\.)*)\]\s*TJ|\(((?:[^()\\]|\\.)*)\)\s*(?:Tj|'|")|<([0-9A-Fa-f\s]+)>\s*(?:Tj|'|")/g;
    for (const tok of body.matchAll(tokenRe)) {
      if (tok[5] !== undefined) {
        x = Number(tok[5]);
        y = Number(tok[6]);
      } else if (tok[7] !== undefined) {
        x += Number(tok[7]);
        y += Number(tok[8]);
      } else if (tok[0] === "T*") {
        y -= 12;
      } else if (tok[9] !== undefined) {
        let piece = "";
        for (const item of tok[9].matchAll(/\(((?:[^()\\]|\\.)*)\)|<([0-9A-Fa-f\s]+)>|(-?\d+(?:\.\d+)?)/g)) {
          if (item[1] !== undefined) piece += decodePdfLiteralString(item[1]);
          else if (item[2] !== undefined) piece += decodeHexString(item[2], cmap);
          else if (item[3] !== undefined && Number(item[3]) < -120) piece += " ";
        }
        if (piece.trim()) fragments.push({ x, y, order: order++, text: piece });
      } else if (tok[10] !== undefined) {
        const piece = decodePdfLiteralString(tok[10]);
        if (piece.trim()) fragments.push({ x, y, order: order++, text: piece });
      } else if (tok[11] !== undefined) {
        const piece = decodeHexString(tok[11], cmap);
        if (piece.trim()) fragments.push({ x, y, order: order++, text: piece });
      }
    }
  }

  // Group fragments by visual line (within 2.5pt vertical tolerance), top-to-bottom, left-to-right.
  const hasCoords = fragments.some(f => f.x !== 0 || f.y !== 0);
  if (!hasCoords) {
    return fragments.map(f => f.text.trim()).filter(Boolean);
  }
  fragments.sort((a, b) => (Math.abs(b.y - a.y) > 2.5 ? b.y - a.y : a.x - b.x || a.order - b.order));
  const lines = [];
  for (const frag of fragments) {
    const last = lines.at(-1);
    if (last && Math.abs(last.y - frag.y) <= 2.5) {
      last.parts.push(frag.text);
    } else {
      lines.push({ y: frag.y, parts: [frag.text] });
    }
  }
  return lines.map(line => line.parts.join(" ").replace(/\s+/g, " ").trim()).filter(Boolean);
}

function extractPdfLines(buffer) {
  const latin = buffer.toString("latin1");
  const streams = [];
  const cmap = new Map();

  let pos = 0;
  while (pos < latin.length) {
    const streamIdx = latin.indexOf("stream", pos);
    if (streamIdx === -1) break;
    const headerStart = Math.max(0, streamIdx - 512);
    const dict = latin.slice(headerStart, streamIdx);
    let dataStart = streamIdx + 6;
    if (latin[dataStart] === "\r" && latin[dataStart + 1] === "\n") dataStart += 2;
    else if (latin[dataStart] === "\n") dataStart += 1;
    const endIdx = latin.indexOf("endstream", dataStart);
    if (endIdx === -1) break;

    let rawSlice = buffer.subarray(dataStart, endIdx);
    while (rawSlice.length > 0 && (rawSlice[rawSlice.length - 1] === 0x0a || rawSlice[rawSlice.length - 1] === 0x0d)) {
      rawSlice = rawSlice.subarray(0, rawSlice.length - 1);
    }

    let decoded = null;
    if (/\/FlateDecode\b/.test(dict)) {
      try {
        decoded = inflateSync(rawSlice, { maxOutputLength: 10 * 1024 * 1024 }).toString("latin1");
      } catch {
        decoded = null;
      }
    } else if (!/\/Filter\b/.test(dict)) {
      decoded = rawSlice.toString("latin1");
    }

    if (decoded) {
      if (decoded.includes("begincmap") || decoded.includes("beginbfchar") || decoded.includes("beginbfrange")) {
        parseToUnicodeCMap(decoded, cmap);
      } else if (decoded.includes("BT") && decoded.includes("ET")) {
        streams.push(decoded);
      }
    }

    pos = endIdx + 9;
  }

  const allLines = [];
  for (const stream of streams) {
    allLines.push(...extractLinesFromContentStream(stream, cmap));
  }
  return allLines;
}

function parseArgentineMoney(text) {
  const trimmed = String(text ?? "").trim();
  const match = trimmed.match(/^(-?)\s*(?:\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})$/);
  if (!match) return null;
  const negative = match[1] === "-";
  const normalized = match[2].replaceAll(".", "").replace(",", ".");
  return { negative, value: normalized };
}

function detectBankStatementMeta(lines) {
  const fullText = lines.join("\n").normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
  let accountName = "Banco";
  if (/\bBBVA\b|BANCO FRANCES/.test(fullText)) accountName = "BBVA";
  else if (/BANCO DE LA NACION|\bBNA\b/.test(fullText)) accountName = "BNA";
  else if (/\bGALICIA\b/.test(fullText)) accountName = "Banco Galicia";
  else if (/\bSANTANDER\b/.test(fullText)) accountName = "Santander";
  else if (/\bMACRO\b/.test(fullText)) accountName = "Banco Macro";
  else if (/MERCADO PAGO/.test(fullText)) accountName = "Mercado Pago";
  else if (/NARANJA X/.test(fullText)) accountName = "Naranja X";

  const currency = /\bDOLARES\b|\bUSD\b|U\$S/.test(fullText) && !/\bPESOS\b|\bARS\b/.test(fullText)
    ? "USD"
    : "ARS";

  // Detect statement closing date (e.g. "al: 19/11/2026" or "AL 19/11/2026")
  let closingYear = new Date().getUTCFullYear();
  let closingMonth = 12;
  const closingMatch =
    fullText.match(/\bAL\s*:?\s*(\d{2})\/(\d{2})\/(20\d{2})\b/) ??
    fullText.match(/\b(\d{2})\/(\d{2})\/(20\d{2})\b/);
  if (closingMatch) {
    closingMonth = Number(closingMatch[2]);
    closingYear = Number(closingMatch[3]);
  }

  return { accountName, currency, closingYear, closingMonth };
}

function parseBankStatementPdf(buffer) {
  const lines = extractPdfLines(buffer);
  if (lines.length === 0) {
    throw new Error("No pudimos leer texto del PDF. Asegurate de que sea un extracto bancario digital (no escaneado).");
  }

  const { accountName, currency, closingYear, closingMonth } = detectBankStatementMeta(lines);
  let openingBalance = "0.00";
  const movements = [];

  for (const line of lines) {
    const upper = line.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();

    // Stop before repeated summary sections on page 2 (e.g. Transferencias RECIBIDAS / ENVIADAS)
    if (
      /\bTRANSFERENCIAS\s+RECIBIDAS\b/.test(upper) ||
      /\bTRANSFERENCIAS\s+ENVIADAS\b/.test(upper) ||
      /\bDETALLE DE TRANSFERENCIAS\b/.test(upper)
    ) {
      break;
    }

    // Extract SALDO ANTERIOR as opening balance
    if (/\bSALDO ANTERIOR\b/.test(upper)) {
      const amounts = line.match(/-?\s*(?:\$\s*)?(?:\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})/g);
      const last = amounts?.at(-1);
      const parsed = last ? parseArgentineMoney(last) : null;
      if (parsed) {
        openingBalance = parsed.negative && parsed.value !== "0.00" ? `-${parsed.value}` : parsed.value;
      }
      continue;
    }

    // Ignore subtotal / closing balance lines
    if (
      /\bSALDO AL\b/.test(upper) ||
      /\bTOTAL MOVIMIENTOS\b/.test(upper) ||
      /\bSUBTOTAL\b/.test(upper) ||
      /\bTRANSPORTE\b/.test(upper)
    ) {
      continue;
    }

    // Match movement row: DD/MM(/YYYY) <description> <amount> [optional running balance]
    const rowMatch = line.match(/^(\d{2})\/(\d{2})(?:\/(20\d{2}))?\s+(.+)$/);
    if (!rowMatch) continue;

    const day = rowMatch[1];
    const month = rowMatch[2];
    const explicitYear = rowMatch[3] ? Number(rowMatch[3]) : null;
    const rest = rowMatch[4].trim();

    const moneyMatches = [...rest.matchAll(/(?:^|\s)(-?(?:\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2}))(?=\s|$)/g)];
    if (moneyMatches.length === 0) continue;

    // In BBVA and similar statements, if 2 amounts appear on the row, the first is the movement amount and the last is running balance.
    const movementMatch = moneyMatches.length >= 2 ? moneyMatches[moneyMatches.length - 2] : moneyMatches[0];
    const parsedMoney = parseArgentineMoney(movementMatch[1]);
    if (!parsedMoney || parsedMoney.value === "0.00") continue;

    const firstMoneyIdx = rest.indexOf(moneyMatches[0][0]);
    const description = rest.slice(0, firstMoneyIdx).replace(/\s+/g, " ").trim().slice(0, 240);
    if (!description) continue;

    const monthNum = Number(month);
    const year = explicitYear ?? (monthNum > closingMonth + 1 ? closingYear - 1 : closingYear);
    const isoDate = `${year}-${month}-${day}`;

    movements.push([
      isoDate,
      parsedMoney.negative ? "Egreso" : "Ingreso",
      "",
      parsedMoney.value,
      currency,
      accountName,
      "",
      "",
      description,
    ]);
  }

  if (movements.length === 0) {
    throw new Error("No encontramos movimientos en el PDF. Verificá que sea un resumen bancario digital compatible.");
  }

  return [
    {
      name: "Cuentas",
      kind: "sandia_accounts",
      table: [
        ["Nombre", "Tipo", "Moneda", "Saldo inicial"],
        [accountName, "Banco", currency, openingBalance],
      ],
    },
    {
      name: "Movimientos PDF",
      kind: "sandia_movements",
      table: [
        ["Fecha", "Tipo", "Categoría", "Monto", "Moneda", "Cuenta", "Tarjeta", "Cuotas", "Descripción"],
        ...movements,
      ],
    },
  ];
}

process.once("message", async (workerData) => {
  try {
    const data = Buffer.from(workerData.bytes);
    if (workerData.format === "pdf") {
      if (data.subarray(0, 5).toString("ascii") !== "%PDF-") {
        throw new Error("Archivo PDF inválido.");
      }
      const sheets = parseBankStatementPdf(data);
      process.send({ sheets });
      return;
    }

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
          : kind === "sandia_accounts"
            ? /^[DH]\d+$/
            : kind === "sandia_movements"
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
