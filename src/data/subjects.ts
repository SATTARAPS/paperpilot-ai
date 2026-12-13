import { QuestionType } from '../types';

export interface SubjectCategory {
  id: string;
  name: string;
  description: string;
  subjects: string[];
}

export const SUBJECT_CATEGORIES: SubjectCategory[] = [
  {
    id: 'cs-it',
    name: 'Computer Science & IT',
    description: 'Code tracing, complexity analysis, debugging, algorithms, and systems architecture.',
    subjects: [
      'Data Structures and Algorithms',
      'Programming Fundamentals',
      'C',
      'C++',
      'Java',
      'Python',
      'JavaScript',
      'Object-Oriented Programming',
      'Database Management Systems',
      'Computer Networks',
      'Operating Systems',
      'Software Engineering',
      'Artificial Intelligence',
      'Machine Learning',
      'Web Development',
      'Cybersecurity',
      'Information Technology',
    ],
  },
  {
    id: 'mathematics',
    name: 'Mathematics & Quantitative',
    description: 'Symbolic equations, proofs, calculus, linear algebra, probability, and step-based numericals.',
    subjects: [
      'Basic Mathematics',
      'Algebra',
      'Calculus',
      'Differential Calculus',
      'Integral Calculus',
      'Linear Algebra',
      'Matrices',
      'Statistics',
      'Probability',
      'Discrete Mathematics',
      'Numerical Methods',
      'Geometry',
      'Trigonometry',
    ],
  },
  {
    id: 'sciences',
    name: 'Natural Sciences',
    description: 'Conceptual derivations, lab practicals, stoichiometry, mechanics, and structured diagrams.',
    subjects: [
      'Physics',
      'Chemistry',
      'Biology',
      'Environmental Science',
      'General Science',
    ],
  },
  {
    id: 'business',
    name: 'Business & Commerce',
    description: 'Financial statements, case-based scenarios, valuation numericals, and management theory.',
    subjects: [
      'Accounting',
      'Finance',
      'Economics',
      'Business Administration',
      'Marketing',
      'Management',
      'Entrepreneurship',
    ],
  },
  {
    id: 'humanities',
    name: 'Languages & Humanities',
    description: 'Comprehension, essay prompts, grammar, historical analysis, and multilingual support.',
    subjects: [
      'English',
      'Urdu',
      'Grammar',
      'Literature',
      'History',
      'Geography',
      'Civics',
      'Islamic Studies',
      'Pakistan Studies',
      'Sociology',
      'Psychology',
    ],
  },
];

export const ALL_SUPPORTED_SUBJECTS = SUBJECT_CATEGORIES.flatMap((cat) => cat.subjects);

export const QUESTION_TYPE_META: Record<
  QuestionType,
  { label: string; shortLabel: string; sectionTitle: string; defaultMarks: number }
> = {
  mcq: {
    label: 'Multiple Choice Questions (MCQs)',
    shortLabel: 'MCQs',
    sectionTitle: 'SECTION A — MULTIPLE CHOICE QUESTIONS',
    defaultMarks: 1,
  },
  true_false: {
    label: 'True / False Statements',
    shortLabel: 'True/False',
    sectionTitle: 'TRUE / FALSE QUESTIONS',
    defaultMarks: 1,
  },
  fill_blank: {
    label: 'Fill in the Blanks',
    shortLabel: 'Fill Blanks',
    sectionTitle: 'FILL IN THE BLANKS',
    defaultMarks: 1,
  },
  short: {
    label: 'Short Answer Questions',
    shortLabel: 'Short Questions',
    sectionTitle: 'SHORT ANSWER QUESTIONS',
    defaultMarks: 3,
  },
  numerical: {
    label: 'Numerical & Calculation Problems',
    shortLabel: 'Numericals',
    sectionTitle: 'NUMERICAL PROBLEMS',
    defaultMarks: 5,
  },
  programming: {
    label: 'Programming & Code Analysis',
    shortLabel: 'Programming',
    sectionTitle: 'PROGRAMMING & CODE ANALYSIS',
    defaultMarks: 8,
  },
  practical: {
    label: 'Practical / Lab Applications',
    shortLabel: 'Practical',
    sectionTitle: 'PRACTICAL APPLICATION QUESTIONS',
    defaultMarks: 6,
  },
  case_based: {
    label: 'Case-Based Questions',
    shortLabel: 'Case-Based',
    sectionTitle: 'CASE-BASED QUESTIONS',
    defaultMarks: 10,
  },
  long: {
    label: 'Long / Essay Questions',
    shortLabel: 'Long Questions',
    sectionTitle: 'LONG ANSWER QUESTIONS',
    defaultMarks: 10,
  },
};

export interface SubjectProfile {
  category: string;
  isMathHeavy: boolean;
  isProgrammingHeavy: boolean;
  isScienceNumeric: boolean;
  recommendedTypes: QuestionType[];
}

export function detectSubjectProfile(subject: string): SubjectProfile {
  const s = subject.toLowerCase();
  const csKeywords = [
    'algorithm', 'data structure', 'programming', 'python', 'java', 'javascript',
    'c++', 'object-oriented', 'database', 'sql', 'network', 'operating system',
    'software', 'cyber', 'web development', 'machine learning', 'artificial intelligence',
    'computer', 'coding',
  ];
  const mathKeywords = [
    'math', 'algebra', 'calculus', 'matrix', 'matrices', 'statistics', 'probability',
    'discrete', 'numerical', 'geometry', 'trigonometry', 'linear', 'differential', 'integral',
  ];
  const scienceKeywords = ['physics', 'chemistry', 'accounting', 'finance', 'economics'];

  const isCExact = /\bc\b/.test(s);
  const isProgrammingHeavy = isCExact || csKeywords.some((k) => s.includes(k));
  const isMathHeavy = mathKeywords.some((k) => s.includes(k));
  const isScienceNumeric = scienceKeywords.some((k) => s.includes(k));

  let category = 'General Academics';
  for (const cat of SUBJECT_CATEGORIES) {
    if (cat.subjects.some((item) => item.toLowerCase() === s || s.includes(item.toLowerCase()))) {
      category = cat.name;
      break;
    }
  }

  if (isProgrammingHeavy) {
    return {
      category: category === 'General Academics' ? 'Computer Science & IT' : category,
      isMathHeavy,
      isProgrammingHeavy: true,
      isScienceNumeric: false,
      recommendedTypes: ['mcq', 'short', 'programming', 'long'],
    };
  }
  if (isMathHeavy) {
    return {
      category: category === 'General Academics' ? 'Mathematics & Quantitative' : category,
      isMathHeavy: true,
      isProgrammingHeavy: false,
      isScienceNumeric: true,
      recommendedTypes: ['mcq', 'short', 'numerical', 'long'],
    };
  }
  if (isScienceNumeric) {
    return {
      category,
      isMathHeavy: false,
      isProgrammingHeavy: false,
      isScienceNumeric: true,
      recommendedTypes: ['mcq', 'short', 'numerical', 'long'],
    };
  }
  return {
    category,
    isMathHeavy: false,
    isProgrammingHeavy: false,
    isScienceNumeric: false,
    recommendedTypes: ['mcq', 'short', 'long'],
  };
}
