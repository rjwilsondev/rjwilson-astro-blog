export interface FooterLink {
  label: string;
  href: string;
  external: boolean;
}

/** Profile URLs already used on the site and in the footer history. */
export const footerLinks: readonly FooterLink[] = [
  {
    label: "GitHub",
    href: "https://github.com/rjwilsondev",
    external: true,
  },
  {
    label: "LinkedIn",
    href: "https://www.linkedin.com/in/rjwilsondev/",
    external: true,
  },
  {
    label: "X",
    href: "https://twitter.com/rjwilsondev",
    external: true,
  },
  {
    label: "Contact",
    href: "/contact",
    external: false,
  },
];

export function footerYear(now: Date = new Date()): number {
  return now.getFullYear();
}
