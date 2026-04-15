import { getOctokit } from "../utils/github-api.js";
import { cacheGet, cacheSet } from "../utils/cache.js";
import type { DeveloperSkill, ProfileResponse } from "../types.js";

export async function profileUser(username: string): Promise<ProfileResponse> {
  const cacheKey = `profile:${username}`;
  const cached = cacheGet<ProfileResponse>(cacheKey);
  if (cached) return cached;

  const octokit = getOctokit();

  // Fetch user data and repos in parallel
  const [user, reposRes] = await Promise.all([
    octokit.rest.users.getByUsername({ username }),
    octokit.rest.repos.listForUser({ username, sort: "updated", per_page: 100, type: "owner" }),
  ]);

  const repos = reposRes.data.filter((r) => !r.fork);

  // Aggregate languages across repos
  const langCounts: Record<string, number> = {};
  for (const repo of repos) {
    if (repo.language) {
      langCounts[repo.language] = (langCounts[repo.language] || 0) + 1;
    }
  }

  // Fetch detailed language breakdown for top repos (up to 10)
  const topRepos = repos.slice(0, 10);
  const langDetails = await Promise.all(
    topRepos.map((r) =>
      octokit.rest.repos.listLanguages({ owner: username, repo: r.name }).catch(() => ({ data: {} }))
    )
  );

  const langBytes: Record<string, number> = {};
  for (const detail of langDetails) {
    for (const [lang, bytes] of Object.entries(detail.data)) {
      langBytes[lang] = (langBytes[lang] || 0) + (bytes as number);
    }
  }

  // Build skill list
  const skills = buildSkills(langCounts, langBytes);

  // Determine preferred difficulty
  const avgRepoSize = repos.reduce((sum, r) => sum + (r.size || 0), 0) / Math.max(repos.length, 1);
  let preferredDifficulty = "medium";
  if (repos.length > 20 && avgRepoSize > 5000) preferredDifficulty = "medium-hard";
  if (repos.length > 50) preferredDifficulty = "hard";
  if (repos.length < 5) preferredDifficulty = "easy-medium";

  const profile: ProfileResponse = {
    username,
    skills,
    preferred_difficulty: preferredDifficulty,
    top_languages: langCounts,
    public_repos: user.data.public_repos,
    total_contributions: repos.reduce((sum, r) => sum + (r.size || 0), 0),
  };

  cacheSet(cacheKey, profile);
  return profile;
}

function buildSkills(repoCounts: Record<string, number>, bytesCounts: Record<string, number>): DeveloperSkill[] {
  const allLangs = new Set([...Object.keys(repoCounts), ...Object.keys(bytesCounts)]);
  const skills: DeveloperSkill[] = [];

  // Normalize language names to skill names
  const langToSkill: Record<string, string> = {
    TypeScript: "typescript",
    JavaScript: "javascript",
    Python: "python",
    Rust: "rust",
    Go: "go",
    Solidity: "solidity",
    Java: "java",
    "C++": "cpp",
    C: "c",
    Ruby: "ruby",
    PHP: "php",
    Swift: "swift",
    Kotlin: "kotlin",
    Dart: "dart",
    Shell: "shell",
    HTML: "html",
    CSS: "css",
    Vue: "vue",
    Svelte: "svelte",
  };

  for (const lang of allLangs) {
    const skillName = langToSkill[lang] || lang.toLowerCase();
    const repoCount = repoCounts[lang] || 0;

    let level: "beginner" | "intermediate" | "advanced";
    if (repoCount >= 8) level = "advanced";
    else if (repoCount >= 3) level = "intermediate";
    else level = "beginner";

    if (repoCount > 0) {
      skills.push({ name: skillName, level, repos: repoCount });
    }
  }

  // Sort by repo count descending
  return skills.sort((a, b) => b.repos - a.repos);
}
