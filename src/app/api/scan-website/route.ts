import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 45;

const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  "Cache-Control": "no-cache",
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Site": "none",
};

function isCloudflareChallenge(html: string): boolean {
  return (
    html.includes("Just a moment...") &&
    (html.includes("challenge-platform") || html.includes("cf_chl"))
  );
}

function isUsableHtml(html: string): boolean {
  if (isCloudflareChallenge(html)) return false;
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return stripped.length > 200;
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
    .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
    .replace(/<header[\s\S]*?<\/header>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function extractMeta(html: string): { title: string; metaDescription: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? titleMatch[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()
    : "";
  const descMatch =
    html.match(
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i
    ) ||
    html.match(
      /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i
    );
  const metaDescription = descMatch ? descMatch[1].trim() : "";
  return { title, metaDescription };
}

async function fetchDirect(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    return isUsableHtml(html) ? html : null;
  } catch {
    return null;
  }
}

function isJunkContent(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes("just a moment") ||
    lower.includes("checking your browser") ||
    lower.includes("enable javascript and cookies") ||
    lower.includes("returned error 403") ||
    lower.includes("authenticationrequirederror") ||
    lower.includes("has not archived that url")
  );
}

async function fetchViaJina(url: string): Promise<string | null> {
  const jinaKey = process.env.JINA_API_KEY;
  if (!jinaKey) return null; // unauthenticated Jina is unreliable — skip it
  const headers: Record<string, string> = {
    Accept: "text/plain",
    "User-Agent": "Mozilla/5.0 (compatible; CogentROI/1.0)",
    Authorization: `Bearer ${jinaKey}`,
  };

  try {
    const res = await fetch(`https://r.jina.ai/${url}`, {
      headers,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (text.length < 200 || isJunkContent(text)) return null;
    return `<html><body>${text}</body></html>`;
  } catch {
    return null;
  }
}

async function fetchSubpages(baseUrl: string): Promise<string | null> {
  const u = new URL(baseUrl);
  const candidates = ["/about", "/services", "/about-us", "/our-services"];
  for (const path of candidates) {
    const subUrl = `${u.origin}${path}`;
    const html = await fetchDirect(subUrl);
    if (html) return html;
  }
  return null;
}

async function fetchViaWaybackMachine(url: string): Promise<string | null> {
  try {
    const wmUrl = `https://web.archive.org/web/2024/${url}`;
    const res = await fetch(wmUrl, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; CogentROI/1.0)" },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    let html = await res.text();
    if (html.includes("has not archived that URL")) return null;
    // Strip Wayback Machine toolbar injection
    html = html.replace(
      /<!-- BEGIN WAYBACK TOOLBAR INSERT -->[\s\S]*?<!-- END WAYBACK TOOLBAR INSERT -->/gi,
      ""
    );
    if (!isUsableHtml(html)) return null;
    return html;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const rawUrl: string = body?.url ?? "";

    if (!rawUrl.trim()) {
      return NextResponse.json({ error: "URL is required." }, { status: 400 });
    }

    const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;

    let html: string | null = null;

    // Round 1: direct fetch + Jina in parallel (fast path)
    {
      const [directResult, jinaResult] = await Promise.all([
        fetchDirect(url),
        fetchViaJina(url),
      ]);
      html = directResult || jinaResult;
    }

    // Round 2: try common subpages directly
    if (!html) {
      html = await fetchSubpages(url);
    }

    // Round 3: Wayback Machine cached version (slightly dated but bypasses all bot detection)
    if (!html) {
      html = await fetchViaWaybackMachine(url);
    }

    if (!html) {
      return NextResponse.json(
        {
          error:
            "Could not read that site — it may block automated access. Try pasting text from their services or about page instead.",
        },
        { status: 400 }
      );
    }

    const stripped = stripHtml(html);
    const { title, metaDescription } = extractMeta(html);

    const combinedText = [title, metaDescription, stripped]
      .filter(Boolean)
      .join(" ")
      .substring(0, 12000);

    return NextResponse.json({ text: combinedText, title, metaDescription });
  } catch (err) {
    return NextResponse.json(
      { error: `Unexpected error: ${String(err)}` },
      { status: 500 }
    );
  }
}
