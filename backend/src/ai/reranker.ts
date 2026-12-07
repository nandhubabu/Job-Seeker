import { cosineSimilarity, generateDeterministicEmbedding } from './embeddings';

export interface RerankInput {
  jobTitle: string;
  responsibilities: string[];
  jobDescription: string;
  candidateSummary: string;
  candidateExperiences: Array<{ title?: string; company?: string; highlights?: string[] }>;
  candidateProjects: Array<{ name: string; description: string; responsibilities: string[]; outcomes: string[] }>;
}

export interface RerankOutput {
  rerankScore: number; // 0 to 1
  matchingResponsibilities: Array<{ responsibility: string; matchedEvidence: string; similarity: number }>;
  relevantProjects: Array<{ name: string; reason: string; score: number }>;
}

/**
 * Cross-compare individual job responsibilities against candidate experience & projects
 * using dense semantic vectors and token overlap.
 */
export function rerankCandidateJobFit(input: RerankInput): RerankOutput {
  const candidateSnippets: Array<{ source: string; text: string; vec: number[] }> = [];

  if (input.candidateSummary) {
    candidateSnippets.push({
      source: 'Profile Summary',
      text: input.candidateSummary,
      vec: generateDeterministicEmbedding(input.candidateSummary),
    });
  }

  for (const exp of input.candidateExperiences) {
    const joined = [exp.title, exp.company, ...(exp.highlights || [])].filter(Boolean).join(' — ');
    if (joined) {
      candidateSnippets.push({
        source: `Experience: ${exp.title || 'Role'}`,
        text: joined,
        vec: generateDeterministicEmbedding(joined),
      });
    }
  }

  for (const proj of input.candidateProjects) {
    const joined = [proj.name, proj.description, ...proj.responsibilities, ...proj.outcomes].filter(Boolean).join(' — ');
    if (joined) {
      candidateSnippets.push({
        source: `Project: ${proj.name}`,
        text: joined,
        vec: generateDeterministicEmbedding(joined),
      });
    }
  }

  if (candidateSnippets.length === 0) {
    return { rerankScore: 0.2, matchingResponsibilities: [], relevantProjects: [] };
  }

  const targetResponsibilities =
    input.responsibilities.length > 0
      ? input.responsibilities.slice(0, 8)
      : input.jobDescription
          .split(/[.\n]+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 25)
          .slice(0, 5);

  const matchingResponsibilities: RerankOutput['matchingResponsibilities'] = [];
  let sumSim = 0;

  for (const resp of targetResponsibilities) {
    const rVec = generateDeterministicEmbedding(resp);
    let bestSim = 0;
    let bestSnippet = '';
    for (const snip of candidateSnippets) {
      const sim = cosineSimilarity(rVec, snip.vec);
      if (sim > bestSim) {
        bestSim = sim;
        bestSnippet = `[${snip.source}] ${snip.text.slice(0, 180)}`;
      }
    }
    sumSim += bestSim;
    if (bestSim >= 0.22) {
      matchingResponsibilities.push({
        responsibility: resp,
        matchedEvidence: bestSnippet,
        similarity: Number(bestSim.toFixed(3)),
      });
    }
  }

  const jobVec = generateDeterministicEmbedding(`${input.jobTitle}\n${input.jobDescription}`);
  const relevantProjects = input.candidateProjects
    .map((proj) => {
      const pText = `${proj.name} ${proj.description} ${proj.responsibilities.join(' ')} ${proj.outcomes.join(' ')}`;
      const score = cosineSimilarity(jobVec, generateDeterministicEmbedding(pText));
      return {
        name: proj.name,
        reason: proj.description.slice(0, 160) || proj.outcomes[0] || 'Relevant technical project',
        score: Number(score.toFixed(3)),
      };
    })
    .filter((p) => p.score >= 0.15)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  const avgSim = targetResponsibilities.length > 0 ? sumSim / targetResponsibilities.length : 0.35;
  const globalSim = cosineSimilarity(
    jobVec,
    generateDeterministicEmbedding(candidateSnippets.map((c) => c.text).join('\n'))
  );
  const rerankScore = Math.max(0, Math.min(1, avgSim * 0.6 + globalSim * 0.4));

  return {
    rerankScore: Number(rerankScore.toFixed(4)),
    matchingResponsibilities: matchingResponsibilities.slice(0, 6),
    relevantProjects,
  };
}
