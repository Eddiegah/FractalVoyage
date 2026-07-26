import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'FractalVoyage — Real-Time Mandelbulb Explorer',
  description: 'Fly through an infinite 3D Mandelbulb fractal, rendered live via WebGL2 ray marching.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ width: '100%', height: '100%' }}>
        {children}
      </body>
    </html>
  );
}
