import { Intent } from '../ai/intent';
import { StructuredSection } from './promptBuilder';
import * as kb from './knowledgeBase';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '2025-03-17' -> '17 Mar 2025' */
export function fmtDate(d: string | null | undefined): string {
  const match = d?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}` : '';
}

const fmtMonth = (d: string | null | undefined) => fmtDate(d).replace(/^\d+ /, '');

/** A job counts as current when it is marked so, or when it has no end date. */
const isCurrentJob = (e: any) => Boolean(e.is_current) || (!e.end_date && Boolean(e.start_date));

function jobRange(e: any): string {
  const end = isCurrentJob(e) ? 'Present' : fmtDate(e.end_date);
  return [fmtDate(e.start_date), end].filter(Boolean).join(' - ');
}

function educationLine(e: any): string {
  const range = [fmtMonth(e.start_date), fmtMonth(e.end_date)].filter(Boolean).join(' - ');
  const subject = [e.degree, e.field_of_study ? `in ${e.field_of_study}` : ''].filter(Boolean).join(' ');
  return `${subject ? `${subject} at ` : ''}${e.institution}${range ? ` (${range})` : ''}`;
}

/** Today in India, where he lives; the server clock runs on UTC. */
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

/** Full years between two 'YYYY-MM-DD' dates. */
export function ageOn(born: string, today: string): number {
  const years = Number(today.slice(0, 4)) - Number(born.slice(0, 4));
  return today.slice(5, 10) < born.slice(5, 10) ? years - 1 : years;
}

/** Total time worked, counted up to today, with overlapping jobs counted once. */
export function totalExperience(jobs: any[], today = new Date()): string | null {
  const spans = jobs
    .filter((e) => e.start_date)
    .map((e) => [Date.parse(e.start_date), isCurrentJob(e) ? today.getTime() : Date.parse(e.end_date)])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let coveredUntil = 0;
  for (const [start, end] of spans) {
    total += Math.max(0, end - Math.max(start, coveredUntil));
    coveredUntil = Math.max(coveredUntil, end);
  }
  const months = Math.floor(total / (30.4375 * 24 * 3600 * 1000));
  if (months < 1) return null;
  const years = Math.floor(months / 12);
  return [years ? `${years} year${years > 1 ? 's' : ''}` : '', months % 12 ? `${months % 12} month${months % 12 > 1 ? 's' : ''}` : '']
    .filter(Boolean)
    .join(' ');
}

function projectLine(p: kb.UnifiedProject): string {
  const parts = [
    `- ${p.name}`,
    p.description ? `— ${p.description}` : '',
    p.technologies.length ? `(Technologies: ${p.technologies.slice(0, 8).join(', ')})` : '',
    p.liveUrl ? `[Live: ${p.liveUrl}]` : '',
  ];
  return parts.filter(Boolean).join(' ');
}

function projectDetails(p: kb.UnifiedProject): string {
  return [
    p.description,
    p.details && p.details !== p.description ? p.details : '',
    p.features.length ? `Features:\n${p.features.map((f) => `- ${f}`).join('\n')}` : '',
    p.technologies.length ? `Technologies: ${p.technologies.join(', ')}` : '',
    p.liveUrl ? `Live: ${p.liveUrl}` : '',
    p.githubUrl ? `GitHub: ${p.githubUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * The facts people ask about most, sent with every question. Because of
 * this section a typo or an unusual wording that matches no intent rule
 * still gets a correct answer instead of "I don't have that information".
 */
async function buildCoreFacts(projects: kb.UnifiedProject[]): Promise<StructuredSection> {
  const [profile, personal, jobs, education, career, links] = await Promise.all([
    kb.getProfile(false),
    kb.getPersonalInfo(false),
    kb.getExperience(false),
    kb.getEducation(false),
    kb.getCareerGoals(false),
    kb.getSocialLinks(false),
  ]);

  const current = jobs.filter(isCurrentJob);
  const previous = jobs.filter((e: any) => !isCurrentJob(e));
  const experience = totalExperience(jobs);
  const newest = kb.sortByNewest(projects)[0];

  const lines = [
    `Today's date: ${fmtDate(todayIso())}`,
    profile?.name ? `Name: ${profile.name}` : '',
    profile?.title ? `Title: ${profile.title}` : '',
    profile?.short_bio ? `Summary: ${profile.short_bio}` : '',
    profile?.location ? `Location: ${profile.location}` : '',
    ...current.map((e: any) => `Current job: ${e.role} at ${e.company} (${jobRange(e)})`),
    ...previous.map((e: any) => `Previous job: ${e.role} at ${e.company} (${jobRange(e)})`),
    experience ? `Total professional experience as of today: ${experience}` : '',
    ...education.map((e: any) => `Education: ${educationLine(e)}`),
    personal?.gender ? `Gender: ${personal.gender}` : '',
    personal?.date_of_birth
      ? `Date of birth: ${fmtDate(personal.date_of_birth)} (age ${ageOn(personal.date_of_birth, todayIso())} today)`
      : '',
    personal?.languages?.length ? `Languages spoken: ${personal.languages.join(', ')}` : '',
    career?.current_goal ? `Availability: ${career.current_goal}` : '',
    projects.length ? `Projects (${projects.length} in total): ${projects.map((p) => p.name).join(', ')}` : '',
    newest ? `Latest project: ${[newest.name, newest.description, newest.liveUrl ?? newest.githubUrl].filter(Boolean).join(' | ')}` : '',
    profile?.email ? `Email: ${profile.email}` : '',
    ...links.map((l: any) => `${l.platform}: ${l.url}`),
  ];

  return { title: 'EXACT DATA: Core Facts', content: lines.filter(Boolean).join('\n') };
}

/**
 * Builds the structured (non-vector) portion of the prompt context based
 * on which knowledge sections the classified intent says are relevant.
 * Every section that is included is either fully populated or explicitly
 * states it is empty - the model is never left to guess why a section is
 * missing (see promptBuilder rule 2).
 */
export async function buildStructuredContext(
  intent: Intent,
  allProjects: kb.UnifiedProject[],
  namedProjects: kb.UnifiedProject[]
): Promise<StructuredSection[]> {
  const sections: StructuredSection[] = [await buildCoreFacts(allProjects)];

  // --- Projects the visitor named ---
  for (const project of namedProjects) {
    sections.push({ title: `Project: ${project.name}`, content: projectDetails(project) });
  }

  // --- Latest project, in full ---
  if (intent.wantsLatestProject && !namedProjects.length) {
    const recent = kb.sortByNewest(allProjects).slice(0, 3);
    if (recent.length) {
      sections.push({ title: `Latest project: ${recent[0].name}`, content: projectDetails(recent[0]) });
      sections.push({ title: 'Other recent projects, newest first', content: recent.slice(1).map(projectLine).join('\n') || '(None.)' });
    }
  }

  // --- Projects by technology / all projects (with exact counts when asked) ---
  if (intent.wantsProjectCount) {
    const counts = await kb.getProjectCounts(false, allProjects);
    sections.push({
      title: 'EXACT DATA: Project Counts',
      content: [
        `Total projects: ${counts.totalUniqueProjects}`,
        `Documented projects: ${counts.portfolioProjects}`,
        `Other public GitHub repositories, not documented as projects: ${counts.githubOnlyRepositories}`,
      ].join('\n'),
    });
  }

  if (intent.technologyFilter) {
    const matching = kb.filterProjectsByTechnology(allProjects, intent.technologyFilter);
    sections.push({
      title: `EXACT DATA: Projects using "${intent.technologyFilter}" (${matching.length})`,
      content: matching.length ? matching.map(projectLine).join('\n') : `No project lists "${intent.technologyFilter}".`,
    });
  } else if ((intent.wantsProjects || intent.wantsGithub) && !namedProjects.length && !(intent.wantsLatestProject && !intent.wantsProjectList)) {
    sections.push({
      title: `All projects (${allProjects.length})`,
      content: allProjects.length ? allProjects.map(projectLine).join('\n') : '(No projects are listed.)',
    });
  }

  // --- Skills / Tech stack ---
  if (intent.wantsSkills && !(namedProjects.length && !intent.technologyFilter)) {
    const skills = await kb.getSkills(false);
    const byCategory = new Map<string, string[]>();
    for (const s of skills as any[]) {
      const notes = [s.experience_level, s.years_experience ? `${s.years_experience} years` : ''].filter(Boolean).join(', ');
      const category = s.category_name || 'Other';
      byCategory.set(category, [...(byCategory.get(category) ?? []), notes ? `${s.name} [${notes}]` : s.name]);
    }
    sections.push({
      title: 'EXACT DATA: Skills & Technologies (complete list)',
      content: byCategory.size
        ? Array.from(byCategory, ([category, names]) => `- ${category}: ${names.join(', ')}`).join('\n')
        : 'No skills are currently listed in the profile.',
    });
  }

  // --- Experience ---
  if (intent.wantsExperience) {
    const exp = await kb.getExperience(false);
    sections.push({
      title: 'Work Experience',
      content: exp.length
        ? exp
            .map((e: any) =>
              [
                `- ${e.role} at ${e.company} (${jobRange(e)})`,
                e.description ? `  ${e.description}` : '',
                e.responsibilities?.length ? `  Responsibilities: ${e.responsibilities.join('; ')}` : '',
                e.technologies?.length ? `  Technologies: ${e.technologies.join(', ')}` : '',
                e.achievements?.length ? `  Achievements: ${e.achievements.join('; ')}` : '',
              ]
                .filter(Boolean)
                .join('\n')
            )
            .join('\n')
        : 'No work experience is currently listed in the profile.',
    });
  }

  // --- Education ---
  if (intent.wantsEducation) {
    const edu = await kb.getEducation(false);
    sections.push({
      title: 'Education',
      content: edu.length
        ? edu.map((e: any) => `- ${educationLine(e)}${e.description ? `\n  ${e.description}` : ''}`).join('\n')
        : 'No education history is currently listed in the profile.',
    });
  }

  // --- Certifications ---
  if (intent.wantsCertifications) {
    const certs = await kb.getCertifications(false);
    sections.push({
      title: `EXACT DATA: Certifications (${certs.length})`,
      content: certs.length
        ? certs
            .map(
              (c: any) =>
                `- ${c.name} — ${c.issuing_organization}${c.issue_date ? ` (issued ${fmtDate(c.issue_date)})` : ''}${c.expiration_date ? `, expires ${fmtDate(c.expiration_date)}` : ''}${c.credential_url ? ` [${c.credential_url}]` : ''}`
            )
            .join('\n')
        : 'No certifications are currently listed in the profile.',
    });
  }

  // --- Achievements (awards etc., separate from certifications) ---
  if (intent.wantsAchievements) {
    const achievements = (await kb.getAchievements(false)).filter((a: any) => a.category !== 'certification');
    sections.push({
      title: 'Achievements & Awards',
      content: achievements.length
        ? achievements
            .map((a: any) => `- ${a.title}${a.date ? ` (${fmtDate(a.date)})` : ''}${a.description ? `: ${a.description}` : ''}${a.url ? ` [${a.url}]` : ''}`)
            .join('\n')
        : 'No additional achievements or awards are currently listed.',
    });
  }

  // --- Services ---
  if (intent.wantsServices) {
    const services = await kb.getServices(false);
    sections.push({
      title: 'Services Offered',
      content: services.length
        ? services
            .map(
              (s: any) =>
                `- ${s.name}: ${s.short_description || ''}${s.technologies?.length ? ` (Technologies: ${s.technologies.join(', ')})` : ''}${s.availability ? ` [Availability: ${s.availability}]` : ''}`
            )
            .join('\n')
        : 'No separate services are listed. See "Availability" and the contact details in Core Facts.',
    });
  }

  // --- Personal / About ---
  if (intent.wantsPersonal) {
    const [personal, profile] = await Promise.all([kb.getPersonalInfo(false), kb.getProfile(false)]);
    const lines = [
      profile?.long_bio,
      profile?.current_focus ? `Current focus: ${profile.current_focus}` : '',
      personal?.detailed_biography,
      personal?.interests ? `Interests: ${personal.interests}` : '',
      personal?.hobbies ? `Hobbies: ${personal.hobbies}` : '',
      personal?.personal_goals ? `Personal goals: ${personal.personal_goals}` : '',
      personal?.other_information,
    ].filter(Boolean);
    sections.push({
      title: 'Personal / About',
      content: lines.length ? lines.join('\n') : 'No personal information is listed beyond the core facts.',
    });
  }

  // --- Career goals ---
  if (intent.wantsCareer) {
    const career = await kb.getCareerGoals(false);
    const lines = career
      ? [
          career.current_goal ? `Current goal: ${career.current_goal}` : '',
          career.target_roles?.length ? `Target roles: ${career.target_roles.join(', ')}` : '',
          career.currently_learning?.length ? `Currently learning: ${career.currently_learning.join(', ')}` : '',
          career.future_goals ? `Future goals: ${career.future_goals}` : '',
          career.preferred_work_type ? `Preferred work type: ${career.preferred_work_type}` : '',
        ].filter(Boolean)
      : [];
    sections.push({
      title: 'Career Goals',
      content: lines.length ? lines.join('\n') : 'No career goals are currently listed in the profile.',
    });
  }

  return sections;
}
