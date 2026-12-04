import React from "react";

export default function AICompatibility({ result }: { result: any }) {
  return (
    <section className="rounded-xl border p-4">
      <h3 className="font-semibold">AI Compatibility</h3>
      <div className="mt-3 grid gap-2 md:grid-cols-3">
        <div><strong>{result.compatible?.length || 0}</strong><div className="text-xs text-gray-500 dark:text-dark-textMuted">Compatible</div></div>
        <div><strong>{result.conditional?.length || 0}</strong><div className="text-xs text-gray-500 dark:text-dark-textMuted">Needs review</div></div>
        <div><strong>{result.incompatible?.length || 0}</strong><div className="text-xs text-gray-500 dark:text-dark-textMuted">Incompatible</div></div>
      </div>
    </section>
  );
}
