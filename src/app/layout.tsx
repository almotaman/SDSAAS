import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Saha Studio — Women’s appointments & rentals',
  description: 'Discover women’s beauty and styling providers, explore their work, and book appointment or rental slots.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
