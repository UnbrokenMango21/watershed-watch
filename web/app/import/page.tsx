'use client';

/** The old supervisor import refused a whole file for one doubtful row. One importer now serves everyone, so old links open it. */
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function ImportPage() {
  const router = useRouter();
  useEffect(() => { router.replace('/collect#import'); }, [router]);
  return <main className="record-inner"><h1>Import</h1><p>Import has moved. <a href="/collect#import">Open import</a></p></main>;
}
