import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Saha Studio — Independent storefronts',
  description: 'Thoughtful digital storefronts for independent Sudanese brands.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
