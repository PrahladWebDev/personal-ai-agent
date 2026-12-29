import { isUnreadable, normalizeQuestion } from '../src/ai/queryNormalizer';
import { classifyIntent, technologyMatcher } from '../src/ai/intent';
import { matchProjects } from '../src/rag/projectMatcher';
import { sortByNewest, UnifiedProject } from '../src/rag/knowledgeBase';
import { totalExperience } from '../src/rag/contextBuilder';
import { createThinkFilter } from '../src/ai/thinkFilter';
import { findProblems, loadKnowledgeFile } from '../src/database/seedKnowledge';

const knowledge = loadKnowledgeFile();
const technologies = [
  ...knowledge.projects!.flatMap((p) => p.technologies),
  ...knowledge.skills!.map((s) => s.name),
];
const projects = knowledge.projects!.map((p, i) => ({
  id: String(i),
  name: p.name,
  aliases: p.aliases ?? [],
  githubUrl: p.githubUrl,
  liveUrl: p.liveUrl,
})) as UnifiedProject[];
const named = (q: string) => matchProjects(q, projects).map((p) => p.name);
const intent = (q: string) => classifyIntent(q, technologies);

describe('normalizeQuestion', () => {
  it.each([
    ['hw mny projcts he hv', 'how many projects he have'],
    ['wat is his exprience', 'what is his experience'],
    ['exper', 'experience'],
    ['skilss', 'skills'],
    ['certifcation', 'certification'],
    ['kaha kaam karta hai', 'where work does is'],
    ['contcat detials', 'contact detials'],
    ['who is he?', 'who is he'],
  ])('%s -> %s', (input, expected) => expect(normalizeQuestion(input)).toBe(expected));
});

it('leaves project names and technologies as typed', () => {
  for (const { name } of projects) {
    const words = name.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean).join(' ');
    if (name === 'Ho Payega Kya?') continue; // "kya" really is Hindi for "what"
    expect(normalizeQuestion(words)).toBe(words);
  }
});

describe('isUnreadable', () => {
  it.each(['asdfghjkl', '???', '12345', 'sdfsdfsdf', 'qwerty zxcvb', 'aaaaaaa', '....', '😀'])('rejects %s', (q) =>
    expect(isUnreadable(q)).toBe(true)
  );
  it.each(['exper', 'skils', 'hi', 'tabkit', 'mca', 'wht wrk', 'gathlok', 'उसका नाम क्या है', 'proj', 'job?', 'nginx', 'prahlad', 'x', 'asdf what skills'])(
    'accepts %s',
    (q) => expect(isUnreadable(q)).toBe(false)
  );
});

describe('classifyIntent', () => {
  it('does not mistake ordinary words for technologies', () => {
    // "interesting" contains "rest", "email" contains "ai", "good" contains "go".
    for (const q of ['tell me his most interesting projects', 'what is his email', 'good projects he made', 'what projects has he built']) {
      expect(intent(q).technologyFilter).toBeNull();
    }
  });
  it.each([
    ['java projects', 'java'],
    ['does he know docker', 'docker'],
    ['any react native apps?', 'react native'],
    ['node js work', 'node'],
    ['does he know cobol', 'cobol'],
    ['mobile apps', 'mobile'],
    ['spring boot', 'spring boot'],
  ])('%s -> %s', (q, tech) => expect(intent(q).technologyFilter).toBe(tech));

  it('reads typos, fragments and Hinglish', () => {
    expect(intent('hw mny projcts he hv').wantsProjectCount).toBe(true);
    expect(intent('exper').wantsExperience).toBe(true);
    expect(intent('kaha kaam karta hai').wantsExperience).toBe(true);
    expect(intent('kitne project banaye hai').wantsProjectCount).toBe(true);
    expect(intent('uski padhai').wantsEducation).toBe(true);
    expect(intent('latst projct').wantsLatestProject).toBe(true);
    expect(intent('curent compny').wantsExperience).toBe(true);
    expect(intent('who is prahlad').isGeneralAbout).toBe(true);
    for (const q of ['kya wo bareilly se hai?', 'is he from bareilly', 'क्या वे बरेली से हैं?', 'bareli ka hai kya', 'is he originally from up']) {
      expect(intent(q).wantsPersonal).toBe(true);
    }
  });
  it('reports when nothing matched', () => expect(intent('hmm ok').hasSignal).toBe(false));
});

describe('technologyMatcher', () => {
  it('matches whole names', () => {
    expect(technologyMatcher('java')(['JavaScript'], '')).toBe(false);
    expect(technologyMatcher('java')(['Java 21'], '')).toBe(true);
    expect(technologyMatcher('react')(['React Native'], '')).toBe(false);
    expect(technologyMatcher('react')(['React 18'], '')).toBe(true);
    expect(technologyMatcher('mobile')(['React Native'], '')).toBe(true);
  });
});

describe('matchProjects', () => {
  it.each([
    ['tabkit kya hai', ['Tabkit']],
    ['tell me about gathlok', ['GathaLok']],
    ['chor police', ['Chor Police Live']],
    ['code base detectiv', ['Codebase Detective']],
    ['brain vault', ['BrainVault']],
    ['share vault features', ['ShareVault']],
    ['foldd', ['Foldd - Wardrobe Manager']],
    ['wardrobe app', ['Foldd - Wardrobe Manager']],
    ['ansuljhi and matinee', ['Ansuljhi', 'Matinee']],
    ['bareilly 3d', ['Bareilly 3D']],
    ['his bareilly site', ['Bareilly 3D']],
    ['bareilly wala project kya hai', ['Bareilly 3D']],
    ['is he from bareilly', []],
    ['kya wo bareilly se hai', []],
    ['क्या वे बरेली से हैं', []],
    ['which city is he from, bareilly?', []],
    ['pdf jugad', ['PDF Jugaad']],
    ['what are his skills', []],
    ['which school did he go to', []],
    ['show me his portfolio', []],
  ])('%s', (q, expected) => expect(named(q).sort()).toEqual([...expected].sort()));
});

describe('totalExperience', () => {
  it('adds jobs up to today and counts overlaps once', () => {
    const today = new Date('2026-12-23');
    const jobs = [
      { start_date: '2026-05-05', end_date: null, is_current: true },
      { start_date: '2025-03-17', end_date: '2026-05-04' },
      { start_date: '2025-06-01', end_date: '2025-12-01' },
    ];
    expect(totalExperience(jobs, today)).toBe('1 year 9 months');
    expect(totalExperience([], today)).toBeNull();
  });
});

describe('createThinkFilter', () => {
  const run = (tokens: string[]) => {
    let out = '';
    const filter = createThinkFilter((t) => (out += t));
    tokens.forEach(filter.push);
    filter.end();
    return out;
  };
  it('removes thinking, even when tags are split across tokens', () => {
    expect(run(['<thi', 'nk>secret', ' plan</th', 'ink>\n\nHe works', ' at X.'])).toBe('He works at X.');
    expect(run(['a < b and ', '<b>bold</b>'])).toBe('a < b and <b>bold</b>');
    expect(run(['<think>never finished'])).toBe('');
  });
});

describe('knowledge.json', () => {
  it('is valid', () => expect(findProblems(knowledge)).toEqual([]));
  it('reports mistakes clearly', () => {
    const problems = findProblems({
      experience: [{ company: 'X', role: 'Dev', startDate: 'May 2026' }],
      skills: [{ name: 'React', category: 'Frontend' }, { name: 'React.js', category: 'Frontned' }],
    });
    expect(problems.join('\n')).toMatch(/startDate must look like/);
    expect(problems.join('\n')).toMatch(/needs an endDate/);
    expect(problems.join('\n')).toMatch(/listed twice/);
    expect(problems.join('\n')).toMatch(/unknown category "Frontned"/);
  });
});

describe('sortByNewest', () => {
  const p = (name: string, source: string, createdAt: string | null) => ({ name, source, createdAt }) as UnifiedProject;
  const names = (list: UnifiedProject[]) => sortByNewest(list).map((x) => x.name);
  it('keeps the listed order when only older projects have a GitHub date', () => {
    expect(names([p('Ansuljhi', 'manual', null), p('Picker', 'manual+github', '2026-09-26'), p('repo', 'github', '2026-09-30')])).toEqual(['Ansuljhi', 'Picker', 'repo']);
  });
  it('puts a brand-new repository first', () => {
    expect(names([p('Ansuljhi', 'manual+github', '2026-12-22'), p('new', 'github', '2026-12-30')])).toEqual(['new', 'Ansuljhi']);
  });
});
