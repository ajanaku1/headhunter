import { scanGitHubBounties } from "../platforms/github.js";
import { scanAlgoraBounties } from "../platforms/algora.js";
import { scoreBounties, filterByDifficulty } from "../scoring/scorer.js";
import { getOctokit, parseGitHubUrl } from "../utils/github-api.js";
import type { Bounty, HuntRequest, HuntResponse } from "../types.js";

async function enrichMissingTitles(bounties: Bounty[]): Promise<void> {
  const octokit = getOctokit();
  const needsEnrich = bounties.filter((b) => !b.title);
  if (needsEnrich.length === 0) return;

  await Promise.all(
    needsEnrich.map(async (b) => {
      const parsed = parseGitHubUrl(b.url);
      if (!parsed || !parsed.issue) {
        b.title = `Bounty in ${b.repo}`;
        return;
      }
      try {
        const { data } = await octokit.rest.issues.get({
          owner: parsed.owner,
          repo: parsed.repo,
          issue_number: parsed.issue,
        });
        b.title = data.title;
        b.summary = (data.body || "").slice(0, 200).replace(/\n/g, " ").trim();
        b.maintainerLastActive = data.updated_at;
        b.labels = data.labels
          .map((l: any) => (typeof l === "string" ? l : l.name || ""))
          .filter(Boolean);
      } catch {
        b.title = `Bounty in ${b.repo}`;
      }
    })
  );
}

export async function hunt(request: HuntRequest): Promise<HuntResponse> {
  const {
    skills = [],
    min_reward = 0,
    max_difficulty,
    platforms = ["github", "algora"],
    limit = 10,
  } = request;

  const normalizedSkills = skills.map((s) => s.toLowerCase().trim());

  // Scan platforms in parallel
  const scanPromises: Promise<Bounty[]>[] = [];

  if (platforms.includes("github")) {
    scanPromises.push(scanGitHubBounties(normalizedSkills, min_reward));
  }
  if (platforms.includes("algora")) {
    scanPromises.push(scanAlgoraBounties(normalizedSkills, min_reward));
  }

  const results = await Promise.all(scanPromises);
  let allBounties = results.flat();

  // Deduplicate by URL
  const seen = new Set<string>();
  allBounties = allBounties.filter((b) => {
    if (seen.has(b.url)) return false;
    seen.add(b.url);
    return true;
  });

  // Enrich any bounties missing titles (e.g. from Algora scraper)
  await enrichMissingTitles(allBounties);

  const totalFound = allBounties.length;

  // Filter by difficulty
  allBounties = filterByDifficulty(allBounties, max_difficulty);

  // Score and rank
  const scored = scoreBounties(allBounties, normalizedSkills);

  // Limit results
  const matched = scored.slice(0, limit);

  return {
    bounties: matched,
    total_found: totalFound,
    total_matched: matched.length,
    search_cost: "$0.02",
  };
}
