export const dollarTypes = {
  oficial: "Oficial", blue: "Blue", bolsa: "MEP (Bolsa)", contadoconliqui: "Contado con liquidación",
  mayorista: "Mayorista", cripto: "Cripto", tarjeta: "Tarjeta",
};

export type DollarType = keyof typeof dollarTypes;

export function isDollarType(value: unknown): value is DollarType {
  return typeof value === "string" && Object.hasOwn(dollarTypes, value);
}

export function convertCents(cents: bigint, from: string, to: string, rate: string) {
  if (from === to) return cents;
  const [whole, fraction = ""] = rate.split(".");
  const scale = 10n ** BigInt(fraction.length);
  const units = BigInt(whole + fraction);
  const [numerator, denominator] = from === "USD" ? [cents * units, scale] : [cents * scale, units];
  const half = cents < 0n ? -(denominator / 2n) : denominator / 2n;
  return (numerator + half) / denominator;
}
