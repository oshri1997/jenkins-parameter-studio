import { useState } from 'react';
import { CircleCheck, TriangleAlert, Search } from 'lucide-react';

type Plugin = { shortName: string; version: string; active: boolean; enabled: boolean };
export type Inventory = { user: string; version: string; plugins: Plugin[] | null };
export type Report = {
  server: string;
  url: string;
  available: boolean;
  unknown: string[];
  blocked: string[];
  checks: { plugin: string; version?: string; status: string; uses: string[] }[];
};

export function PluginList({ data }: { data: Inventory }) {
  const [query, setQuery] = useState('');
  const [issues, setIssues] = useState(false);
  const plugins = data.plugins || [];
  const active = plugins.filter((p) => p.active && p.enabled).length;
  const matches = plugins
    .filter(
      (p) => (!issues || !p.active || !p.enabled) && p.shortName.toLowerCase().includes(query.toLowerCase()),
    )
    .sort((a, b) => a.shortName.localeCompare(b.shortName));
  return (
    <section className="plugin-panel">
      <h3>
        Connected as {data.user} · Jenkins {data.version || 'version unavailable'}
      </h3>
      {!data.plugins ? (
        <p>
          The /pluginManager inventory may require additional permissions. Job review can still detect plugins
          from accessible jobs and forms.
        </p>
      ) : (
        <>
          <button
            className="text-button"
            onClick={() => {
              const records = plugins
                .map(({ shortName, version, active, enabled }) => ({
                  shortName,
                  version,
                  active,
                  enabled,
                }))
                .sort((a, b) => a.shortName.localeCompare(b.shortName));
              const link = document.createElement('a');
              link.href = URL.createObjectURL(
                new Blob([JSON.stringify({ plugins: records }, null, 2)], { type: 'application/json' }),
              );
              link.download = 'jenkins-plugins.json';
              link.click();
              setTimeout(() => URL.revokeObjectURL(link.href), 1000);
            }}
          >
            Export all plugins ({plugins.length})
          </button>
          <div className="plugin-tools">
            <div className="search">
              <Search size={15} />
              <input placeholder="Find a plugin" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <label className="checkline">
              <input type="checkbox" checked={issues} onChange={(e) => setIssues(e.target.checked)} />
              Inactive only
            </label>
            <span>
              {active} of {plugins.length} active
            </span>
          </div>
          <div className="plugin-list">
            {matches.map((p) => (
              <div key={p.shortName}>
                <strong>{p.shortName}</strong>
                <code>{p.version}</code>
                <span className={p.active && p.enabled ? 'ok' : 'issue'}>
                  {p.active && p.enabled ? 'Active' : 'Inactive'}
                </span>
              </div>
            ))}
            {!matches.length && <p>No matching plugins.</p>}
          </div>
        </>
      )}
    </section>
  );
}

export function ServerCheck({ report }: { report: Report }) {
  const uncertain = report.unknown.length > 0 || report.checks.some((c) => c.status === 'Unverified');
  return (
    <section className="plugin-panel">
      <h3>
        {report.blocked.length || uncertain ? (
          <TriangleAlert size={17} className="issue" />
        ) : (
          <CircleCheck size={17} className="ok" />
        )}
        Plugin check · {report.server}
      </h3>
      <p>{report.url}</p>
      {report.blocked.length > 0 && (
        <p className="issue">
          Requires active plugins: {report.blocked.join(', ')}. Change the design or ask the Jenkins
          administrator to enable them.
        </p>
      )}
      {!report.available && (
        <p>
          The /pluginManager inventory is unavailable, often due to permissions. Detected means Studio found
          evidence in visible jobs or configuration forms. Versions and active status remain unconfirmed.
        </p>
      )}
      {report.unknown.length > 0 && (
        <p>
          Unknown plugin provider for {report.unknown.join(', ')}. Verify the parameter definition on this
          server.
        </p>
      )}
      {!report.checks.length && <p>No additional plugins identified.</p>}
      <div className="plugin-list">
        {report.checks.map((c) => (
          <div key={c.plugin}>
            <strong>
              {c.plugin}
              <small>{c.uses.join(', ')}</small>
            </strong>
            <code>{c.version}</code>
            <span className={['Active', 'Detected'].includes(c.status) ? 'ok' : 'issue'}>{c.status}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
