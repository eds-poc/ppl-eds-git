/*
 * The "Locations CSV" extension of the Content Fragments console: the button (registered in a
 * hidden frame) and its dialog (#/csv), see ../../../../README.md.
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './components/App';

createRoot(document.getElementById('root')).render(<App />);
