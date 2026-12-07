export const FINANCE_CSV_COLUMNS = [
    "registro",
    "fecha",
    "tipo",
    "cuenta_id",
    "cuenta",
    "cuenta_tipo",
    "cuenta_destino_id",
    "cuenta_destino",
    "categoria_id",
    "categoria",
    "moneda",
    "importe",
    "saldo_inicial",
    "descripcion",
] as const;

export function createFinanceCsv(rows: readonly string[][]): string {
    const escapeCell = (value: string): string => {
        const needsProtection =
            /^[=+@\t\r]/.test(value) ||
            (value.startsWith("-") && !/^-?\d+(?:\.\d{1,2})?$/.test(value));

        const protectedValue =
            value.startsWith("'") || needsProtection ? `'${value}` : value;

        return `"${protectedValue.replaceAll('"', '""')}"`;
    };

    return (
        "\uFEFF" +
        [FINANCE_CSV_COLUMNS, ...rows]
            .map((row) => row.map(escapeCell).join(","))
            .join("\r\n") +
        "\r\n"
    );
}