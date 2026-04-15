import { parseGitHubUrl } from "../utils/github-api.js";
import { getIssueDetails, getRepoInfo } from "../platforms/github.js";
import { cacheGet, cacheSet } from "../utils/cache.js";
import type { EvaluateResponse } from "../types.js";

const REWARD_PATTERN = /\$\s?(\d[\d,]*(?:\.\d{2})?)\s?(?:USD|USDC|USDT|DAI)?/i;

export async function evaluate(bountyUrl: string): Promise<EvaluateResponse> {
  const cacheKey = `evaluate:${bountyUrl}`;
  const cached = cacheGet<EvaluateResponse>(cacheKey);
  if (cached) return cached;

  const parsed = parseGitHubUrl(bountyUrl);
  if (!parsed || !parsed.issue) {
    throw new Error("Invalid GitHub issue URL. Expected format: https://github.com/owner/repo/issues/123");
  }

  const { owner, repo, issue: issueNumber } = parsed;

  // Fetch issue details and repo info in parallel
  const [issueData, repoInfo] = await Promise.all([
    getIssueDetails(owner, repo, issueNumber),
    getRepoInfo(owner, repo),
  ]);

  const { issue, comments, relatedPRs } = issueData;
  const body = issue.body || "";

  // Parse reward
  const rewardMatch = `${issue.title} ${body}`.match(REWARD_PATTERN);
  const reward = rewardMatch ? `$${parseFloat(rewardMatch[1].replace(/,/g, ""))}` : "Unknown";

  // Estimate effort based on codebase and issue complexity
  const effort = estimateEffort(body, repoInfo, comments.length);

  // Calculate risk score (1-10, lower is better)
  const risk = calculateRisk(issue, comments, repoInfo, relatedPRs);

  // Identify blockers
  const blockers = identifyBlockers(issue, comments, repoInfo);

  // Determine verdict
  let verdict: "GO" | "CAUTION" | "SKIP";
  if (risk <= 3 && blockers.length === 0) verdict = "GO";
  else if (risk <= 6) verdict = "CAUTION";
  else verdict = "SKIP";

  // Find maintainer last response
  const maintainerComments = comments.filter(
    (c) => c.author_association === "OWNER" || c.author_association === "MEMBER" || c.author_association === "COLLABORATOR"
  );
  const lastMaintainerResponse = maintainerComments.length > 0
    ? timeAgo(new Date(maintainerComments[maintainerComments.length - 1].created_at))
    : "never";

  // Suggest files to modify based on issue body
  const filesToModify = extractFileSuggestions(body);

  const result: EvaluateResponse = {
    bounty: issue.title,
    reward,
    estimated_effort: effort,
    risk_score: risk,
    competition: {
      open_prs: relatedPRs,
      recent_forks: repoInfo.forks,
      last_maintainer_response: lastMaintainerResponse,
    },
    blockers,
    verdict,
    reasoning: generateReasoning(verdict, risk, blockers, relatedPRs, repoInfo, effort),
    files_to_modify: filesToModify,
  };

  cacheSet(cacheKey, result);
  return result;
}

function estimateEffort(
  body: string,
  repoInfo: Awaited<ReturnType<typeof getRepoInfo>>,
  commentCount: number
): string {
  let hours = 4; // base

  // Longer issue body = more complex
  if (body.length > 3000) hours += 8;
  else if (body.length > 1000) hours += 4;
  else if (body.length > 300) hours += 2;

  // Large codebase = more ramp-up time
  if (repoInfo.repo.size > 50000) hours += 4;
  else if (repoInfo.repo.size > 10000) hours += 2;

  // Many comments = likely contentious or complex
  if (commentCount > 20) hours += 4;
  else if (commentCount > 10) hours += 2;

  const low = Math.max(1, hours - 2);
  const high = hours + 2;
  return `${low}-${high} hours`;
}

function calculateRisk(
  issue: any,
  comments: any[],
  repoInfo: Awaited<ReturnType<typeof getRepoInfo>>,
  relatedPRs: number
): number {
  let risk = 1;

  // Competition
  if (relatedPRs >= 3) risk += 3;
  else if (relatedPRs >= 1) risk += 1;

  // Stale repo
  if (repoInfo.daysSinceLastCommit > 90) risk += 3;
  else if (repoInfo.daysSinceLastCommit > 30) risk += 1;

  // Stale issue
  const daysSinceUpdate = (Date.now() - new Date(issue.updated_at).getTime()) / (1000 * 60 * 60 * 24);
  if (daysSinceUpdate > 90) risk += 2;
  else if (daysSinceUpdate > 30) risk += 1;

  // Vague issue (short body, no labels)
  if ((issue.body || "").length < 100) risk += 1;
  if (issue.labels.length === 0) risk += 1;

  return Math.min(10, risk);
}

function identifyBlockers(issue: any, comments: any[], repoInfo: Awaited<ReturnType<typeof getRepoInfo>>): string[] {
  const blockers: string[] = [];

  if (repoInfo.daysSinceLastCommit > 180) {
    blockers.push("Repository appears abandoned — no commits in 6+ months");
  }

  if (issue.state === "closed") {
    blockers.push("Issue is already closed");
  }

  const body = (issue.body || "").toLowerCase();
  if (body.includes("blocked") || body.includes("depends on") || body.includes("waiting for")) {
    blockers.push("Issue may have external dependencies — check issue body");
  }

  if (issue.assignee) {
    blockers.push(`Issue is already assigned to @${issue.assignee.login}`);
  }

  return blockers;
}

function extractFileSuggestions(body: string): string[] {
  const filePattern = /(?:^|\s)((?:src|lib|test|tests|pkg|cmd|internal)\/[\w/.+-]+\.\w+)/gm;
  const files: string[] = [];
  let match;
  while ((match = filePattern.exec(body)) !== null) {
    if (!files.includes(match[1])) {
      files.push(match[1]);
    }
  }
  return files.length > 0 ? files : ["Check repo structure — no specific files mentioned in issue"];
}

function timeAgo(date: Date): string {
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes !== 1 ? "s" : ""} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours !== 1 ? "s" : ""} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days !== 1 ? "s" : ""} ago`;
}

function generateReasoning(
  verdict: string,
  risk: number,
  blockers: string[],
  relatedPRs: number,
  repoInfo: Awaited<ReturnType<typeof getRepoInfo>>,
  effort: string
): string {
  const parts: string[] = [];

  if (repoInfo.daysSinceLastCommit <= 7) parts.push("Actively maintained repo.");
  else if (repoInfo.daysSinceLastCommit <= 30) parts.push("Repo has recent activity.");
  else parts.push(`Repo hasn't been updated in ${repoInfo.daysSinceLastCommit} days.`);

  if (relatedPRs === 0) parts.push("No competing PRs.");
  else parts.push(`${relatedPRs} competing PR(s) already open.`);

  if (repoInfo.stars > 1000) parts.push(`Well-known project (${repoInfo.stars} stars).`);

  parts.push(`Estimated effort: ${effort}.`);

  if (blockers.length > 0) parts.push(`Blockers: ${blockers.join("; ")}.`);

  if (verdict === "GO") parts.push("Favorable risk/reward ratio.");
  else if (verdict === "CAUTION") parts.push("Proceed with caution — some risk factors present.");
  else parts.push("High risk — consider skipping this bounty.");

  return parts.join(" ");
}
