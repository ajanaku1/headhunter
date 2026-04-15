import { Octokit } from "octokit";

let octokit: Octokit | null = null;

export function getOctokit(): Octokit {
  if (!octokit) {
    octokit = new Octokit({
      auth: process.env.GITHUB_TOKEN || undefined,
    });
  }
  return octokit;
}

export function parseGitHubUrl(url: string): { owner: string; repo: string; issue?: number } | null {
  const match = url.match(/github\.com\/([^/]+)\/([^/]+?)(?:\/issues\/(\d+))?(?:[/#?]|$)/);
  if (!match) return null;
  return {
    owner: match[1],
    repo: match[2].replace(/\.git$/, ""),
    issue: match[3] ? parseInt(match[3], 10) : undefined,
  };
}
