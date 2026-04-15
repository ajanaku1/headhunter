import { getOctokit } from "../utils/github-api.js";
import { cacheGet, cacheSet } from "../utils/cache.js";
import type { Bounty } from "../types.js";

const BOUNTY_LABELS = ["bounty", "reward", "paid", "$$", "cash", "prize", "hacktoberfest", "help wanted"];
const REWARD_PATTERN = /\$\s?(\d[\d,]*(?:\.\d{2})?)\s?(?:USD|USDC|USDT|DAI)?/i;

function parseReward(text: string): { raw: string; usd: number } | null {
  const match = text.match(REWARD_PATTERN);
  if (!match) return null;
  const amount = parseFloat(match[1].replace(/,/g, ""));
  if (isNaN(amount) || amount < 1) return null;
  return { raw: `$${amount}`, usd: amount };
}

function estimateDifficulty(labels: string[], bodyLength: number): "easy" | "medium" | "hard" | "unknown" {
  const labelStr = labels.join(" ").toLowerCase();
  if (labelStr.includes("good first issue") || labelStr.includes("easy") || labelStr.includes("beginner")) return "easy";
  if (labelStr.includes("hard") || labelStr.includes("complex") || labelStr.includes("advanced")) return "hard";
  if (labelStr.includes("medium") || labelStr.includes("intermediate")) return "medium";
  if (bodyLength > 2000) return "hard";
  if (bodyLength > 500) return "medium";
  return "unknown";
}

function extractSkillTags(labels: string[], title: string, body: string): string[] {
  const allText = `${labels.join(" ")} ${title} ${body}`.toLowerCase();
  const known = [
    "typescript", "javascript", "python", "rust", "go", "golang", "solidity",
    "react", "nextjs", "next.js", "vue", "angular", "svelte",
    "node", "nodejs", "deno", "bun",
    "docker", "kubernetes", "aws", "gcp", "azure",
    "graphql", "rest", "api", "cli",
    "solana", "ethereum", "web3", "smart contract",
    "css", "tailwind", "html",
    "postgres", "mongodb", "redis", "sql",
  ];
  return known.filter((skill) => allText.includes(skill));
}

export async function scanGitHubBounties(skills: string[], minReward: number): Promise<Bounty[]> {
  const cacheKey = `github:${skills.sort().join(",")}:${minReward}`;
  const cached = cacheGet<Bounty[]>(cacheKey);
  if (cached) return cached;

  const octokit = getOctokit();
  const bounties: Bounty[] = [];

  // Search for issues with bounty-related labels
  const queries = [
    `label:bounty state:open is:issue`,
    `label:reward state:open is:issue`,
    `"bounty" "$" in:body state:open is:issue`,
  ];

  for (const q of queries) {
    try {
      const { data } = await octokit.request("GET /search/issues", {
        q,
        sort: "created",
        order: "desc",
        per_page: 50,
      });

      for (const issue of data.items) {
        if (issue.pull_request) continue; // skip PRs

        const body = issue.body || "";
        const labels = issue.labels
          .map((l) => (typeof l === "string" ? l : l.name || ""))
          .filter(Boolean);

        const reward = parseReward(`${issue.title} ${body}`);
        if (!reward || reward.usd < minReward) continue;

        const repoMatch = issue.repository_url.match(/repos\/([^/]+\/[^/]+)$/);
        const repo = repoMatch ? repoMatch[1] : "unknown";

        const skillTags = extractSkillTags(labels, issue.title, body);

        // Check skill overlap if skills specified
        if (skills.length > 0) {
          const hasOverlap = skills.some(
            (s) =>
              skillTags.includes(s.toLowerCase()) ||
              body.toLowerCase().includes(s.toLowerCase()) ||
              issue.title.toLowerCase().includes(s.toLowerCase())
          );
          if (!hasOverlap && skillTags.length > 0) continue;
        }

        // Deduplicate by URL
        if (bounties.some((b) => b.url === issue.html_url)) continue;

        bounties.push({
          title: issue.title,
          platform: "github",
          repo,
          url: issue.html_url,
          reward: reward.raw,
          rewardUsd: reward.usd,
          difficulty: estimateDifficulty(labels, body.length),
          skillsTags: skillTags,
          competition: issue.comments > 5 ? 2 : issue.comments > 2 ? 1 : 0,
          score: 0, // scored later
          summary: body.slice(0, 200).replace(/\n/g, " ").trim() + (body.length > 200 ? "..." : ""),
          labels,
          createdAt: issue.created_at,
          maintainerLastActive: issue.updated_at,
        });
      }
    } catch (err) {
      console.error(`GitHub search failed for query "${q}":`, err instanceof Error ? err.message : err);
    }
  }

  cacheSet(cacheKey, bounties);
  return bounties;
}

export async function getIssueDetails(owner: string, repo: string, issueNumber: number) {
  const octokit = getOctokit();

  // Fetch issue + comments in parallel, use search for related PRs (much faster than listing all)
  const [issue, comments, prSearch] = await Promise.all([
    octokit.rest.issues.get({ owner, repo, issue_number: issueNumber }),
    octokit.rest.issues.listComments({ owner, repo, issue_number: issueNumber, per_page: 30 }),
    octokit.request("GET /search/issues", {
      q: `repo:${owner}/${repo} is:pr is:open ${issueNumber}`,
      per_page: 10,
    }).catch(() => ({ data: { total_count: 0, items: [] } })),
  ]);

  return {
    issue: issue.data,
    comments: comments.data,
    relatedPRs: prSearch.data.total_count,
    totalOpenPRs: prSearch.data.total_count,
  };
}

export async function getRepoInfo(owner: string, repo: string) {
  const octokit = getOctokit();

  const [repoData, languages, recentCommits] = await Promise.all([
    octokit.rest.repos.get({ owner, repo }),
    octokit.rest.repos.listLanguages({ owner, repo }),
    octokit.rest.repos.listCommits({ owner, repo, per_page: 10 }),
  ]);

  const lastCommit = recentCommits.data[0];
  const daysSinceLastCommit = lastCommit
    ? (Date.now() - new Date(lastCommit.commit.committer?.date || "").getTime()) / (1000 * 60 * 60 * 24)
    : 999;

  return {
    repo: repoData.data,
    languages: languages.data,
    daysSinceLastCommit: Math.round(daysSinceLastCommit),
    stars: repoData.data.stargazers_count,
    forks: repoData.data.forks_count,
  };
}
