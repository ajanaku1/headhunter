import { cacheGet, cacheSet } from "../utils/cache.js";
import type { Bounty } from "../types.js";

const ALGORA_API = "https://console.algora.io/api/bounties";

interface AlgoraBounty {
  id: string;
  title: string;
  reward_amount: number;
  reward_currency: string;
  status: string;
  url: string;
  repo_url: string;
  repo_name: string;
  labels: string[];
  created_at: string;
  org_name: string;
  // Algora may use different field names
  [key: string]: unknown;
}

export async function scanAlgoraBounties(skills: string[], minReward: number): Promise<Bounty[]> {
  const cacheKey = `algora:${skills.sort().join(",")}:${minReward}`;
  const cached = cacheGet<Bounty[]>(cacheKey);
  if (cached) return cached;

  const bounties: Bounty[] = [];

  try {
    // Algora has a public bounties page — try their API first, fall back to scraping
    const res = await fetch(`${ALGORA_API}?status=open&limit=100`, {
      headers: { Accept: "application/json" },
    });

    if (!res.ok) {
      // Fall back: scrape the HTML bounties page
      return await scrapeAlgoraBounties(skills, minReward);
    }

    const data = (await res.json()) as AlgoraBounty[];

    for (const item of data) {
      if (item.reward_amount < minReward) continue;

      const skillTags = extractAlgoraSkills(item.labels, item.title);

      if (skills.length > 0) {
        const hasOverlap = skills.some((s) =>
          skillTags.includes(s.toLowerCase()) ||
          item.title.toLowerCase().includes(s.toLowerCase())
        );
        if (!hasOverlap && skillTags.length > 0) continue;
      }

      bounties.push({
        title: item.title,
        platform: "algora",
        repo: item.repo_name || item.org_name,
        url: item.url,
        reward: `$${item.reward_amount} ${item.reward_currency}`,
        rewardUsd: item.reward_amount,
        difficulty: "unknown",
        skillsTags: skillTags,
        competition: 0,
        score: 0,
        summary: item.title,
        labels: item.labels || [],
        createdAt: item.created_at,
        maintainerLastActive: null,
      });
    }
  } catch (err) {
    console.error("Algora scan failed:", err instanceof Error ? err.message : err);
    // Try scraping as fallback
    return await scrapeAlgoraBounties(skills, minReward);
  }

  cacheSet(cacheKey, bounties);
  return bounties;
}

async function scrapeAlgoraBounties(skills: string[], minReward: number): Promise<Bounty[]> {
  const bounties: Bounty[] = [];

  try {
    const res = await fetch("https://console.algora.io/bounties", {
      headers: { "User-Agent": "HeadHunter/1.0" },
    });

    if (!res.ok) return bounties;

    const html = await res.text();

    // Extract bounty data from the HTML using regex patterns
    const bountyPattern = /href="(https:\/\/github\.com\/[^"]+\/issues\/\d+)"[^>]*>([^<]+)<.*?\$(\d[\d,]*)/gs;
    let match;

    while ((match = bountyPattern.exec(html)) !== null) {
      const [, url, title, amountStr] = match;
      const amount = parseFloat(amountStr.replace(/,/g, ""));

      if (amount < minReward) continue;

      bounties.push({
        title: title.trim(),
        platform: "algora",
        repo: url.replace("https://github.com/", "").split("/issues/")[0],
        url,
        reward: `$${amount}`,
        rewardUsd: amount,
        difficulty: "unknown",
        skillsTags: [],
        competition: 0,
        score: 0,
        summary: title.trim(),
        labels: [],
        createdAt: new Date().toISOString(),
        maintainerLastActive: null,
      });
    }
  } catch (err) {
    console.error("Algora scrape failed:", err instanceof Error ? err.message : err);
  }

  return bounties;
}

function extractAlgoraSkills(labels: string[], title: string): string[] {
  const text = `${labels.join(" ")} ${title}`.toLowerCase();
  const known = [
    "typescript", "javascript", "python", "rust", "go", "solidity",
    "react", "nextjs", "vue", "svelte", "node", "docker",
    "graphql", "api", "cli", "web3", "solana", "ethereum",
  ];
  return known.filter((s) => text.includes(s));
}
