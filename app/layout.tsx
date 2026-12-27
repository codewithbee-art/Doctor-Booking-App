import type { Metadata } from "next";
import { Playfair_Display, Source_Sans_3 } from "next/font/google";
import "./globals.css";
import { CartProvider } from "@/contexts/CartContext";
import PublicShell from "@/components/PublicShell";
import {
  SITE_NAME,
  SITE_TAGLINE,
  SITE_URL,
  DEFAULT_DESCRIPTION,
} from "@/lib/seo";

const playfair = Playfair_Display({
  subsets: ["latin"],
  variable: "--font-playfair",
  display: "swap",
});

const sourceSans = Source_Sans_3({
  subsets: ["latin"],
  variable: "--font-source-sans",
  display: "swap",
});

const OG_IMAGE_URL = "https://drbishnuacharya.com/Images/HeroImage.jpeg";
const OG_IMAGE_ALT =
  "Dr. Bishnu Acharya — Ayurvedic General Physician in Kathmandu, Nepal";

/** Schema.org structured data — helps Google display Dr. Acharya's portrait
 *  and profile alongside search results. */
const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": ["Physician", "Person"],
      "@id": "https://www.drbishnuacharya.com/#physician",
      name: "Dr. Bishnu Acharya",
      alternateName: "डा. बिष्णु आचार्य",
      jobTitle: "Ayurvedic General Physician & Family Care Specialist",
      url: "https://www.drbishnuacharya.com",
      image: OG_IMAGE_URL,
      telephone: "+977-9868617515",
      address: {
        "@type": "PostalAddress",
        streetAddress: "New Baneshwor",
        addressLocality: "Kathmandu",
        addressCountry: "NP",
      },
      sameAs: [
        "https://prakriti.drbishnuacharya.com",
        "https://drbishnuacharya.com",
      ],
    },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_NAME} — ${SITE_TAGLINE}`,
    template: `%s | ${SITE_NAME}`,
  },
  description: DEFAULT_DESCRIPTION,
  keywords: [
    "Dr. Bishnu Acharya",
    "Ayurvedic doctor",
    "doctor booking",
    "specialist booking",
    "private counselling",
    "medicine shop",
    "health articles",
    "Nepal",
    "Kathmandu",
    "family care",
  ],
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    title: `${SITE_NAME} — ${SITE_TAGLINE}`,
    description: DEFAULT_DESCRIPTION,
    type: "website",
    siteName: SITE_NAME,
    locale: "en_US",
    url: SITE_URL,
    images: [{ url: OG_IMAGE_URL, alt: OG_IMAGE_ALT }],
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE_NAME} — ${SITE_TAGLINE}`,
    description: DEFAULT_DESCRIPTION,
    images: [{ url: OG_IMAGE_URL, alt: OG_IMAGE_ALT }],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${playfair.variable} ${sourceSans.variable}`} data-scroll-behavior="smooth">
      <body className="flex min-h-screen flex-col">
        {/* Schema.org JSON-LD — Physician/Person entity for Google knowledge
            panel and portrait thumbnail in search results. */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <CartProvider>
          <PublicShell>{children}</PublicShell>
        </CartProvider>
      </body>
    </html>
  );
}
