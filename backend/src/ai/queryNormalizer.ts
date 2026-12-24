/**
 * Cleans up what visitors really type - typos, chat shorthand, Hinglish and
 * half-typed words - before intent detection and vector search see it.
 * "hw mny projcts he hv" -> "how many projects he have", "exper" ->
 * "experience", "tabkit kya hai" -> "tabkit what is".
 *
 * The model always gets the visitor's original text as well, so a wrong
 * guess here can add extra context but can never hide the real question.
 */

const SHORTHAND: Record<string, string> = {
  // chat shorthand
  u: 'you', ur: 'your', r: 'are', hw: 'how', mny: 'many', hv: 'have', hav: 'have', hs: 'has',
  abt: 'about', abut: 'about', wat: 'what', wht: 'what', wt: 'what', wats: 'what is', whats: 'what is',
  wher: 'where', whr: 'where', wer: 'where', wen: 'when', whn: 'when', hwo: 'how', teh: 'the',
  pls: 'please', plz: 'please', tel: 'tell', shw: 'show', giv: 'give', knw: 'know', dos: 'does',
  n: 'and', nd: 'and', wrk: 'work', wrks: 'works', wrking: 'working', cmpny: 'company', cmp: 'company',
  comp: 'company', org: 'company', exp: 'experience', xp: 'experience', yr: 'years', yrs: 'years',
  edu: 'education', qual: 'qualification', clg: 'college', uni: 'university', proj: 'project',
  projs: 'projects', prjct: 'project', prjcts: 'projects', lang: 'language', langs: 'languages',
  tech: 'technology', techs: 'technologies', cert: 'certification', certs: 'certifications',
  loc: 'location', addr: 'location', mob: 'mobile', gh: 'github', db: 'database',
  cv: 'resume', js: 'javascript', ts: 'typescript', mongo: 'mongodb', k8s: 'kubernetes', rn: 'react native',
  // Hinglish
  kya: 'what', kyaa: 'what', kaun: 'who', kon: 'who', kaha: 'where', kahan: 'where', kidhar: 'where',
  kab: 'when', kaise: 'how', kitna: 'how many', kitne: 'how many', kitni: 'how many', kaunsa: 'which',
  konsa: 'which', kaunse: 'which', konse: 'which', hai: 'is', hain: 'are', tha: 'was', aur: 'and',
  naam: 'name', kaam: 'work', karta: 'does', karte: 'does', krta: 'does', krte: 'does', naukri: 'job', umar: 'age', umr: 'age', janamdin: 'birthday', dob: 'date of birth', bday: 'birthday',
  padhai: 'education', padhayi: 'education', padha: 'studied', uska: 'his', uske: 'his', uski: 'his',
  iska: 'his', iske: 'his', iski: 'his', banaya: 'built', banaye: 'built', banayi: 'built', banaya_hai: 'built',
  bare: 'about', baare: 'about', batao: 'tell me', btao: 'tell me', bata: 'tell me', dikhao: 'show me',
  rehta: 'lives', rahta: 'lives', rehte: 'lives', sampark: 'contact', aata: 'knows', aati: 'knows',
};

/** Words the intent rules look for. Unknown words are matched to these. */
const VOCABULARY = [
  'skills', 'skill', 'project', 'projects', 'experience', 'education', 'certification', 'certifications',
  'certificate', 'achievement', 'achievements', 'service', 'services', 'career', 'contact', 'github',
  'portfolio', 'university', 'college', 'degree', 'qualification', 'hobbies', 'hobby', 'interests',
  'technology', 'technologies', 'framework', 'frameworks', 'language', 'languages', 'database', 'databases',
  'backend', 'frontend', 'fullstack', 'devops', 'mobile', 'company', 'current', 'currently', 'working',
  'worked', 'works', 'developer', 'location', 'resume', 'linkedin', 'email', 'latest', 'recent', 'website',
  'application', 'applications', 'goals', 'learning', 'available', 'freelance', 'strongest', 'repository',
  'repositories', 'background', 'employer', 'studied', 'built', 'developed', 'biography', 'introduction',
  'javascript', 'typescript', 'python', 'react', 'angular', 'express', 'mongodb', 'mysql', 'postgresql',
  'gender', 'birthday', 'redis', 'docker', 'kubernetes', 'nginx', 'electron', 'webrtc',
];

/** Common words that sit close to a vocabulary word and must stay as typed. */
const COMMON = new Set(
  (`a an the i he she it we they him his her you your my me our their this that these those who what where when why how
  which is are was were be been am do does did done has have had can could will would should shall may might must not no yes
  and or but if so than then there here with without from into onto about for of on in at by to as up down out over under
  all any some each every more most many much few less least other another same such only just also even still again ever never
  tell show give list say see know knows find get got make made need want like love help please thanks thank hello hi hey ok okay
  good best great better nice cool new old big small first last next long short high low top real right left main full free open
  name names age live lives lived place city country state home house work job jobs role team time times day days week month year
  years date number numbers total count people person user users man boy guy friend life world thing things stuff way part
  word words work world read write reach react react's great create created creates creating code coder coding color app apps web site
  page link links call phone chat talk speak ask question answer reply text file files data game games play share save use uses used
  using run runs build builds start started stop end money price cost pay paid salary hire hired join offer school study student
  learn test tests exam course class book story stories news music movie food cook weather today tomorrow yesterday now later soon
  server service's bot agent robot smart hard easy fast slow quick between because while during after before since until both
  come came go goes going gone take took put set let lets look looking think thought feel mean means kind sort type types
  famous proper property hobbit scale still skull rest interest interesting interested explain describe detail details compare
  mail java node vue nest spring php html css linux git expo mern mevn socket remote salary notice period back post client clients
 male female age old born birth
  startup details detail near does prahlad singh
  difference different versus tool tools stack brief summary summarize summarise complete list`).split(/\s+/)
);

/** Optimal-string-alignment distance: a swapped pair of letters counts as one mistake. */
export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

const allowedMistakes = (length: number) => (length < 4 ? 0 : length < 6 ? 1 : length < 9 ? 2 : 3);

function correctWord(word: string): string {
  if (SHORTHAND[word]) return SHORTHAND[word];
  if (word.length < 4 || COMMON.has(word) || VOCABULARY.includes(word)) return word;

  // Half-typed word: "exper" -> "experience", "certif" -> "certification".
  const completed = VOCABULARY.find((v) => v.startsWith(word));
  if (completed) return completed;

  let best = word;
  let bestDistance = Infinity;
  for (const candidate of VOCABULARY) {
    if (candidate[0] !== word[0] && candidate[1] !== word[0]) continue;
    const distance = editDistance(word, candidate);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return bestDistance <= allowedMistakes(Math.min(word.length, best.length)) ? best : word;
}

export function normalizeQuestion(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/\b(node|react|vue|next|nest|express|three|chart|d3)[ .]?js\b/g, '$1')
    .replace(/(\p{L})\1{2,}/gu, '$1$1') // "helloooo" -> "helloo", "projecttts" -> "projectts"
    .replace(/[^\p{L}\p{M}\p{N}\s.+#/-]/gu, ' ')
    .split(/\s+/)
    .map((token) => token.replace(/^[.\-/]+|[.\-/]+$/g, ''))
    .filter(Boolean)
    .map((token) => (/^[a-z]+$/.test(token) ? correctWord(token) : token))
    .join(' ');
}

const KEYBOARD_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

function isKeyboardMash(word: string): boolean {
  if (/(.)\1{3,}/.test(word)) return true;
  if (/^(.{2,4})\1{1,}.{0,3}$/.test(word) && word.length >= 6) return true;
  for (const row of KEYBOARD_ROWS) {
    const reversed = [...row].reverse().join('');
    for (let i = 0; i + 4 <= row.length; i++) {
      if (word.includes(row.slice(i, i + 4)) || word.includes(reversed.slice(i, i + 4))) return true;
    }
  }
  if (word.length >= 4 && !/[aeiouy]/.test(word)) return true;
  return /[bcdfghjklmnpqrstvwxz]{5,}/.test(word);
}

/**
 * True when there is nothing to answer: only punctuation, digits or
 * keyboard mash. Deliberately strict - one readable word is enough to pass
 * the message on, and text in other scripts (Hindi etc.) always passes.
 */
export function isUnreadable(raw: string): boolean {
  if (!/\p{L}/u.test(raw)) return true;
  if (/[^\p{Script=Latin}\P{L}]/u.test(raw)) return false;

  const words = raw.toLowerCase().match(/[a-z]+/g) ?? [];
  if (!words.length) return false;
  return words.every((word) => {
    if (SHORTHAND[word] || COMMON.has(word) || VOCABULARY.includes(word)) return false;
    return correctWord(word) === word && isKeyboardMash(word);
  });
}
