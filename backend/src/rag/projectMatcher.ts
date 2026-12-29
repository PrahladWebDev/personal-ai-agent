import type { UnifiedProject } from './knowledgeBase';
import { editDistance } from '../ai/queryNormalizer';

const compact = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Every name a visitor could reasonably use for a project. */
function namesFor(project: UnifiedProject): string[] {
  const names = [project.name, ...project.name.split(/\s+[-–—]\s+/), ...project.aliases];
  const slug = project.githubUrl?.replace(/\.git$/, '').split('/').pop();
  if (slug) names.push(slug);
  // https://chorpolice.prahladsingh.in -> "chorpolice"
  const host = project.liveUrl?.match(/^https?:\/\/([^/]+)/)?.[1].split('.') ?? [];
  const label = host.length > 2 ? host.find((part) => !['www', 'admin', 'api', 'app', 'apps', 'play'].includes(part)) : null;
  if (label && host[host.length - 2] !== label) names.push(label);
  return Array.from(new Set(names.map(compact))).filter((name) => name.length >= 4);
}

/**
 * Words that name a project but are also something else about him. "Is he from
 * Bareilly?" is about his home town, "his bareilly site" is about Bareilly 3D.
 */
const AMBIGUOUS = ['bareilly', 'bareli', 'बरेली'];
const ABOUT_A_PROJECT = /(^|[^\p{L}\p{N}])(3 ?d|map|model|project|site|website|web ?site|app|game|demo|link|code|repo|github|built|build|made|make|banaya|banayi|प्रोजेक्ट|वेबसाइट|साइट|ऐप|गेम|नक्शा|बनाया|बनाई)(?![\p{L}\p{N}])/iu;
const isAmbiguous = (word: string) => AMBIGUOUS.some((name) => editDistance(word, name) <= 1);

const allowedMistakes = (length: number) => (length < 6 ? 0 : length < 9 ? 1 : 2);

/**
 * Finds the projects a question names, ignoring spacing, case and small
 * typos: "gathlok", "chor police", "code base detectiv" all match. Compares
 * runs of 1-5 words with each known name.
 */
export function matchProjects(question: string, projects: UnifiedProject[]): UnifiedProject[] {
  const words = question.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const skipAmbiguous = !ABOUT_A_PROJECT.test(question);
  const runs = new Set<string>();
  for (let start = 0; start < words.length; start++) {
    for (let size = 1; size <= 5 && start + size <= words.length; size++) {
      const run = words.slice(start, start + size);
      if (skipAmbiguous && run.some(isAmbiguous)) continue;
      runs.add(run.join(''));
    }
  }

  const scored = projects
    .map((project) => {
      let best = Infinity;
      for (const name of namesFor(project)) {
        for (const run of runs) {
          const limit = allowedMistakes(name.length);
          if (Math.abs(run.length - name.length) > limit) continue;
          const distance = editDistance(run, name);
          if (distance <= limit) best = Math.min(best, distance);
        }
      }
      return { project, best };
    })
    .filter((entry) => entry.best < Infinity);

  // An exact name beats lookalikes ("brain vault" must not add "share vault").
  const exact = scored.filter((entry) => entry.best === 0);
  return (exact.length ? exact : scored).sort((a, b) => a.best - b.best).slice(0, 3).map((entry) => entry.project);
}
