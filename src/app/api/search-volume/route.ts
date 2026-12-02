import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 25;

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const DATAFORSEO_LOGIN = process.env.DATAFORSEO_LOGIN;
const DATAFORSEO_PASSWORD = process.env.DATAFORSEO_PASSWORD;

interface VolumeResult {
  volume: number;
  keywords: string;
}

function buildKeywordsForService(serviceName: string, industryName: string): string[] {
  const base = serviceName.toLowerCase();
  return [
    base,
    `${base} near me`,
    `${base} services`,
    `${base} company`,
    `${base} cost`,
  ];
}

async function fetchDataForSEO(
  industryName: string,
  serviceNames: string[]
): Promise<Record<string, VolumeResult> | null> {
  if (!DATAFORSEO_LOGIN || !DATAFORSEO_PASSWORD) return null;

  const allKeywords: string[] = [];
  const serviceKeywordMap: Record<string, string[]> = {};

  for (const svc of serviceNames) {
    const kws = buildKeywordsForService(svc, industryName);
    serviceKeywordMap[svc] = kws;
    allKeywords.push(...kws);
  }

  const authToken = Buffer.from(
    `${DATAFORSEO_LOGIN}:${DATAFORSEO_PASSWORD}`
  ).toString("base64");

  try {
    const res = await fetch(
      "https://api.dataforseo.com/v3/keywords_data/google_ads/search_volume/live",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Basic ${authToken}`,
        },
        body: JSON.stringify([
          {
            keywords: allKeywords,
            location_name: "United States",
            language_code: "en",
          },
        ]),
        signal: AbortSignal.timeout(15000),
      }
    );

    if (!res.ok) return null;

    const data = await res.json();
    const tasks = data?.tasks;
    if (!tasks?.[0]?.result) return null;

    const keywordVolumes = new Map<string, number>();
    for (const item of tasks[0].result) {
      if (item?.keyword && item?.search_volume != null) {
        keywordVolumes.set(item.keyword.toLowerCase(), item.search_volume);
      }
    }

    const results: Record<string, VolumeResult> = {};
    for (const svc of serviceNames) {
      const kws = serviceKeywordMap[svc];
      let totalVolume = 0;
      const topKws: string[] = [];

      for (const kw of kws) {
        const vol = keywordVolumes.get(kw.toLowerCase()) ?? 0;
        totalVolume += vol;
        if (vol > 0 && topKws.length < 3) {
          topKws.push(kw);
        }
      }

      results[svc] = {
        volume: totalVolume,
        keywords: topKws.length > 0 ? topKws.join(", ") : kws[0],
      };
    }

    return results;
  } catch {
    return null;
  }
}

async function fetchAIEstimates(
  industryName: string,
  serviceNames: string[],
  geoContext?: string
): Promise<Record<string, VolumeResult>> {
  if (!ANTHROPIC_API_KEY) return {};

  const geoNote = geoContext
    ? `The user is targeting: ${geoContext}. Give US national monthly volumes (not geo-adjusted).`
    : "Give US national monthly search volumes.";

  const prompt = `You are a Google Ads keyword research expert. For the industry "${industryName}", estimate the approximate US national monthly Google search volume for each service category below.

${geoNote}

Service categories:
${serviceNames.map((s, i) => `${i + 1}. ${s}`).join("\n")}

For each service, estimate the COMBINED monthly search volume across the top 5-10 most relevant keywords someone would search when looking for that service. For example, for "AC Repair" you'd combine volumes for "ac repair near me", "air conditioning repair", "ac not working", "hvac repair", etc.

Respond ONLY with valid JSON — no markdown, no explanation. Format:
{
  "volumes": {
    "Service Name": { "volume": 12000, "keywords": "top 2-3 keywords" },
    ...
  }
}

Use realistic volume ranges. Be honest — some niche services genuinely have low volume. Use round numbers (100, 500, 1000, 2500, 5000, 10000, 25000, etc).`;

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 2048,
      messages: [{ role: "user", content: prompt }],
    }),
  });

  if (!res.ok) return {};

  const data = await res.json();
  const text =
    data.content?.[0]?.type === "text" ? data.content[0].text : "";
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();
  const parsed = JSON.parse(cleaned);
  return parsed.volumes ?? {};
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const { industryName, serviceNames, geoContext } = body as {
    industryName: string;
    serviceNames: string[];
    geoContext?: string;
  };

  if (!industryName || !serviceNames?.length) {
    return NextResponse.json(
      { error: "industryName and serviceNames required" },
      { status: 400 }
    );
  }

  try {
    const dataForSEOResults = await fetchDataForSEO(industryName, serviceNames);
    if (dataForSEOResults) {
      return NextResponse.json({
        results: dataForSEOResults,
        source: "google_ads",
      });
    }

    const aiResults = await fetchAIEstimates(
      industryName,
      serviceNames,
      geoContext
    );
    return NextResponse.json({ results: aiResults, source: "ai_estimate" });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg, results: {} }, { status: 500 });
  }
}
