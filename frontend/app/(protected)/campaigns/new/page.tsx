'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function NewCampaignPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/campaigns/new/edit');
  }, [router]);
  return null;
}
