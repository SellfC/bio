import type { SVGProps } from "react";

type BrandIconProps = SVGProps<SVGSVGElement>;

/**
 * Discord brand silhouette — optically centered in 24x24 (19.6 x 15.2 live area),
 * inherits text color via currentColor.
 */
export function DiscordIcon({ className, ...props }: BrandIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...props}
    >
      <path d="M19.27 5.33A16.3 16.3 0 0 0 15.23 4.07a11.3 11.3 0 0 0-.52 1.07 15.1 15.1 0 0 0-5.42 0 11.4 11.4 0 0 0-.53-1.07 16.2 16.2 0 0 0-4.04 1.26C2.17 9.15 1.48 12.87 1.82 16.54a16.4 16.4 0 0 0 4.95 2.51c.4-.55.76-1.13 1.06-1.74-.58-.22-1.14-.49-1.67-.81.14-.1.28-.21.41-.32 3.22 1.5 6.72 1.5 9.9 0 .14.11.27.22.41.32-.53.32-1.09.59-1.67.81.3.61.66 1.19 1.06 1.74a16.3 16.3 0 0 0 4.95-2.51c.41-4.25-.7-7.94-2.95-11.21ZM8.68 14.3c-.97 0-1.76-.9-1.76-2s.78-2 1.76-2c.99 0 1.78.9 1.76 2 0 1.1-.78 2-1.76 2Zm6.64 0c-.97 0-1.76-.9-1.76-2s.78-2 1.76-2c.99 0 1.78.9 1.76 2 0 1.1-.77 2-1.76 2Z" />
    </svg>
  );
}

/**
 * Telegram paper-plane glyph — optically matched to Discord & FunPay inside 24x24.
 */
export function TelegramIcon({ className, ...props }: BrandIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...props}
    >
      <path d="M20.66 4.42a1.15 1.15 0 0 0-1.18-.18L3.36 10.67a1.07 1.07 0 0 0 .06 2.01l3.82 1.24 1.46 4.46c.15.46.72.62 1.08.31l2.14-1.84 3.92 2.86c.44.32 1.06.08 1.18-.45l3.01-13.68a1.15 1.15 0 0 0-.37-1.16ZM17.18 8.2l-6.64 5.93a.5.5 0 0 0-.16.31l-.27 2.13c-.02.15-.22.17-.27.03l-.98-3.04a.5.5 0 0 1 .21-.58l7.82-5.05c.2-.13.45.12.29.27Z" />
    </svg>
  );
}

/**
 * FunPay custom geometric emblem — solid rounded badge with precision FP cutout,
 * crafted to match the optical mass and negative-space clarity of Discord & Telegram.
 */
export function FunPayIcon({ className, ...props }: BrandIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...props}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M6.2 3.5h11.6A2.7 2.7 0 0 1 20.5 6.2v11.6a2.7 2.7 0 0 1-2.7 2.7H6.2a2.7 2.7 0 0 1-2.7-2.7V6.2a2.7 2.7 0 0 1 2.7-2.7Zm-.1 4.4v8.2h1.85v-3.25h2.5v-1.6h-2.5V9.55h3.05V7.9H6.1Zm6.05 0v8.2h1.8v-2.75h1.15c1.66 0 2.78-1.08 2.78-2.73 0-1.64-1.12-2.72-2.78-2.72h-2.95Zm1.8 1.6v2.28h1.05c.68 0 1.1-.42 1.1-1.14 0-.72-.42-1.14-1.1-1.14h-1.05Z"
      />
    </svg>
  );
}

/**
 * GitHub Octocat mark — optically centered in 24x24 (19.5 x 19 live area)
 * to match the visual weight of Discord, Telegram & FunPay.
 */
export function GitHubIcon({ className, ...props }: BrandIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...props}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2.25c-5.38 0-9.75 4.37-9.75 9.75 0 4.31 2.79 7.96 6.67 9.25.49.09.67-.21.67-.47 0-.23-.01-.85-.01-1.67-2.71.59-3.28-1.31-3.28-1.31-.44-1.13-1.08-1.43-1.08-1.43-.89-.61.07-.59.07-.59.98.07 1.49 1.01 1.49 1.01.87 1.49 2.29 1.06 2.84.81.09-.63.34-1.06.62-1.31-2.16-.25-4.44-1.08-4.44-4.82 0-1.06.38-1.93 1-2.61-.1-.25-.43-1.24.1-2.58 0 0 .82-.26 2.68 1a9.35 9.35 0 0 1 4.88 0c1.86-1.26 2.68-1 2.68-1 .53 1.34.2 2.33.1 2.58.62.68 1 1.55 1 2.61 0 3.75-2.28 4.57-4.45 4.81.35.3.66.9.66 1.81 0 1.31-.01 2.36-.01 2.68 0 .26.18.57.68.47a9.75 9.75 0 0 0 6.66-9.25c0-5.38-4.37-9.75-9.75-9.75Z"
      />
    </svg>
  );
}
