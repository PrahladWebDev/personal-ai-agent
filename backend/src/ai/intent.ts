import { normalizeQuestion } from './queryNormalizer';

/**
 * Lightweight, dependency-free intent classifier. This decides WHICH
 * structured knowledge sections to pull into the prompt (see
 * rag/contextBuilder.ts) and whether the question needs an exact
 * database count/list rather than semantic retrieval.
 *
 * This is intentionally keyword/pattern based rather than an extra LLM
 * call: it needs to be fast, free, and - most importantly - reliable for
 * the "exact numbers" requirement. Multiple flags can be true at once:
 * "what's he best at" should pull skills + projects + experience.
 *
 * A missed intent is not fatal: a "core facts" section is always sent to
 * the model, whatever the classifier decides.
 */

export interface Intent {
  wantsProjects: boolean;
  wantsProjectCount: boolean;
  wantsProjectList: boolean;
  wantsLatestProject: boolean;
  wantsGithub: boolean;
  technologyFilter: string | null;
  wantsSkills: boolean;
  wantsExperience: boolean;
  wantsEducation: boolean;
  wantsCertifications: boolean;
  wantsAchievements: boolean;
  wantsServices: boolean;
  wantsPersonal: boolean;
  wantsCareer: boolean;
  wantsContact: boolean;
  wantsSocialLinks: boolean;
  isGeneralAbout: boolean;
  isBestOrStrongest: boolean;
  /** False when no rule matched, e.g. "more?" or "and the second one". */
  hasSignal: boolean;
}

const COUNT_WORDS = /\bhow many\b|\bnumber of\b|\bcount\b|\btotal\b/;
const LIST_WORDS = /\blist\b|\ball\b|\bshow me\b|\bwhich\b|\bwhat (projects|apps|things|applications|websites)\b/;

/**
 * Broad words a visitor may use and what they mean in a project's
 * technology list. Exact technology names ("redis", "spring boot") come
 * from the database, so they need no entry here.
 */
const TECHNOLOGY_GROUPS: Record<string, { ask: RegExp; match: RegExp }> = {
  mobile: { ask: /\bmobile\b|\bandroid\b|\bios\b|\bplay store\b/, match: /react native|expo|android|mobile app/i },
  desktop: { ask: /\bdesktop\b|\bwindows app\b|\bmicrosoft store\b/, match: /electron|desktop app|microsoft store/i },
  ai: { ask: /\bai\b|\bllm\b|\bmachine learning\b|\bml\b|\bgenai\b/, match: /gemini|groq|\bai\b|llm|\brag\b/i },
  'real-time': { ask: /\breal ?-?time\b|\bwebsockets?\b/, match: /socket\.?io|webrtc|websocket|peerjs|real-time/i },
  game: { ask: /\bgames?\b/, match: /\bgames?\b|puzzle/i },
  cli: { ask: /\bcli\b|\bterminal\b|\bcommand line\b/, match: /\bcli\b/i },
};

/** Names not found in any project still count as a technology question. */
const OTHER_TECHNOLOGIES =
  /\b(python|django|flask|angular|flutter|swift|kotlin|golang|rust|c\+\+|c#|\.net|dotnet|laravel|ruby|rails|graphql|docker|kubernetes|aws|azure|gcp|firebase|blockchain|cobol|svelte|terraform|jenkins|kafka|elasticsearch)(?![\w+#])/;

const baseName = (tech: string) =>
  tech.toLowerCase().replace(/\(.*?\)/g, '').replace(/\.js\b/g, '').replace(/\s+\d+(\.\d+)*$/, '').trim();

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function findTechnology(question: string, knownTechnologies: string[]): string | null {
  // Longest first, so "react native" wins over "react".
  const names = Array.from(new Set(knownTechnologies.map(baseName)))
    .filter((name) => name.length > 1)
    .sort((a, b) => b.length - a.length);
  const known = names.find((name) => new RegExp(`(^|[^\\w])${escapeRegExp(name)}($|[^\\w])`).test(question));
  // "github" is about his profile, not about the GitHub API.
  if (known && known !== 'github') return known;

  const other = question.match(OTHER_TECHNOLOGIES);
  if (other) return other[1];

  return Object.keys(TECHNOLOGY_GROUPS).find((key) => TECHNOLOGY_GROUPS[key].ask.test(question)) ?? null;
}

/** Tests one project's text or technology against the filter found above. */
export function technologyMatcher(filter: string): (technologies: string[], description: string) => boolean {
  const group = TECHNOLOGY_GROUPS[filter];
  if (group) return (technologies, description) => group.match.test(`${technologies.join(' | ')} | ${description}`);
  return (technologies) => {
    const whole = new RegExp(`(^|[^\\w])${escapeRegExp(filter)}($|[^\\w])`);
    return technologies.some((tech) => {
      const name = baseName(tech);
      // React must not match every React Native project's stack twice over.
      if (filter === 'react') return name === 'react';
      return whole.test(name);
    });
  };
}

export function classifyIntent(rawQuestion: string, knownTechnologies: string[] = []): Intent {
  const q = normalizeQuestion(rawQuestion);

  const wantsProjects =
    /\bprojects?\b|\bapps?\b|\bapplications?\b|\bbuilt\b|\bbuild\b|\bmade\b|\bdeveloped\b|\bcreated\b|\bportfolio\b|\bwebsites?\b|\bdemos?\b|\bgames?\b|\bpublished\b|\bshipped\b/.test(q);
  const wantsGithub = /\bgithub\b|\brepos?\b|\brepositor(y|ies)\b|\bsource code\b/.test(q);
  const technologyFilter = findTechnology(q, knownTechnologies);

  const wantsSkills =
    /\bskills?\b|\btech\b|\btechnolog(y|ies)\b|\bstack\b|\bprogramming\b|\bframeworks?\b|\bdatabases?\b|\bbackend\b|\bfrontend\b|\bdevops\b|\bfull ?stack\b|\bknows?\b.*\b(code|coding)\b|\bgood at\b/.test(q) ||
    technologyFilter !== null;

  const wantsExperience =
    /\bexperience\b|\bwork(s|ed|ing)?\b|\bcompan(y|ies)\b|\bjobs?\b|\bemploye[rd]s?\b|\bemployment\b|\bbackground\b|\bcurrent(ly)?\b|\brole\b|\bdesignation\b|\boffice\b|\bresume\b|\bhire\b/.test(q);

  const wantsEducation =
    /\beducation(al)?\b|\bstud(y|ied|ies|ent)\b|\bdegrees?\b|\buniversity\b|\bcollege\b|\bschool(ing)?\b(?! erp)|\bqualifications?\b|\bqualified\b|\bgraduat(e|ed|ion)\b|\bmca\b|\bbca\b|\bresume\b/.test(q);

  const wantsCertifications = /\bcertif(ications?|icates?|ied)\b|\bcredentials?\b/.test(q);
  const wantsAchievements = /\bachievements?\b|\bawards?\b|\bhonou?rs?\b|\bpublished\b|\baccomplish/.test(q);
  const wantsServices = /\bservices?\b|\bfreelanc(e|er|ing)\b|\bhire\b|\bavailable\b|\boffers?\b/.test(q);

  const isGeneralAbout =
    /^(tell me |give me |know )?(more )?(about |who is |who are |introduce |introduction|biography|summary|describe )(of )?(him|he|you|yourself|this (guy|person|developer)|prahlad( singh)?)?( to me| in short| briefly)?$/.test(q.trim()) ||
    /^(who|prahlad( singh)?|prahlad( singh)? (who|what) is|he (who|what) is)$/.test(q.trim());

  const wantsPersonal =
    isGeneralAbout ||
    // Asking about his home town by name: "is he from bareilly", "kya wo bareilly se hai"
    /\bbar[ei]+l+[iy]\b|\bbareilly\b|\bbhartaul\b|बरेली|भरतौल/i.test(rawQuestion) ||
    /\b(is|was) (he|prahlad( singh)?)( originally)? from\b|\bbelongs? (to|from)\b|\boriginally\b|\bhome ?town\b/.test(q) ||
    /\bhobb(y|ies)\b|\binterests?\b|\binterested\b|\blanguages?\b|\blives?\b|\bfrom where\b|\bwhere\b.*\bfrom\b|\blocation\b|\bbased\b|\bhometown\b|\bnative\b|\bcity\b|\babout (him|you|yourself)\b|\bname\b|\bbiography\b|\bintroduc/.test(q);

  const wantsCareer =
    /\bcareer\b|\bgoals?\b|\bfuture\b|\blearn(ing)?\b|\btarget role\b|\blooking for\b|\bopen to\b|\bavailable\b|\bhire\b|\bnotice period\b/.test(q);
  const wantsContact = /\bcontact\b|\be?mail\b|\breach\b|\bhire\b|\blinkedin\b|\bphone\b|\bconnect\b|\bmessage him\b/.test(q);
  const wantsSocialLinks = wantsContact || wantsGithub || /\btwitter\b|\bsocial\b|\blinks?\b|\bresume\b|\bportfolio\b|\bwebsite\b/.test(q);

  const isBestOrStrongest = /\bbest\b|\bstrongest\b|\bstrengths?\b|\bmost (skilled|experienced|proficient)\b|\bexpert(ise)?\b|\bgood at\b/.test(q);
  const wantsLatestProject = /\blatest\b|\brecent(ly)?\b|\bnewest\b|\blast\b/.test(q) && (wantsProjects || !wantsExperience);

  const flags = {
    wantsProjects: wantsProjects || wantsLatestProject || technologyFilter !== null || isBestOrStrongest,
    wantsProjectCount: (wantsProjects || wantsGithub) && COUNT_WORDS.test(q),
    wantsProjectList: (wantsProjects || wantsGithub) && (LIST_WORDS.test(q) || COUNT_WORDS.test(q)),
    wantsLatestProject,
    wantsGithub,
    wantsSkills: wantsSkills || isBestOrStrongest,
    wantsExperience: wantsExperience || isBestOrStrongest || isGeneralAbout,
    wantsEducation,
    wantsCertifications,
    wantsAchievements: wantsAchievements || wantsCertifications,
    wantsServices,
    wantsPersonal,
    wantsCareer,
    wantsContact,
    wantsSocialLinks,
    isGeneralAbout,
    isBestOrStrongest,
  };

  return { ...flags, technologyFilter, hasSignal: Object.values(flags).some(Boolean) };
}
