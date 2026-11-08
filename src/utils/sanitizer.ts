/**
 * Utility functions for input sanitization, security checks, and scam detection.
 */

export function sanitizeText(input: string, maxLength: number = 1500): string {
  if (!input || typeof input !== 'string') return '';
  // Trim and remove dangerous control characters while preserving Cyrillic, Latin, punctuation, newlines
  const cleaned = input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '')
    .trim();
  return cleaned.slice(0, maxLength);
}

export interface ScamRiskAssessment {
  isHighRisk: boolean;
  matchedKeywords: string[];
  recommendation: string;
}

const SCAM_SUSPICIOUS_PATTERNS = [
  'смс',
  'код из смс',
  'пароль',
  'номер карты',
  'cvv',
  'cvc',
  'пин код',
  'pin код',
  'безопасн',
  'служба безопасности',
  'следовател',
  'майор полици',
  'перевести деньг',
  'дистанционный доступ',
  'anydesk',
  'teamviewer',
  'rustdesk',
  'продиктовать код',
  'взлом',
  'заблокирована карта',
];

export function assessScamRisk(text: string): ScamRiskAssessment {
  const normalized = (text || '').toLowerCase().replace(/ё/g, 'е');
  const matched: string[] = [];

  for (const pattern of SCAM_SUSPICIOUS_PATTERNS) {
    if (normalized.includes(pattern)) {
      matched.push(pattern);
    }
  }

  const isHighRisk = matched.length > 0;
  let recommendation = '';

  if (isHighRisk) {
    recommendation =
      'Внимание! В тексте упоминаются признаки возможного мошенничества. Никому не сообщайте коды из СМС, пароли и не переводите деньги на "безопасные счета". Немедленно прервите разговор!';
  }

  return {
    isHighRisk,
    matchedKeywords: matched,
    recommendation,
  };
}
