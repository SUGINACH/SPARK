import type { CSSProperties, ReactNode } from "react";

/**
 * A customer-facing page in the company's colours (F-01): its accent replaces the product's for buttons and
 * rules (the server keeps the accent dark enough for white text, WCAG 4.5:1), and its logo heads the page.
 */
export function CompanyBranded({
  accent,
  logoDataUrl,
  companyName,
  className,
  children,
}: {
  accent: string | null | undefined;
  logoDataUrl: string | null | undefined;
  companyName: string;
  className: string;
  children: ReactNode;
}) {
  const style = accent ? ({ "--sp-accent": accent } as CSSProperties) : undefined;
  return (
    <main className={className} style={style}>
      {logoDataUrl ? <img className="company-logo" src={logoDataUrl} alt={companyName} /> : null}
      {children}
    </main>
  );
}
