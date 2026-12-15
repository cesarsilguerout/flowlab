import { createRoot } from 'react-dom/client';
import '@fontsource-variable/work-sans/index.css';
import '@fontsource-variable/instrument-sans/index.css';
import './design/tokens.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(<App />);
