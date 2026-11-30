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
    menu: 'Start screen',
    own: {
      or: 'or',
      open: 'Use my own notes',
      openSub: 'An AI turns your notes into a lesson and questions, right here in your browser.',
      playLast: 'Play my last pack',
      modeOwn: 'Your own AI (no key)',
      modeOwnSub: 'Copy a prompt into the AI chat you already use, then paste its answer here.',
      modeKey: 'A Gemini key',
      modeKeySub: 'This page asks Gemini for you, with your free key.',
      copyPrompt: 'Copy the prompt',
      copied: 'Copied! Paste it into ChatGPT, Gemini, Claude… and wait for the whole answer.',
      copyFailed: 'Copying did not work here: select the prompt below and copy it.',
      showPrompt: 'Show the prompt',
      step1: '1. Copy the prompt into your AI chat',
      step2: "2. Paste the AI's whole answer here",
      answerPlaceholder: 'Paste the answer here (it starts with { )',
      found: 'Found {facts} facts, {lessons} lesson(s) and {questions} questions.',
      leftOut: '{n} question(s) will be left out (not in the right shape).',
      problems: {
        'no-json':
          'This does not look like the answer to the prompt. Paste the whole answer, from { to }. If it stopped in the middle, ask the AI to "continue".',
        'cut-off':
          'The answer stops in the middle (the AI ran out of room). Ask it to "continue", and paste the rest after it; or ask for fewer questions.',
        'bad-json':
          'The answer has a mistake in its format. Ask the AI: "Your JSON is not valid, please send it again, complete."',
        'wrong-shape':
          'The answer is missing a part ({detail}). Ask the AI to follow the format in the prompt exactly.',
        'no-photos': 'The AI says it got no photos.',
      } as Record<string, string>,
      ownPrivacy:
        'This page sends nothing: you paste your notes into the AI chat yourself, and its terms apply. Your pack is kept in this browser so you can play it again.',
      makeOwn: 'Play with my questions',
      ownTooShort: 'Please write a little more first: at least two or three sentences.',
      ownNeedNotes: 'Paste or type your notes above first.',
      notesCut:
        'Your notes were too long and were cut at {limit} characters. Make one pack per part.',
      keyCut: 'With a Gemini key, only the first {limit} characters are used.',
      looksLikeAnswer: "This looks like the AI's answer, not your notes.",
      useAsAnswer: 'Use it as the answer',
      title: 'Make your own pack',
      intro:
        'Paste a few lines of notes on any topic. An AI finds the facts, writes a short lesson and questions, and you play with them.',
      notes: 'Your notes',
      notesPlaceholder: 'Paste or type your notes here: a few sentences up to a page…',
      language: 'Language of the questions',
      key: 'Your Gemini API key',
      keyLink: 'Get a free key',
      keyPlaceholder: 'Paste your key here',
      privacy:
        "Your notes and key go straight from your browser to Google's Gemini API; this site has no server and stores nothing.",
      keyKept:
        'The key stays in this tab only and is forgotten when you close it. Your generated pack is kept in this browser so you can play it again.',
      sample: 'Try with sample notes',
      generate: 'Make my questions',
      back: 'Back',
      cancel: 'Cancel',
      steps: {
        read: 'Reading your notes',
        facts: 'Finding the facts',
        lesson: 'Writing a short lesson',
        questions: 'Writing questions',
        review: 'Checking them',
      },
      counts: {
        read: '{n} words',
        facts: '{n} facts',
        lesson: '{n} parts',
        questions: '{n} written',
        review: '{n} kept',
      },
      working: 'The AI is working. This takes about half a minute.',
      readyTitle: 'Your pack is ready!',
      ready: '{facts} facts, a short lesson and {questions} questions of {types} kinds.',
      dropped: 'The check removed {n} doubtful question(s).',
      unchecked: 'The check could not run this time, so the questions were not double-checked.',
      play: 'Play with my questions',
      retry: 'Try again',
      errors: {
        'no-key': 'Please paste your Gemini API key first.',
        'bad-key':
          'Google did not accept this key. Check that you copied all of it, or make a new one.',
        quota:
          'This key has reached its free limit for now. Wait a minute and try again, or try tomorrow.',
        busy: 'Gemini is busy right now. Please try again in a moment.',
        network:
          'Could not reach Google. Check your internet connection (or an ad blocker) and try again.',
        'bad-answer': 'The AI sent back something unreadable. Please try again.',
        blocked: 'Google declined to work with these notes. Please try different notes.',
        'too-short': 'Please write a little more: at least two or three sentences.',
        'too-few':
          'The AI could not make enough good questions from these notes. Add a few more facts, or try again.',
        cancelled: 'Stopped.',
      } as Record<string, string>,
    },
    tour: {
      open: 'Judge mode',
      openSub: 'See every moment in about a minute, no playing needed',
      stop: 'Stop the tour',
      step: 'Step {n} of {total}',
      steps: {
        intro: 'This is a game. Study material comes inside it, at natural moments. Watch.',
        death: '1. A natural moment: the knight falls…',
        question: '2. …and a short question from the study material appears (read aloud too).',
        reward: '3. A right answer helps you play: coins, a heart back and a shield.',
        bench: '4. At a bench: a short lesson first, then its question.',
        wrong: '5. A wrong answer shows why. Spaced repetition brings it back later.',
        door: '6. A new area: the companion tells a "did you know?".',
        end: 'That is the loop. The real app does this inside Hollow Knight, with any book or notes.',
      },
      endTitle: 'Tour done',
      endText:
        'Now play it yourself, or paste your own notes and the AI turns them into questions.',
      playYourself: 'Play it yourself',
    },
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
    menu: 'الشاشة الأولى',
    own: {
      or: 'أو',
      open: 'استخدم ملاحظاتك',
      openSub: 'يحوّل الذكاء الاصطناعي ملاحظاتك إلى درس وأسئلة، هنا في متصفحك.',
      playLast: 'العب بحزمتي الأخيرة',
      modeOwn: 'ذكاؤك الاصطناعي (بلا مفتاح)',
      modeOwnSub: 'انسخ طلبًا جاهزًا إلى المحادثة التي تستخدمها، ثم الصق جوابها هنا.',
      modeKey: 'مفتاح Gemini',
      modeKeySub: 'تسأل هذه الصفحة Gemini عنك بمفتاحك المجاني.',
      copyPrompt: 'انسخ الطلب',
      copied: 'تم النسخ! الصقه في ChatGPT أو Gemini أو Claude… وانتظر الجواب كاملًا.',
      copyFailed: 'لم ينجح النسخ هنا: حدّد الطلب في الأسفل وانسخه.',
      showPrompt: 'اعرض الطلب',
      step1: '١. انسخ الطلب إلى محادثة الذكاء الاصطناعي',
      step2: '٢. الصق جواب الذكاء الاصطناعي كاملًا هنا',
      answerPlaceholder: 'الصق الجواب هنا (يبدأ بـ { )',
      found: 'وُجد {facts} معلومة، و{lessons} درس، و{questions} سؤالًا.',
      leftOut: 'سيُترك {n} سؤال لأنه ليس بالشكل المطلوب.',
      problems: {
        'no-json':
          'لا يبدو هذا جواب الطلب. الصق الجواب كله من { إلى }. وإن توقف في المنتصف فاطلب منه «أكمل».',
        'cut-off':
          'الجواب ينقطع في المنتصف (نفدت مساحة الذكاء الاصطناعي). اطلب منه «أكمل» والصق الباقي بعده، أو اطلب أسئلة أقل.',
        'bad-json':
          'في شكل الجواب خطأ. اطلب من الذكاء الاصطناعي: «الـ JSON غير صالح، أرسله مرة أخرى كاملًا».',
        'wrong-shape':
          'ينقص الجواب جزء ({detail}). اطلب منه أن يلتزم بالشكل الموجود في الطلب تمامًا.',
        'no-photos': 'يقول الذكاء الاصطناعي إنه لم يستلم صورًا.',
      } as Record<string, string>,
      ownPrivacy:
        'هذه الصفحة لا ترسل شيئًا: أنت تلصق ملاحظاتك في محادثة الذكاء الاصطناعي بنفسك، وتنطبق شروطها. تُحفظ حزمتك في هذا المتصفح لتلعبها مرة أخرى.',
      makeOwn: 'العب بأسئلتي',
      ownTooShort: 'اكتب أكثر قليلًا أولًا: جملتين أو ثلاثًا على الأقل.',
      ownNeedNotes: 'الصق ملاحظاتك أو اكتبها في الأعلى أولًا.',
      notesCut: 'ملاحظاتك أطول من اللازم فقُصّت عند {limit} حرف. اصنع حزمة لكل جزء.',
      keyCut: 'مع مفتاح Gemini تُستعمل أول {limit} حرف فقط.',
      looksLikeAnswer: 'يبدو هذا جواب الذكاء الاصطناعي، لا ملاحظاتك.',
      useAsAnswer: 'استعمله جوابًا',
      title: 'اصنع حزمتك الخاصة',
      intro:
        'الصق بضعة أسطر من ملاحظاتك في أي موضوع. يستخرج الذكاء الاصطناعي المعلومات ويكتب درساً قصيراً وأسئلة، ثم تلعب بها.',
      notes: 'ملاحظاتك',
      notesPlaceholder: 'الصق ملاحظاتك أو اكتبها هنا: من بضع جمل إلى صفحة…',
      language: 'لغة الأسئلة',
      key: 'مفتاح Gemini API الخاص بك',
      keyLink: 'احصل على مفتاح مجاني',
      keyPlaceholder: 'الصق مفتاحك هنا',
      privacy:
        'تذهب ملاحظاتك ومفتاحك مباشرة من متصفحك إلى واجهة Gemini من Google؛ هذا الموقع بلا خادم ولا يحفظ شيئاً.',
      keyKept:
        'يبقى المفتاح في هذا التبويب فقط ويُنسى عند إغلاقه. تُحفظ حزمتك في هذا المتصفح لتلعب بها مرة أخرى.',
      sample: 'جرّب بملاحظات نموذجية',
      generate: 'اصنع أسئلتي',
      back: 'رجوع',
      cancel: 'إلغاء',
      steps: {
        read: 'قراءة ملاحظاتك',
        facts: 'استخراج المعلومات',
        lesson: 'كتابة درس قصير',
        questions: 'كتابة الأسئلة',
        review: 'مراجعتها',
      },
      counts: {
        read: '{n} كلمة',
        facts: '{n} معلومة',
        lesson: '{n} أجزاء',
        questions: '{n} سؤالاً',
        review: 'بقي {n}',
      },
      working: 'الذكاء الاصطناعي يعمل الآن. يستغرق ذلك نحو نصف دقيقة.',
      readyTitle: 'حزمتك جاهزة!',
      ready: '{facts} معلومة، ودرس قصير، و{questions} سؤالاً من {types} أنواع.',
      dropped: 'حذفت المراجعة {n} من الأسئلة المشكوك فيها.',
      unchecked: 'تعذّرت المراجعة هذه المرة، فلم تُراجع الأسئلة مرة ثانية.',
      play: 'العب بأسئلتي',
      retry: 'حاول مرة أخرى',
      errors: {
        'no-key': 'الصق مفتاح Gemini API أولاً من فضلك.',
        'bad-key': 'لم تقبل Google هذا المفتاح. تأكّد أنك نسخته كاملاً، أو أنشئ مفتاحاً جديداً.',
        quota: 'وصل هذا المفتاح إلى حدّه المجاني الآن. انتظر دقيقة ثم حاول مجدداً، أو حاول غداً.',
        busy: 'خدمة Gemini مشغولة الآن. حاول مرة أخرى بعد قليل.',
        network:
          'تعذّر الوصول إلى Google. تحقّق من اتصالك بالإنترنت (أو من مانع الإعلانات) وحاول مجدداً.',
        'bad-answer': 'أرسل الذكاء الاصطناعي ردّاً غير مفهوم. حاول مرة أخرى.',
        blocked: 'رفضت Google العمل على هذه الملاحظات. جرّب ملاحظات أخرى.',
        'too-short': 'اكتب أكثر قليلاً من فضلك: جملتين أو ثلاثاً على الأقل.',
        'too-few':
          'لم يستطع الذكاء الاصطناعي صنع أسئلة جيدة كافية من هذه الملاحظات. أضف معلومات أكثر، أو حاول مجدداً.',
        cancelled: 'توقّف.',
      } as Record<string, string>,
    },
    tour: {
      open: 'جولة للمحكّمين',
      openSub: 'شاهد كل اللحظات في دقيقة تقريباً دون أن تلعب',
      stop: 'أوقف الجولة',
      step: 'الخطوة {n} من {total}',
      steps: {
        intro: 'هذه لعبة، والمادة الدراسية تأتي داخلها في لحظات طبيعية. شاهد.',
        death: '1. لحظة طبيعية: الفارس يسقط…',
        question: '2. …فيظهر سؤال قصير من المادة الدراسية (ويُقرأ بصوت أيضاً).',
        reward: '3. الإجابة الصحيحة تساعدك في اللعب: عملات، وقلب، ودرع.',
        bench: '4. عند المقعد: درس قصير أولاً، ثم سؤاله.',
        wrong: '5. الإجابة الخاطئة تعرض السبب، والتكرار المتباعد يعيد السؤال لاحقاً.',
        door: '6. منطقة جديدة: الرفيق يحكي «هل تعلم؟».',
        end: 'هذه هي الحلقة كاملة. التطبيق الحقيقي يفعلها داخل Hollow Knight وبأي كتاب أو ملاحظات.',
      },
      endTitle: 'انتهت الجولة',
      endText: 'العب بنفسك الآن، أو الصق ملاحظاتك ليحوّلها الذكاء الاصطناعي إلى أسئلة.',
      playYourself: 'العب بنفسك',
    },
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
