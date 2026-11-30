// Bundled Arabic font (OFL, ADR 0009): the same clear letters on every PC, offline.
import '@fontsource-variable/rubik/wght.css';
import '@fontsource/noto-sans-arabic/arabic-400.css';
import '@fontsource/noto-sans-arabic/arabic-700.css';
// Optional readable font (setting readableFont, OFL).
import '@fontsource/atkinson-hyperlegible/latin-400.css';
import '@fontsource/atkinson-hyperlegible/latin-700.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ReviewApp } from './Review.tsx';
import './settings.css';
import './review.css';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <ReviewApp />
    </StrictMode>,
  );
}
