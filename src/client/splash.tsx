// Opens the feed post. Like game.tsx, it asks the server first and loads the rest alongside.

import '@fontsource/young-serif/latin-400.css';
import './index.css';

import { askEarly } from './lib/init';

// A post further down the feed can be hidden. It asks once it's seen (see screens/Splash.tsx).
if (!document.hidden) askEarly();

void Promise.all([import('./lib/mount'), import('./screens/Splash')]).then(
  ([{ mount }, { Splash }]) => mount(Splash)
);
