import { useCallback, useEffect, useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, Bell, Check, ChevronDown, ChevronRight, CircleHelp, Clock3, CloudUpload, Database, FileText, Filter, HeartPulse, Layers3, MapPin, Menu, RefreshCw, Search, ShieldCheck, SlidersHorizontal, Sparkles, Upload, Users, X } from 'lucide-react';

const API_BASE = localStorage.getItem('epiwatch-api') || import.meta.env.VITE_API_URL || 'http://localhost:8000';
const fmt = (value) => Number(value || 0).toLocaleString();
const fmtPct = (value) => `${Number(value || 0) >= 0 ? '+' : ''}${Number(value || 0).toFixed(1)}%`;

function App() {
  const [apiUrl, setApiUrl] = useState(API_BASE);
  const [apiKey, setApiKey] = useState(sessionStorage.getItem('epiwatch-key') || '');
  const [view, setView] = useState('Overview');
  const [dashboard, setDashboard] = useState(null);
  const [catalog, setCatalog] = useState({ diseases: [], locations: [] });
  const [disease, setDisease] = useState('all');
  const [location, setLocation] = useState('all');
  const [status, setStatus] = useState('connecting');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);

  const api = useCallback(async (path, options = {}) => {
    const headers = new Headers(options.headers || {});
    if (apiKey) headers.set('Authorization', `Bearer ${apiKey}`);
    const response = await fetch(`${apiUrl.replace(/\/$/, '')}${path}`, { ...options, headers });
    if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.detail || `Request failed (${response.status})`); }
    return response.json();
  }, [apiUrl, apiKey]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const query = new URLSearchParams({ disease, location, dataset: 'auto' });
      const [data, choices, health] = await Promise.all([api(`/v1/overview?${query}`), api('/v1/catalog?dataset=auto'), api('/health/ready')]);
      setDashboard(data); setCatalog(choices); setStatus(health.status === 'ok' ? 'online' : 'offline');
      if (disease !== 'all' && !choices.diseases.includes(disease)) setDisease('all');
      if (location !== 'all' && !choices.locations.includes(location)) setLocation('all');
    } catch (e) { setError(e.message); setStatus('offline'); }
    finally { setLoading(false); }
  }, [api, disease, location]);
  useEffect(() => { load(); }, [load]);

  const visibleLocations = useMemo(() => dashboard?.locations || [], [dashboard]);
  const high = dashboard?.locations.filter((item) => item.level === 'High').length || 0;
  const elevated = dashboard?.locations.filter((item) => item.level === 'Elevated').length || 0;
  const chart = dashboard?.series.map((item) => ({ ...item, label: new Date(`${item.date}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' }) })) || [];

  const uploadCsv = async (file) => {
    if (!file) return;
    setUploading(true); setUploadResult(''); setError('');
    try {
      const form = new FormData(); form.append('file', file);
      const result = await api('/v1/ingest/csv', { method: 'POST', body: form });
      setUploadResult(`${fmt(result.received)} rows imported · ${fmt(result.upserted)} new or updated`);
      setDisease('all'); setLocation('all'); setView('Overview'); await load();
    } catch (e) { setError(e.message); }
    finally { setUploading(false); }
  };
  const reviewSignal = async (item) => {
    try {
      await api(`/v1/signals/${encodeURIComponent(item.disease)}/${encodeURIComponent(item.location)}/review`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'investigating', note: 'Assigned for public-health review from EpiWatch.' }) });
      await load();
    } catch (e) { setError(e.message); }
  };
  const saveSettings = () => { localStorage.setItem('epiwatch-api', apiUrl); sessionStorage.setItem('epiwatch-key', apiKey); setSettingsOpen(false); load(); };

  const nav = [{ label: 'Overview', icon: Layers3 }, { label: 'Signals', icon: Bell }, { label: 'Locations', icon: MapPin }, { label: 'Data intake', icon: Database }];
  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
      <div className="brand"><span className="brand-mark"><Activity size={19}/></span><span><b>epiwatch<span>.</span></b><small>OUTBREAK INTELLIGENCE</small></span><button className="mobile-close" onClick={() => setMobileNav(false)}><X size={18}/></button></div>
      <div className="org-card"><span className="org-avatar">PH</span><span><b>Public Health Desk</b><small>Surveillance workspace</small></span><ChevronDown size={14}/></div>
      <div className="nav-label">WORKSPACE</div><nav className="side-nav">{nav.map(({ label, icon: Icon }) => <button key={label} onClick={() => { setView(label); setMobileNav(false); }} className={`nav-item ${view === label ? 'active' : ''}`}><Icon size={16}/>{label}{label === 'Signals' && dashboard?.alerts.length > 0 && <span className="nav-count">{dashboard.alerts.length}</span>}{view === label && <i/>}</button>)}</nav>
      <div className="side-separator"/><div className="source-label">DATA SOURCE</div><div className="source-card"><span className="source-icon"><Database size={15}/></span><span><b>{dashboard?.source === 'synthetic-demo' ? 'Demo surveillance' : 'Uploaded surveillance'}</b><small>{dashboard?.source === 'synthetic-demo' ? 'Synthetic example · not real cases' : dashboard?.sources?.join(', ')}</small></span><span className="source-state"/></div>
      <div className="sidebar-foot"><div className="privacy-card"><ShieldCheck size={15}/><span><b>Aggregate data only</b><small>No individual-level records</small></span></div><button className="profile-row" onClick={() => setSettingsOpen(true)}><span className="profile-avatar">PH</span><span><b>Workspace settings</b><small>{status === 'online' ? 'Service connected' : 'Connection unavailable'}</small></span><SlidersHorizontal size={14}/></button></div>
    </aside>

    <main className="main-area"><header className="topbar"><div className="crumbs"><button className="menu-button" onClick={() => setMobileNav(true)}><Menu size={18}/></button><span>Surveillance</span><ChevronRight size={14}/><b>{view}</b></div><div className="top-actions"><span className="last-update"><span className={`status-dot ${status}`}/>{dashboard ? `Updated ${new Date(`${dashboard.as_of}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' })}` : 'Connecting'}</span><button className="icon-button" title="Refresh data" onClick={load}><RefreshCw className={loading ? 'spin' : ''} size={15}/></button><button className="icon-button" title="Connection settings" onClick={() => setSettingsOpen(true)}><SlidersHorizontal size={16}/></button></div></header>
      <div className="content-wrap">
        <section className="page-title"><div><div className="eyebrow"><span/> PUBLIC HEALTH SURVEILLANCE <span className={`data-badge ${dashboard?.source === 'synthetic-demo' ? 'demo' : ''}`}>{dashboard?.source === 'synthetic-demo' ? 'SYNTHETIC DEMO' : 'UPLOADED DATA'}</span></div><h1>Outbreak intelligence</h1><p>Population-level trend screening for timely epidemiological review.</p></div><div className="title-actions"><label className="filter-select"><Filter size={14}/><select value={disease} onChange={(e) => setDisease(e.target.value)}><option value="all">All diseases</option>{catalog.diseases.map((name) => <option key={name}>{name}</option>)}</select><ChevronDown size={13}/></label><label className="filter-select"><MapPin size={14}/><select value={location} onChange={(e) => setLocation(e.target.value)}><option value="all">All locations</option>{catalog.locations.map((name) => <option key={name}>{name}</option>)}</select><ChevronDown size={13}/></label></div></section>
        {error && <div className="error-banner"><AlertTriangle size={15}/><span>{error}</span><button onClick={() => setError('')}><X size={14}/></button></div>}
        {uploadResult && <div className="success-banner"><Check size={14}/>{uploadResult}<button onClick={() => setUploadResult('')}><X size={14}/></button></div>}
        {!dashboard && <div className="loading-panel">{loading ? <><span className="loader"/><b>Loading surveillance summary…</b></> : <><b>Surveillance data unavailable</b><span>Check your API connection or import a CSV dataset.</span></>}</div>}
        {dashboard && <>
          {view === 'Data intake' ? <section className="intake-layout"><article className="panel intake-main"><div className="section-heading"><div><div className="section-label">OBSERVATION INGESTION</div><h2>Bring in your surveillance data</h2></div><span className="secure-chip"><ShieldCheck size={13}/> Aggregate records</span></div><label className="dropzone"><input type="file" accept=".csv,text/csv" onChange={(e) => uploadCsv(e.target.files?.[0])}/><span className="upload-icon"><CloudUpload size={22}/></span><b>{uploading ? 'Importing and validating…' : 'Drop a CSV file here or browse'}</b><small>Up to 15 MB · maximum 100,000 rows</small><span className="upload-cta"><Upload size={14}/> Choose CSV</span></label><div className="template-row"><FileText size={16}/><div><b>Expected CSV structure</b><span>One aggregate count per disease, location, and date.</span></div></div><div className="code-sample"><code>date,disease,location,cases,population</code><code>2026-12-10,Influenza-like illness,North District,42,100000</code><code>2026-12-11,Influenza-like illness,North District,39,100000</code></div><p className="intake-note"><CircleHelp size={14}/> Each row must have a valid ISO date, disease label, location, and non-negative case count. Population is optional. Uploads become the active dataset; demo observations are not mixed into uploaded summaries.</p></article><aside className="panel intake-side"><div className="section-label">PIPELINE STATUS</div><h2>Data quality gate</h2><div className="pipeline-step done"><span><Check size={13}/></span><div><b>Schema validation</b><small>Required columns and row values checked</small></div></div><div className="pipeline-step done"><span><Check size={13}/></span><div><b>Source separation</b><small>Uploaded data kept distinct from the demo</small></div></div><div className="pipeline-step"><span>3</span><div><b>Signal screening</b><small>Rolling baselines and 7-day comparisons</small></div></div><div className="quality-callout"><AlertTriangle size={15}/><span>Missing dates are treated as zero reports. Review reporting completeness before interpreting a spike.</span></div></aside></section> : <>
            <section className="notice-strip"><span className="notice-icon"><ShieldCheck size={16}/></span><p><b>Screening support, not confirmation.</b> Signals highlight unusual aggregate counts for review by qualified public-health staff.</p><button onClick={() => setView('Data intake')}>Data guidance <ChevronRight size={14}/></button></section>
            {view === 'Signals' ? <section className="panel full-list-panel"><div className="section-heading"><div><div className="section-label">SCREENING REVIEW QUEUE</div><h2>Signals requiring epidemiological review</h2></div><span className="alert-count">{dashboard.alerts.length} flagged</span></div><p className="list-intro">These are statistical screening flags only; assess reporting completeness and local context before action.</p>{dashboard.alerts.length ? <div className="alert-list">{dashboard.alerts.map((item) => <AlertRow key={`${item.disease}-${item.location}`} item={item} onReview={reviewSignal}/>)}</div> : <div className="empty-alert"><ShieldCheck size={23}/><b>No elevated signals</b><span>Current observations are below the screening thresholds.</span></div>}</section> : view === 'Locations' ? <section className="panel full-list-panel"><div className="section-heading"><div><div className="section-label">ALL MONITORED AREAS</div><h2>Location screening summary</h2></div><span className="alert-count">{visibleLocations.length} combinations</span></div><div className="location-grid expanded-locations">{visibleLocations.map((item, index) => <LocationCard key={`${item.disease}-${item.location}`} item={item} index={index}/>)}</div><div className="map-caption"><MapPin size={13}/> Schematic list based on supplied location labels · no precise geolocation inferred.</div></section> : <>
            <section className="kpi-grid"><Kpi icon={Users} label="Reported cases · 7 days" value={fmt(dashboard.summary.cases_7d)} note="Across selected disease and location filters" tone="green"/><Kpi icon={AlertTriangle} label="Elevated signals" value={fmt(dashboard.summary.active_signals)} note={`${high} high · ${elevated} elevated`} tone={dashboard.summary.active_signals ? 'amber' : 'green'}/><Kpi icon={MapPin} label="Locations monitored" value={fmt(dashboard.summary.locations_monitored)} note={`${fmt(dashboard.summary.diseases_tracked)} disease categories tracked`} tone="blue"/><Kpi icon={HeartPulse} label="Data coverage" value={`${Math.min(100, Math.round(dashboard.summary.data_days / 84 * 100))}%`} note={`${dashboard.summary.data_days} of 84 recent days present`} tone="violet"/></section>
            <section className="primary-grid"><article className="panel trend-panel"><div className="section-heading"><div><div className="section-label">COMMUNITY BURDEN · DAILY</div><h2>Reported cases & expected range</h2></div><div className="legend"><span><i className="legend-cases"/>Reported</span><span><i className="legend-expected"/>Rolling baseline</span></div></div><div className="chart-summary"><b>{fmt(dashboard.summary.cases_7d)}</b><span>cases in the last 7 days</span><span className="chart-date"><Clock3 size={12}/> As of {dashboard.as_of}</span></div><div className="trend-chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chart} margin={{ top: 8, right: 9, bottom: 0, left: -16 }}><defs><linearGradient id="casesFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#168477" stopOpacity={.2}/><stop offset="95%" stopColor="#168477" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="#e8ece7" strokeDasharray="3 5" vertical={false}/><XAxis dataKey="label" interval={Math.max(1, Math.floor(chart.length / 7))} tick={{ fill: '#8b968e', fontSize: 10 }} axisLine={false} tickLine={false}/><YAxis tick={{ fill: '#8b968e', fontSize: 10 }} axisLine={false} tickLine={false}/><Tooltip contentStyle={{ background: '#fff', border: '1px solid #dfe5df', borderRadius: 9, fontSize: 11 }} labelStyle={{ color: '#52625a' }}/><Area type="monotone" dataKey="expected" name="Rolling baseline" stroke="#a5aca4" strokeDasharray="4 4" strokeWidth={1.6} fill="transparent"/><Area type="monotone" dataKey="cases" name="Reported cases" stroke="#168477" strokeWidth={2.2} fill="url(#casesFill)"/></AreaChart></ResponsiveContainer></div><div className="chart-footnote"><span>8-week historical baseline · daily aggregate counts</span><span>Expected line is not a confidence interval</span></div></article><article className="panel signal-summary"><div className="section-heading"><div><div className="section-label">SIGNAL DISTRIBUTION</div><h2>Review queue</h2></div><button className="text-link" onClick={() => setView('Signals')}>View all <ChevronRight size={13}/></button></div><div className="signal-total"><div className="signal-donut" style={{ '--signal-angle': `${dashboard.locations.length ? dashboard.alerts.length / dashboard.locations.length * 360 : 0}deg` }}><span><b>{dashboard.alerts.length}</b><small>signals</small></span></div><div className="signal-legend"><div><i className="dot-high"/><span>High</span><b>{high}</b></div><div><i className="dot-elevated"/><span>Elevated</span><b>{elevated}</b></div><div><i className="dot-expected"/><span>Expected / watch</span><b>{Math.max(0, dashboard.locations.length - dashboard.alerts.length)}</b></div></div></div><div className="summary-callout"><Sparkles size={14}/><span>{dashboard.alerts.length ? `${dashboard.alerts.length} location-disease combination${dashboard.alerts.length === 1 ? '' : 's'} meet review thresholds.` : 'No locations currently exceed the screening thresholds.'}</span></div><div className="method-note"><CircleHelp size={14}/><span>{dashboard.method}</span></div></article></section>
            <section className="bottom-grid"><article className="panel location-panel"><div className="section-heading"><div><div className="section-label">LOCALITY OVERVIEW</div><h2>Signals by location</h2></div><button className="text-link" onClick={() => setView('Locations')}>All locations <ChevronRight size={13}/></button></div><div className="location-grid">{visibleLocations.slice(0, 6).map((item, index) => <LocationCard key={`${item.disease}-${item.location}`} item={item} index={index}/>)}</div><div className="map-caption"><MapPin size={13}/> Schematic signal view · no precise geolocation inferred from labels.</div></article><article className="panel alert-panel"><div className="section-heading"><div><div className="section-label">NEEDS ATTENTION</div><h2>Latest signals</h2></div><span className="alert-count">{dashboard.alerts.length} open</span></div>{dashboard.alerts.length ? <div className="alert-list">{dashboard.alerts.slice(0, 5).map((item) => <AlertRow key={`${item.disease}-${item.location}`} item={item} onReview={reviewSignal}/>)}</div> : <div className="empty-alert"><ShieldCheck size={23}/><b>No elevated signals</b><span>Screening signals will appear here when recent counts rise above baseline.</span></div>}</article></section>
            <footer className="disclaimer"><span><ShieldCheck size={14}/> PUBLIC-HEALTH SCREENING</span><p>{dashboard.disclaimer}</p><span>{dashboard.sources.join(' · ')} <i/> {fmt(dashboard.summary.data_days)} days in window</span></footer>
            </>}
          </>}
        </>}
      </div>
    </main>
    {settingsOpen && <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && setSettingsOpen(false)}><section className="settings-modal"><button className="modal-close" onClick={() => setSettingsOpen(false)}><X size={16}/></button><div className="modal-icon"><SlidersHorizontal size={17}/></div><div className="section-label">WORKSPACE SETTINGS</div><h2>Service connection</h2><p>Set the API endpoint and optional bearer token for protected ingestion.</p><label>API BASE URL<input value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} placeholder="http://localhost:8000"/></label><label>BEARER TOKEN <span>OPTIONAL</span><input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="Only when API auth is enabled" autoComplete="off"/></label><div className="modal-warning"><ShieldCheck size={14}/> Do not upload direct identifiers or person-level clinical data.</div><div className="modal-buttons"><button onClick={() => setSettingsOpen(false)}>Cancel</button><button className="primary-button" onClick={saveSettings}><Check size={14}/> Save settings</button></div></section></div>}
  </div>;
}

function Kpi({ icon: Icon, label, value, note, tone }) { return <article className="kpi-card"><div className="kpi-top"><span className={`kpi-icon ${tone}`}><Icon size={17}/></span><span>{label}</span><CircleHelp size={13} className="kpi-help"/></div><div className="kpi-value">{value}</div><div className="kpi-note">{note}</div></article>; }
function LocationCard({ item, index }) { const level = item.level.toLowerCase().replaceAll(' ', '-'); return <div className={`location-card ${level}`}><div className="location-card-top"><span className={`location-pin pin-${index % 6}`}><MapPin size={13}/></span><span className={`level-chip ${level}`}>{item.level}</span></div><b>{item.location}</b><small>{item.disease}</small><div className="location-stats"><span><b>{fmt(item.current_7d)}</b><small>7D cases</small></span><span className={item.change_pct > 0 ? 'rise' : 'fall'}>{item.change_pct > 0 ? <ArrowUpRight size={12}/> : <ArrowDownRight size={12}/>} {fmtPct(item.change_pct)}</span></div></div>; }
function AlertRow({ item, onReview }) { return <div className="alert-row"><span className={`alert-severity ${item.level.toLowerCase()}`}/><div className="alert-content"><b>{item.location}</b><small>{item.disease} · {item.current_7d} cases / 7d</small></div><span className={`level-chip ${item.level.toLowerCase()}`}>{item.level}</span>{item.review_status === 'open' ? <button className="review-button" onClick={() => onReview(item)}>Review</button> : <span className="reviewed-chip"><Check size={12}/> {item.review_status}</span>}</div>; }

export default App;
