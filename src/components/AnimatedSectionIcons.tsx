import React from 'react';
import { useSettings } from '../context/SettingsContext';

interface AnimatedIconProps {
  size?: number;
  className?: string;
}

/**
 * 1. Анимированная открытая книга с перелистывающейся страницей и закладкой (Инструкции)
 */
export const AnimatedBookIcon: React.FC<AnimatedIconProps> = ({ size = 44, className = '' }) => {
  const { settings } = useSettings();
  const anim = !settings.reduceMotion;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`inline-block flex-shrink-0 overflow-visible ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="bookCoverGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#10B981" />
          <stop offset="100%" stopColor="#047857" />
        </linearGradient>
        <linearGradient id="bookPageGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#ECFDF5" />
        </linearGradient>
      </defs>

      <g className={anim ? 'sec-icon-float' : ''}>
        {/* Book hard cover base */}
        <path
          d="M8 18 C8 15 11 13 15 13 L30 15 L32 17 L34 15 L49 13 C53 13 56 15 56 18 L56 48 C56 51 53 53 49 53 L34 51 L32 53 L30 51 L15 53 C11 53 8 51 8 48 Z"
          fill="url(#bookCoverGrad)"
        />

        {/* Left page */}
        <path
          d="M12 16 C18 15 26 16 31 19 L31 48 C26 45 18 44 12 45 Z"
          fill="url(#bookPageGrad)"
          stroke="#A7F3D0"
          strokeWidth="1.2"
        />
        {/* Left page text lines */}
        <line x1="16" y1="23" x2="27" y2="24.5" stroke="#10B981" strokeWidth="2.2" strokeLinecap="round" />
        <line x1="16" y1="29" x2="27" y2="30.5" stroke="#34D399" strokeWidth="2" strokeLinecap="round" />
        <line x1="16" y1="35" x2="25" y2="36.2" stroke="#6EE7B7" strokeWidth="2" strokeLinecap="round" />

        {/* Right page */}
        <path
          d="M52 16 C46 15 38 16 33 19 L33 48 C38 45 46 44 52 45 Z"
          fill="url(#bookPageGrad)"
          stroke="#A7F3D0"
          strokeWidth="1.2"
        />
        {/* Right page text lines */}
        <line x1="37" y1="24.5" x2="48" y2="23" stroke="#10B981" strokeWidth="2.2" strokeLinecap="round" />
        <line x1="37" y1="30.5" x2="48" y2="29" stroke="#34D399" strokeWidth="2" strokeLinecap="round" />
        <line x1="37" y1="36.2" x2="46" y2="35" stroke="#6EE7B7" strokeWidth="2" strokeLinecap="round" />

        {/* Animated flipping page in the middle */}
        <g className={anim ? 'sec-book-flip' : ''}>
          <path
            d="M32 19 C38 16 45 15 50 16 L50 44 C45 43 38 44 32 47 Z"
            fill="#FFFFFF"
            stroke="#34D399"
            strokeWidth="1.4"
          />
          <line x1="36" y1="25" x2="46" y2="24" stroke="#059669" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
          <line x1="36" y1="31" x2="45" y2="30" stroke="#10B981" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
        </g>

        {/* Center spine */}
        <line x1="32" y1="18" x2="32" y2="49" stroke="#047857" strokeWidth="2.5" strokeLinecap="round" />

        {/* Floating golden bookmark / star */}
        <g className={anim ? 'sec-badge-pulse' : ''}>
          <path d="M29 8 L35 8 L35 21 L32 18 L29 21 Z" fill="#F59E0B" />
          <circle cx="48" cy="10" r="3" fill="#34D399" />
        </g>
      </g>
    </svg>
  );
};

/**
 * 2. Анимированное облако чата с бегущими точками и искрой (ИИ-помощник Винни)
 */
export const AnimatedChatIcon: React.FC<AnimatedIconProps> = ({ size = 44, className = '' }) => {
  const { settings } = useSettings();
  const anim = !settings.reduceMotion;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`inline-block flex-shrink-0 overflow-visible ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="chatGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
      </defs>

      <g className={anim ? 'sec-icon-float' : ''}>
        {/* Back secondary bubble */}
        <rect x="22" y="10" width="34" height="24" rx="12" fill="#BAE6FD" opacity="0.7" />

        {/* Main speech bubble */}
        <path
          d="M10 28 C10 18.6 17.6 11 27 11 L37 11 C46.4 11 54 18.6 54 28 C54 37.4 46.4 45 37 45 L23 45 L13 53 L15 43.2 C11.8 39.8 10 34.2 10 28 Z"
          fill="url(#chatGrad)"
          stroke="#E0F2FE"
          strokeWidth="1.5"
        />

        {/* Animated typing dots */}
        <circle cx="23" cy="28" r="3.6" fill="#FFFFFF" className={anim ? 'sec-chat-dot-1' : ''} />
        <circle cx="32" cy="28" r="3.6" fill="#FFFFFF" className={anim ? 'sec-chat-dot-2' : ''} />
        <circle cx="41" cy="28" r="3.6" fill="#FFFFFF" className={anim ? 'sec-chat-dot-3' : ''} />

        {/* Sparkle badge */}
        <path
          d="M52 8 L54 13 L59 15 L54 17 L52 22 L50 17 L45 15 L50 13 Z"
          fill="#FACC15"
          className={anim ? 'sec-badge-pulse' : ''}
        />
      </g>
    </svg>
  );
};

/**
 * 3. Анимированный щит безопасности с пульсирующим контуром и галочкой (Защита от мошенников)
 */
export const AnimatedShieldIcon: React.FC<AnimatedIconProps> = ({ size = 44, className = '' }) => {
  const { settings } = useSettings();
  const anim = !settings.reduceMotion;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`inline-block flex-shrink-0 overflow-visible ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="shieldGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#EF4444" />
          <stop offset="100%" stopColor="#B91C1C" />
        </linearGradient>
      </defs>

      {/* Outer pulsing defense ring */}
      <circle
        cx="32"
        cy="32"
        r="26"
        stroke="#FCA5A5"
        strokeWidth="2"
        strokeDasharray="5 4"
        className={anim ? 'sec-shield-ring' : ''}
      />

      <g className={anim ? 'sec-icon-float' : ''}>
        {/* Main Shield Body */}
        <path
          d="M32 8 L52 16 V30 C52 44.5 42.8 53.6 32 57 C21.2 53.6 12 44.5 12 30 V16 L32 8 Z"
          fill="url(#shieldGrad)"
          stroke="#FEE2E2"
          strokeWidth="2"
        />

        {/* Inner Shield Highlight */}
        <path
          d="M32 13 L47 19 V29.5 C47 40.8 40 48.2 32 51.2 C24 48.2 17 40.8 17 29.5 V19 L32 13 Z"
          fill="#DC2626"
          opacity="0.6"
        />

        {/* Animated Checkmark / Lock Core */}
        <path
          d="M24 32.5 L29.5 38 L41 25.5"
          stroke="#FFFFFF"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={anim ? 'sec-badge-pulse' : ''}
        />
      </g>
    </svg>
  );
};

/**
 * 4. Анимированная газета с радиоволнами прямого эфира (Проверенные новости)
 */
export const AnimatedNewsIcon: React.FC<AnimatedIconProps> = ({ size = 44, className = '' }) => {
  const { settings } = useSettings();
  const anim = !settings.reduceMotion;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`inline-block flex-shrink-0 overflow-visible ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="newsGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#6366F1" />
          <stop offset="100%" stopColor="#4338CA" />
        </linearGradient>
      </defs>

      <g className={anim ? 'sec-icon-float' : ''}>
        {/* Back folded sheet */}
        <rect x="16" y="16" width="38" height="38" rx="8" fill="#A5B4FC" />

        {/* Main newspaper card */}
        <rect x="10" y="12" width="38" height="40" rx="8" fill="url(#newsGrad)" stroke="#E0E7FF" strokeWidth="1.5" />

        {/* Newspaper Header Box */}
        <rect x="16" y="18" width="14" height="11" rx="3" fill="#FFFFFF" opacity="0.95" />
        <line x1="34" y1="20" x2="42" y2="20" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
        <line x1="34" y1="26" x2="40" y2="26" stroke="#C7D2FE" strokeWidth="2.5" strokeLinecap="round" />

        {/* Animated article lines */}
        <line
          x1="16"
          y1="35"
          x2="42"
          y2="35"
          stroke="#FFFFFF"
          strokeWidth="2.5"
          strokeLinecap="round"
          className={anim ? 'sec-news-line-1' : ''}
        />
        <line
          x1="16"
          y1="41"
          x2="38"
          y2="41"
          stroke="#E0E7FF"
          strokeWidth="2.5"
          strokeLinecap="round"
          className={anim ? 'sec-news-line-2' : ''}
        />

        {/* Live broadcast signal waves top-right */}
        <circle cx="48" cy="14" r="4" fill="#38BDF8" className={anim ? 'sec-badge-pulse' : ''} />
        <path
          d="M48 6 C52.5 6 56 9.5 56 14"
          stroke="#38BDF8"
          strokeWidth="2.5"
          strokeLinecap="round"
          className={anim ? 'sec-wave-1' : ''}
        />
        <path
          d="M48 1 C55.2 1 61 6.8 61 14"
          stroke="#7DD3FC"
          strokeWidth="2"
          strokeLinecap="round"
          className={anim ? 'sec-wave-2' : ''}
        />
      </g>
    </svg>
  );
};

/**
 * 5. Анимированная телефонная трубка со звуковыми волнами вызова (Полезные телефоны)
 */
export const AnimatedPhoneIcon: React.FC<AnimatedIconProps> = ({ size = 44, className = '' }) => {
  const { settings } = useSettings();
  const anim = !settings.reduceMotion;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`inline-block flex-shrink-0 overflow-visible ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="phoneGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>
      </defs>

      {/* Soft background circle */}
      <circle cx="32" cy="32" r="24" fill="#FEF3C7" opacity="0.35" />

      {/* Ringing phone handset */}
      <g className={anim ? 'sec-phone-ring' : ''}>
        <path
          d="M21 14 C17.5 14 14 17.5 14 22 C14 37.5 26.5 50 42 50 C46.5 50 50 46.5 50 43 L45 36 C43.5 34.5 41 34.5 39 36 L35.5 38.5 C30.5 36 28 33.5 25.5 28.5 L28 25 C29.5 23 29.5 20.5 28 19 L21 14 Z"
          fill="url(#phoneGrad)"
          stroke="#FDE68A"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </g>

      {/* Sound wave arcs */}
      <path
        d="M36 17 C41.5 17 46 21.5 46 27"
        stroke="#F59E0B"
        strokeWidth="3"
        strokeLinecap="round"
        className={anim ? 'sec-wave-1' : ''}
      />
      <path
        d="M36 10 C45.4 10 53 17.6 53 27"
        stroke="#FBBF24"
        strokeWidth="2.5"
        strokeLinecap="round"
        className={anim ? 'sec-wave-2' : ''}
      />
    </svg>
  );
};

/**
 * 6. Анимированное заботливое сердце и ладони поддержки (Помощь СВО и близким)
 */
export const AnimatedHeartIcon: React.FC<AnimatedIconProps> = ({ size = 44, className = '' }) => {
  const { settings } = useSettings();
  const anim = !settings.reduceMotion;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`inline-block flex-shrink-0 overflow-visible ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="heartSvoGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#14B8A6" />
          <stop offset="100%" stopColor="#0F766E" />
        </linearGradient>
      </defs>

      <g className={anim ? 'sec-icon-float' : ''}>
        {/* Caring hands cradle */}
        <path
          d="M10 38 C10 47 20 53 32 53 C44 53 54 47 54 38"
          stroke="#2DD4BF"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <path
          d="M16 44 C21 49 26 51 32 51 C38 51 43 49 48 44"
          stroke="#0D9488"
          strokeWidth="3"
          strokeLinecap="round"
        />

        {/* Beating Heart */}
        <g className={anim ? 'sec-heart-beat' : ''}>
          <path
            d="M32 43 C15 31 17 15 25.5 15 C28.8 15 31 17.2 32 19.8 C33 17.2 35.2 15 38.5 15 C47 15 49 31 32 43 Z"
            fill="url(#heartSvoGrad)"
            stroke="#CCFBF1"
            strokeWidth="1.6"
          />
          <ellipse cx="26" cy="21" rx="3.2" ry="1.8" fill="#FFFFFF" opacity="0.65" transform="rotate(-25 26 21)" />
        </g>
      </g>
    </svg>
  );
};
