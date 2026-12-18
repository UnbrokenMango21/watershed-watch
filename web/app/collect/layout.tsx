import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Data | Watershed Watch',
  description: 'Private field observations and laboratory results for the Watershed Watch team.',
};
export default function CollectorLayout({ children }: { children: ReactNode }) {
  return children;
}
