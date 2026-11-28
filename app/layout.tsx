import type { Metadata } from 'next';
import { Outfit, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const outfit = Outfit({
  subsets: ['latin', 'latin-ext'],
  weight: ['600', '700', '800'],
  variable: '--font-display',
  display: 'swap',
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Hòn Đảo Bay — 3D Platformer',
  description:
    'Game 3D platformer phong cách low-poly pastel: điều khiển chú robot phiêu lưu qua 3 hòn đảo bay, thu thập 12 tinh thể năng lượng và mở cổng dịch chuyển về nhà.',
  openGraph: {
    title: 'Hòn Đảo Bay — 3D Platformer',
    description:
      'Phiêu lưu qua 3 hòn đảo lơ lửng giữa mây trời, thu thập 12 tinh thể năng lượng và mở cổng về nhà.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Hòn Đảo Bay — 3D Platformer',
    description:
      'Phiêu lưu qua 3 hòn đảo lơ lửng giữa mây trời, thu thập 12 tinh thể năng lượng và mở cổng về nhà.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" className={`${outfit.variable} ${plusJakarta.variable}`}>
      <body
        data-state="title"
        suppressHydrationWarning
        className="m-0 overflow-hidden bg-[#a7d8f7] font-sans antialiased select-none"
      >
        {children}
      </body>
    </html>
  );
}
