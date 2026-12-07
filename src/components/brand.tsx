import Link from "next/link";
import Image from "next/image";

export function Brand({ large = false }: { large?: boolean }) {
  return (
    <Link aria-label="Obsidian Finances, inicio" className={`block max-w-full rounded-md ${large ? "w-[260px]" : "w-[188px]"}`} href="/">
      <Image src="/brand/obsidian-wordmark.svg" alt="" width={2280} height={950} loading="eager" className="brand-dark block h-auto w-full" />
      <Image src="/brand/obsidian-wordmark-light.svg" alt="" width={2280} height={950} loading="eager" className="brand-light block h-auto w-full" />
    </Link>
  );
}
