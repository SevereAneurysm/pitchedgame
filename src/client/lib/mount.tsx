import { StrictMode, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';

/** Puts a whole screen on the page. */
export const mount = (Screen: ComponentType): void => {
  const root = document.getElementById('root');
  if (!root) return;
  createRoot(root).render(
    <StrictMode>
      <Screen />
    </StrictMode>
  );
};
