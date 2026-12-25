/** The player's files: session logs, backups and where all of it is kept; and the phone */

import { useEffect, useState } from 'react';
import { useAppSettingsContext } from '../contexts/AppSettingsContext';
import { useDataStore } from '../contexts/DataStoreContext';
import { usePanelContext } from '../contexts/PanelLayoutContext';
import type { CompanionServer } from '../hooks/useCompanionServer';
import { cn } from '../lib/cn';
import { choose, invoke, isDesktop, localConfig } from '../lib/desktop';
import { loadStorageMode } from '../lib/dropbox';
import { sayStamp } from '../lib/settingsWords';
import { LinkButton } from './AutomationBody';
import { chipClass, FootButton, TONE } from './AutomationParts';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import {
  Heading,
  Hint,
  NumberField,
  OnPage,
  Page,
  Part,
  Setting,
  SwitchSetting,
} from './SettingsParts';

export function LogsPage({ kept }: { kept: number | null }) {
  const s = useAppSettingsContext();
  const { togglePanel } = usePanelContext();
  return (
    <Page id="logs">
      <SwitchSetting
        label="Write down each session"
        note="All the game says and all you type, in a text file for each time you play."
        also="session logging log transcript record enable"
        checked={s.sessionLoggingEnabled}
        onChange={s.updateSessionLoggingEnabled}
      />
      <OnPage>
        <button
          type="button"
          onClick={() => togglePanel('logs')}
          className={cn(chipClass, 'self-start')}
        >
          {kept ? `Read them (${kept.toLocaleString('en-US')})` : 'Read them'}
        </button>
      </OnPage>
    </Page>
  );
}

interface Backup {
  path: string;
  timestamp: string;
  tag: string;
  size: number;
}
const WHY: Record<string, string> = {
  'session-start': 'when it started',
  auto: 'by itself',
  'pre-restore': 'before a restore',
};
const saySize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function BackupList() {
  const { restoreBackup } = useDataStore();
  const [list, setList] = useState<Backup[] | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  useEffect(() => {
    invoke<Backup[]>('list_backups')
      .then(setList)
      .catch((e) => setBad(String(e)));
  }, []);
  const restore = async (path: string) => {
    try {
      await restoreBackup?.(path); // (loads the app again)
    } catch (e) {
      setBad(`It did not work: ${e instanceof Error ? e.message : String(e)}`);
      setSure(null);
    }
  };
  return (
    <div className="flex flex-col">
      {bad && <Hint tone="bad">{bad}</Hint>}
      {list?.length === 0 && <Hint>None yet.</Hint>}
      {list?.map((b) => (
        <div key={b.path} className={cn('-mx-3 px-3', sure === b.path && 'bg-[#2a2010] py-2 my-1')}>
          <div className="group flex items-center gap-2 h-6 text-[12.5px]">
            <span className={cn('w-[142px] shrink-0 truncate', TONE.text)}>
              {sayStamp(b.timestamp)}
            </span>
            <span className={cn('flex-1 min-w-0 truncate text-[12px]', TONE.dim)}>
              {WHY[b.tag] ?? b.tag}
            </span>
            <span className={cn('text-[12px]', TONE.dim)}>{saySize(b.size)}</span>
            {sure !== b.path && (
              <LinkButton onClick={() => setSure(b.path)}>
                <span aria-label={`Restore ${sayStamp(b.timestamp)}`}>Restore</span>
              </LinkButton>
            )}
          </div>
          {sure === b.path && (
            <div className="flex flex-col gap-2">
              <Hint tone="mid">
                Your aliases, triggers, maps, notes, counters and all else go back to how they were
                then. What you have now is backed up first, and you stay in the game.
              </Hint>
              <span className="flex gap-2">
                <FootButton go onClick={() => restore(b.path)}>
                  Restore it
                </FootButton>
                <FootButton onClick={() => setSure(null)}>Cancel</FootButton>
              </span>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function BackupsPage() {
  const s = useAppSettingsContext();
  return (
    <Page id="backups">
      <SwitchSetting
        label="Back up by itself"
        note="When it starts and every hour. It keeps the newest 30, one a day for a month, one a week for a year, and one a month before that."
        also="auto-backup automatic hourly snapshot"
        checked={s.autoBackupEnabled}
        onChange={s.updateAutoBackupEnabled}
      />
      <Part words="restore a backup snapshot go back" className="pt-1 flex flex-col gap-1">
        <Heading>Go back to one</Heading>
        <BackupList />
      </Part>
    </Page>
  );
}

const DIRS = 'dataDirs';

function Folders() {
  const dataStore = useDataStore();
  const [dirs, setDirs] = useState<string[]>([]);
  const [says, setSays] = useState<string | null>(null);
  useEffect(() => {
    localConfig()
      .then((c) => c.get<string[]>(DIRS))
      .then((d) => setDirs(d ?? []))
      .catch(console.error);
  }, []);
  const save = async (next: string[]) => {
    const config = await localConfig();
    await config.set(DIRS, next);
    await config.save();
    setDirs(next);
    await dataStore.reloadFromDir(next);
  };
  const add = async () => {
    setSays(null);
    try {
      const path = await choose({ title: 'A folder for DartForge’s files', directory: true });
      if (!path) return;
      if (dirs.includes(path)) return setSays('That one is in the list already.');
      if (!(await invoke<boolean>('check_dir_valid', { path })))
        return setSays('DartForge may not write in that folder.');
      await save([...dirs, path]);
    } catch (e) {
      setSays(`It did not work: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const now = dataStore.activeDataDir;
  return (
    <Part
      words="data location folder directory path dropbox onedrive sync storage"
      className="flex flex-col gap-1.5"
    >
      <Heading>It is kept in</Heading>
      <div className={cn('text-[12px] font-mono break-all', TONE.text)}>
        {now ?? 'the usual folder'}
      </div>
      <Heading side={<LinkButton onClick={add}>Add a folder…</LinkButton>}>
        <span className="block pt-2">Where it looks, in this order</span>
      </Heading>
      {dirs.map((dir) => (
        <div key={dir} className="flex items-center gap-2 min-h-6">
          <span
            className={cn(
              'flex-1 text-[12px] font-mono break-all',
              dir === now ? TONE.text : TONE.mid
            )}
          >
            {dir}
          </span>
          {dir === now && <span className={cn('text-[12px]', TONE.good)}>in use</span>}
          <ConfirmDeleteButton
            variant="fixed"
            size={11}
            title="Leave this folder out. The files in it stay"
            confirmText="Sure?"
            onDelete={() => save(dirs.filter((d) => d !== dir)).catch((e) => setSays(String(e)))}
          />
        </div>
      ))}
      <div className={cn('text-[12px]', TONE.dim)}>
        {dirs.length > 0 ? 'and then the usual folder' : 'The usual folder'}
      </div>
      {says && <Hint tone="warn">{says}</Hint>}
      <OnPage>
        <Hint>
          When it starts, DartForge takes the first one it can use. A folder that is shared between
          computers, like one in Dropbox, gives you the same DartForge on all of them.
        </Hint>
      </OnPage>
    </Part>
  );
}

function WebStorage() {
  const mode = loadStorageMode();
  const [sure, setSure] = useState(false);
  return (
    <Part words="data storage dropbox browser sync mode" className="flex flex-col gap-2">
      <Hint tone="text">
        {mode === 'dropbox' ? 'In your Dropbox' : mode === 'local' ? 'In this browser' : 'Not set'}
      </Hint>
      {sure ? (
        <span className="flex items-center gap-2">
          <FootButton
            go
            onClick={() => {
              localStorage.removeItem('dartforge:storage_mode');
              window.location.reload();
            }}
          >
            Load the page again and choose
          </FootButton>
          <FootButton onClick={() => setSure(false)}>Cancel</FootButton>
        </span>
      ) : (
        <button type="button" onClick={() => setSure(true)} className={cn(chipClass, 'self-start')}>
          Choose again…
        </button>
      )}
    </Part>
  );
}

export function FolderPage() {
  return <Page id="folder">{isDesktop ? <Folders /> : <WebStorage />}</Page>;
}

export function PhonePage({ server }: { server: CompanionServer }) {
  const s = useAppSettingsContext();
  const { info, error } = server;
  const link = (url: string) => (
    <a href={url} target="_blank" rel="noopener noreferrer" className="text-white underline">
      {url}
    </a>
  );
  return (
    <Page id="phone">
      <SwitchSetting
        label="Play on your phone too"
        note="Read the game and send commands from a phone or tablet on the same Wi-Fi."
        also="mobile companion server tablet web remote"
        checked={s.companionEnabled}
        onChange={s.updateCompanionEnabled}
      />
      {error && <Hint tone="bad">{error}</Hint>}
      {info?.running && (
        <Part words="qr code address link phone" className="flex flex-col items-center gap-2 py-1">
          {info.qr_svg && <div dangerouslySetInnerHTML={{ __html: info.qr_svg }} />}
          <Hint tone="mid">Point the phone’s camera at it, or open {link(info.url)}</Hint>
          {info.name_url && (
            <Hint>
              Chrome on Android and Safari on iPhone can open {link(info.name_url)} too, which stays
              the same when your address changes. Firefox cannot.
            </Hint>
          )}
        </Part>
      )}
      <Setting
        label="Port"
        note="Only if another program needs this one."
        also="mobile companion server network"
      >
        <NumberField
          label="Port"
          value={s.companionPort}
          onChange={s.updateCompanionPort}
          min={1024}
          max={65535}
          width={58}
          disabled={!s.companionEnabled}
        />
      </Setting>
    </Page>
  );
}
