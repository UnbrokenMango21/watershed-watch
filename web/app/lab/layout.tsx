import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Lab | Watershed Watch', description: 'Samples, results and work waiting in the laboratory.' };
export default function LabLayout({ children }: { children: ReactNode }) {
  return children;
}
