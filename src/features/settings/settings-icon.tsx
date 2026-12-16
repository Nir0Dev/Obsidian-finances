import type { Category } from "@/features/categories/categories";
import { isIconChoice, type IconChoice } from "@/features/settings/appearance";

// SVG oficiales de Tabler, guardados localmente para no depender de una red en uso.
const tablerFiles: Record<IconChoice | "edit" | "menu", string> = {
  cash: "cash", bank: "building-bank", wallet: "wallet", other: "category",
  food: "tools-kitchen-2", debt: "credit-card-pay", education: "school",
  entertainment: "device-tv", tax: "receipt-tax", clothing: "shirt",
  health: "heartbeat", utilities: "bolt", groceries: "shopping-cart",
  subscriptions: "repeat", transport: "car", travel: "luggage",
  housing: "home", investment: "chart-line", business: "briefcase",
  salary: "cash-banknote", income: "arrow-up-circle", expense: "arrow-down-circle",
  "coffee": "coffee", "pizza": "pizza", "beer": "beer",
  "shopping-bag": "shopping-bag", "bus": "bus", "bike": "bike",
  "fuel": "gas-station", "plane": "plane", "building-2": "building",
  "wifi": "wifi", "phone": "phone", "wrench": "tool",
  "hammer": "hammer", "stethoscope": "stethoscope", "dumbbell": "barbell",
  "baby": "baby-carriage", "paw-print": "paw", "dog": "dog",
  "gamepad-2": "device-gamepad-2", "music": "music", "film": "movie",
  "ticket": "ticket", "book-open": "book-2", "diploma": "certificate",
  "laptop": "device-laptop", "trending-up": "trending-up", "candlestick-chart": "chart-candle",
  "bitcoin": "currency-bitcoin", "coins": "coins", "gem": "diamond",
  "vault": "vault", "package": "package", "piggy-bank": "pig-money",
  "credit-card": "credit-card", "moneybag": "moneybag", "landmark": "building-monument",
  "gift": "gift", "sparkles": "sparkles", "scissors": "scissors",
  "sun": "sun", "umbrella": "umbrella", "circle-plus": "circle-plus",
  "circle-ellipsis": "dots-circle-horizontal", "wine": "glass-full", "delivery": "truck-delivery",
  "ice-cream-cone": "ice-cream", "car-front": "car-suv", "train-front": "train",
  "hotel": "building-skyscraper", "key": "key", "lamp": "lamp",
  "flower": "flower", "flame": "flame", "droplet": "droplet",
  "tv": "device-tv-old", "pill": "pill", "tooth": "dental",
  "football": "ball-football", "cat": "cat", "party-popper": "confetti",
  "hand-coins": "coin", "percent": "percentage",
  edit: "pencil", menu: "dots",
};

const categoryIcons: Record<Category["kind"], ReadonlyMap<string, IconChoice>> = {
  expense: new Map([
    ["comida y bebida", "food"],
    ["deudas", "debt"],
    ["educacion", "education"],
    ["entretenimiento", "entertainment"],
    ["impuestos", "tax"],
    ["otros gastos", "expense"],
    ["ropa", "clothing"],
    ["salud", "health"],
    ["servicios", "utilities"],
    ["supermercado", "groceries"],
    ["suscripciones", "subscriptions"],
    ["transporte", "transport"],
    ["viajes", "travel"],
    ["vivienda", "housing"],
  ]),
  income: new Map([
    ["inversiones", "investment"],
    ["negocios", "business"],
    ["otros ingresos", "income"],
    ["sueldo", "salary"],
  ]),
};

export function categoryIcon(category: Pick<Category, "kind" | "name" | "icon">): IconChoice {
  if (isIconChoice(category.icon)) return category.icon;
  const name = category.name.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();
  return categoryIcons[category.kind].get(name) ?? category.kind;
}

export function SettingsIcon({ name, className = "size-5 shrink-0" }: { name: IconChoice | "edit" | "menu"; className?: string }) {
  return (
    <span aria-hidden="true" className={`inline-block ${className}`} style={{
      backgroundColor: "currentColor",
      WebkitMask: `url(/icons/tabler/${tablerFiles[name]}.svg) center / contain no-repeat`,
      mask: `url(/icons/tabler/${tablerFiles[name]}.svg) center / contain no-repeat`,
    }} />
  );
}
