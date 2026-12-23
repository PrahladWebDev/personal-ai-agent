import { pool } from '../database/pool';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { ApiError } from '../middleware/errorHandler';
import { indexKnowledgeItem, deindexKnowledgeItem } from '../rag/indexer';

const GITHUB_API = 'https://api.github.com';

interface GitHubRepo {
  id: number;
  name: string;
  full_name: string;
  description: string | null;
  html_url: string;
  homepage: string | null;
  stargazers_count: number;
  forks_count: number;
  topics: string[];
  language: string | null;
  created_at: string;
  updated_at: string;
  fork: boolean;
  private: boolean;
}

// Set once GitHub refuses the configured token (expired or revoked).
let tokenRejected = false;

/**
 * GET with the configured token. Everything read here is public, so when
 * GitHub answers 401 the request is repeated without the token instead of
 * failing the whole sync. Without a token GitHub allows 60 requests an hour.
 */
async function githubGet(path: string, accept = 'application/vnd.github+json'): Promise<globalThis.Response> {
  if (env.githubToken && !tokenRejected) {
    const res = await fetch(`${GITHUB_API}${path}`, {
      headers: { Accept: accept, Authorization: `Bearer ${env.githubToken}` },
    });
    if (res.status !== 401) return res;
    if (!tokenRejected) logger.warn('GitHub rejected GITHUB_TOKEN (expired or revoked). Continuing without it.');
    tokenRejected = true;
  }
  return fetch(`${GITHUB_API}${path}`, { headers: { Accept: accept } });
}

/** Builds the same indexable text used by githubController.includeGithubRepo,
 * prioritizing README / description / topics / languages over any raw
 * binary or generated content (which is never fetched in the first place -
 * see fetchReadme/fetchLanguages, both metadata-only GitHub API calls). */
function buildRepoIndexText(repo: {
  name: string;
  description: string | null;
  topics: string[] | null;
  languages: Record<string, number> | null;
  readme: string | null;
  url: string;
  homepage: string | null;
}): string {
  return [
    `GitHub repository: ${repo.name}`,
    repo.description,
    repo.topics?.length ? `Topics: ${repo.topics.join(', ')}` : '',
    repo.languages ? `Languages: ${Object.keys(repo.languages).join(', ')}` : '',
    repo.readme ? `README:\n${String(repo.readme).slice(0, 4000)}` : '',
    `GitHub: ${repo.url}`,
    repo.homepage ? `Homepage: ${repo.homepage}` : '',
  ].filter(Boolean).join('\n');
}

/**
 * Fetches public, non-fork repos for a username, along with README and
 * language breakdown, and upserts them into github_repositories.
 *
 * `is_included` (whether a repo is exposed as public AI knowledge)
 * defaults to TRUE for newly-discovered repos, so a sync makes them
 * usable knowledge immediately without a separate manual step - see
 * spec section "GitHub Sync": "Do not make repositories invisible to
 * the AI by default." An admin can still explicitly exclude a specific
 * repo via PATCH /github/repositories/:id/include; that choice is
 * preserved across re-syncs (we only default new rows to included, we
 * never flip an existing row's flag back to true here).
 */
export async function syncGithubRepos(username: string): Promise<{ synced: number; indexed: number }> {
  const reposRes = await githubGet(`/users/${username}/repos?per_page=100&sort=updated`);

  if (!reposRes.ok) {
    throw new ApiError(`GitHub API error (${reposRes.status})`, 502, 'GITHUB_API_ERROR');
  }

  const repos = (await reposRes.json()) as GitHubRepo[];
  let synced = 0;
  let indexed = 0;

  for (const repo of repos) {
    if (repo.fork || repo.private) continue;

    const [readme, languages, { rows: existingRows }] = await Promise.all([
      fetchReadme(repo.full_name),
      fetchLanguages(repo.full_name),
      pool.query('SELECT id, is_included FROM github_repositories WHERE github_id = $1', [repo.id]),
    ]);

    const isNewRepo = existingRows.length === 0;
    const isIncluded = isNewRepo ? true : existingRows[0].is_included;

    const { rows } = await pool.query(
      `INSERT INTO github_repositories
        (github_id, name, full_name, description, readme, languages, topics, url, homepage, stars, forks, is_included, repo_created_at, repo_updated_at, synced_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, now())
       ON CONFLICT (github_id) DO UPDATE SET
        name = EXCLUDED.name,
        full_name = EXCLUDED.full_name,
        url = EXCLUDED.url,
        homepage = EXCLUDED.homepage,
        description = EXCLUDED.description,
        readme = CASE WHEN $15::boolean THEN EXCLUDED.readme ELSE github_repositories.readme END,
        languages = CASE WHEN $16::boolean THEN EXCLUDED.languages ELSE github_repositories.languages END,
        topics = EXCLUDED.topics,
        stars = EXCLUDED.stars,
        forks = EXCLUDED.forks,
        repo_updated_at = EXCLUDED.repo_updated_at,
        synced_at = now()
       RETURNING *`,
      [
        repo.id,
        repo.name,
        repo.full_name,
        repo.description,
        readme ?? null,
        JSON.stringify(languages ?? {}),
        repo.topics || [],
        repo.html_url,
        repo.homepage,
        repo.stargazers_count,
        repo.forks_count,
        isIncluded,
        repo.created_at,
        repo.updated_at,
        readme !== undefined,
        languages !== undefined,
      ]
    );
    const saved = rows[0];
    synced += 1;

    // Keep document_chunks in sync with the repo's current include state
    // and latest content every time we sync - this is what makes a
    // re-sync refresh AI knowledge for repos that already exist, not
    // just brand new ones (spec: "Existing repositories should also be
    // able to become AI knowledge after running sync again.").
    if (saved.is_included) {
      try {
        await indexKnowledgeItem({
          sourceType: 'project',
          sourceId: saved.id,
          name: saved.name,
          text: buildRepoIndexText(saved),
          visibility: 'public',
        });
        indexed += 1;
      } catch (err) {
        // The repo itself is saved; the next sync indexes it.
        logger.warn('Could not index repository', { repo: saved.full_name, error: (err as Error).message });
      }
    } else {
      await deindexKnowledgeItem('project', saved.id);
    }
  }

  return { synced, indexed };
}

// Both return undefined when GitHub refused or failed (rate limit, outage),
// so a bad moment at GitHub never wipes data that was synced before.
async function fetchReadme(fullName: string): Promise<string | null | undefined> {
  const res = await githubGet(`/repos/${fullName}/readme`, 'application/vnd.github.raw+json');
  if (res.status === 404) return null;
  if (!res.ok) return undefined;
  return res.text();
}

async function fetchLanguages(fullName: string): Promise<Record<string, number> | undefined> {
  const res = await githubGet(`/repos/${fullName}/languages`);
  if (!res.ok) return undefined;
  return (await res.json()) as Record<string, number>;
}
