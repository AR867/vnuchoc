export interface InstructionStep {
  title: string;
  description: string;
  screenVisual?: string;
  detailTips?: string[];
}

export interface Instruction {
  id: string;
  serviceId?: string;
  serviceName?: string;
  category: string;
  categoryId?: string;
  title: string;
  description: string;
  targetAudience: string;
  prerequisites: string;
  steps: InstructionStep[];
  shortSummary?: string[];
  commonMistakes: string;
  troubleshooting: string;
  securityTips?: string;
  relatedInstructionIds?: string[];
  verifiedDate: string;
  sourceUrl?: string;
  sourceLabel?: string;
  icon?: string;
  difficulty?: 'easy' | 'medium' | 'hard';
  readTimeMinutes?: number;
  tags?: string[];
  faq?: Array<{ question: string; answer: string }>;
  isNew?: boolean;
}

export interface ServiceCategory {
  id: string;
  letter: string;
  name: string;
  shortName: string;
  description: string;
  icon: string;
  servicesCount?: number;
  instructionsCount?: number;
}

export interface ServiceItem {
  id: string;
  name: string;
  categoryId: string;
  categoryName: string;
  shortDescription: string;
  icon: string;
  officialUrl: string;
  platformSupport: string[];
  isRussianService: boolean;
  verifiedDate: string;
  tags: string[];
  usefulFor?: string;
  securityNotes?: string;
  isNew?: boolean;
}

