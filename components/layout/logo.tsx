import Image from "next/image";
import Link from "next/link";

// Final brand logo (public/images/brand). The files are 960x306 with a transparent background; the CSS only sets the
// height, so the aspect ratio is kept. `onDark` swaps in the variant with a white wordmark for the navy footer.
export function Logo({ onDark = false }: { onDark?: boolean }) {
  return (
    <Link href="/" className="inline-flex items-center rounded-lg">
      <Image
        src={onDark ? "/images/brand/logo-on-dark.png" : "/images/brand/logo.png"}
        alt="لوگوی استادکاران، تعمیر لوازم خانگی در اراک"
        width={960}
        height={306}
        sizes={onDark ? "(min-width: 640px) 176px, 160px" : "(min-width: 640px) 140px, 124px"}
        priority={!onDark}
        className={onDark ? "h-14 w-auto sm:h-16" : "h-10 w-auto sm:h-11"}
      />
    </Link>
  );
}
