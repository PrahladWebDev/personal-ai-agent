import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import type { PoolClient } from 'pg';
import { pool } from './pool';
import { repoKey } from '../rag/knowledgeBase';
import { reindexAllKnowledge } from '../rag/reindexAll';
import { syncGithubRepos } from '../github/githubService';

/**
 * Copies database/seed/knowledge.json into the database. The deploy
 * workflow runs this after every push, so editing that file and pushing is
 * all it takes to update what the agent knows. Safe to run any number of
 * times:
 *
 * - An item that did not change in the file since the last run is left
 *   alone, so edits made in /admin are kept until you change it here too.
 * - A row added by hand in /admin that matches an item (same company, same
 *   repo, "React" and "React.js") is updated, not duplicated.
 * - An item removed from the file is removed from the database. Rows that
 *   never came from the file are never deleted.
 *
 * Usage: node dist/database/seedKnowledge.js [--force] [--skip-github]
 *   --force  write every item again, replacing edits made in /admin
 */

type Item = Record<string, any>;

export interface KnowledgeFile {
  githubUsername?: string;
  ignoreRepos?: string[];
  profile?: Item;
  personal?: Item;
  career?: Item;
  experience?: Item[];
  education?: Item[];
  skills?: Item[];
  certifications?: Item[];
  achievements?: Item[];
  services?: Item[];
  socialLinks?: Item[];
  projects?: Item[];
}

interface Section {
  table: string;
  required: string[];
  /** Identity of a file item, and of an existing row, for matching them up. */
  itemKey: (item: Item) => string;
  rowKey: (row: Item) => string;
  /** Second way to recognise an existing row, for when the key differs. */
  alsoMatches?: (item: Item, row: Item) => boolean;
  columns: (item: Item, index: number, context: Context) => Item;
}

interface Context {
  categoryIds: Map<string, string>;
}

const simplify = (text: string | null | undefined) => (text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const slugify = (text: string) => text.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
const companyKey = (text: string) => simplify(text.replace(/\b(pvt|private|ltd|limited|inc|llp|solutions?)\b\.?/gi, ''));
const skillKey = (text: string) =>
  text.toLowerCase().replace(/\(.*?\)/g, '').replace(/\.js\b/g, '').replace(/[^a-z0-9+#]/g, '');
const projectKey = (githubUrl: string | null | undefined, name: string) => repoKey(githubUrl) ?? simplify(name);
const visibility = (item: Item) => item.visibility ?? 'public';

export const SECTIONS: Record<string, Section> = {
  experience: {
    table: 'experience',
    required: ['company', 'role', 'startDate'],
    itemKey: (i) => companyKey(i.company),
    rowKey: (r) => companyKey(r.company),
    columns: (i, index) => ({
      company: i.company,
      role: i.role,
      start_date: i.startDate,
      end_date: i.endDate ?? null,
      is_current: Boolean(i.isCurrent),
      description: i.description ?? null,
      responsibilities: i.responsibilities ?? [],
      technologies: i.technologies ?? [],
      achievements: i.achievements ?? [],
      visibility: visibility(i),
      display_order: index,
    }),
  },
  education: {
    table: 'education',
    required: ['institution'],
    itemKey: (i) => `${simplify(i.institution)}:${simplify(i.degree)}`,
    rowKey: (r) => `${simplify(r.institution)}:${simplify(r.degree)}`,
    columns: (i, index) => ({
      institution: i.institution,
      degree: i.degree ?? null,
      field_of_study: i.fieldOfStudy ?? null,
      start_date: i.startDate ?? null,
      end_date: i.endDate ?? null,
      description: i.description ?? null,
      visibility: visibility(i),
      display_order: index,
    }),
  },
  skills: {
    table: 'skills',
    required: ['name', 'category'],
    itemKey: (i) => skillKey(i.name),
    rowKey: (r) => skillKey(r.name),
    columns: (i, index, { categoryIds }) => ({
      name: i.name,
      category_id: categoryIds.get(i.category),
      description: i.description ?? null,
      experience_level: i.level ?? null,
      years_experience: i.years ?? null,
      visibility: visibility(i),
      display_order: index,
    }),
  },
  certifications: {
    table: 'certifications',
    required: ['name', 'issuingOrganization'],
    itemKey: (i) => simplify(i.name),
    rowKey: (r) => simplify(r.name),
    columns: (i, index) => ({
      name: i.name,
      issuing_organization: i.issuingOrganization,
      description: i.description ?? null,
      issue_date: i.issueDate ?? null,
      expiration_date: i.expirationDate ?? null,
      credential_id: i.credentialId ?? null,
      credential_url: i.credentialUrl ?? null,
      visibility: visibility(i),
      display_order: index,
    }),
  },
  achievements: {
    table: 'achievements',
    required: ['title'],
    itemKey: (i) => simplify(i.title),
    rowKey: (r) => simplify(r.title),
    columns: (i, index) => ({
      title: i.title,
      description: i.description ?? null,
      date: i.date ?? null,
      category: i.category ?? 'achievement',
      url: i.url ?? null,
      visibility: visibility(i),
      display_order: index,
    }),
  },
  services: {
    table: 'services',
    required: ['name'],
    itemKey: (i) => simplify(i.name),
    rowKey: (r) => simplify(r.name),
    columns: (i, index) => ({
      name: i.name,
      short_description: i.shortDescription ?? null,
      detailed_description: i.detailedDescription ?? null,
      technologies: i.technologies ?? [],
      experience_level: i.level ?? null,
      availability: i.availability ?? 'available',
      service_url: i.serviceUrl ?? null,
      visibility: visibility(i),
      display_order: index,
    }),
  },
  socialLinks: {
    table: 'social_links',
    required: ['platform', 'url'],
    itemKey: (i) => simplify(i.platform),
    rowKey: (r) => simplify(r.platform),
    columns: (i, index) => ({ platform: i.platform, url: i.url, visibility: visibility(i), display_order: index }),
  },
  projects: {
    table: 'projects',
    required: ['name', 'shortDescription'],
    itemKey: (i) => projectKey(i.githubUrl, i.name),
    rowKey: (r) => projectKey(r.github_url, r.name),
    alsoMatches: (i, r) => simplify(i.name) === simplify(r.name) || slugify(i.name) === r.slug,
    columns: (i, index) => ({
      name: i.name,
      slug: i.slug ?? slugify(i.name),
      short_description: i.shortDescription,
      detailed_description: [i.detailedDescription, ...(i.storeLinks ?? [])].filter(Boolean).join('\n') || null,
      problem: i.problem ?? null,
      solution: i.solution ?? null,
      architecture: i.architecture ?? null,
      contribution: i.contribution ?? null,
      challenges: i.challenges ?? null,
      challenge_solutions: i.challengeSolutions ?? null,
      github_url: i.githubUrl ?? null,
      live_url: i.liveUrl ?? null,
      documentation_url: i.documentationUrl ?? null,
      aliases: i.aliases ?? [],
      status: i.status ?? 'completed',
      visibility: visibility(i),
      display_order: index,
    }),
  },
};

const SINGLETONS: Record<string, { table: string; required: string[]; columns: (item: Item) => Item }> = {
  profile: {
    table: 'profile',
    required: ['name', 'title', 'shortBio'],
    columns: (i) => ({
      name: i.name,
      title: i.title,
      short_bio: i.shortBio,
      long_bio: i.longBio ?? '',
      location: i.location ?? null,
      location_visibility: i.locationVisibility ?? 'private',
      email: i.email ?? null,
      email_visibility: i.emailVisibility ?? 'private',
      current_focus: i.currentFocus ?? null,
      professional_interests: i.professionalInterests ?? null,
    }),
  },
  personal: {
    table: 'personal_info',
    required: [],
    columns: (i) => ({
      gender: i.gender ?? null,
      date_of_birth: i.dateOfBirth ?? null,
      short_introduction: i.shortIntroduction ?? null,
      detailed_biography: i.detailedBiography ?? null,
      current_focus: i.currentFocus ?? null,
      interests: i.interests ?? null,
      hobbies: i.hobbies ?? null,
      languages: i.languages ?? [],
      personal_goals: i.personalGoals ?? null,
      professional_interests: i.professionalInterests ?? null,
      other_information: i.otherInformation ?? null,
      visibility: visibility(i),
    }),
  },
  career: {
    table: 'career_goals',
    required: [],
    columns: (i) => ({
      current_goal: i.currentGoal ?? null,
      target_roles: i.targetRoles ?? [],
      currently_learning: i.currentlyLearning ?? [],
      future_goals: i.futureGoals ?? null,
      preferred_work_type: i.preferredWorkType ?? null,
      preferred_project_types: i.preferredProjectTypes ?? null,
      professional_interests: i.professionalInterests ?? null,
      visibility: visibility(i),
    }),
  },
};

const SKILL_CATEGORIES = ['Programming Languages', 'Frontend', 'Backend', 'Mobile', 'Database', 'DevOps', 'Cloud', 'Tools', 'Other'];
const SKILL_LEVELS = ['beginner', 'intermediate', 'advanced', 'expert'];

/** Every problem in the file, in words that say what to fix. Empty means valid. */
export function findProblems(data: KnowledgeFile): string[] {
  const problems: string[] = [];
  const file = data as Record<string, any>;

  for (const [name, { required }] of Object.entries(SINGLETONS)) {
    if (!file[name]) continue;
    for (const field of required) if (!file[name][field]) problems.push(`${name}: "${field}" is missing`);
  }
  const born = file.personal?.dateOfBirth;
  if (born && (!/^\d{4}-\d{2}-\d{2}$/.test(born) || Number.isNaN(Date.parse(born)))) {
    problems.push('personal: dateOfBirth must look like 2002-12-08');
  }
  for (const [name, section] of Object.entries(SECTIONS)) {
    if (file[name] === undefined) continue;
    if (!Array.isArray(file[name])) {
      problems.push(`${name}: must be a list`);
      continue;
    }
    const seen = new Set<string>();
    file[name].forEach((item: Item, index: number) => {
      const label = `${name}[${index}] (${item.name ?? item.company ?? item.title ?? item.institution ?? item.platform ?? '?'})`;
      const missing = section.required.filter((field) => !item[field]);
      if (missing.length) return problems.push(`${label}: ${missing.join(', ')} missing`);
      const key = section.itemKey(item);
      if (seen.has(key)) problems.push(`${label}: listed twice`);
      seen.add(key);
      for (const field of ['startDate', 'endDate', 'date', 'issueDate', 'expirationDate']) {
        if (item[field] && (!/^\d{4}-\d{2}-\d{2}$/.test(item[field]) || Number.isNaN(Date.parse(item[field])))) {
          problems.push(`${label}: ${field} must look like 2026-05-05`);
        }
      }
    });
  }
  for (const skill of Array.isArray(file.skills) ? file.skills : []) {
    if (skill.category && !SKILL_CATEGORIES.includes(skill.category)) problems.push(`skill ${skill.name}: unknown category "${skill.category}"`);
    if (skill.level && !SKILL_LEVELS.includes(skill.level)) problems.push(`skill ${skill.name}: unknown level "${skill.level}"`);
  }
  for (const job of Array.isArray(file.experience) ? file.experience : []) {
    if (job.isCurrent && job.endDate) problems.push(`experience ${job.company}: a current job can't have an endDate`);
    if (!job.isCurrent && !job.endDate) problems.push(`experience ${job.company}: needs an endDate, or "isCurrent": true`);
  }
  return problems;
}

export function loadKnowledgeFile(): KnowledgeFile {
  // dist/database/ in the Docker image, src/database/ in local development.
  const candidates = [
    path.resolve(__dirname, '../../database/seed/knowledge.json'),
    path.resolve(__dirname, '../../../database/seed/knowledge.json'),
  ];
  const file = candidates.find((candidate) => fs.existsSync(candidate));
  if (!file) throw new Error(`Could not find knowledge.json. Tried:\n${candidates.join('\n')}`);
  return JSON.parse(fs.readFileSync(file, 'utf-8')) as KnowledgeFile;
}

const hashOf = (columns: Item) => createHash('sha256').update(JSON.stringify(columns)).digest('hex');

async function writeRow(client: PoolClient, table: string, columns: Item, id?: string): Promise<string> {
  const names = Object.keys(columns);
  const values = Object.values(columns);
  if (id) {
    // social_links and achievements have no updated_at column.
    const touch = ['social_links', 'achievements'].includes(table) ? '' : ', updated_at = now()';
    await client.query(
      `UPDATE ${table} SET ${names.map((n, i) => `${n} = $${i + 1}`).join(', ')}${touch} WHERE id = $${names.length + 1}`,
      [...values, id]
    );
    return id;
  }
  const { rows } = await client.query(
    `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    values
  );
  return rows[0].id;
}

async function writeProjectLists(client: PoolClient, projectId: string, item: Item) {
  await client.query('DELETE FROM project_features WHERE project_id = $1', [projectId]);
  await client.query('DELETE FROM project_technologies WHERE project_id = $1', [projectId]);
  for (const [index, feature] of ((item.features ?? []) as string[]).entries()) {
    await client.query('INSERT INTO project_features (project_id, feature, display_order) VALUES ($1, $2, $3)', [projectId, feature, index]);
  }
  for (const technology of (item.technologies ?? []) as string[]) {
    await client.query('INSERT INTO project_technologies (project_id, technology) VALUES ($1, $2)', [projectId, technology]);
  }
}

async function seedRecords(client: PoolClient, section: string) {
  const { rows } = await client.query('SELECT item_key, row_id, item_hash FROM seed_records WHERE section = $1', [section]);
  return new Map<string, { row_id: string; item_hash: string }>(rows.map((r) => [r.item_key, r]));
}

const saveRecord = (client: PoolClient, section: string, key: string, rowId: string, hash: string) =>
  client.query(
    `INSERT INTO seed_records (section, item_key, row_id, item_hash) VALUES ($1, $2, $3, $4)
     ON CONFLICT (section, item_key) DO UPDATE SET row_id = EXCLUDED.row_id, item_hash = EXCLUDED.item_hash, seeded_at = now()`,
    [section, key, rowId, hash]
  );

async function seedSection(client: PoolClient, name: string, items: Item[], context: Context, force: boolean) {
  const section = SECTIONS[name];
  const records = await seedRecords(client, name);
  const { rows: existing } = await client.query(`SELECT * FROM ${section.table}`);
  const claimed = new Set<string>(Array.from(records.values(), (r) => r.row_id));
  const result = { added: 0, updated: 0, unchanged: 0, removed: 0, hidden: 0 };

  for (const [index, item] of items.entries()) {
    const key = section.itemKey(item);
    const columns = section.columns(item, index, context);
    // Order alone is not a change worth overwriting an admin edit for.
    const hash = hashOf({ ...columns, display_order: 0, features: item.features, technologies: item.technologies });
    const record = records.get(key);
    const known = record && existing.find((row) => row.id === record.row_id);

    if (known && record.item_hash === hash && !force) {
      await client.query(`UPDATE ${section.table} SET display_order = $1 WHERE id = $2`, [index, known.id]);
      result.unchanged += 1;
      continue;
    }

    // First run for this item: take over a matching row added in /admin.
    const matches = known
      ? [known]
      : existing.filter(
          (row) => !claimed.has(row.id) && (section.rowKey(row) === key || Boolean(section.alsoMatches?.(item, row)))
        );
    const rowId = await writeRow(client, section.table, columns, matches[0]?.id);
    claimed.add(rowId);
    if (name === 'projects') await writeProjectLists(client, rowId, item);
    await saveRecord(client, name, key, rowId, hash);
    if (matches.length) result.updated += 1;
    else result.added += 1;

    // More rows for the same thing would give the agent two versions of a
    // fact. Hide them instead of deleting what someone typed in.
    for (const duplicate of matches.slice(1)) {
      await client.query(`UPDATE ${section.table} SET visibility = 'private' WHERE id = $1`, [duplicate.id]);
      result.hidden += 1;
    }
  }

  const keys = new Set(items.map(section.itemKey));
  for (const [key, record] of records) {
    if (keys.has(key)) continue;
    await client.query(`DELETE FROM ${section.table} WHERE id = $1`, [record.row_id]);
    await client.query('DELETE FROM seed_records WHERE section = $1 AND item_key = $2', [name, key]);
    result.removed += 1;
  }
  return result;
}

async function seedSingleton(client: PoolClient, name: string, item: Item, force: boolean): Promise<string> {
  const { table, columns } = SINGLETONS[name];
  const values = columns(item);
  const hash = hashOf(values);
  const record = (await seedRecords(client, name)).get('main');
  const { rows } = await client.query(`SELECT id FROM ${table} ORDER BY updated_at DESC LIMIT 1`);
  if (rows[0] && record?.item_hash === hash && !force) return 'unchanged';
  const id = await writeRow(client, table, values, rows[0]?.id);
  await saveRecord(client, name, 'main', id, hash);
  return rows[0] ? 'updated' : 'added';
}

/** Ties the extra repositories of a project to it and hides ignored ones. */
async function linkRepositories(data: KnowledgeFile) {
  for (const project of data.projects ?? []) {
    const main = repoKey(project.githubUrl);
    const extras = ((project.extraRepos ?? []) as string[]).map(repoKey);
    if (!main || !extras.length) continue;
    await pool.query(
      `UPDATE github_repositories SET linked_project_id = p.row_id
       FROM seed_records p WHERE p.section = 'projects' AND p.item_key = $1 AND lower(full_name) = ANY($2)`,
      [main, extras]
    );
  }
  const ignored = (data.ignoreRepos ?? []).map(repoKey);
  await pool.query('UPDATE github_repositories SET is_included = false WHERE lower(full_name) = ANY($1)', [ignored]);
}

export async function seedKnowledge(
  data: KnowledgeFile,
  options: { force?: boolean; skipGithub?: boolean } = {}
): Promise<void> {
  // Check everything before the first write.
  const problems = findProblems(data);
  if (problems.length) throw new Error(`knowledge.json has problems:\n- ${problems.join('\n- ')}`);

  const force = Boolean(options.force);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: categories } = await client.query('SELECT id, name FROM skill_categories');
    const context: Context = { categoryIds: new Map(categories.map((c) => [c.name, c.id])) };

    for (const name of Object.keys(SINGLETONS)) {
      const item = (data as Record<string, any>)[name];
      if (item) console.log(`${name}: ${await seedSingleton(client, name, item, force)}`);
    }
    for (const name of Object.keys(SECTIONS)) {
      const items = (data as Record<string, any>)[name];
      if (!items) continue;
      const result = await seedSection(client, name, items, context, force);
      console.log(
        `${name}: ${Object.entries(result).filter(([, n]) => n).map(([what, n]) => `${n} ${what}`).join(', ') || 'nothing to do'}`
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  // From here on the facts are saved. GitHub or the embedding model being
  // unreachable makes search less complete, but must not fail the deploy.
  if (data.githubUsername && !options.skipGithub) {
    try {
      const { synced } = await syncGithubRepos(data.githubUsername);
      console.log(`GitHub: ${synced} repositories synced`);
    } catch (err) {
      console.warn(`WARNING: GitHub sync failed, keeping the last synced data: ${(err as Error).message}`);
    }
  }
  await linkRepositories(data);
  try {
    const { indexed } = await reindexAllKnowledge();
    console.log(`Search index is up to date: ${JSON.stringify(indexed)}`);
  } catch (err) {
    console.warn(`WARNING: search index not updated: ${(err as Error).message}`);
  }
}

if (require.main === module) {
  seedKnowledge(loadKnowledgeFile(), {
    force: process.argv.includes('--force'),
    skipGithub: process.argv.includes('--skip-github'),
  })
    .then(() => {
      console.log('Seed complete.');
      process.exit(0);
    })
    .catch((err) => {
      console.error(`Seed failed: ${err.message}`);
      process.exit(1);
    });
}
