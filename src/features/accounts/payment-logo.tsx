import Image from "next/image";
import { paymentProvider } from "./payment-providers";

export function PaymentLogo({ name, size = 20 }: { name: string; size?: number }) {
  const provider = paymentProvider(name);
  if (!provider) return null;

  return (
    <Image
      src={`/payment-logos/${provider.logo}.svg`}
      alt=""
      width={size}
      height={size}
      unoptimized
      className="mr-2 inline-block rounded-[22%] align-middle"
    />
  );
}
