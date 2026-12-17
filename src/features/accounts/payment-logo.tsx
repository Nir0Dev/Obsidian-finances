import Image from "next/image";
import { iconChipBackground, isIconChoice, isIconColor } from "@/features/settings/appearance";
import { SettingsIcon } from "@/features/settings/settings-icon";
import { paymentProvider } from "./payment-providers";

export function PaymentLogo({
  name,
  size = 20,
  icon,
  iconColor,
  className = "mr-2",
}: {
  name: string;
  size?: number;
  icon?: string | null;
  iconColor?: string | null;
  className?: string;
}) {
  if (isIconChoice(icon) && isIconColor(iconColor)) {
    return (
      <span
        aria-hidden="true"
        className={`${className} inline-flex shrink-0 items-center justify-center rounded-[22%] align-middle`}
        style={{ width: size, height: size, color: iconColor, backgroundColor: iconChipBackground(iconColor) }}
      >
        <SettingsIcon name={icon} className="size-[70%]" />
      </span>
    );
  }

  const provider = paymentProvider(name);
  if (!provider) return null;

  return (
    <Image
      src={`/payment-logos/${provider.logo}.svg`}
      alt=""
      width={size}
      height={size}
      unoptimized
      className={`${className} inline-block rounded-[22%] align-middle`}
    />
  );
}
