export const paymentProviders = [
  { name: "Mercado Pago", kind: "wallet", logo: "mercadopago", aliases: ["mp"] },
  { name: "Ualá", kind: "wallet", logo: "uala" },
  { name: "Naranja X", kind: "wallet", logo: "naranjax" },
  { name: "Personal Pay", kind: "wallet", logo: "personal-pay" },
  { name: "Cuenta DNI", kind: "wallet", logo: "cuenta-dni" },
  { name: "MODO", kind: "wallet", logo: "modo" },
  { name: "Prex", kind: "wallet", logo: "prex" },
  { name: "Lemon", kind: "wallet", logo: "lemon", aliases: ["lemon cash", "lemoncash"] },
  { name: "Fiwind", kind: "wallet", logo: "fiwind" },
  { name: "Belo", kind: "wallet", logo: "belo", aliases: ["belo app"] },
  { name: "ARQ", kind: "wallet", logo: "arq", aliases: ["dolarapp", "dolar app", "arq finance"] },
  { name: "Buenbit", kind: "wallet", logo: "buenbit", aliases: ["buen bit"] },
  { name: "Ripio", kind: "wallet", logo: "ripio", aliases: ["ripio card", "ripio trade"] },
  { name: "Bitso", kind: "wallet", logo: "bitso", aliases: ["bitso alpha"] },
  { name: "AstroPay", kind: "wallet", logo: "astropay", aliases: ["astro pay"] },
  { name: "Decrypto", kind: "wallet", logo: "decrypto", aliases: ["decrypto la"] },
  { name: "Binance", kind: "wallet", logo: "binance", aliases: ["binance pay"] },
  { name: "Cocos", kind: "wallet", logo: "cocos", aliases: ["cocos pay", "cocos capital"] },
  { name: "IOL", kind: "wallet", logo: "iol", aliases: ["invertironline", "invertir online", "iol invertironline"] },
  { name: "Balanz", kind: "wallet", logo: "balanz", aliases: ["balanz capital"] },
  { name: "Buepp", kind: "wallet", logo: "buepp", aliases: ["bueep", "billetera buepp"] },
  { name: "BNA+", kind: "wallet", logo: "bna-mas", aliases: ["bna+", "bna mas", "bna plus", "bnamas"] },
  { name: "YOY", kind: "wallet", logo: "yoy", aliases: ["yoy icbc"] },
  { name: "Brubank", kind: "bank", logo: "brubank", aliases: ["bru", "bru bank"] },
  { name: "Reba", kind: "bank", logo: "reba", aliases: ["rebanking"] },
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
  return name.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9+]+/g, " ").trim();
}

const matches = paymentProviders.map(provider => ({
  provider,
  names: [normalize(provider.name), provider.logo.replaceAll("-", " "), ...("aliases" in provider ? provider.aliases : [])],
}));

export function paymentProvider(name: string) {
  const words = ` ${normalize(name)} `;
  return matches.find(({ names }) => names.some(alias => words.includes(` ${alias} `)))?.provider;
}
