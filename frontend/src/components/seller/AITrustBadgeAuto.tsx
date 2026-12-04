import { useEffect, useState } from "react";
import { api } from "../../api/client";
import AITrustBadge from "../AITrustBadge";

type Props = {
  previousOrders?: number;
  fulfillmentRate?: number;
};

// AI Major v5 upgrade package: thin wrapper around AITrustBadge that fetches
// the score itself from POST /api/ai/v5/trust/seller, so the seller
// dashboard can drop this in with just the stats it already has loaded.
// Same graceful-degradation contract as AILeadScoreAuto (v4) — silently
// renders nothing if the AI Core service is offline.
export default function AITrustBadgeAuto({ previousOrders, fulfillmentRate }: Props) {
  const [result, setResult] = useState<{ score: number; band: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .post("/ai/v5/trust/seller", {
        signals: { previousOrders, fulfillmentRate },
      })
      .then((res) => {
        if (!cancelled) setResult(res.data);
      })
      .catch(() => {
        if (!cancelled) setResult(null);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previousOrders, fulfillmentRate]);

  if (!result) return null;
  return <AITrustBadge score={result.score} band={result.band} />;
}
