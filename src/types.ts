export interface Bounty {
  title: string;
  platform: "github" | "algora" | "gitcoin" | "generic";
  repo: string;
  url: string;
  reward: string;
  rewardUsd: number;
  difficulty: "easy" | "medium" | "hard" | "unknown";
  skillsTags: string[];
  competition: number;
  score: number;
  summary: string;
  labels: string[];
  createdAt: string;
  maintainerLastActive: string | null;
}

export interface HuntRequest {
  skills?: string[];
  min_reward?: number;
  max_difficulty?: "easy" | "medium" | "hard";
  platforms?: ("github" | "algora")[];
  limit?: number;
}

export interface HuntResponse {
  bounties: Bounty[];
  total_found: number;
  total_matched: number;
  search_cost: string;
}

export interface EvaluateRequest {
  bounty_url: string;
}

export interface EvaluateResponse {
  bounty: string;
  reward: string;
  estimated_effort: string;
  risk_score: number;
  competition: {
    open_prs: number;
    recent_forks: number;
    last_maintainer_response: string;
  };
  blockers: string[];
  verdict: "GO" | "CAUTION" | "SKIP";
  reasoning: string;
  files_to_modify: string[];
}

export interface StrategizeRequest {
  bounty_url: string;
  depth?: "brief" | "detailed";
}

export interface StrategizeResponse {
  plan: {
    steps: string[];
    key_files: Record<string, string>;
    estimated_loc: number;
    pr_title: string;
    pr_description: string;
  };
}

export interface ProfileRequest {
  github_username: string;
}

export interface DeveloperSkill {
  name: string;
  level: "beginner" | "intermediate" | "advanced";
  repos: number;
}

export interface ProfileResponse {
  username: string;
  skills: DeveloperSkill[];
  preferred_difficulty: string;
  top_languages: Record<string, number>;
  public_repos: number;
  total_contributions: number;
}

export interface ScoringWeights {
  reward: number;
  skillMatch: number;
  lowCompetition: number;
  maintainerActivity: number;
  clarity: number;
  recency: number;
}

export interface CacheEntry<T> {
  data: T;
  timestamp: number;
  ttl: number;
}
