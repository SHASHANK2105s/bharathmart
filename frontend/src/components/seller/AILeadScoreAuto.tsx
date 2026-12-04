import { useEffect, useState } from "react";
import { api } from "../../api/client";
import AILeadScoreBadge from "../AILeadScoreBadge";

type Props = {
  message?: string | null;
  productId?: string | null;
  quantity?: string | null;
  budget?: string | null;
};

// AI upgrade package (v4): thin wrapper around AILeadScoreBadge that fetches
// the score itself from POST /api/ai/leads/score, so seller-dashboard lead
// cards (InquiryLead + BuyRequirementLead) can drop this in with just the
// fields they already have. Silently renders nothing if the AI service is
// offline — never blocks the leads inbox.
export default function AILeadScoreAuto({ message, productId, quantity, budget }: Props) {
  const [result, setResult] = useState<{ score: number; label: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .post("/ai/leads/score", {
        lead: { message, productId, quantity, budget },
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
  }, [message, productId, quantity, budget]);

  if (!result) return null;
  return <AILeadScoreBadge score={result.score} label={result.label === "HIGH" ? "High intent" : result.label === "WARM" ? "Warm lead" : "Low intent"} />;
}
