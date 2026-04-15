import type { Bounty, ScoringWeights } from "../types.js";

const DEFAULT_WEIGHTS: ScoringWeights = {
  reward: 0.25,
  skillMatch: 0.20,
  lowCompetition: 0.15,
  maintainerActivity: 0.10,
  clarity: 0.10,
  recency: 0.20,
};

// Estimated hours per difficulty
const EFFORT_MAP: Record<string, number> = {
  easy: 2,
  medium: 6,
  hard: 16,
  unknown: 8,
};

function scoreReward(bounty: Bounty): number {
  const hours = EFFORT_MAP[bounty.difficulty] || 8;
  const hourlyRate = bounty.rewardUsd / hours;
  // $50/hr+ = 10, $0 = 0
  return Math.min(10, (hourlyRate / 50) * 10);
}

function scoreSkillMatch(bounty: Bounty, userSkills: string[]): number {
  if (userSkills.length === 0) return 5; // neutral if no skills specified
  if (bounty.skillsTags.length === 0) return 5; // can't determine

  const matchCount = bounty.skillsTags.filter((tag) =>
    userSkills.some((s) => s.toLowerCase() === tag.toLowerCase())
  ).length;

  return Math.min(10, (matchCount / Math.max(bounty.skillsTags.length, 1)) * 10);
}

function scoreCompetition(bounty: Bounty): number {
  // 0 competitors = 10, 1 = 7, 2 = 4, 3+ = 1
  if (bounty.competition === 0) return 10;
  if (bounty.competition === 1) return 7;
  if (bounty.competition === 2) return 4;
  return 1;
}

function scoreMaintainerActivity(bounty: Bounty): number {
  if (!bounty.maintainerLastActive) return 5;

  const daysSince =
    (Date.now() - new Date(bounty.maintainerLastActive).getTime()) /
    (1000 * 60 * 60 * 24);

  if (daysSince <= 3) return 10;
  if (daysSince <= 7) return 8;
  if (daysSince <= 14) return 6;
  if (daysSince <= 30) return 4;
  return 2;
}

function scoreClarity(bounty: Bounty): number {
  let score = 5;

  // Has labels = +1
  if (bounty.labels.length > 0) score += 1;

  // Summary is substantial
  if (bounty.summary.length > 100) score += 2;
  else if (bounty.summary.length > 50) score += 1;

  // Has clear difficulty = +1
  if (bounty.difficulty !== "unknown") score += 1;

  return Math.min(10, score);
}

function scoreRecency(bounty: Bounty): number {
  if (!bounty.createdAt) return 5;

  const daysSince =
    (Date.now() - new Date(bounty.createdAt).getTime()) /
    (1000 * 60 * 60 * 24);

  // Posted today or yesterday = 10 (hot)
  if (daysSince <= 1) return 10;
  // This week = 9
  if (daysSince <= 7) return 9;
  // This month = 7
  if (daysSince <= 30) return 7;
  // 1-3 months = 5
  if (daysSince <= 90) return 5;
  // 3-6 months = 3 (getting stale)
  if (daysSince <= 180) return 3;
  // Over 6 months = 1 (likely abandoned or too hard)
  return 1;
}

export function scoreBounty(bounty: Bounty, userSkills: string[], weights = DEFAULT_WEIGHTS): number {
  const score =
    scoreReward(bounty) * weights.reward +
    scoreSkillMatch(bounty, userSkills) * weights.skillMatch +
    scoreCompetition(bounty) * weights.lowCompetition +
    scoreMaintainerActivity(bounty) * weights.maintainerActivity +
    scoreClarity(bounty) * weights.clarity +
    scoreRecency(bounty) * weights.recency;

  return Math.round(score * 10) / 10;
}

export function scoreBounties(bounties: Bounty[], userSkills: string[]): Bounty[] {
  return bounties
    .map((b) => ({ ...b, score: scoreBounty(b, userSkills) }))
    .sort((a, b) => b.score - a.score);
}

export function filterByDifficulty(bounties: Bounty[], maxDifficulty?: "easy" | "medium" | "hard"): Bounty[] {
  if (!maxDifficulty) return bounties;

  const rank: Record<string, number> = { easy: 1, medium: 2, hard: 3, unknown: 2 };
  const maxRank = rank[maxDifficulty];

  return bounties.filter((b) => rank[b.difficulty] <= maxRank);
}
