import { useEffect } from 'react';

const BASE_TITLE = 'TEKACE Event Engine';

/**
 * Updates `document.title` predictably for accessibility and route context.
 */
export function useDocumentTitle(pageTitle?: string): void {
  useEffect(() => {
    document.title = pageTitle ? `${pageTitle} | ${BASE_TITLE}` : BASE_TITLE;
  }, [pageTitle]);
}
