export const iconChoices = [
  "cash", "bank", "wallet", "other", "food", "debt", "education",
  "entertainment", "tax", "clothing", "health", "utilities", "groceries",
  "subscriptions", "transport", "travel", "housing", "investment",
  "business", "salary", "income", "expense",
  "coffee", "pizza", "beer", "shopping-bag", "bus", "bike", "fuel",
  "plane", "building-2", "wifi", "phone", "wrench", "hammer", "stethoscope",
  "dumbbell", "baby", "paw-print", "dog", "gamepad-2", "music", "film",
  "ticket", "book-open", "diploma", "laptop", "trending-up", "candlestick-chart", "bitcoin",
  "coins", "gem", "vault", "package", "piggy-bank", "credit-card", "moneybag",
  "landmark", "gift", "sparkles", "scissors", "sun", "umbrella", "circle-plus",
  "circle-ellipsis", "wine", "delivery", "ice-cream-cone", "car-front", "train-front", "hotel",
  "key", "lamp", "flower", "flame", "droplet", "tv", "pill",
  "tooth", "football", "cat", "party-popper", "hand-coins", "percent",
] as const;

export type IconChoice = (typeof iconChoices)[number];

export const iconLabels: Record<IconChoice, string> = {
  cash: "Efectivo", bank: "Banco", wallet: "Billetera", other: "Otro",
  food: "Comida", debt: "Deudas", education: "Educación", entertainment: "Entretenimiento",
  tax: "Impuestos", clothing: "Ropa", health: "Salud", utilities: "Servicios",
  groceries: "Supermercado", subscriptions: "Suscripciones", transport: "Transporte",
  travel: "Viajes", housing: "Vivienda", investment: "Inversiones",
  business: "Negocios", salary: "Sueldo", income: "Ingreso", expense: "Egreso",
  "coffee": "Café", "pizza": "Pizza", "beer": "Cerveza", "shopping-bag": "Bolsa de compras",
  "bus": "Colectivo", "bike": "Bicicleta", "fuel": "Combustible", "plane": "Avión",
  "building-2": "Edificio", "wifi": "Wi-Fi", "phone": "Teléfono", "wrench": "Herramienta",
  "hammer": "Martillo", "stethoscope": "Estetoscopio", "dumbbell": "Gimnasio", "baby": "Bebé",
  "paw-print": "Huella", "dog": "Perro", "gamepad-2": "Videojuegos", "music": "Música",
  "film": "Película", "ticket": "Entrada", "book-open": "Libro abierto", "diploma": "Diploma",
  "laptop": "Computadora", "trending-up": "Tendencia", "candlestick-chart": "Velas financieras", "bitcoin": "Bitcoin",
  "coins": "Monedas", "gem": "Gema", "vault": "Caja fuerte", "package": "Paquete",
  "piggy-bank": "Alcancía", "credit-card": "Tarjeta", "moneybag": "Bolsa de dinero", "landmark": "Monumento",
  "gift": "Regalo", "sparkles": "Destellos", "scissors": "Tijeras", "sun": "Sol",
  "umbrella": "Paraguas", "circle-plus": "Agregar", "circle-ellipsis": "Más opciones", "wine": "Vino",
  "delivery": "Entrega", "ice-cream-cone": "Helado", "car-front": "Automóvil", "train-front": "Tren",
  "hotel": "Hotel", "key": "Llave", "lamp": "Lámpara", "flower": "Flor",
  "flame": "Llama", "droplet": "Gota", "tv": "Televisor", "pill": "Pastilla",
  "tooth": "Diente", "football": "Fútbol", "cat": "Gato", "party-popper": "Fiesta",
  "hand-coins": "Moneda", "percent": "Porcentaje",
};

// Los 24 valores visibles en el selector de colores de Sandia.
export const iconColors = [
  "#c0392b", "#e34948", "#eb6834", "#9c6a3c", "#eda100", "#c98500", "#6f9a1c", "#008300",
  "#1baf7a", "#0f9b8e", "#127a74", "#0d9ec4", "#1565a8", "#3987e5", "#2a78d6", "#4a3aa7",
  "#9085e9", "#7a3fc1", "#b7338e", "#d55181", "#e87ba4", "#5c6f85", "#898781", "#52514e",
] as const;

export const iconColorLabels: Record<(typeof iconColors)[number], string> = {
  "#c0392b": "Rojo oscuro", "#e34948": "Rojo", "#eb6834": "Naranja rojizo", "#9c6a3c": "Cobre",
  "#eda100": "Ámbar", "#c98500": "Ocre", "#6f9a1c": "Oliva", "#008300": "Verde oscuro",
  "#1baf7a": "Esmeralda", "#0f9b8e": "Turquesa", "#127a74": "Petróleo", "#0d9ec4": "Cian",
  "#1565a8": "Azul oscuro", "#3987e5": "Azul", "#2a78d6": "Azul intenso", "#4a3aa7": "Índigo",
  "#9085e9": "Lavanda", "#7a3fc1": "Violeta", "#b7338e": "Magenta", "#d55181": "Rosa oscuro",
  "#e87ba4": "Rosa", "#5c6f85": "Pizarra", "#898781": "Gris", "#52514e": "Grafito",
};

// Los tonos más oscuros se apoyan sobre un fondo claro para no perder el contorno.
const darkIconColors = new Set(["#c0392b", "#1565a8", "#4a3aa7", "#7a3fc1", "#b7338e", "#52514e"]);

export function iconChipBackground(color: string): string {
  return darkIconColors.has(color) ? "#f5f5f5" : "#222222";
}

export function isIconChoice(value: unknown): value is IconChoice {
  return typeof value === "string" && iconChoices.some((icon) => icon === value);
}

export function isIconColor(value: unknown): value is string {
  return typeof value === "string" && iconColors.some((color) => color === value);
}
