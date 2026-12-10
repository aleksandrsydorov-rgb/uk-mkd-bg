'use client';

import { useEffect, useState } from 'react';
import {
  EMPTY_OPERATOR_FACTS,
  parsePublicOperatorFacts,
  type PublicOperatorFacts,
} from '@/lib/portalLegal/operatorFacts';

export function usePublicOperatorFacts() {
  const [facts, setFacts] = useState<PublicOperatorFacts>(EMPTY_OPERATOR_FACTS);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/public/legal/operator-facts', {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (response) => {
        if (!response.ok) return EMPTY_OPERATOR_FACTS;
        return parsePublicOperatorFacts(await response.json());
      })
      .then((next) => {
        if (controller.signal.aborted) return;
        setFacts(next);
        setReady(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setFacts(EMPTY_OPERATOR_FACTS);
          setReady(true);
        }
      });
    return () => controller.abort();
  }, []);

  return { facts, ready };
}
