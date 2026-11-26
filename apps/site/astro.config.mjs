import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';

const REPO = 'https://github.com/Mohammed-Hashim18/LearnThroughGames';

/** A sidebar link with its Arabic label (pages without an Arabic version fall back to English). */
const page = (label, ar, slug) => ({ label, slug, translations: { ar } });

export default defineConfig({
  site: 'https://mohammed-hashim18.github.io',
  base: '/LearnThroughGames/',
  integrations: [
    starlight({
      title: { en: 'Game Learning', ar: 'تعلّم وأنت تلعب' },
      description: 'Study inside the games you already play.',
      logo: { src: './src/assets/companion.svg', alt: '' },
      favicon: '/favicon.svg',
      defaultLocale: 'root',
      locales: {
        root: { label: 'English', lang: 'en' },
        ar: { label: 'العربية', lang: 'ar', dir: 'rtl' },
      },
      social: [{ icon: 'github', label: 'GitHub', href: REPO }],
      editLink: { baseUrl: `${REPO}/edit/main/apps/site/` },
      components: {
        ThemeProvider: './src/components/ThemeProvider.astro',
        ThemeSelect: './src/components/ThemeSelect.astro',
      },
      customCss: [
        '@fontsource/noto-sans-arabic/400.css',
        '@fontsource/noto-sans-arabic/700.css',
        './src/styles/theme.css',
      ],
      sidebar: [
        {
          label: 'Get started',
          translations: { ar: 'ابدأ' },
          items: [
            page('What it is', 'ما هو', 'overview'),
            page('Install and try', 'التثبيت والتجربة', 'start'),
            {
              label: 'Try in the browser',
              translations: { ar: 'جرّب في المتصفح' },
              link: '/play/',
              attrs: { target: '_self' },
            },
          ],
        },
        {
          label: 'Guides',
          translations: { ar: 'أدلة' },
          items: [
            page('User guide', 'دليل الاستخدام', 'guides/user-guide'),
            page('Play-test guide', 'دليل التجربة', 'guides/playtest'),
            page('Content packs', 'حزم المحتوى', 'guides/content-packs'),
            page('The companion', 'الرفيق', 'guides/companion'),
          ],
        },
        {
          label: 'For developers',
          translations: { ar: 'للمطورين' },
          items: [
            page('Architecture', 'البنية', 'developers/architecture'),
            page('Game protocol', 'بروتوكول اللعبة', 'developers/protocol'),
            page('Platforms', 'المنصات', 'developers/platforms'),
            page('Contributing', 'المساهمة', 'developers/contributing'),
          ],
        },
        {
          label: 'Project',
          translations: { ar: 'المشروع' },
          items: [
            page('Roadmap', 'خارطة الطريق', 'project/roadmap'),
            page('Testing status', 'حالة الاختبار', 'project/testing-status'),
            page('Changelog', 'سجل التغييرات', 'project/changelog'),
            page('Privacy', 'الخصوصية', 'project/privacy'),
          ],
        },
      ],
    }),
  ],
});
