export type SkillCategory =
  | 'programming'
  | 'frameworks'
  | 'databases'
  | 'cloud'
  | 'devops'
  | 'testing'
  | 'ai_ml'
  | 'tools'
  | 'embedded'
  | 'general';

export interface SkillDefinition {
  canonical: string;
  category: SkillCategory;
  aliases: string[];
  related: string[];
}

export const SKILL_CATALOG: SkillDefinition[] = [
  // Programming languages
  { canonical: 'Python', category: 'programming', aliases: ['python3', 'py'], related: ['JavaScript', 'TypeScript', 'Go'] },
  { canonical: 'TypeScript', category: 'programming', aliases: ['ts'], related: ['JavaScript'] },
  { canonical: 'JavaScript', category: 'programming', aliases: ['js', 'es6', 'ecmascript'], related: ['TypeScript'] },
  { canonical: 'Java', category: 'programming', aliases: ['jdk', 'java8', 'java11', 'java17', 'java21'], related: ['Kotlin', 'C#'] },
  { canonical: 'Go', category: 'programming', aliases: ['golang'], related: ['Rust', 'Python'] },
  { canonical: 'Rust', category: 'programming', aliases: ['rustlang'], related: ['C++', 'Go'] },
  { canonical: 'C++', category: 'programming', aliases: ['cpp', 'c/c++'], related: ['C', 'Rust'] },
  { canonical: 'C', category: 'programming', aliases: ['c language'], related: ['C++', 'Embedded C'] },
  { canonical: 'C#', category: 'programming', aliases: ['csharp', 'c-sharp'], related: ['.NET', 'Java'] },
  { canonical: 'HTML5', category: 'programming', aliases: ['html'], related: ['CSS3', 'React'] },
  { canonical: 'CSS3', category: 'programming', aliases: ['css'], related: ['Tailwind CSS', 'HTML5'] },
  { canonical: 'SQL', category: 'programming', aliases: ['structured query language', 't-sql', 'pl/sql'], related: ['PostgreSQL', 'MySQL'] },
  { canonical: 'Bash', category: 'programming', aliases: ['shell', 'shell scripting', 'sh', 'zsh'], related: ['Linux'] },

  // Frameworks & Libraries
  { canonical: 'React', category: 'frameworks', aliases: ['reactjs', 'react.js'], related: ['Next.js', 'Vue.js', 'Angular'] },
  { canonical: 'Next.js', category: 'frameworks', aliases: ['nextjs', 'next'], related: ['React', 'Node.js'] },
  { canonical: 'Vue.js', category: 'frameworks', aliases: ['vue', 'vuejs'], related: ['React', 'Angular'] },
  { canonical: 'Angular', category: 'frameworks', aliases: ['angularjs'], related: ['React', 'Vue.js'] },
  { canonical: 'Node.js', category: 'frameworks', aliases: ['nodejs', 'node'], related: ['Express.js', 'NestJS', 'TypeScript'] },
  { canonical: 'Express.js', category: 'frameworks', aliases: ['express', 'expressjs'], related: ['Node.js', 'Fastify', 'NestJS', 'FastAPI'] },
  { canonical: 'Socket.io', category: 'frameworks', aliases: ['websockets'], related: ['Node.js', 'Express.js'] },
  { canonical: 'Zustand', category: 'frameworks', aliases: ['redux'], related: ['React'] },
  { canonical: 'NestJS', category: 'frameworks', aliases: ['nest'], related: ['Express.js', 'Node.js', 'TypeScript'] },
  { canonical: 'FastAPI', category: 'frameworks', aliases: ['fast api'], related: ['Flask', 'Django', 'Express.js'] },
  { canonical: 'Flask', category: 'frameworks', aliases: [], related: ['FastAPI', 'Django'] },
  { canonical: 'Django', category: 'frameworks', aliases: ['django rest framework', 'drf'], related: ['FastAPI', 'Flask'] },
  { canonical: 'Spring Boot', category: 'frameworks', aliases: ['spring', 'spring framework'], related: ['Java', 'Micronaut'] },
  { canonical: '.NET', category: 'frameworks', aliases: ['dotnet', 'asp.net', 'asp.net core'], related: ['C#'] },
  { canonical: 'Tailwind CSS', category: 'frameworks', aliases: ['tailwindcss', 'tailwind'], related: ['CSS3', 'React'] },
  { canonical: 'GraphQL', category: 'frameworks', aliases: ['apollo graphql'], related: ['REST API'] },
  { canonical: 'REST API', category: 'frameworks', aliases: ['restful', 'rest apis', 'restful apis', 'rest'], related: ['GraphQL', 'OpenAPI'] },
  { canonical: 'Microservices', category: 'frameworks', aliases: ['microservice architecture'], related: ['Docker', 'REST API'] },
  { canonical: 'Pandas', category: 'frameworks', aliases: [], related: ['NumPy', 'Polars'] },
  { canonical: 'NumPy', category: 'frameworks', aliases: ['numpy'], related: ['Pandas', 'SciPy'] },

  // Databases
  { canonical: 'PostgreSQL', category: 'databases', aliases: ['postgres', 'psql', 'pgvector'], related: ['MySQL', 'SQLite', 'SQL'] },
  { canonical: 'MySQL', category: 'databases', aliases: ['mariadb'], related: ['PostgreSQL', 'SQLite', 'SQL'] },
  { canonical: 'SQLite', category: 'databases', aliases: ['sqlite3'], related: ['PostgreSQL', 'MySQL'] },
  { canonical: 'MongoDB', category: 'databases', aliases: ['mongo', 'nosql'], related: ['DynamoDB', 'PostgreSQL'] },
  { canonical: 'ChromaDB', category: 'databases', aliases: ['chroma', 'vector database', 'vector search'], related: ['RAG', 'PostgreSQL'] },
  { canonical: 'Redis', category: 'databases', aliases: ['redis cache'], related: ['Memcached', 'Celery'] },
  { canonical: 'Elasticsearch', category: 'databases', aliases: ['elastic', 'opensearch'], related: ['PostgreSQL'] },
  { canonical: 'DynamoDB', category: 'databases', aliases: [], related: ['MongoDB', 'AWS'] },

  // Cloud & DevOps
  { canonical: 'AWS', category: 'cloud', aliases: ['amazon web services', 'ec2', 's3', 'aws lambda'], related: ['GCP', 'Azure'] },
  { canonical: 'GCP', category: 'cloud', aliases: ['google cloud', 'google cloud platform'], related: ['AWS', 'Azure'] },
  { canonical: 'Azure', category: 'cloud', aliases: ['microsoft azure'], related: ['AWS', 'GCP'] },
  { canonical: 'Databricks', category: 'cloud', aliases: [], related: ['Azure', 'AWS', 'Pandas'] },
  { canonical: 'Oracle Cloud', category: 'cloud', aliases: ['oci', 'oracle cloud infrastructure'], related: ['AWS', 'Azure'] },
  { canonical: 'Docker', category: 'devops', aliases: ['docker compose', 'dockerfile', 'containers'], related: ['Kubernetes', 'CI/CD'] },
  { canonical: 'Kubernetes', category: 'devops', aliases: ['k8s', 'helm'], related: ['Docker', 'Terraform'] },
  { canonical: 'Terraform', category: 'devops', aliases: ['iac', 'infrastructure as code'], related: ['Kubernetes', 'AWS'] },
  { canonical: 'GitHub Actions', category: 'devops', aliases: ['gh actions'], related: ['CI/CD', 'Jenkins', 'GitLab CI'] },
  { canonical: 'CI/CD', category: 'devops', aliases: ['cicd', 'continuous integration'], related: ['GitHub Actions', 'Jenkins', 'Docker'] },
  { canonical: 'Linux', category: 'devops', aliases: ['ubuntu', 'debian', 'unix'], related: ['Bash', 'Docker'] },
  { canonical: 'Nginx', category: 'devops', aliases: [], related: ['Docker', 'Linux'] },

  // Testing
  { canonical: 'Pytest', category: 'testing', aliases: ['py.test'], related: ['Vitest', 'Jest', 'Unit Testing'] },
  { canonical: 'Vitest', category: 'testing', aliases: [], related: ['Jest', 'Playwright'] },
  { canonical: 'Jest', category: 'testing', aliases: [], related: ['Vitest', 'React Testing Library'] },
  { canonical: 'Playwright', category: 'testing', aliases: [], related: ['Cypress', 'Selenium'] },
  { canonical: 'Cypress', category: 'testing', aliases: [], related: ['Playwright', 'Selenium'] },
  { canonical: 'Selenium', category: 'testing', aliases: ['webdriver'], related: ['Playwright', 'Cypress'] },
  { canonical: 'Unit Testing', category: 'testing', aliases: ['tdd', 'integration testing', 'automated testing'], related: ['Pytest', 'Jest', 'Vitest'] },

  // AI / ML
  { canonical: 'PyTorch', category: 'ai_ml', aliases: ['torch'], related: ['TensorFlow', 'Scikit-learn'] },
  { canonical: 'TensorFlow', category: 'ai_ml', aliases: ['tf', 'keras'], related: ['PyTorch', 'Scikit-learn'] },
  { canonical: 'OpenCV', category: 'ai_ml', aliases: ['computer vision'], related: ['PyTorch', 'TensorFlow'] },
  { canonical: 'Scikit-learn', category: 'ai_ml', aliases: ['sklearn', 'scikit learn'], related: ['PyTorch', 'Pandas'] },
  { canonical: 'LangChain', category: 'ai_ml', aliases: ['langgraph'], related: ['LLM', 'RAG'] },
  { canonical: 'LLM', category: 'ai_ml', aliases: ['llms', 'large language models', 'generative ai', 'genai', 'openai api'], related: ['RAG', 'Prompt Engineering'] },
  { canonical: 'Prompt Engineering', category: 'ai_ml', aliases: ['prompting'], related: ['LLM', 'RAG'] },
  { canonical: 'RAG', category: 'ai_ml', aliases: ['retrieval augmented generation', 'rag pipelines'], related: ['LLM', 'pgvector', 'ChromaDB'] },
  { canonical: 'NLP', category: 'ai_ml', aliases: ['natural language processing', 'transformers', 'hugging face', 'huggingface'], related: ['LLM', 'PyTorch'] },
  { canonical: 'Machine Learning', category: 'ai_ml', aliases: ['ml', 'deep learning', 'reinforcement learning', 'eda', 'exploratory data analysis'], related: ['PyTorch', 'Scikit-learn'] },

  // Tools
  { canonical: 'Git', category: 'tools', aliases: ['github', 'gitlab', 'bitbucket'], related: ['CI/CD'] },
  { canonical: 'Power BI', category: 'tools', aliases: ['powerbi'], related: ['SQL', 'Pandas'] },
  { canonical: 'Celery', category: 'tools', aliases: ['bullmq', 'message queue'], related: ['Redis', 'RabbitMQ'] },
  { canonical: 'Kafka', category: 'tools', aliases: ['apache kafka'], related: ['RabbitMQ', 'Redis'] },
  { canonical: 'Agile', category: 'tools', aliases: ['scrum', 'jira', 'kanban'], related: [] },

  // Embedded / IoT
  { canonical: 'Embedded C', category: 'embedded', aliases: ['embedded systems', 'firmware'], related: ['C', 'RTOS', 'MQTT'] },
  { canonical: 'MQTT', category: 'embedded', aliases: ['iot'], related: ['Embedded C', 'ESP32'] },
  { canonical: 'ESP32', category: 'embedded', aliases: ['arduino', 'stm32', 'raspberry pi'], related: ['Embedded C', 'MQTT'] },
  { canonical: 'RTOS', category: 'embedded', aliases: ['freertos'], related: ['Embedded C'] },
];

const ALIAS_MAP = new Map<string, SkillDefinition>();
const CANONICAL_MAP = new Map<string, SkillDefinition>();

for (const def of SKILL_CATALOG) {
  CANONICAL_MAP.set(def.canonical.toLowerCase(), def);
  ALIAS_MAP.set(def.canonical.toLowerCase(), def);
  for (const alias of def.aliases) {
    ALIAS_MAP.set(alias.toLowerCase(), def);
  }
}

export interface NormalizedSkill {
  raw: string;
  canonical: string;
  normalizedKey: string;
  category: SkillCategory;
  isKnown: boolean;
}

export function normalizeSkill(raw: string): NormalizedSkill {
  const trimmed = raw.trim();
  const key = trimmed.toLowerCase();
  const hit = ALIAS_MAP.get(key);
  if (hit) {
    return {
      raw: trimmed,
      canonical: hit.canonical,
      normalizedKey: hit.canonical.toLowerCase(),
      category: hit.category,
      isKnown: true,
    };
  }
  return {
    raw: trimmed,
    canonical: trimmed,
    normalizedKey: key,
    category: 'general',
    isKnown: false,
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface ExtractedSkillHit {
  canonical: string;
  normalizedKey: string;
  category: SkillCategory;
  evidence: string;
}

export function extractSkillsFromText(text: string): ExtractedSkillHit[] {
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  const found = new Map<string, ExtractedSkillHit>();

  for (const def of SKILL_CATALOG) {
    const terms = [def.canonical, ...def.aliases];
    for (const term of terms) {
      if (term.length === 1 && term !== 'C') continue;
      // Use boundary checks resilient to +, #, . (e.g., C++, C#, Node.js, .NET)
      const pattern = new RegExp(`(^|[^A-Za-z0-9_])${escapeRegex(term)}(?=$|[^A-Za-z0-9_])`, 'i');
      const matchedLine = lines.find((line) => pattern.test(line));
      if (matchedLine) {
        const key = def.canonical.toLowerCase();
        if (!found.has(key)) {
          found.set(key, {
            canonical: def.canonical,
            normalizedKey: key,
            category: def.category,
            evidence: matchedLine.trim().slice(0, 220),
          });
        }
        break;
      }
    }
  }

  return Array.from(found.values());
}

export interface RelatedSkillMatch {
  requiredSkill: string;
  candidateSkill: string;
  relationship: string;
}

export interface SkillComparisonResult {
  exactMatches: string[];
  relatedMatches: RelatedSkillMatch[];
  missingSkills: string[];
  unverifiedSkills: string[];
  preferredMatches: string[];
}

export function compareSkillSets(
  candidateSkillNames: string[],
  requiredSkillNames: string[],
  preferredSkillNames: string[] = []
): SkillComparisonResult {
  const candidateNorms = new Map<string, string>();
  for (const raw of candidateSkillNames) {
    const norm = normalizeSkill(raw);
    if (norm.normalizedKey) {
      candidateNorms.set(norm.normalizedKey, norm.canonical);
    }
  }

  const exactMatches: string[] = [];
  const relatedMatches: RelatedSkillMatch[] = [];
  const missingSkills: string[] = [];
  const unverifiedSkills: string[] = [];
  const seenReq = new Set<string>();

  for (const rawReq of requiredSkillNames) {
    const req = normalizeSkill(rawReq);
    if (!req.normalizedKey || seenReq.has(req.normalizedKey)) continue;
    seenReq.add(req.normalizedKey);

    if (candidateNorms.has(req.normalizedKey)) {
      exactMatches.push(req.canonical);
      continue;
    }

    // Check if candidate has a related skill (NEVER promote to exact match!)
    const def = CANONICAL_MAP.get(req.normalizedKey);
    let matchedRelated: string | null = null;
    if (def) {
      for (const rel of def.related) {
        const relKey = rel.toLowerCase();
        if (candidateNorms.has(relKey)) {
          matchedRelated = candidateNorms.get(relKey)!;
          break;
        }
      }
    }
    if (!matchedRelated) {
      // Reverse lookup: candidate skill lists req.canonical in its related array
      for (const [candKey, candCanonical] of candidateNorms.entries()) {
        const candDef = CANONICAL_MAP.get(candKey);
        if (candDef?.related.some((r) => r.toLowerCase() === req.normalizedKey)) {
          matchedRelated = candCanonical;
          break;
        }
      }
    }

    if (matchedRelated) {
      relatedMatches.push({
        requiredSkill: req.canonical,
        candidateSkill: matchedRelated,
        relationship: `${matchedRelated} is related to ${req.canonical} (${def?.category ?? 'same domain'}), but ${req.canonical} remains unverified.`,
      });
      unverifiedSkills.push(req.canonical);
    } else {
      missingSkills.push(req.canonical);
    }
  }

  const preferredMatches: string[] = [];
  const seenPref = new Set<string>();
  for (const rawPref of preferredSkillNames) {
    const pref = normalizeSkill(rawPref);
    if (!pref.normalizedKey || seenPref.has(pref.normalizedKey)) continue;
    seenPref.add(pref.normalizedKey);
    if (candidateNorms.has(pref.normalizedKey)) {
      preferredMatches.push(pref.canonical);
    }
  }

  return {
    exactMatches,
    relatedMatches,
    missingSkills,
    unverifiedSkills,
    preferredMatches,
  };
}
