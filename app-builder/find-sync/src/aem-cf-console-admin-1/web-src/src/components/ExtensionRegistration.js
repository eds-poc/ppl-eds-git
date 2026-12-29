import { useEffect } from 'react';
import { register } from '@adobe/uix-guest';
import { AUTHOR_HOST, EXTENSION_ID } from './constants';

// The "Locations CSV" button above the fragment list. Only on our AEM Author: an approved
// extension shows in every AEM environment of the organisation.
export default function ExtensionRegistration() {
  useEffect(() => {
    const repo = new URLSearchParams(window.location.search).get('repo') || '';
    if (repo.replace(/^https?:\/\//, '').replace(/\/$/, '') !== AUTHOR_HOST) return;
    (async () => {
      const connection = await register({
        id: EXTENSION_ID,
        methods: {
          headerMenu: {
            getButtons() {
              return [{
                id: `${EXTENSION_ID}.open`,
                label: 'Locations CSV',
                icon: 'Table',
                onClick: () => connection.host.modal.showUrl({
                  title: 'Locations CSV',
                  url: '/index.html#/csv',
                  width: 900,
                  height: 'auto',
                }),
              }];
            },
          },
        },
      });
    })();
  }, []);
  return null;
}
