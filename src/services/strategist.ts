import { parseGitHubUrl, getOctokit } from "../utils/github-api.js";
import { getRepoInfo } from "../platforms/github.js";
import { cacheGet, cacheSet } from "../utils/cache.js";
import type { StrategizeResponse } from "../types.js";

export async function strategize(bountyUrl: string, depth: "brief" | "detailed" = "detailed"): Promise<StrategizeResponse> {
  const cacheKey = `strategize:${bountyUrl}:${depth}`;
  const cached = cacheGet<StrategizeResponse>(cacheKey);
  if (cached) return cached;

  const parsed = parseGitHubUrl(bountyUrl);
  if (!parsed || !parsed.issue) {
    throw new Error("Invalid GitHub issue URL. Expected format: https://github.com/owner/repo/issues/123");
  }

  const { owner, repo, issue: issueNumber } = parsed;
  const octokit = getOctokit();

  // Fetch issue, repo info, and tree in parallel
  const [issueRes, repoInfo, treeRes] = await Promise.all([
    octokit.rest.issues.get({ owner, repo, issue_number: issueNumber }),
    getRepoInfo(owner, repo),
    octokit.rest.git.getTree({ owner, repo, tree_sha: "HEAD", recursive: "1" }).catch(() => null),
  ]);

  const issue = issueRes.data;
  const body = issue.body || "";
  const tree = treeRes?.data?.tree || [];

  // Identify relevant files from the repo tree
  const keyFiles = identifyKeyFiles(tree, body, issue.title, repoInfo.languages);

  // Generate implementation steps
  const steps = generateSteps(issue.title, body, keyFiles, depth);

  // Estimate LOC
  const estimatedLoc = estimateLOC(steps, depth);

  // Generate PR metadata
  const prTitle = generatePRTitle(issue.title, issueNumber);
  const prDescription = generatePRDescription(issue.title, issueNumber, steps);

  const result: StrategizeResponse = {
    plan: {
      steps,
      key_files: keyFiles,
      estimated_loc: estimatedLoc,
      pr_title: prTitle,
      pr_description: prDescription,
    },
  };

  cacheSet(cacheKey, result);
  return result;
}

function identifyKeyFiles(
  tree: Array<{ path?: string; type?: string }>,
  body: string,
  title: string,
  languages: Record<string, number>
): Record<string, string> {
  const files: Record<string, string> = {};
  const bodyLower = body.toLowerCase();
  const titleLower = title.toLowerCase();
  const searchText = `${bodyLower} ${titleLower}`;

  // Files explicitly mentioned in the issue
  const filePattern = /(?:^|\s|`)((?:[\w.-]+\/)*[\w.-]+\.\w+)/gm;
  let match;
  while ((match = filePattern.exec(body)) !== null) {
    const filePath = match[1];
    const treeFile = tree.find((t) => t.path?.endsWith(filePath));
    if (treeFile?.path) {
      files[treeFile.path] = "Read — mentioned in issue";
    }
  }

  // Entry points
  const entryPoints = tree.filter(
    (t) =>
      t.type === "blob" &&
      t.path &&
      (t.path.match(/^src\/(index|main|app)\.\w+$/) ||
        t.path.match(/^(index|main|app)\.\w+$/))
  );
  for (const ep of entryPoints.slice(0, 2)) {
    if (ep.path) files[ep.path] = "Read — entry point";
  }

  // Config files
  const configFiles = tree.filter(
    (t) =>
      t.type === "blob" &&
      t.path &&
      (t.path === "package.json" || t.path === "tsconfig.json" || t.path === "Cargo.toml" || t.path === "go.mod")
  );
  for (const cf of configFiles) {
    if (cf.path) files[cf.path] = "Read — project config";
  }

  // Test files related to the topic
  const keywords = extractKeywords(searchText);
  const testFiles = tree.filter(
    (t) =>
      t.type === "blob" &&
      t.path &&
      (t.path.includes("test") || t.path.includes("spec")) &&
      keywords.some((k) => t.path!.toLowerCase().includes(k))
  );
  for (const tf of testFiles.slice(0, 3)) {
    if (tf.path) files[tf.path] = "Read — related test file";
  }

  // Source files that match keywords
  const srcFiles = tree.filter(
    (t) =>
      t.type === "blob" &&
      t.path &&
      !t.path.includes("node_modules") &&
      !t.path.includes(".lock") &&
      keywords.some((k) => t.path!.toLowerCase().includes(k))
  );
  for (const sf of srcFiles.slice(0, 5)) {
    if (sf.path && !files[sf.path]) {
      files[sf.path] = "Read/Modify — likely relevant to the issue";
    }
  }

  return files;
}

function extractKeywords(text: string): string[] {
  const stopWords = new Set(["the", "a", "an", "is", "to", "in", "for", "of", "and", "or", "add", "fix", "update", "create", "new", "support", "implement"]);
  return text
    .split(/[\s/\\._-]+/)
    .map((w) => w.replace(/[^a-z0-9]/g, ""))
    .filter((w) => w.length > 2 && !stopWords.has(w))
    .slice(0, 10);
}

function generateSteps(title: string, body: string, keyFiles: Record<string, string>, depth: "brief" | "detailed"): string[] {
  const steps: string[] = [];
  const filePaths = Object.keys(keyFiles);
  const readFiles = filePaths.filter((f) => keyFiles[f].startsWith("Read"));
  const modifyFiles = filePaths.filter((f) => keyFiles[f].includes("Modify"));

  steps.push(`Understand the requirements: read issue "${title}" and referenced files`);

  if (readFiles.length > 0) {
    steps.push(`Study existing code: ${readFiles.slice(0, 3).join(", ")}`);
  }

  // Parse action items from the issue body
  const actionItems = extractActionItems(body);
  for (const item of actionItems.slice(0, 5)) {
    steps.push(item);
  }

  if (actionItems.length === 0) {
    steps.push(`Implement the core change as described in the issue`);
    if (modifyFiles.length > 0) {
      steps.push(`Modify: ${modifyFiles.join(", ")}`);
    }
  }

  steps.push("Add/update tests to cover the new behavior");
  steps.push("Update documentation if applicable (README, inline comments)");

  if (depth === "detailed") {
    steps.push("Run existing test suite to verify no regressions");
    steps.push("Self-review the diff for code quality and edge cases");
  }

  steps.push("Submit PR with clear description referencing the issue");

  return steps.map((s, i) => `${i + 1}. ${s}`);
}

function extractActionItems(body: string): string[] {
  const items: string[] = [];

  // Look for checkbox items
  const checkboxPattern = /- \[ \]\s*(.+)/g;
  let match;
  while ((match = checkboxPattern.exec(body)) !== null) {
    items.push(match[1].trim());
  }

  // Look for numbered lists
  if (items.length === 0) {
    const numberedPattern = /^\d+\.\s+(.+)/gm;
    while ((match = numberedPattern.exec(body)) !== null) {
      items.push(match[1].trim());
    }
  }

  return items;
}

function estimateLOC(steps: string[], depth: "brief" | "detailed"): number {
  const base = steps.length * 30;
  return depth === "detailed" ? base + 50 : base;
}

function generatePRTitle(issueTitle: string, issueNumber: number): string {
  const action = issueTitle.toLowerCase().startsWith("add") ? "" : "feat: ";
  const title = issueTitle.length > 60 ? issueTitle.slice(0, 57) + "..." : issueTitle;
  return `${action}${title} (#${issueNumber})`;
}

function generatePRDescription(issueTitle: string, issueNumber: number, steps: string[]): string {
  return [
    `## Summary`,
    ``,
    `Resolves #${issueNumber}`,
    ``,
    `${issueTitle}`,
    ``,
    `## Changes`,
    ``,
    ...steps.map((s) => `- ${s}`),
    ``,
    `## Test Plan`,
    ``,
    `- [ ] Existing tests pass`,
    `- [ ] New tests added for changed behavior`,
    `- [ ] Manual verification completed`,
  ].join("\n");
}
