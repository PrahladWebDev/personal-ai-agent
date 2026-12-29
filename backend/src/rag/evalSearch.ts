import { readFileSync } from 'fs';
import path from 'path';
import { chunkText } from './chunker';
import { normalizeQuestion } from '../ai/queryNormalizer';
import { labelled } from '../ai/embeddingModels';

/**
 * Compares embedding models on the real knowledge file: does the right fact
 * come up when a visitor asks? No database, no Groq key.
 *
 *   npm run eval:search                       (old model against the new one)
 *   npm run eval:search -- Xenova/some-model  (any others, 384-dim or not)
 *
 * Questions never name the project, because named projects are found without
 * embeddings (projectMatcher.ts). Hindi and Hinglish ones ask the same thing
 * as the English one, so the columns can be compared.
 */
const MODELS = ['Xenova/all-MiniLM-L6-v2', 'Xenova/multilingual-e5-small'];
const LANGUAGES = ['English', 'Hindi', 'Hinglish'] as const;

/** [the item that answers it, English, Hindi, Hinglish] */
const QUESTIONS: [string, string, string, string][] = [
  ['Dabba Mail', 'Did he make something for throwaway email addresses?', 'क्या उन्होंने अस्थायी ईमेल पते के लिए कुछ बनाया है?', 'kya usne temporary email ke liye kuch banaya hai?'],
  ['GathaLok', 'Which project is about folk tales and mythology?', 'लोककथाओं और पौराणिक कहानियों वाला प्रोजेक्ट कौन सा है?', 'lok kathao aur pauranik kahaniyo wala project konsa hai?'],
  ['School ERP', 'Has he built software for managing a school?', 'क्या उन्होंने स्कूल चलाने का सॉफ्टवेयर बनाया है?', 'school manage karne ka software banaya hai kya?'],
  ['Foldd - Wardrobe Manager', 'Is there an app that helps me choose clothes to wear?', 'क्या कपड़े चुनने में मदद करने वाला कोई ऐप है?', 'kapde choose karne wala koi app hai?'],
  ['Expense Tracker', 'Which app splits spending between friends?', 'दोस्तों के बीच खर्च बांटने वाला ऐप कौन सा है?', 'dosto ke beech kharcha baantne wala app konsa hai?'],
  ['Assessment Platform', 'Did he build anything for taking exams online?', 'क्या उन्होंने ऑनलाइन परीक्षा के लिए कुछ बनाया है?', 'online exam ke liye kuch banaya hai?'],
  ['Chor Police Live', 'Which game is played with friends on a video call?', 'वीडियो कॉल पर दोस्तों के साथ कौन सा खेल खेला जाता है?', 'video call pe dosto ke sath konsa game khelte hai?'],
  ['Ansuljhi', 'Which site is about unsolved mysteries?', 'अनसुलझे रहस्यों वाली वेबसाइट कौन सी है?', 'ansuljhe rahasya wali website konsi hai?'],
  ['ShareVault', 'How can I send a file with a link that expires?', 'ऐसी फ़ाइल कैसे भेजूं जिसका लिंक कुछ समय बाद बंद हो जाए?', 'file kaise bheju jiska link expire ho jaye?'],
  ['InterviewVault', 'What did he make to prepare for job interviews?', 'नौकरी के इंटरव्यू की तैयारी के लिए उन्होंने क्या बनाया?', 'interview ki taiyari ke liye kya banaya hai?'],
  ['Clipboard Cloud', 'Can I copy on my phone and paste on my laptop?', 'क्या मैं फोन पर कॉपी करके लैपटॉप पर पेस्ट कर सकता हूं?', 'phone pe copy karke laptop pe paste kar sakte hai?'],
  ['GrabVid', 'Is there a tool to download videos?', 'क्या वीडियो डाउनलोड करने का कोई टूल है?', 'video download karne ka tool hai kya?'],
  ['Tabkit', 'Which site has hundreds of free online tools?', 'सैकड़ों मुफ्त ऑनलाइन टूल वाली वेबसाइट कौन सी है?', 'free online tools wali website konsi hai?'],
  ['Random Person Picker', 'Which app picks a lucky draw winner?', 'लकी ड्रॉ का विजेता चुनने वाला ऐप कौन सा है?', 'lucky draw ka winner chunne wala app konsa hai?'],
  ['Bareilly 3D', 'Did he build a 3D map of his home town?', 'क्या उन्होंने अपने शहर का 3D नक्शा बनाया है?', 'apne shehar ka 3d map banaya hai kya?'],
  ['PDF Jugaad', 'How can I edit a PDF without uploading it anywhere?', 'बिना अपलोड किए PDF कैसे एडिट करूं?', 'pdf bina upload kiye kaise edit kare?'],
  ['About Me', 'Where is he from originally?', 'वे मूल रूप से कहां के रहने वाले हैं?', 'wo asal me kaha ka rehne wala hai?'],
  ['Career Goals', 'What kind of job is he looking for?', 'वे किस तरह की नौकरी ढूंढ रहे हैं?', 'usko kis type ki job chahiye?'],
  ['Education', 'Which university did he attend?', 'उन्होंने किस विश्वविद्यालय से पढ़ाई की?', 'usne konsi university se padhai ki?'],
  ['Experience', 'Which companies has he worked for?', 'उन्होंने किन कंपनियों में काम किया है?', 'usne kin companies me kaam kiya hai?'],
];

/** The same text reindexAll.ts builds for each kind of item. */
function loadChunks(): { item: string; text: string }[] {
  const data = JSON.parse(readFileSync(path.join(__dirname, '../../../database/seed/knowledge.json'), 'utf8'));
  const items: [string, unknown[]][] = [];
  for (const p of data.projects) {
    items.push([p.name, [
      `Project: ${p.name}`,
      p.aliases?.length && `Also called: ${p.aliases.join(', ')}`,
      p.shortDescription,
      p.detailedDescription,
      p.technologies?.length && `Technologies: ${p.technologies.join(', ')}`,
      p.features?.length && `Key features: ${p.features.join('; ')}`,
      p.githubUrl && `GitHub: ${p.githubUrl}`,
      p.liveUrl && `Live demo: ${p.liveUrl}`,
    ]]);
  }
  for (const s of data.skills) items.push(['Skills', [`Skill: ${s.name}`, s.category && `Category: ${s.category}`, s.description]]);
  for (const e of data.experience) {
    items.push(['Experience', [
      `${e.role} at ${e.company}`,
      e.description,
      e.responsibilities?.length && `Responsibilities: ${e.responsibilities.join('; ')}`,
      e.technologies?.length && `Technologies: ${e.technologies.join(', ')}`,
      e.achievements?.length && `Achievements: ${e.achievements.join('; ')}`,
    ]]);
  }
  for (const e of data.education) items.push(['Education', [`${e.degree} at ${e.institution}`, e.description]]);
  for (const a of data.achievements) items.push(['Achievements', [`${a.category}: ${a.title}`, a.description]]);
  const me = data.personal, goal = data.career;
  items.push(['About Me', [me.shortIntroduction, me.detailedBiography, `Current focus: ${me.currentFocus}`, `Interests: ${me.interests}`, `Languages spoken: ${me.languages.join(', ')}`, me.otherInformation]]);
  items.push(['Career Goals', [`Current goal: ${goal.currentGoal}`, `Target roles: ${goal.targetRoles.join(', ')}`, `Currently learning: ${goal.currentlyLearning.join(', ')}`, `Preferred work type: ${goal.preferredWorkType}`]]);
  return items.flatMap(([item, lines]) => chunkText(lines.filter(Boolean).join('\n'), 800, 100).map((text) => ({ item, text })));
}

async function main() {
  const { pipeline } = await import('@xenova/transformers');
  const chunks = loadChunks();
  const models = process.argv.slice(2).length ? process.argv.slice(2) : MODELS;
  const known = new Set(chunks.map((c) => c.item));
  const lost = QUESTIONS.filter(([item]) => !known.has(item)).map(([item]) => item);
  if (lost.length) throw new Error(`Not in knowledge.json any more: ${lost.join(', ')}`);
  console.log(`${QUESTIONS.length} questions in ${LANGUAGES.length} languages, ${chunks.length} chunks\n`);

  for (const model of models) {
    const embed = await pipeline('feature-extraction', model);
    const vector = async (text: string, side: 'query' | 'passage') => (await embed(labelled(model, text, side), { pooling: 'mean', normalize: true })).data as Float32Array;
    const index: Float32Array[] = [];
    for (const chunk of chunks) index.push(await vector(chunk.text, 'passage'));

    console.log(model);
    for (const [column, language] of LANGUAGES.entries()) {
      let first = 0, topFour = 0;
      const missed: string[] = [];
      for (const [item, ...asked] of QUESTIONS) {
        const q = await vector(normalizeQuestion(asked[column]), 'query');
        const ranked = index
          .map((v, i) => ({ item: chunks[i].item, score: v.reduce((sum, x, k) => sum + x * q[k], 0) }))
          .sort((a, b) => b.score - a.score);
        const place = ranked.findIndex((r) => r.item === item) + 1;
        if (place === 1) first += 1;
        if (place <= 4) topFour += 1; // a question with a clear intent gets 4 chunks
        else missed.push(`${item} (#${place})`);
      }
      console.log(`  ${language.padEnd(9)} right answer first: ${first}/${QUESTIONS.length}   in the top 4: ${topFour}/${QUESTIONS.length}${missed.length ? `   missed: ${missed.join(', ')}` : ''}`);
    }
    console.log(`  memory: ${Math.round(process.memoryUsage().rss / 1048576)} MB\n`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
