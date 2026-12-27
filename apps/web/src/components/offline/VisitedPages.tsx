'use client';

import { usePathname } from 'next/navigation';
import { useContext, useEffect } from 'react';
import AuthContext from '../../context/AuthContext.ts';
import { keepVisitedPage } from '../../utils/visitedPages.ts';

function VisitedPage({ pathname }: { pathname: string }) {
  useEffect(() => {
    keepVisitedPage(pathname);

    const keepWhenHidden = () => {
      if (document.visibilityState === 'hidden') {
        keepVisitedPage(pathname);
      }
    };

    document.addEventListener('visibilitychange', keepWhenHidden);

    return () =>
      document.removeEventListener('visibilitychange', keepWhenHidden);
  }, [pathname]);

  return null;
}

export default function VisitedPages() {
  const pathname = usePathname();
  const { uid, isLoading } = useContext(AuthContext);

  return isLoading ? null : <VisitedPage key={uid} pathname={pathname} />;
}
