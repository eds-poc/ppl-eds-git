import React from 'react';
import ExtensionRegistration from './ExtensionRegistration';
import CsvDialog from './CsvDialog';

// one page, two uses: the dialog at #/csv, the button's registration otherwise
export default function App() {
  return window.location.hash.startsWith('#/csv') ? <CsvDialog /> : <ExtensionRegistration />;
}
