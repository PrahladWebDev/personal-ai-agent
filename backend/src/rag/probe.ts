import { readFileSync } from 'fs';
import { chunkText } from './chunker';
import { labelled } from '../ai/embeddings';
import { normalizeQuestion } from '../ai/queryNormalizer';
(async () => {
  const { pipeline } = await import('@xenova/transformers');
  const mb = () => Math.round(process.memoryUsage().rss / 1048576);
  const M = process.argv[2]; const e = await pipeline('feature-extraction', M);
  console.log('PROBE', M, process.env.NODE_OPTIONS || '-', 'loaded', mb());
  const v = async (t: string, s: any) => (await e(labelled(M, t, s), { pooling: 'mean', normalize: true })).data as Float32Array;
  const d = JSON.parse(readFileSync('../database/seed/knowledge.json', 'utf8'));
  const ix: any[] = [];
  for (const p of d.projects) for (const t of chunkText([`Project: ${p.name}`, p.shortDescription, p.detailedDescription, `Key features: ${(p.features || []).join('; ')}`].join('\n'), 800, 100)) ix.push([p.name, await v(t, 'passage')]);
  for (const s of d.skills) ix.push(['s:' + s.name, await v(`Skill: ${s.name}\nCategory: ${s.category}`, 'passage')]);
  const qs = ['Which project is about folk tales and mythology?', 'Which app splits spending between friends?', 'does he know redis', 'लोककथाओं और पौराणिक कहानियों वाला प्रोजेक्ट कौन सा है?', 'video download karne ka tool hai kya?', 'throwaway email addresses', '-- unrelated', 'what is the weather in paris', 'write me a poem about the sea', 'capital of brazil', 'how do I cook rice', 'आज मौसम कैसा है?', 'who won the cricket match'];
  for (const q of qs) { const x = await v(normalizeQuestion(q), 'query'); const r = ix.map(([n, y]) => [n, y.reduce((s: number, a: number, k: number) => s + a * x[k], 0)]).sort((a: any, b: any) => b[1] - a[1]); console.log('PROBE', q, '|', [0, 1, 2, 3, 7, 20].map((i) => `${r[i][0]} ${r[i][1].toFixed(3)}`).join(', ')); }
  for (let i = 0; i < 200; i++) await v('where does he work ' + i, 'query');
  console.log('PROBE end', mb(), 'peak', Math.round(process.resourceUsage().maxRSS / 1024));
})().catch((x) => { console.log('PROBE fail', x.message); process.exit(1); });
