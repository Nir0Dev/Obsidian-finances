export const paymentProviders = [
  { name: "Mercado Pago", kind: "wallet", logo: "mercadopago", aliases: ["mp"] },
  { name: "Ualá", kind: "wallet", logo: "uala" },
  { name: "Naranja X", kind: "wallet", logo: "naranjax" },
  { name: "Personal Pay", kind: "wallet", logo: "personal-pay" },
  { name: "Cuenta DNI", kind: "wallet", logo: "cuenta-dni" },
  { name: "MODO", kind: "wallet", logo: "modo" },
  { name: "Prex", kind: "wallet", logo: "prex" },
  { name: "Banco Nación", kind: "bank", logo: "banco-nacion", aliases: ["bna", "nacion", "banco de la nacion", "banco de la nacion argentina"] },
  { name: "Banco Provincia", kind: "bank", logo: "banco-provincia", aliases: ["bapro", "provincia"] },
  { name: "Banco Galicia", kind: "bank", logo: "banco-galicia", aliases: ["galicia"] },
  { name: "Santander", kind: "bank", logo: "banco-santander" },
  { name: "BBVA", kind: "bank", logo: "banco-bbva", aliases: ["banco frances"] },
  { name: "Banco Macro", kind: "bank", logo: "banco-macro", aliases: ["macro"] },
  { name: "Banco Ciudad", kind: "bank", logo: "banco-ciudad" },
  { name: "ICBC", kind: "bank", logo: "banco-icbc" },
  { name: "Banco Credicoop", kind: "bank", logo: "banco-credicoop", aliases: ["credicoop"] },
  { name: "Banco Patagonia", kind: "bank", logo: "banco-patagonia", aliases: ["patagonia"] },
  { name: "Supervielle", kind: "bank", logo: "banco-supervielle" },
] as const;

function normalize(name: string) {
  return name.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, " ").trim();
}

const matches = paymentProviders.map(provider => ({
  provider,
  names: [normalize(provider.name), provider.logo.replaceAll("-", " "), ...("aliases" in provider ? provider.aliases : [])],
}));

export function paymentProvider(name: string) {
  const words = ` ${normalize(name)} `;
  return matches.find(({ names }) => names.some(alias => words.includes(` ${alias} `)))?.provider;
}
