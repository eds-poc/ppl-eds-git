/*
 * The "Locations CSV" dialog: download the locations, choose an edited CSV, check it (nothing is
 * written), see what would change, import it (update only: nothing is deleted), then the list of
 * fragments to publish. The work runs in the app's background job; this page asks for its status.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { attach } from '@adobe/uix-guest';
import {
  Button, ButtonGroup, Content, Divider, FileTrigger, Flex, Heading, InlineAlert, ProgressBar,
  TextField,
  Provider, Text, View, defaultTheme,
} from '@adobe/react-spectrum';
import { EXTENSION_ID } from './constants';
import { client, waitFor, zipped } from './api';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function List({ title, lines, total }) {
  if (!lines.length) return null;
  return (
    <View marginTop="size-200">
      <Heading level={4} margin={0}>{title}</Heading>
      <View maxHeight="size-2400" overflow="auto" borderWidth="thin" borderColor="gray-300" borderRadius="small" padding="size-100" marginTop="size-50">
        {lines.map((line) => <div key={line} style={{ fontSize: 13, lineHeight: 1.5 }}>{line}</div>)}
        {total > lines.length && <Text>{`… and ${total - lines.length} more (see the report)`}</Text>}
      </View>
    </View>
  );
}

function Impact({ impact }) {
  if (!impact?.length) return null;
  return (
    <View marginTop="size-200">
      <Heading level={4} margin={0}>Find pages, once the fragments are published</Heading>
      <table style={{ fontSize: 13, borderCollapse: 'collapse', marginTop: 4 }}>
        <thead>
          <tr>{['Language', 'New', 'Changed', 'Removed'].map((h) => <th key={h} style={{ textAlign: 'left', paddingRight: 24 }}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {impact.map((l) => (
            <tr key={l.language}>
              <td style={{ paddingRight: 24 }}>{l.language}</td>
              <td>{l.added}</td>
              <td>{l.changed}</td>
              <td>{l.removed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </View>
  );
}

const FILE_LABELS = {
  csv: 'Save the locations file',
  report: 'Save the report',
  backup: 'Save the backup (fragments before the import)',
};

const FILE_NAMES = {
  csv: () => `locations-${new Date().toISOString().slice(0, 10)}.csv`,
  report: (id) => `${id}-report.txt`,
  backup: (id) => `${id}-backup.json`,
};

// saves a file from its link here, in the dialog: the console's dialog frame can't open a file in a
// new tab (the tab stays blank), but the file storage lets the dialog read it
async function save(link, jobId) {
  const response = await fetch(link.url);
  if (!response.ok) throw new Error(`The file couldn't be read (${response.status}); the link works for 30 minutes`);
  const url = URL.createObjectURL(await response.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = FILE_NAMES[link.file](jobId);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// a finished job's files: a button that saves each, and its link to copy into a browser tab (if
// the console doesn't let the dialog save files)
function Downloads({ links, jobId, onError }) {
  if (!links.length) return null;
  return (
    <View marginTop="size-200">
      <Flex gap="size-150" wrap>
        {links.map((l) => (
          <Button key={l.file} variant="secondary" onPress={() => save(l, jobId).catch((e) => onError(e.message))}>
            {FILE_LABELS[l.file]}
          </Button>
        ))}
      </Flex>
      {links.map((l) => (
        <TextField
          key={l.file}
          label={`If nothing is saved: copy this link into a new browser tab (${FILE_NAMES[l.file](jobId)}, works for 30 minutes)`}
          value={l.url}
          isReadOnly
          width="100%"
          marginTop="size-150"
          onFocus={(e) => e.target.select()}
        />
      ))}
    </View>
  );
}

function progressText(job) {
  if (!job) return 'Starting…';
  if (job.status === 'queued') return 'Waiting to start…';
  if (job.kind === 'import' && job.progress) return `Saving changes: ${job.progress.done} of ${job.progress.total}`;
  if (job.kind === 'import') return 'Checking the file against Author again…';
  if (job.kind === 'check') return 'Checking the file against Author (nothing is written)…';
  return 'Reading the locations from Author…';
}

export default function CsvDialog() {
  const [connection, setConnection] = useState(null);
  const [file, setFile] = useState(null);
  const [job, setJob] = useState(null);
  const [checked, setChecked] = useState(null);
  const [imported, setImported] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [links, setLinks] = useState([]);
  const [linksOf, setLinksOf] = useState('');

  useEffect(() => {
    attach({ id: EXTENSION_ID }).then(setConnection).catch((e) => setError(e.message));
  }, []);
  const auth = connection?.sharedContext.get('auth');
  const theme = connection?.sharedContext.get('theme');
  const api = useMemo(() => (auth ? client(auth) : null), [auth]);

  const run = async (op, input) => {
    setError('');
    setBusy(true);
    setJob(null);
    setLinks([]);
    try {
      const started = await api.start(op, input);
      const done = await waitFor(api, started.id, setJob);
      const files = ['csv', 'report', 'backup'].filter((f) => done.files?.[f] && (f !== 'csv' || op === 'export'));
      setLinks(await Promise.all(files.map(async (f) => ({ file: f, url: await api.link(done.id, f) }))));
      setLinksOf(done.id);
      return done;
    } catch (e) {
      setError(e.message);
      return null;
    } finally {
      setBusy(false);
    }
  };
  const exportCsv = async () => {
    setChecked(null);
    setImported(null);
    const done = await run('export');
    if (done?.status === 'failed') setError(done.error);
  };
  const check = async () => {
    setChecked(null);
    setImported(null);
    const done = await run('check', { csv: await zipped(file), fileName: file.name });
    if (done?.status === 'done') setChecked(done);
    else if (done) setError(done.error);
  };
  const importChecked = async () => {
    const done = await run('import', { checkId: checked.id });
    if (done) setImported(done);
    if (done?.status === 'failed') setError(done.error);
    if (done) setChecked(null);
  };

  if (!connection) {
    return error ? <Text>{error}</Text> : <ProgressBar label="Loading…" isIndeterminate />;
  }
  const s = checked?.summary;
  return (
    <Provider theme={defaultTheme} colorScheme={theme === 'dark' ? 'dark' : 'light'}>
      <View padding="size-250">
        <Content>
          <Text>
            Change or add locations in bulk: download the locations, edit the rows to change in
            Excel (keep only those rows, or all of them), save as CSV UTF-8, then check and import
            the file. Nothing is deleted, and nothing is published: you publish the changed
            fragments afterwards.
          </Text>
        </Content>

        <Flex gap="size-150" marginTop="size-200" wrap alignItems="center">
          <Button variant="secondary" onPress={exportCsv} isDisabled={busy}>Download the locations (CSV)</Button>
          <FileTrigger acceptedFileTypes={['.csv', 'text/csv']} onSelect={(list) => { setFile(list?.[0] || null); setChecked(null); setImported(null); }}>
            <Button variant="secondary" isDisabled={busy}>Choose a CSV file…</Button>
          </FileTrigger>
          {file && <Text>{file.name}</Text>}
          <Button variant="accent" onPress={check} isDisabled={busy || !file}>Check the file</Button>
        </Flex>

        {busy && (
          <View marginTop="size-300">
            <ProgressBar
              label={progressText(job)}
              isIndeterminate={!job?.progress}
              value={job?.progress ? job.progress.done : undefined}
              maxValue={job?.progress ? job.progress.total : undefined}
              width="100%"
            />
          </View>
        )}

        {error && (
          <InlineAlert variant="negative" marginTop="size-300">
            <Heading>Stopped</Heading>
            <Content>{error}</Content>
          </InlineAlert>
        )}

        {s && !s.ok && (
          <InlineAlert variant="negative" marginTop="size-300">
            <Heading>The file can't be imported yet</Heading>
            <Content>Fix these in the file, save it, then choose it and check it again. Nothing was written.</Content>
          </InlineAlert>
        )}
        {s && !s.ok && <List title={`Problems (${s.problemCount + s.errorCount})`} lines={[...s.problems, ...s.errors]} total={s.problemCount + s.errorCount} />}

        {s?.ok && !s.steps && (
          <InlineAlert variant="info" marginTop="size-300">
            <Heading>Nothing to change</Heading>
            <Content>{`The ${plural(s.rows, 'row')} in the file are the same as on Author.`}</Content>
          </InlineAlert>
        )}
        {s?.ok && s.steps > 0 && (
          <View marginTop="size-300">
            <InlineAlert variant="info">
              <Heading>Ready to import</Heading>
              <Content>
                {`${plural(s.rows, 'row')} in the file: ${s.createCount} new, ${s.updateCount} changed, ${s.rows - s.createCount - s.updateCount} already the same. `}
                {`The other ${plural(s.kept, 'location')} stay as they are; nothing is deleted. Empty cells clear their field.`}
              </Content>
            </InlineAlert>
            <List title={`New (${s.createCount})`} lines={s.create.map((c) => `${c.path}  (${c.title})`)} total={s.createCount} />
            <List
              title={`Changed (${s.updateCount})`}
              lines={s.update.map((u) => `${u.label}: ${u.changes.join(', ')}${u.emptied.length ? `  (emptied: ${u.emptied.join(', ')})` : ''}`)}
              total={s.updateCount}
            />
            <List title={`Folder titles (${s.titles.length})`} lines={s.titles.map((t) => `${t.path}: "${t.before}" → "${t.title}"`)} total={s.titles.length} />
            <Impact impact={s.impact} />
          </View>
        )}
        {s?.ok && s.steps > 0 && (
          <ButtonGroup marginTop="size-300">
            <Button variant="accent" onPress={importChecked} isDisabled={busy}>{`Import ${plural(s.steps, 'change')}`}</Button>
          </ButtonGroup>
        )}

        {imported?.status === 'done' && (
          <View marginTop="size-300">
            <InlineAlert variant="positive">
              <Heading>Imported</Heading>
              <Content>
                {`${plural(imported.summary.saved, 'change')} saved as drafts, and Author matches the file. `}
                Publish these fragments (select them in the list, then Publish); the find pages
                then update on their own.
              </Content>
            </InlineAlert>
            <List title={`To publish (${imported.summary.toPublish.length})`} lines={imported.summary.toPublish} total={imported.summary.toPublish.length} />
          </View>
        )}
        {!busy && <Downloads links={links} jobId={linksOf} onError={setError} />}
        <Divider size="S" marginTop="size-300" />
        <Flex justifyContent="end" marginTop="size-150">
          <Button variant="secondary" onPress={() => connection.host.modal.close()} isDisabled={busy}>Close</Button>
        </Flex>
      </View>
    </Provider>
  );
}
