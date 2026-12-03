import type { Lang } from '@game-learning/locales';
import { Mic, MicOff, X } from 'lucide-react';
import { useEffect } from 'react';
import type { DemoLiveView } from './useDemoLive.ts';

export const LIVE_AGREED_KEY = 'game-learning:demo-live-agreed';

const TEXT = {
  en: {
    turnOn: 'Talk to the companion',
    beta: 'beta',
    talk: 'Talk',
    talkKey: 'T',
    turnOff: 'Turn live voice off',
    consentTitle: 'Talk with the companion',
    consentIntro:
      'Live voice lets you answer questions and ask the companion anything about what you study, out loud, like a voice chat. It uses the internet:',
    consentSends:
      'Your voice (only while the microphone sign is on), the question, the lesson and your answers go to Google (Gemini Live). Our small server only hands out a short pass; your voice goes straight to Google.',
    consentMemory:
      'The companion keeps short notes (what you find hard, what you like) in this browser so it can bring them up next time.',
    consentMic: 'The browser asks for the microphone. Headphones work best.',
    consentFree: 'Free minutes are limited each day. Everything else in the demo works without it.',
    agree: 'Turn it on',
    cancel: 'Not now',
    connecting: 'Connecting…',
    listening: 'Listening…',
    hint: 'Answer out loud, or press Talk (T) and ask anything.',
    micProblem: 'The microphone could not be opened. Check the browser’s permission.',
    left: '{n} free voice sessions left today',
    muted: 'Companion muted · press M to unmute',
  },
  ar: {
    turnOn: 'تحدّث مع الرفيق',
    beta: 'تجريبي',
    talk: 'تحدّث',
    talkKey: 'T',
    turnOff: 'أوقف الصوت المباشر',
    consentTitle: 'تحدّث مع الرفيق',
    consentIntro:
      'يتيح لك الصوت المباشر أن تجيب عن الأسئلة وتسأل الرفيق عن أي شيء تدرسه، بصوتك، كأنها مكالمة. وهو يستخدم الإنترنت:',
    consentSends:
      'صوتك (فقط أثناء ظهور علامة الميكروفون) والسؤال والدرس وإجاباتك تُرسل إلى Google ‏(Gemini Live). خادمنا الصغير يعطي تصريحًا قصيرًا فقط؛ وصوتك يذهب مباشرة إلى Google.',
    consentMemory:
      'يحفظ الرفيق ملاحظات قصيرة (ما يصعب عليك وما تحب) في هذا المتصفح ليذكرها في المرة القادمة.',
    consentMic: 'سيطلب المتصفح الإذن بالميكروفون. السماعات أفضل.',
    consentFree: 'الدقائق المجانية محدودة كل يوم. كل شيء آخر في النسخة التجريبية يعمل بدونه.',
    agree: 'شغّله',
    cancel: 'ليس الآن',
    connecting: 'جارٍ الاتصال…',
    listening: 'أسمعك…',
    hint: 'أجب بصوتك، أو اضغط «تحدّث» (T) واسأل عن أي شيء.',
    micProblem: 'تعذّر فتح الميكروفون. تحقّق من إذن المتصفح.',
    left: 'بقي {n} من جلسات الصوت المجانية اليوم',
    muted: 'الرفيق صامت · اضغط M لإعادة صوته',
  },
} satisfies Record<Lang, Record<string, string>>;

/** The talk button on the stage: turns live voice on (after agreeing), then talks. */
export function LiveButton(props: {
  lang: Lang;
  on: boolean;
  view: DemoLiveView;
  onAsk: () => void;
  onTalk: () => void;
  onOff: () => void;
  onMute: () => void;
}) {
  const text = TEXT[props.lang];
  const { on, onTalk, onMute } = props;
  // T talks, like the app's voice hotkey (not while typing).
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      // The key's place, not its letter: on an Arabic keyboard the T key types "ف".
      if (
        (e.code !== 'KeyT' && e.code !== 'KeyM') ||
        e.repeat ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return;
      const target = e.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'KeyM') onMute();
      else onTalk();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [on, onTalk, onMute]);
  if (!on) {
    return (
      <button type="button" className="live-button" onClick={props.onAsk} data-testid="live-on">
        <Mic size="1em" aria-hidden /> {text.turnOn} <small>{text.beta}</small>
      </button>
    );
  }
  return (
    <span className="live-button-group">
      <button
        type="button"
        className={`live-button${props.view.micOn ? ' listening' : ''}`}
        onClick={onTalk}
        data-testid="live-talk"
        title={
          props.view.left === undefined
            ? `${text.talk} (${text.talkKey})`
            : `${text.talk} (${text.talkKey}) · ${text.left.replace('{n}', String(props.view.left))}`
        }
      >
        {props.view.micProblem ? <MicOff size="1em" aria-hidden /> : <Mic size="1em" aria-hidden />}{' '}
        {text.talk} <kbd>{text.talkKey}</kbd>
      </button>
      <button
        type="button"
        className="live-off"
        onClick={props.onOff}
        aria-label={text.turnOff}
        title={text.turnOff}
      >
        <X size="1em" aria-hidden />
      </button>
    </span>
  );
}

/**
 * Live voice status under the stage's top bar: connecting, listening, what it heard, problems.
 * Not what the companion says: you hear that (a caption of it covered the game).
 */
export function LiveCaption(props: { lang: Lang; view: DemoLiveView; rtl: boolean }) {
  const text = TEXT[props.lang];
  const { view } = props;
  let line: string | undefined;
  let kind = 'said';
  if (view.muted) {
    line = text.muted;
  } else if (view.micProblem) {
    line = text.micProblem;
    kind = 'error';
  } else if (view.phase === 'error') {
    line = view.error;
    kind = 'error';
  } else if (view.phase === 'connecting') line = text.connecting;
  else if (view.phase === 'talking') return null;
  else if (view.heard) {
    line = view.heard;
    kind = 'heard';
  } else if (view.micOn) line = text.listening;
  else if (view.phase === 'ready' && view.left !== undefined && view.left <= 3) {
    line = text.left.replace('{n}', String(view.left));
  } else if (view.phase === 'off') line = text.hint;
  if (!line) return null;
  return (
    <div
      className={`live-caption ${kind}`}
      dir={props.rtl ? 'rtl' : 'ltr'}
      data-testid="live-caption"
      aria-live="polite"
    >
      {view.micOn && <span className="live-dot" aria-hidden />}
      {line}
    </div>
  );
}

/** The agreement before live voice is turned on (voice goes to Google). */
export function LiveConsent(props: { lang: Lang; onAgree: () => void; onCancel: () => void }) {
  const text = TEXT[props.lang];
  return (
    <div className="panel-wrap live-consent-wrap">
      <div className="panel live-consent enter" data-testid="live-consent">
        <h2>
          <Mic size="0.9em" aria-hidden /> {text.consentTitle}
        </h2>
        <p>{text.consentIntro}</p>
        <ul>
          <li>{text.consentSends}</li>
          <li>{text.consentMemory}</li>
          <li>{text.consentMic}</li>
          <li>{text.consentFree}</li>
        </ul>
        <div className="panel-actions">
          <button type="button" className="play" onClick={props.onAgree} data-testid="live-agree">
            {text.agree}
          </button>
          <button type="button" className="link-button" onClick={props.onCancel}>
            {text.cancel}
          </button>
        </div>
      </div>
    </div>
  );
}
