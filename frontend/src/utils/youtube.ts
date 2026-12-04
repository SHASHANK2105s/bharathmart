// Turns whatever shape of YouTube link a seller pasted (watch?v=, youtu.be/,
// /shorts/, or an already-embeddable /embed/ URL) into a playable
// https://www.youtube.com/embed/<id> URL for an <iframe>. Returns null for
// anything that isn't recognizably a YouTube video link, so callers can
// just skip rendering the player rather than embedding a broken iframe.
export function getYoutubeEmbedUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const url = new URL(rawUrl.trim());
    const host = url.hostname.replace(/^www\./, "");

    if (host === "youtu.be") {
      const id = url.pathname.slice(1);
      return id ? `https://www.youtube.com/embed/${id}` : null;
    }

    if (host === "youtube.com" || host === "m.youtube.com") {
      if (url.pathname === "/watch") {
        const id = url.searchParams.get("v");
        return id ? `https://www.youtube.com/embed/${id}` : null;
      }
      const shortsMatch = url.pathname.match(/^\/shorts\/([^/]+)/);
      if (shortsMatch) return `https://www.youtube.com/embed/${shortsMatch[1]}`;
      const embedMatch = url.pathname.match(/^\/embed\/([^/]+)/);
      if (embedMatch) return `https://www.youtube.com/embed/${embedMatch[1]}`;
    }
    return null;
  } catch {
    return null;
  }
}
