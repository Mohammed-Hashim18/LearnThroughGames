import { type Lang, langOf, messages, isRtl as rtl } from '@game-learning/locales';
import { EFFECTS } from './effects.ts';

/**
 * UI text. Question cards and the companion use the shared locale files
 * (packages/locales), like the desktop app; the few lines only this demo needs are below.
 */
const DEMO = {
  en: {
    title: 'Learn Through Games',
    subtitle: 'Web demo',
    tagline:
      'Play a little platformer. At natural moments a short question from study material appears, and right answers help you play.',
    moments: [
      'Fall or get hit: answer a question to win a heart back.',
      'Sit at a bench: read a short lesson, then answer.',
      'Walk through a door: your companion tells you a fact.',
    ],
    sample:
      'This browser demo is a small sample. The real app runs next to games you already play, like Hollow Knight, on Windows.',
    play: 'Play',
    continue: 'Continue',
    controls: [
      { keys: ['←', '→', 'A', 'D'], label: 'move' },
      { keys: ['Space', '↑', 'W'], label: 'jump' },
      { keys: ['↓', 'S'], label: 'sit at a bench' },
    ],
    github: 'Code on GitHub',
    download: 'Get the Windows app',
    studying: 'Studying',
    loading: 'Loading…',
    loadingPack: 'Loading the questions…',
    section: ['The Meadow', 'The Crystal Caves', 'The Sky Ruins'],
    sit: 'Sit',
    wonTitle: 'Level complete!',
    wonText: 'You finished the demo. Your progress stays in this browser for next time.',
    coins: 'coins',
    right: 'Right answers',
    again: 'Play again',
    resetProgress: 'Forget my progress',
    shield: 'shield',
    language: 'Language',
    seen: 'questions seen',
    rewards: {
      [EFFECTS.coins]: 'coins',
      [EFFECTS.heart]: 'heart',
      [EFFECTS.shield]: 'seconds of shield',
    } as Record<string, string>,
  },
  ar: {
    title: 'تعلّم وأنت تلعب',
    subtitle: 'نسخة تجريبية على الويب',
    tagline:
      'العب لعبة منصّات صغيرة. في لحظات طبيعية يظهر سؤال قصير من مادة دراسية، والإجابة الصحيحة تساعدك في اللعب.',
    moments: [
      'إذا سقطت أو أصابك عدو: أجب عن سؤال لتستعيد قلباً.',
      'اجلس على المقعد: اقرأ درساً قصيراً ثم أجب.',
      'ادخل من الباب: يخبرك رفيقك بمعلومة.',
    ],
    sample:
      'هذه نسخة تجريبية صغيرة في المتصفح. التطبيق الحقيقي يعمل بجانب ألعابك المفضلة مثل Hollow Knight على ويندوز.',
    play: 'العب',
    continue: 'متابعة',
    controls: [
      { keys: ['←', '→', 'A', 'D'], label: 'للحركة' },
      { keys: ['Space', '↑', 'W'], label: 'للقفز' },
      { keys: ['↓', 'S'], label: 'للجلوس على المقعد' },
    ],
    github: 'الكود على GitHub',
    download: 'تطبيق ويندوز',
    studying: 'تدرس',
    loading: 'جارٍ التحميل…',
    loadingPack: 'جارٍ تحميل الأسئلة…',
    section: ['المرج', 'كهوف الكريستال', 'أطلال السماء'],
    sit: 'اجلس',
    wonTitle: 'أنهيت المرحلة!',
    wonText: 'أحسنت، أكملت النسخة التجريبية. يبقى تقدّمك محفوظاً في هذا المتصفح للمرة القادمة.',
    coins: 'عملات',
    right: 'إجابات صحيحة',
    again: 'العب مرة أخرى',
    resetProgress: 'امسح تقدّمي',
    shield: 'درع',
    language: 'اللغة',
    seen: 'أسئلة رأيتها',
    rewards: {
      [EFFECTS.coins]: 'عملات',
      [EFFECTS.heart]: 'قلب',
      [EFFECTS.shield]: 'ثوانٍ من الدرع',
    } as Record<string, string>,
  },
} satisfies Record<Lang, unknown>;

export type DemoText = (typeof DEMO)['en'];

export function demoText(language: string): DemoText {
  return DEMO[langOf(language)];
}

/** Overlay text from the shared locales; reward names are the demo's own (coins, not Geo). */
export function t(language: string, key: string): string {
  return (
    demoText(language).rewards[key] ??
    (messages(language).overlay as Record<string, string>)[key] ??
    key
  );
}

export function reasonText(language: string, reason: string): string {
  if (reason === 'player.died') return t(language, 'died');
  if (reason === 'player.rested') return t(language, 'rested');
  return t(language, 'generic');
}

export const isRtl = rtl;

export const LINKS = {
  repo: 'https://github.com/Mohammed-Hashim18/LearnThroughGames',
  release: 'https://github.com/Mohammed-Hashim18/LearnThroughGames/releases/latest',
};
