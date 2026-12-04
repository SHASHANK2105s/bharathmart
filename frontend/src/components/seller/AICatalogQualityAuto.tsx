import { useEffect, useState } from "react";
import { api } from "../../api/client";
import AICatalogQuality from "../AICatalogQuality";

type Props = {
  name?: string;
  description?: string;
};

// AI Major v5 upgrade package: thin wrapper around AICatalogQuality that
// fetches the score itself from POST /api/ai/v5/catalog/analyze as the
// seller types, so the "Add/Edit Product" form can drop this in with just
// the fields it already has. Debounced and silently renders nothing while
// there isn't enough text yet, or if the AI Core service is offline — never
// blocks saving/publishing the listing.
export default function AICatalogQualityAuto({ name, description }: Props) {
  const [score, setScore] = useState<number | null>(null);

  useEffect(() => {
    if (!name || !description || description.length < 10) {
      setScore(null);
      return;
    }
    let cancelled = false;
    const handle = setTimeout(() => {
      api
        .post("/ai/v5/catalog/analyze", { product: { name, description } })
        .then((res) => {
          if (!cancelled) setScore(res.data?.quality?.score ?? null);
        })
        .catch(() => {
          if (!cancelled) setScore(null);
        });
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [name, description]);

  if (score === null) return null;
  return <AICatalogQuality score={score} />;
}
