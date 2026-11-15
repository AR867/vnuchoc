export type ViewType =
  | 'home'
  | 'chat'
  | 'instructions'
  | 'instruction_detail'
  | 'videos'
  | 'scam'
  | 'scam_detail'
  | 'scenarios'
  | 'social'
  | 'health'
  | 'news'
  | 'phones'
  | 'svo'
  | 'favorites'
  | 'history'
  | 'settings'
  | 'auth'
  | 'profile'
  | 'family'
  | 'feedback'
  | 'admin_status'
  | 'vinni_studio'
  | 'contacts'
  | 'privacy'
  | 'not_found';

export interface LessonHistoryEntry {
  lessonId: string;
  title: string;
  categoryId?: string;
  completedAt: number;
  quizPassed?: boolean;
}

export interface UserNotificationItem {
  id: string;
  type:
    | 'reminder'
    | 'calendar'
    | 'family'
    | 'important'
    | 'instruction'
    | 'achievement'
    | 'academy'
    | 'security'
    | 'system';
  title: string;
  message: string;
  createdAt: number;
  read: boolean;
  targetView?: ViewType;
}

export interface User {
  id: string;
  username: string;
  createdAt: number;
  favorites: string[];
  twoFactorEnabled?: boolean;
  isAdmin?: boolean;
  settings?: Partial<AppSettings>;
  completedLessons?: string[];
  reminders?: ReminderItem[];
  readInstructionIds?: string[];
  completedQuizIds?: string[];
  lessonHistory?: LessonHistoryEntry[];
  visitedVinniChat?: boolean;
  scamChecksCount?: number;
  notifications?: UserNotificationItem[];
}

export type * from './instructions.ts';

export interface ScamTopic {
  id: string;
  title: string;
  summary: string;
  urgency: 'high' | 'critical' | 'medium';
  dangerSigns: string[];
  immediateAction: string[];
  whatNotToDo: string[];
  verificationSteps: string[];
  recoverySteps: string[];
  whereToReport: string[];
  evidenceToSave: string[];
  verifiedDate: string;
  icon?: string;
}

export interface EmergencyPhone {
  category: string;
  items: Array<{
    name: string;
    number: string;
    description: string;
    badge?: string;
  }>;
}

export interface NewsItem {
  id: string;
  title: string;
  src: 'РИА Новости' | 'ТАСС' | 'РБК';
  date: string;
  timestamp: number;
  cat: 'Все' | 'Россия' | 'Мир' | 'Общество' | 'Экономика' | 'Технологии' | 'Спорт';
  desc: string;
  url: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'bot';
  text: string;
  timestamp: number;
  emotion?: 'happy' | 'thinking' | 'yay' | 'sad' | 'love';
  imagePreview?: string;
  detailMode?: 'simple' | 'step_by_step' | 'brief' | 'detailed';
  relatedInstructions?: Array<{
    id: string;
    title: string;
    serviceName: string;
    icon: string;
  }>;
  quickPhones?: Array<{
    name: string;
    number: string;
    badge?: string;
  }>;
  followUpQuestions?: string[];
  /** where the answer came from (absent for older saved messages; 'knowledge_base' only in old saved conversations) */
  source?: 'gemini' | 'knowledge_base' | 'safety' | 'ai';
  /** web sources the answer is based on (Vinni AI 2.0) */
  sources?: Array<{ url: string; title: string; domain: string }>;
  /** what was used for this answer: personal memory items, attached documents, internet, app materials */
  context?: { memoryItems: number; documents: number; web: boolean; knowledge: boolean };
  /** the answer broke off (stopped by the person or the connection was lost) */
  interrupted?: boolean;
  safetyLevel?: 'emergency' | 'health';
  /** names of attached documents (the text itself is not stored in the conversation) */
  attachmentNames?: string[];
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: number;
}

export interface HomeBlocksConfig {
  showRecommendations: boolean;
  showRecentInstructions: boolean;
  showFavorites: boolean;
  showReminders: boolean;
  showAcademy: boolean;
  showFamily: boolean;
  showSecurity: boolean;
  showNews: boolean;
}

export interface MorningBriefingBlocksConfig {
  showGreeting: boolean;
  showWeather: boolean;
  showReminders: boolean;
  showEvents: boolean;
  showNews: boolean;
  showTip: boolean;
  showTasks: boolean;
  notificationTime?: string;
  notificationFrequency?: 'daily' | 'morning_evening' | 'off';
}

export interface NotificationSettingsConfig {
  enableReminders: boolean;
  enableCalendar?: boolean;
  enableFamily: boolean;
  enableImportant?: boolean;
  enableAcademy: boolean;
  enableSecurity: boolean;
  deliveryTime?: string;
  quietHoursEnabled?: boolean;
}

export interface AppSettings {
  fontSize: 'normal' | 'large' | 'xl' | 'xxl';
  theme: 'light' | 'dark' | 'system';
  contrast: boolean;
  reduceMotion: boolean;
  soundEnabled: boolean;
  ttsEnabled: boolean;
  ttsAutoRead: boolean;
  ttsRate: number;
  simplifiedMode?: boolean;
  comfortableMode?: boolean;
  holidayTheme?: boolean;
  weatherCityId?: string;
  onboardingCompleted?: boolean;
  // Vinni 4.0 / 6.0 / 10.0 Autonomous Companion & Ecosystem Settings
  vinniAutoAnimations?: boolean;
  vinniIntensity?: 'calm' | 'normal';
  vinniExtraAnimations?: boolean;
  vinniBehaviorMode?: 'calm' | 'active';
  vinniSize?: 'compact' | 'normal' | 'large';
  vinniVisualIntensity?: 'minimal' | 'medium' | 'full';
  vinniInteractive?: boolean;
  vinniAccessory?: 'classic' | 'academic' | 'guardian' | 'festive' | 'cosmos';
  // Vinni 3D (December 2026): see docs/vinni3d
  /** real 3D Vinni on (default on); off = the flat Vinni */
  vinni3d?: boolean;
  /** «lightweight Vinni»: the flat illustration, no 3D at all */
  vinniLite?: boolean;
  /** 3D quality: automatic by the device, or a fixed tier */
  vinniQuality?: 'auto' | 'high' | 'medium' | 'low';
  /** soft effects (aura, sparkles, hearts, confetti…) */
  vinniEffects?: boolean;
  /** far fewer particles */
  vinniReduceParticles?: boolean;
  /** Vinni stands still in still poses (without changing the rest of the app) */
  vinniReduceMovement?: boolean;
  /** the rising-out-of-the-glow appearance at the first launch */
  vinniWelcomeAnimation?: boolean;
  vinniDetailMode?: 'simple' | 'step_by_step' | 'brief' | 'detailed';
  homeBlocks?: Partial<HomeBlocksConfig>;
  morningBriefingBlocks?: Partial<MorningBriefingBlocksConfig>;
  notificationSettings?: Partial<NotificationSettingsConfig>;
}

export type ReminderPriority = 'high' | 'normal' | 'low';

export interface ReminderItem {
  id: string;
  title: string;
  dateOrDay: string;
  exactDate?: string;
  date?: string;
  dateLabel?: string;
  time: string;
  repeat: 'once' | 'daily' | 'weekly' | 'monthly';
  priority?: ReminderPriority;
  sharedWithFamily?: boolean;
  createdByUsername?: string;
  instructionId?: string;
  completed: boolean;
  completedAt?: number;
  createdAt: number;
}

export interface FeedbackSubmission {
  targetType: 'instruction' | 'scenario' | 'general';
  targetId: string;
  targetTitle?: string;
  helpful?: boolean;
  category?: 'helpful' | 'error_report' | 'new_topic';
  comment?: string;
}

export type SuggestionCategory =
  | 'feature'
  | 'bug'
  | 'question'
  | 'instruction'
  | 'wish'
  | 'rating';

export type SuggestionStatus =
  | 'new'
  | 'accepted'
  | 'in_progress'
  | 'resolved'
  | 'planned'
  | 'implemented'
  | 'rejected';

export interface SuggestionItem {
  id: string;
  authorName: string;
  ownerUserId?: string;
  ownerClientToken?: string;
  category: SuggestionCategory;
  title: string;
  description: string;
  rating?: number;
  screenshotDataUrl?: string;
  isPrivateTicket?: boolean;
  status: SuggestionStatus;
  adminNote?: string;
  createdAt: number;
  updatedAt?: number;
}


