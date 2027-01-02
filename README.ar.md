<div dir="rtl">

# تعلّم وأنت تلعب (Game Learning)

[English](README.md) · **العربية**

[![CI](https://github.com/Mohammed-Hashim18/LearnThroughGames/actions/workflows/ci.yml/badge.svg)](https://github.com/Mohammed-Hashim18/LearnThroughGames/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Mohammed-Hashim18/LearnThroughGames?include_prereleases)](https://github.com/Mohammed-Hashim18/LearnThroughGames/releases)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

**ادرس داخل الألعاب التي تلعبها أصلًا.** تبقى في لعبتك (Hollow Knight أولًا)، وفي لحظات طبيعية، مثل بعد الخسارة أو عند المقعد، يظهر لك داخل اللعبة سؤال قصير من **مادتك الدراسية**. والإجابة الصحيحة تساعدك في اللعب: عملات (Geo) وطاقة (soul) ودرع قصير. ورفيق صغير يشجعك.

> **الحالة:** نموذج أولي (0.3، إصدار تجريبي). يُبنى علنًا، والملاحظات والمساهمات مرحَّب بها.

## كيف يعمل

1. **أحضر مادتك:** كتاب (PDF)، أو ملاحظاتك، أو بطاقات مراجعة (Anki أو Quizlet أو CSV).
2. **الذكاء الاصطناعي يصنع حزمة محتوى:** معلومات ودروس قصيرة وأسئلة من خمسة أنواع وصوت، ويراجع ذكاءٌ اصطناعي ثانٍ كل خطوة ([كيف](docs/CONTENT-FORMAT.md)).
3. **العب:** يعمل البرنامج بجانب لعبتك ويقدّم السؤال المناسب في الوقت المناسب. والتكرار المتباعد يختار ما تحتاج إلى مراجعته. وكل شيء يعمل دون إنترنت أثناء اللعب ([الخصوصية](docs/PRIVACY.md)).

## المزايا

✅ جُرّب في لعب حقيقي · 🧪 مبني ومختبَر آليًّا، وينتظر تجربة لعب حقيقية · 🗺️ مخطَّط له ([التفاصيل](docs/TESTING-STATUS.md))

| المجال       | الميزة                                                                                          | الحالة |
| ------------ | ----------------------------------------------------------------------------------------------- | ------ |
| **اللحظات**  | سؤال بعد الخسارة، مع مكافأة داخل اللعبة                                                         | ✅     |
|              | عند المقاعد (مع درس قصير)، وفي المناطق الجديدة، وقبل المعارك الكبيرة، وكل N دقيقة، وتمرين إحماء | 🧪     |
|              | معلومات «هل تعلم؟» أثناء التحميل وعند التحدث مع الشخصيات                                        | 🧪     |
|              | استراحة دراسة: تتوقف اللعبة حتى تجيب عددًا كافيًا من الأسئلة                                       | 🧪     |
| **الأسئلة**   | اختيار من متعدد، وصح أو خطأ                                                                     | ✅     |
|              | كتابة الإجابة، والترتيب، والتوصيل؛ مع تلميحات ووقت محدد                                          | 🧪     |
|              | القراءة بصوت عالٍ (أصوات عربية وإنجليزية)                                                        | ✅     |
|              | الإجابة بالصوت (تجريبية: بطيئة، وتحتاج إلى الكلمات نفسها)                                        | 🧪     |
| **الرفيق**   | يظهر عند تحميل حفظ اللعبة، ويلبس زيّ اللعبة، ويتفاعل ويتكلم                                      | 🧪     |
|              | قوى الرفيق: طاقة ودرع قصير مع الإجابة الصحيحة                                                    | 🧪     |
|              | يقاتل بجانبك بعد سلسلة إجابات صحيحة                                                             | 🗺️     |
| **المحتوى**  | مسار الذكاء الاصطناعي: كتاب أو ملاحظات ← دروس ومعلومات وأسئلة وصوت                                | ✅     |
|              | استيراد Anki وQuizlet وCSV (دون ذكاء اصطناعي)                                                   | 🧪     |
|              | حزم أمثلة: بالعربية (حيوانات مدهشة)، وبالإنجليزية (المجموعة الشمسية، ودورة الماء)                | ✅     |
| **البرنامج** | مثبّت لنظام Windows، وتحديث تلقائي، والتبديل بين العربية والإنجليزية                              | ✅     |
|              | الأسئلة مرسومة داخل اللعبة (ملء الشاشة، ويد التحكم، والنص العربي)                                | 🧪     |
|              | عدة لاعبين، وقوالب، ورمز سري لولي الأمر، وتقرير التقدم، وملخص أسبوعي، والهاتف لوحةً للإجابة         | 🧪     |
|              | إمكانية الوصول: حجم النص، والتباين العالي، والخط المقروء، وتقليل الحركة                         | 🧪     |
| **الألعاب**   | Hollow Knight (تعديل mod)                                                                       | ✅     |
|              | لعبة مجانية يستطيع أي أحد تجربتها، وألعاب أخرى                                                  | 🗺️     |

## جرّبه

**في متصفحك، بلا تثبيت:** [mohammed-hashim18.github.io/LearnThroughGames/play](https://mohammed-hashim18.github.io/LearnThroughGames/play/?lang=ar) — لعبة منصّات صغيرة تعمل بالمحرّك نفسه، مع الرفيق والصوت المباشر و«استخدم ملاحظاتي». لجنة التحكيم: افتحوا الرابط الذي وصلكم (فيه رمز يفتح الذكاء الاصطناعي والصوت كاملين).

**على ويندوز مع Hollow Knight:**

1. نزّل الملف **`GameLearning-Setup-<version>.exe`** من [صفحة الإصدارات](https://github.com/Mohammed-Hashim18/LearnThroughGames/releases) وشغّله. قد يظهر تحذير «ناشر غير معروف» لأن البرنامج غير موقَّع رقميًا بعد: اختر **More info** ثم **Run anyway**.
2. تفتح النافذة الرئيسية ومعها حزمة أمثلة. اختر **العربية** أو **English** من أعلى النافذة.
3. **للعب Hollow Knight:** نزّل أيضًا الملف `GameLearning-HollowKnight-<version>.zip` واتبع [دليل التعديل](integrations/hollow-knight/README.md) (بالإنجليزية). شغّل اللعبة بوضع **نافذة بلا حدود** (borderless window) لترى الرفيق.
4. **مادتك الخاصة:** اضغط **اختيار المادة** في النافذة الرئيسية. وكل ما سوى ذلك في [دليل الاستخدام](docs/USER-GUIDE.md) (بالإنجليزية).

هل تجرّب البرنامج معنا؟ اتبع [دليل التجربة](docs/PLAYTEST-GUIDE.md) واملأ [نموذج الملاحظات](https://github.com/Mohammed-Hashim18/LearnThroughGames/issues/new?template=playtest.yml).

## للمطورين

يحتاج إلى Node 24 فما فوق وpnpm 10؛ ولتعديل Hollow Knight: ‏.NET SDK وHollow Knight Modding API (مثلًا عبر Lumafly).

</div>

```sh
pnpm install
pnpm test          # unit and end-to-end tests
pnpm app           # start the app (it starts the hub)
pnpm sim           # no game? a fake one: press d to "die"
pnpm demo          # the browser demo (a tiny platformer, no game needed)
pnpm mod:install   # build the Hollow Knight mod into the game's Mods folder
pnpm pipeline all -p <pack>   # book or notes → content pack (needs a Gemini key in .env)
```

```
Hollow Knight mod (C#) ──┐                       ┌── App window and overlay (Electron)
Simulator (fake game) ───┼── Game Protocol ── Hub ┤
Other games (later) ─────┘   (WebSocket)          └── Phone (answer pad)
```

<div dir="rtl">

| المجلد                       | المحتوى                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------ |
| `packages/protocol`          | بروتوكول الاتصال (مخططات zod وJSON Schema). وهو العقد العام لربط الألعاب.        |
| `packages/core`              | المحرك، دون أي إدخال أو إخراج: متى يسأل، وأي سؤال (FSRS)، والتصحيح، والمكافآت. |
| `packages/hub`               | خدمة WebSocket محلية تشغّل المحرك.                                              |
| `packages/locales`           | كل النصوص التي يراها اللاعب: `ar.json` و`en.json`.                              |
| `packages/content`           | صيغة حزمة المحتوى: المعلومات والدروس والأسئلة.                                  |
| `apps/desktop`               | برنامج Electron: النافذة الرئيسية، والطبقة فوق اللعبة، والرفيق، والإعدادات.     |
| `apps/pipeline`              | أداة سطر أوامر تحوّل كتابًا أو ملاحظات إلى حزمة محتوى.                            |
| `apps/web-demo`              | نسخة تجريبية في المتصفح: لعبة منصات صغيرة يشغّلها المحرك الحقيقي.               |
| `integrations/hollow-knight` | تعديل (mod) مبني على Hollow Knight Modding API.                                |
| `integrations/simulator`     | لعبة وهمية، للتطوير دون امتلاك لعبة.                                            |

ابدأ بـ[CONTRIBUTING.md](CONTRIBUTING.md) (بالإنجليزية) وبـ[المهام المناسبة للمبتدئين](https://github.com/Mohammed-Hashim18/LearnThroughGames/labels/good%20first%20issue). ولبناء المثبّت: `pnpm --filter @game-learning/desktop dist` ([الإصدارات](docs/RELEASING.md)).

## الوثائق

الوثائق أدناه بالإنجليزية، والموقع فيه صفحات بالعربية.

| الوثيقة                                                                | ما تغطيه                                                            |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------- |
| [الموقع](https://mohammed-hashim18.github.io/LearnThroughGames/)       | كل الوثائق أدناه في موقع، بالإنجليزية والعربية                       |
| [دليل الاستخدام](docs/USER-GUIDE.md)                                    | كل ميزة وكل إعداد                                                   |
| [خارطة الطريق](docs/ROADMAP.md)                                        | الإصدارات V1 وV2 وV3 ومراحلها                                        |
| [البنية](docs/ARCHITECTURE.md) · [البروتوكول](docs/PROTOCOL.md)        | كيف تترابط الأجزاء؛ وكيف يتواصل تعديل اللعبة مع الخدمة المحلية (hub) |
| [صيغة المحتوى](docs/CONTENT-FORMAT.md)                                 | كيف تُخزَّن المادة الدراسية، وصنع حزمة من الملاحظات                     |
| [حزمتك الأولى](docs/tutorial-first-pack.ar.md)                          | اكتب حزمة صغيرة بيدك في 15 دقيقة، وافحصها، والعبها                  |
| [الرفيق](docs/COMPANION.md)                                            | الشخصية: طباعها وشكلها وأزياؤها                                     |
| [الأفكار](docs/IDEAS.md) · [الملخص](docs/BRIEF.md)                      | كل فكرة مع تقييمها؛ والفكرة الأصلية                                  |
| [الخصوصية](docs/PRIVACY.md) · [المنصات](docs/PLATFORMS.md)             | ما يبقى على الجهاز؛ وأجهزة الألعاب والهواتف لاحقًا                     |
| [حالة الاختبار](docs/TESTING-STATUS.md) · [سجل التغييرات](CHANGELOG.md) | ما جُرّب فعلًا؛ وما الذي تغيّر                                           |
| [القرارات (ADR)](docs/adr/)                                            | القرارات الكبيرة وأسبابها                                           |

## الرخصة

الشيفرة: [Apache-2.0](LICENSE). ولحزم المحتوى رخصها الخاصة (الأمثلة: CC BY-SA 4.0)؛ والكتب المدرسية المحمية بحقوق النشر تبقى خاصة (المجلد `content/private/` مستثنى في gitignore). وإشعارات الأطراف الثالثة: [THIRD-PARTY.md](THIRD-PARTY.md).

</div>
