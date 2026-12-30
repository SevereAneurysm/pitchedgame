// Opens the full game. Only what's needed to ask the server is loaded here: the game itself comes
// alongside the answer, not before it (see lib/init.ts).

import '@fontsource/young-serif/latin-400.css';
import '@fontsource/noto-music/music-400.css';
import './index.css';

import { askEarly } from './lib/init';

askEarly();

void Promise.all([import('./lib/mount'), import('./App')]).then(
  ([{ mount }, { App }]) => mount(App)
);
