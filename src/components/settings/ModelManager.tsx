import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, CheckCircle2, Cpu, Download, HardDrive, Pause, Play, RefreshCw, ShieldCheck, Trash2, Zap } from 'lucide-react';
import { db } from '@/db/db';
import { CATALOG, detectCapabilities, type Backend, type CatalogModel, type DeviceCapabilities } from '@/ai/local/catalog';
import { installer, plannedFiles, type InstallProgress } from '@/ai/local/installer';
import { ensureLocalLoaded, localGenerate, localState, onLocalState, unloadLocalModel, type LocalState } from '@/ai/local/client';
import { Dialog, ProgressBar, Spinner, useConfirm, useToast } from '@/components/ui';
import { formatBytes } from '@/lib/utils';
import { useApp } from '@/state/AppState';
import type { InstalledModel } from '@/types';

/**
 * Offline AI model manager. Nothing downloads without an explicit confirmation that shows the
 * exact size. Files come from Hugging Face at a pinned commit and every file's SHA-256 is checked
 * against the catalog before the model can be used.
 */
export function ModelManager() {
  const toast = useToast();
  const { settings, updateSettings, online } = useApp();
  const { confirm, confirmNode } = useConfirm();
  const [caps, setCaps] = useState<DeviceCapabilities | null>(null);
  const [backend, setBackend] = useState<Backend>('wasm');
  const [sizes, setSizes] = useState<Record<string, number>>({});
  const [progress, setProgress] = useState<InstallProgress | null>(null);
  const [lstate, setLstate] = useState<{ s: LocalState; detail?: string }>({ s: localState() });
  const [busy, setBusy] = useState<string | null>(null);
  const [testOut, setTestOut] = useState<{ text: string; ms: number; tokens: number } | null>(null);
  const [confirmModel, setConfirmModel] = useState<CatalogModel | null>(null);
  const installed = useLiveQuery(() => db.aiModels.toArray(), []);

  useEffect(() => {
    detectCapabilities().then((c) => { setCaps(c); if (c.backend) setBackend(c.backend); });
    const un1 = installer.subscribe(setProgress);
    const un2 = onLocalState((s, detail) => setLstate({ s, detail }));
    return () => { un1(); un2(); };
  }, []);
  useEffect(() => {
    Promise.all(CATALOG.map(async (m) => [m.id, (await plannedFiles(m.id, backend).catch(() => [])).reduce((n, f) => n + f.size, 0)] as const))
      .then((r) => setSizes(Object.fromEntries(r)));
  }, [backend]);

  const free = caps?.storageQuota != null && caps.storageUsage != null ? caps.storageQuota - caps.storageUsage : undefined;

  async function startDownload(m: CatalogModel) {
    setConfirmModel(null);
    if (!navigator.storage?.persisted || !(await navigator.storage.persisted())) await navigator.storage?.persist?.().catch(() => false);
    setBusy(m.id);
    try {
      await installer.install(m.id, backend);
      const rec = await db.aiModels.get(m.id);
      if (rec?.status === 'installed') {
        await updateSettings({ preferredLocalModel: m.id });
        toast(`${m.name} is installed and verified. HIMMEL can now answer offline.`, 'success');
      } else {
        toast(rec?.error ?? 'Download paused. Tap Resume to continue.');
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    } finally { setBusy(null); setProgress(null); }
  }
  async function remove(rec: InstalledModel) {
    if (!(await confirm({ title: 'Delete offline model?', body: `This frees ${formatBytes(rec.bytesTotal)}. HIMMEL will need the internet until you download a model again.`, danger: true, confirmLabel: 'Delete' }))) return;
    await installer.remove(rec.id);
    toast('Model deleted.', 'success');
  }
  async function verify(rec: InstalledModel) {
    setBusy(rec.id + ':verify');
    const r = await installer.verify(rec.id).finally(() => setBusy(null));
    toast(r.ok ? 'All files verified (SHA-256 match).' : `${r.bad.length} file(s) are missing or damaged. Resume the download to repair them.`, r.ok ? 'success' : 'error');
  }
  async function load(rec: InstalledModel) {
    setBusy(rec.id + ':load');
    try { await ensureLocalLoaded(rec, (d) => setLstate({ s: 'loading', detail: d })); toast('Offline model loaded.', 'success'); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(null); }
  }
  async function test(rec: InstalledModel) {
    setBusy(rec.id + ':test');
    setTestOut(null);
    try {
      if (settings.preferredLocalModel !== rec.id) await updateSettings({ preferredLocalModel: rec.id });
      await ensureLocalLoaded(rec);
      let tokens = 0;
      const r = await localGenerate([
        { role: 'system', content: 'You are HIMMEL, a concise psychology tutor.' },
        { role: 'user', content: 'In one sentence, what does reliability mean in psychological testing?' },
      ], { maxTokens: 60, temperature: 0.2, onToken: () => { tokens++; } });
      setTestOut({ text: r.text, ms: r.ms, tokens });
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    } finally { setBusy(null); }
  }

  return (
    <div>
      {/* Device check */}
      <div className="glass-soft mb-3 p-3 text-sm">
        {!caps ? <span className="flex items-center gap-2 text-muted"><Spinner size={14} /> Checking this device…</span> : (
          <>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <span className="flex items-center gap-1.5"><Zap size={14} className={caps.webgpu ? 'text-success' : 'text-faint'} /> WebGPU: {caps.webgpu ? `yes (${caps.webgpuInfo})` : 'no'}</span>
              <span className="flex items-center gap-1.5"><Cpu size={14} /> CPU threads: {caps.cores ?? '?'}{caps.deviceMemoryGB ? ` · ~${caps.deviceMemoryGB} GB RAM reported` : ''}</span>
              <span className="flex items-center gap-1.5"><HardDrive size={14} /> Free browser storage: {free != null ? formatBytes(free) : 'unknown'} · {caps.opfs ? 'resumable downloads' : 'no resume'}</span>
            </div>
            {caps.warnings.map((w) => <p key={w} className="mt-1.5 flex gap-1.5 text-xs text-warning"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{w}</p>)}
            <label className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted">Engine:</span>
              <select className="select !min-h-9 !w-auto max-w-full !py-1 text-sm" value={backend} onChange={(e) => setBackend(e.target.value as Backend)} aria-label="Inference engine">
                <option value="webgpu" disabled={!caps.webgpu}>WebGPU (graphics chip, faster){caps.webgpu ? '' : ' — not available'}</option>
                <option value="wasm">CPU / WebAssembly (works everywhere, slower)</option>
              </select>
            </label>
          </>
        )}
      </div>
      <p className="mb-3 text-xs text-muted">Memory and speed can't be known in advance — use “Test on this device” after installing. Nothing is downloaded until you confirm.</p>

      <ul className="flex flex-col gap-3">
        {CATALOG.map((m) => {
          const rec = installed?.find((r) => r.id === m.id);
          const size = sizes[m.id];
          const isActive = progress?.modelId === m.id && busy === m.id;
          const outdated = rec && rec.revision !== m.revision;
          const loaded = lstate.s === 'ready' && settings.preferredLocalModel === m.id;
          const tooBig = free != null && size != null && size * 1.05 > free - (rec?.bytesDone ?? 0);
          return (
            <li key={m.id} className="glass-soft p-3">
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 font-semibold">{m.name}
                    {m.recommended && <span className="chip chip-success">Recommended</span>}
                    {rec?.status === 'installed' && <span className="chip chip-success"><CheckCircle2 size={12} /> Installed ({rec.backend === 'webgpu' ? 'WebGPU' : 'CPU'})</span>}
                    {rec?.status === 'paused' && <span className="chip chip-warning">Paused</span>}
                    {rec?.status === 'error' && <span className="chip chip-danger">Needs repair</span>}
                    {outdated && <span className="chip chip-warning">Update available</span>}
                    {loaded && <span className="chip">Loaded</span>}
                  </div>
                  <p className="text-xs text-muted">{m.note}</p>
                  <p className="break-words text-xs text-faint [overflow-wrap:anywhere]">Languages: {m.languages} · License: {m.license} · Source: huggingface.co/{m.repo} @ {m.revision.slice(0, 8)}</p>
                  <p className="text-xs text-faint">Download: {size ? formatBytes(size) : '…'} for the {backend === 'webgpu' ? 'WebGPU' : 'CPU'} engine (model + runtime){rec?.lastLoadMs ? ` · last load ${Math.round(rec.lastLoadMs / 1000)} s` : ''}{rec?.lastLoadOk === false ? ' · last load failed on this device' : ''}</p>
                  {rec?.error && <p className="mt-1 text-xs text-danger">{rec.error}</p>}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(!rec || rec.status !== 'installed' || outdated) && !isActive && (
                    <button className="btn btn-sm btn-primary" disabled={!!busy || !online || !caps?.wasm} onClick={async () => {
                      if (outdated && rec) { if (!(await confirm({ title: 'Update model?', body: 'The old version is deleted first, then the new version is downloaded.', confirmLabel: 'Update' }))) return; await installer.remove(rec.id); }
                      setConfirmModel(m);
                    }} title={!online ? 'Connect to the internet to download' : undefined}>
                      {rec?.status === 'paused' || rec?.status === 'error' ? <><Play size={14} /> Resume</> : outdated ? <><RefreshCw size={14} /> Update</> : <><Download size={14} /> Download</>}
                    </button>
                  )}
                  {isActive && <button className="btn btn-sm" onClick={() => installer.pause()}><Pause size={14} /> Pause</button>}
                  {rec?.status === 'installed' && !outdated && (
                    <>
                      {loaded ? <button className="btn btn-sm" onClick={() => unloadLocalModel()}>Unload</button>
                        : <button className="btn btn-sm" disabled={!!busy} onClick={async () => { await updateSettings({ preferredLocalModel: m.id }); await load(rec); }}>{busy === rec.id + ':load' ? <Spinner size={14} /> : null} Load</button>}
                      <button className="btn btn-sm" disabled={!!busy} onClick={() => test(rec)}>{busy === rec.id + ':test' ? <Spinner size={14} /> : <Zap size={14} />} Test on this device</button>
                      <button className="btn btn-sm" disabled={!!busy} onClick={() => verify(rec)}>{busy === rec.id + ':verify' ? <Spinner size={14} /> : <ShieldCheck size={14} />} Verify</button>
                    </>
                  )}
                  {rec && !isActive && <button className="btn btn-sm btn-ghost" onClick={() => remove(rec)} aria-label={`Delete ${m.name}`}><Trash2 size={14} /></button>}
                </div>
              </div>
              {tooBig && !rec && <p className="mt-1 text-xs text-warning">Not enough free browser storage for this model on this device.</p>}
              {isActive && progress && (
                <div className="mt-2" aria-live="polite">
                  <ProgressBar value={(progress.bytesDone / Math.max(1, progress.bytesTotal)) * 100} label="Download progress" />
                  <div className="mt-1 flex justify-between text-xs text-muted"><span>{progress.phase === 'verify' ? 'Verifying…' : progress.file?.split('/').pop()}</span><span>{formatBytes(progress.bytesDone)} / {formatBytes(progress.bytesTotal)}</span></div>
                </div>
              )}
              {!isActive && rec && rec.status !== 'installed' && rec.bytesTotal > 0 && (
                <div className="mt-2"><ProgressBar value={(rec.bytesDone / rec.bytesTotal) * 100} label="Downloaded so far" /><div className="mt-1 text-xs text-muted">{formatBytes(rec.bytesDone)} of {formatBytes(rec.bytesTotal)} downloaded</div></div>
              )}
              {testOut && settings.preferredLocalModel === m.id && (
                <div className="mt-2 rounded-xl bg-success-soft p-2 text-xs">
                  <b>Test answer</b> ({(testOut.tokens / Math.max(0.001, testOut.ms / 1000)).toFixed(1)} tokens/s, {(testOut.ms / 1000).toFixed(1)} s): {testOut.text}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {lstate.s === 'loading' && <p className="mt-2 flex items-center gap-2 text-xs text-muted"><Spinner size={12} /> {lstate.detail ?? 'Loading…'}</p>}
      {lstate.s === 'error' && <p className="mt-2 text-xs text-danger">{lstate.detail}</p>}

      <Dialog open={!!confirmModel} onClose={() => setConfirmModel(null)} title="Download offline AI model?"
        footer={<><button className="btn" onClick={() => setConfirmModel(null)}>Cancel</button><button className="btn btn-primary" onClick={() => confirmModel && startDownload(confirmModel)}><Download size={16} /> Download {confirmModel && sizes[confirmModel.id] ? formatBytes(sizes[confirmModel.id]) : ''}</button></>}>
        {confirmModel && (
          <div className="space-y-2 text-sm text-muted">
            <p><b className="text-ink">{confirmModel.name}</b> will download about <b className="text-ink">{formatBytes(sizes[confirmModel.id] ?? 0)}</b> from Hugging Face{settings.aiMode === 'local-only' ? ' (this one-time download is the only network use for Local AI Only mode)' : ''}.</p>
            <ul className="ml-5 list-disc space-y-1">
              <li>Use Wi-Fi if you have limited mobile data.</li>
              <li>Keep this screen open. You can pause and resume{caps?.opfs ? '' : ' (this browser restarts interrupted files)'}.</li>
              <li>Each file is checked with SHA-256 before use. The model is stored only on this device.</li>
              <li>The offline model is small: answers are slower and less accurate than online HIMMEL.</li>
            </ul>
          </div>
        )}
      </Dialog>
      {confirmNode}
    </div>
  );
}
